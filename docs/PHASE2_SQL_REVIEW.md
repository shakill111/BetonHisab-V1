# BetonHisab V1 — Phase 2 SQL Review & Verification Guide

- **Migration file**: `supabase/migrations/20261223_012_phase2_public_user_id_and_strict_owner_rls.sql`
- **Execution status**: **NOT APPLIED** (prepared for manual human review only; never executed against live Supabase)
- **Repository historical migrations touched**: **NONE** (`001–005`, `007–011` left untouched; missing `006` not invented)

---

## 1. Summary of Schema Changes

1. **Sequence `public.public_user_id_seq`** (`bigint`, `1..900000000`, `NO CYCLE`, revoked from `public, anon, authenticated`).
2. **Function `public.generate_unique_public_user_id()`** (`SECURITY DEFINER`, `search_path = public, pg_temp`, revoked from `public, anon, authenticated`).
3. **Column `public.users.public_user_id text`**:
   - Added nullable first for safe backfill.
   - Backfilled idempotently for all existing rows lacking a valid 9-digit ID.
   - Constrained by `CHECK (public_user_id ~ '^[0-9]{9}$')` (`users_public_user_id_format_check`).
   - Enforced unique via `idx_users_public_user_id_unique` + `users_public_user_id_key`.
   - Set `NOT NULL` after backfill.
4. **Trigger `trg_users_assign_public_user_id` (`BEFORE INSERT ON public.users`)**:
   - Calls `public.assign_public_user_id_on_insert()`.
   - Works transparently with the existing live `handle_new_auth_user()` without rewriting it.
   - Unconditionally assigns `new.public_user_id := public.generate_unique_public_user_id()` on every `INSERT` (cannot be bypassed by client-supplied values, JWT claim format differences, or `SET LOCAL ROLE` tests). Backfill uses `UPDATE`, not `INSERT`.
5. **Trigger `trg_users_enforce_identity_guards` (`BEFORE UPDATE ON public.users`)**:
   - Calls `public.enforce_users_identity_guards()`.
   - Rejects changing `id` unconditionally.
   - Rejects changing `public_user_id` once assigned (`old.public_user_id is not null`) unconditionally.
   - Detects client callers via `session_user in ('authenticated', 'anon')` or `coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), nullif((select auth.jwt() ->> 'role'), ''), '') in ('authenticated', 'anon')` (avoiding the PostgreSQL `SECURITY DEFINER` pitfall where `current_user` is always the function owner `postgres`).
   - Rejects client attempts to set `public_user_id`, modify `role`, modify `is_banned`, or spoof `email` away from `old.email` / `auth.users.email`.

---

## 2. Public ID Generation & Collision Handling

Formula inside `public.generate_unique_public_user_id()`:

```sql
v_candidate := (
  100000000::bigint
  + ((v_seq * 289133647::bigint + 517492381::bigint) % 900000000::bigint)
)::text;
```

- **Full-period bijection**: `gcd(289133647, 900000000) = 1`, so all 900,000,000 values in `[100000000, 999999999]` are visited once before exhaustion.
- **No integer overflow**: Max intermediate value is `260,220,282,817,492,381` (signed `bigint` max is `9,223,372,036,854,775,807`).
- **Concurrency safety**: PostgreSQL `nextval()` is atomic and non-transactional across concurrent sessions, preventing duplicate allocations under parallel signups.
- **Pre-existing row safety**: Loops up to 50 times verifying `NOT EXISTS (SELECT 1 FROM public.users WHERE public_user_id = v_candidate)`, backed by the `UNIQUE` index as final enforcement.
- **Non-sequential appearance**: Consecutive sequence numbers produce non-obvious 9-digit IDs (e.g., `1 -> 906626028`, `2 -> 295759675`, `3 -> 584893322`).

---

## 3. Backfill Behavior & Immutability

- Idempotent `DO $$ ... END $$` loop visits only rows where `public_user_id IS NULL OR public_user_id !~ '^[0-9]{9}$'`.
- Preserves any already-valid 9-digit ID.
- Ordered deterministically by `created_at ASC, id ASC`.
- Never alters `id`, `email`, `profiles`, `attendance`, `overtime`, `leaves`, `pay_slips`, or foreign keys.
- Immutability enforced at database level by `trg_users_enforce_identity_guards` (not merely React UI).

---

## 4. Policies Removed / Replaced & Replacement Policy Matrix

Because PostgreSQL combines permissive RLS policies with **OR** logic, every known live policy name **and** historical repository policy name on all 12 personal tables is explicitly dropped before creating strict `to authenticated` owner-only policies.

| Table | Old Live / Repo Policy Behavior | New Policy Names & Behavior | Special Rule / Admin Bypass |
|---|---|---|---|
| `public.users` | Allowed `OR is_admin()` on SELECT/UPDATE and admin DELETE (`users_select_self_or_admin`, `users_update_self_or_admin`, `users_delete_admin`, `users_insert_self`, plus legacy names). Note: exact SQL text of prior live `users_insert_self` policy is not stored in this repository. | `users_select_owner_strict`, `users_insert_owner_strict` (`(select auth.uid()) = id`, `role = 'worker'`, `is_banned = false`, `lower(email) = lower(coalesce((select auth.jwt() ->> 'email'), ''))`, `btrim(email) <> ''`), `users_update_owner_strict` (`(select auth.uid()) = id`, `role = 'worker'`, `is_banned = false`) | Admin bypass **removed**. **No client DELETE policy**. Trigger unconditionally generates `public_user_id` on INSERT and locks `id`, `public_user_id`, `role`, `is_banned`, and email consistency on UPDATE. |
| `public.profiles` | `profiles_*_self` + legacy repo policies with `OR is_admin()` | `profiles_{select,insert,update,delete}_owner_strict` (`(select auth.uid()) = id`) | Admin bypass **removed**. |
| `public.worker_preferences` | `worker_preferences_all_self` + legacy repo policy with `OR is_admin()` | `worker_preferences_{select,insert,update,delete}_owner_strict` (`(select auth.uid()) = user_id`) | Admin bypass **removed**. |
| `public.attendance` | `attendance_owner_all` + legacy repo policies with `OR is_admin()` | `attendance_{select,insert,update,delete}_owner_strict` (`(select auth.uid()) = user_id`) | Admin bypass **removed**. |
| `public.overtime` | `overtime_owner_all` + legacy repo policies with `OR is_admin()` | `overtime_{select,insert,update,delete}_owner_strict` (`(select auth.uid()) = user_id`) | Admin bypass **removed**. |
| `public.pay_slips` | `payslips_*_owner` + legacy repo policies with `OR is_admin()` | `payslips_select_owner_strict`, `payslips_insert_owner_strict`, `payslips_update_unlocked_owner_strict` (`locked = false`), `payslips_delete_unlocked_owner_strict` (`locked = false`) | Admin bypass **removed**. Locked-payslip trigger (`010`/`011`) preserved. |
| `public.leaves` | `leaves_owner_all` + legacy repo policies with `OR is_admin()` (and historical `005` `status='pending'` drift) | `leaves_{select,insert,update,delete}_owner_strict` (`(select auth.uid()) = user_id`) | Admin bypass **removed**. All 7 self-tracked enum statuses preserved. |
| `public.notifications` | `notifications_select_owner_or_global`, `notifications_*_owner_or_admin` + legacy repo policies | `notifications_select_owner_or_global_strict` (`auth.uid() = user_id OR is_global = true`); INSERT/UPDATE/DELETE strict private only (`auth.uid() = user_id AND is_global = false`) | Admin bypass **removed**. Global broadcasts read-only for clients. |
| `public.leave_category_rules` | `leave_rules_owner_all` + legacy repo policies with `OR is_admin()` | `leave_rules_select_owner_strict` (`(select auth.uid()) = user_id`); INSERT/UPDATE/DELETE owner-only (`(select auth.uid()) = user_id`) | Admin bypass **removed**. `user_id` is `NOT NULL` in both live and repo (`009`) schemas; `user_id IS NULL` clause removed. |
| `public.leave_balance_adjustments` | `leave_adjustments_owner_all` + legacy repo policies with `OR is_admin()` | `leave_adjustments_{select,insert,update,delete}_owner_strict` (`(select auth.uid()) = user_id`) | Admin bypass **removed**. |
| `public.holiday_events` | `holiday_events_owner_all` + legacy repo policies with `OR is_admin()` | `holiday_events_{select,insert,update,delete}_owner_strict` (`(select auth.uid()) = user_id`) | Admin bypass **removed**. |
| `public.leave_policy_settings` | `leave_policy_owner_all` + legacy repo policies with `OR is_admin()` | `leave_policy_{select,insert,update,delete}_owner_strict` (`(select auth.uid()) = user_id`) | Admin bypass **removed**. |

**Intentionally untouched (out of scope)**:
- `public.is_admin()` function definition (retained for public catalog policies).
- `public.companies`, `public.grades`, `public.helplines`, `public.ads` policies.
- Legacy Supabase Storage buckets (`worker-documents`, `ads`) and `storage.objects` policies.
- `public.enforce_locked_payslip_immutability()` trigger (`010`/`011`).
- All 6 `public.rpc_*` atomic workflow functions (`011`).

---

## 5. Repo vs. Live Migration Reconciliation Matrix

| Source | Entries | Mapping Status |
|---|---|---|
| Repository `supabase/migrations/` (10 files) | `001`–`005`, `007`–`011` (`006` absent, not recreated) | Historical baselines preserved untouched |
| Live Supabase `schema_migrations` (7 entries, per prior read-only report) | `betonhisab_v1_core_identity_and_wages`, `betonhisab_v1_worker_records_and_payroll`, `betonhisab_v1_reference_content_and_storage`, `betonhisab_v1_atomic_workflow_rpcs`, `betonhisab_v1_public_content_rls_split`, `betonhisab_v1_rls_performance_and_admin_hardening`, `betonhisab_v1_users_rls_initplan_fix` | **NO verified 1:1 mapping** to repo filenames |
| New additive migration (unapplied) | `20261223_012_phase2_public_user_id_and_strict_owner_rls.sql` | **NOT APPLIED** — explicitly drops both live and historical policy names before installing strict owner-only policies |

---

## 6. Rollback / Forward-Recovery Considerations

- Do **not** run destructive rollback scripts (e.g., dropping `public_user_id` or deleting rows) on production once users receive their permanent 9-digit IDs.
- If a specific self-service workflow unexpectedly hits a policy denial after applying migration `012`, inspect the exact denied query via Supabase logs and apply a **targeted forward-fix migration** (e.g., tightening or clarifying a specific column/expression) rather than re-introducing `OR public.is_admin()` on personal tables.
- Before applying migration `012`, verify a full Supabase database backup / point-in-time recovery snapshot is available.

### Final SQL Security Correction Notes (Pre-Approval Audit)
1. **Restored JWT email check on `users_insert_owner_strict`**: Enforces `lower(email) = lower(coalesce((select auth.jwt() ->> 'email'), ''))` and `btrim(email) <> ''` so clients cannot spoof another email or insert blank emails when JWT lacks an email claim.
2. **Signup trigger compatibility**: `public.handle_new_auth_user()` (`20261210_001_core_auth_and_users.sql:81–105`) executes as `SECURITY DEFINER` owned by `postgres` (`AFTER INSERT ON auth.users`), so it bypasses RLS on `public.users`. Its `INSERT` omits `public_user_id`, and `trg_users_assign_public_user_id` (`BEFORE INSERT`) assigns a server-generated 9-digit ID before `NOT NULL`/`CHECK` evaluation.
3. **Client `upsert` edge case**: `AppContext.tsx` calls `supabase.from('users').upsert(..., { onConflict: 'id' })` at `signUp:1341`, `completeOnboarding:1781`, and `updateProfile:1938`. In PostgreSQL, `INSERT ... ON CONFLICT DO UPDATE` checks the `INSERT` `WITH CHECK` policy even when taking the `UPDATE` path; immediately after an email change before JWT refresh, that upsert may briefly fail (already handled as a non-fatal warning in `AppContext.tsx`).
4. **Fixed `SECURITY DEFINER` `current_user` dead-code check**: Inside `SECURITY DEFINER` trigger functions, `current_user` is always the owner (`postgres`), never `'authenticated'` or `'anon'`.
   - `assign_public_user_id_on_insert()` now unconditionally assigns a fresh server-generated 9-digit ID on every `INSERT`.
   - `enforce_users_identity_guards()` now detects client callers using `session_user in ('authenticated', 'anon')` or `coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), nullif((select auth.jwt() ->> 'role'), ''), '') in ('authenticated', 'anon')`.
5. **Tightened `public.leave_category_rules` SELECT policy**: Removed `or user_id is null` and renamed policy to `leave_rules_select_owner_strict` (also drops `leave_rules_select_owner_or_shared_strict` for idempotency) because `user_id` is `NOT NULL` in both the live schema and repo migration `009:115`.
6. **Honest baseline note**: Exact SQL definition of the prior live `users_insert_self` policy is not stored inside the repository; compatibility was verified against `handle_new_auth_user()`, repo migration `001`, and `AppContext.tsx`.

---

## 7. Complete Migration SQL Reference

See canonical executable file:
`supabase/migrations/20261223_012_phase2_public_user_id_and_strict_owner_rls.sql`

---

## 8. Read-Only Verification Queries (SELECT / Catalog Inspection Only)

Run these **after** reviewing/applying migration `012` (safe read-only; zero mutations):

```sql
-- 1. Confirm public.users.public_user_id column exists and is NOT NULL
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'users'
  AND column_name = 'public_user_id';

-- 2. Check for missing or invalid (non-9-digit) public_user_id values (expect 0)
SELECT count(*) AS missing_or_invalid_public_user_ids
FROM public.users
WHERE public_user_id IS NULL
   OR public_user_id !~ '^[0-9]{9}$';

-- 3. Check for duplicate public_user_id values (expect 0 rows)
SELECT public_user_id, count(*) AS dup_count
FROM public.users
GROUP BY public_user_id
HAVING count(*) > 1;

-- 4. Inspect all current RLS policies on the 12 personal user-owned tables
SELECT tablename, policyname, cmd, roles, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'users', 'profiles', 'worker_preferences', 'attendance', 'overtime',
    'pay_slips', 'leaves', 'notifications', 'leave_category_rules',
    'leave_balance_adjustments', 'holiday_events', 'leave_policy_settings'
  )
ORDER BY tablename, cmd, policyname;

-- 5. Confirm ZERO remaining is_admin() references on personal user-owned tables (expect 0 rows)
SELECT tablename, policyname, cmd
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'users', 'profiles', 'worker_preferences', 'attendance', 'overtime',
    'pay_slips', 'leaves', 'notifications', 'leave_category_rules',
    'leave_balance_adjustments', 'holiday_events', 'leave_policy_settings'
  )
  AND (
    coalesce(qual, '') ILIKE '%is_admin%'
    OR coalesce(with_check, '') ILIKE '%is_admin%'
  )
ORDER BY tablename, policyname;

-- 6. Confirm locked-payslip immutability trigger exists
SELECT trigger_name, event_manipulation, action_timing, action_statement
FROM information_schema.triggers
WHERE event_object_schema = 'public'
  AND event_object_table = 'pay_slips'
  AND trigger_name = 'trg_pay_slips_immutable_when_locked';

-- 7. Confirm public_user_id assignment & immutability triggers exist on public.users
SELECT trigger_name, event_manipulation, action_timing, action_statement
FROM information_schema.triggers
WHERE event_object_schema = 'public'
  AND event_object_table = 'users'
  AND trigger_name IN (
    'trg_users_assign_public_user_id',
    'trg_users_enforce_identity_guards'
  )
ORDER BY trigger_name;

-- 8. Confirm all 6 atomic workflow RPC functions exist
SELECT routine_name, security_type
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_name IN (
    'rpc_mark_quick_attendance',
    'rpc_upsert_overtime_only',
    'rpc_upsert_attendance_and_ot',
    'rpc_delete_day_log',
    'rpc_mark_all_notifications_read',
    'rpc_dismiss_notification'
  )
ORDER BY routine_name;

-- 9. Confirm leaves status enum values are preserved
SELECT t.typname AS enum_name, e.enumlabel AS enum_value, e.enumsortorder
FROM pg_type t
JOIN pg_enum e ON e.enumtypid = t.oid
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname = 'public'
  AND t.typname = 'leave_approval_status'
ORDER BY e.enumsortorder;
```
