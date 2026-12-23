-- ============================================================================
-- Query Name in Supabase SQL Editor: 12_phase2_public_user_id_and_strict_owner_rls
-- Migration: Phase 2 — Permanent 9-digit public_user_id + Strict Per-User RLS
--
-- STATUS: PREPARED FOR REVIEW — DO NOT APPLY AUTOMATICALLY TO PRODUCTION
--
-- Scope (additive, backward-compatible, idempotent, zero destructive DDL):
--   1. Add permanent, unique, immutable 9-digit `public_user_id` to
--      `public.users` using an atomic PostgreSQL sequence + bijective modular
--      permutation (gcd(289133647, 900000000) = 1), collision check loop,
--      CHECK constraint, UNIQUE constraint/index, NOT NULL enforcement after
--      safe idempotent backfill, BEFORE INSERT auto-assignment trigger, and
--      BEFORE UPDATE immutability & self-service field guard trigger.
--   2. Enforce strict per-user RLS ownership across all 12 personal user-owned
--      tables by removing every known live & historical permissive policy
--      containing `OR public.is_admin()` and replacing them with strict
--      `to authenticated` owner-only policies:
--        - public.users
--        - public.profiles
--        - public.worker_preferences
--        - public.attendance
--        - public.overtime
--        - public.pay_slips (preserving `locked = false` UPDATE/DELETE guards)
--        - public.leaves (preserving all 7 status enum values)
--        - public.notifications (private owner CRUD + global read-only)
--        - public.leave_category_rules (owner CRUD only; user_id is NOT NULL)
--        - public.leave_balance_adjustments
--        - public.holiday_events
--        - public.leave_policy_settings
--
-- Explicitly preserved (NOT modified, NOT dropped):
--   - All historical migrations (001–005, 007–011). Migration 006 not invented.
--   - Existing user UUIDs, emails, profiles, attendance, OT, leaves, payslips.
--   - `public.is_admin()` function (still used by public catalog/reference tables).
--   - Catalog/reference RLS policies (`companies`, `grades`, `helplines`, `ads`).
--   - Legacy Supabase Storage buckets (`worker-documents`, `ads`) & policies.
--   - `public.enforce_locked_payslip_immutability()` trigger (010/011).
--   - All 6 atomic workflow RPC functions (011).
--   - Existing `public.leaves.status` enum values.
-- ============================================================================

-- ============================================================================
-- SECTION 1: PERMANENT 9-DIGIT PUBLIC USER ID ON public.users
-- ============================================================================

-- 1.1 Atomic sequence spanning all 900,000,000 nine-digit values (100000000–999999999)
create sequence if not exists public.public_user_id_seq
  as bigint
  increment by 1
  minvalue 1
  maxvalue 900000000
  start with 1
  no cycle;

revoke all on sequence public.public_user_id_seq from public, anon, authenticated;

-- 1.2 Concurrency-safe, non-sequential 9-digit generator
--     Bijective affine permutation: gcd(289133647, 900000000) = 1.
--     Max intermediate value: 900000000 * 289133647 + 517492381 = 260,220,282,817,492,381
--     (well within signed 64-bit bigint max 9,223,372,036,854,775,807).
create or replace function public.generate_unique_public_user_id()
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_seq bigint;
  v_candidate text;
  v_attempt integer := 0;
begin
  loop
    v_attempt := v_attempt + 1;
    if v_attempt > 50 then
      raise exception 'PUBLIC_USER_ID_EXHAUSTED: Unable to allocate unique 9-digit public_user_id after 50 attempts.'
        using errcode = '23505';
    end if;

    v_seq := nextval('public.public_user_id_seq');
    v_candidate := (100000000::bigint + ((v_seq * 289133647::bigint + 517492381::bigint) % 900000000::bigint))::text;

    if v_candidate ~ '^[1-9][0-9]{8}$'
       and not exists (
         select 1
         from public.users u
         where u.public_user_id = v_candidate
       ) then
      return v_candidate;
    end if;
  end loop;
end;
$$;

revoke all on function public.generate_unique_public_user_id() from public, anon, authenticated;

-- 1.3 Add column additively (nullable initially for safe idempotent backfill)
alter table public.users
  add column if not exists public_user_id text;

-- 1.4 BEFORE INSERT trigger: assign permanent 9-digit ID automatically for ALL
--     inserts (compatible with existing handle_new_auth_user() without rewriting it).
--     Unconditionally overwrites any supplied value so client callers (via PostgREST,
--     legacy or current JWT claims, or SET LOCAL ROLE tests) can never spoof an ID.
--     Note: idempotent backfill in Section 1.6 uses UPDATE, not INSERT.
create or replace function public.assign_public_user_id_on_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.public_user_id := public.generate_unique_public_user_id();
  return new;
end;
$$;

revoke all on function public.assign_public_user_id_on_insert() from public, anon, authenticated;

drop trigger if exists trg_users_assign_public_user_id on public.users;
create trigger trg_users_assign_public_user_id
  before insert on public.users
  for each row execute function public.assign_public_user_id_on_insert();

-- 1.5 BEFORE UPDATE trigger: enforce strict immutability on public.users
--     - `id` is unconditionally immutable.
--     - `public_user_id`, once assigned, is unconditionally immutable (even via ordinary SQL UPDATE).
--     - Client callers (`authenticated` / `anon`) cannot set `public_user_id`, change `role`,
--       change `is_banned`, or spoof `email` to anything other than `old.email` or their own
--       authoritative `auth.users.email`.
--       Note: inside SECURITY DEFINER, current_user is the function owner (postgres),
--       so detect client callers via session_user + legacy/current JWT role claims.
create or replace function public.enforce_users_identity_guards()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_jwt_role text := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif((select auth.jwt() ->> 'role'), ''),
    ''
  );
  v_is_client boolean :=
    session_user in ('authenticated', 'anon')
    or v_jwt_role in ('authenticated', 'anon');
  v_auth_email text;
begin
  if new.id is distinct from old.id then
    raise exception 'USER_ID_IMMUTABLE: User ID cannot be changed.'
      using errcode = '42501';
  end if;

  if old.public_user_id is not null and new.public_user_id is distinct from old.public_user_id then
    raise exception 'PUBLIC_USER_ID_IMMUTABLE: Assigned public_user_id cannot be modified.'
      using errcode = '42501';
  end if;

  if v_is_client then
    if new.public_user_id is distinct from old.public_user_id then
      raise exception 'PUBLIC_USER_ID_PROTECTED: Clients cannot assign or change public_user_id.'
        using errcode = '42501';
    end if;

    if new.role is distinct from old.role then
      raise exception 'USER_ROLE_PROTECTED: Role cannot be changed by the user.'
        using errcode = '42501';
    end if;

    if new.is_banned is distinct from old.is_banned then
      raise exception 'USER_BAN_STATUS_PROTECTED: Ban status cannot be changed by the user.'
        using errcode = '42501';
    end if;

    if lower(coalesce(new.email, '')) is distinct from lower(coalesce(old.email, '')) then
      select au.email
      into v_auth_email
      from auth.users au
      where au.id = old.id;

      if v_auth_email is null or lower(coalesce(new.email, '')) is distinct from lower(v_auth_email) then
        raise exception 'USER_EMAIL_MISMATCH: Email must match authenticated account email.'
          using errcode = '42501';
      end if;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_users_identity_guards() from public, anon, authenticated;

drop trigger if exists trg_users_enforce_identity_guards on public.users;
create trigger trg_users_enforce_identity_guards
  before update on public.users
  for each row execute function public.enforce_users_identity_guards();

-- 1.6 Idempotent backfill for all existing registered users
--     Preserves any already-valid 9-digit public_user_id; never modifies UUIDs,
--     emails, profiles, attendance, overtime, leaves, or payslips.
do $$
declare
  v_row record;
  v_assigned text;
begin
  for v_row in
    select id
    from public.users
    where public_user_id is null
       or public_user_id !~ '^[0-9]{9}$'
    order by created_at asc, id asc
  loop
    v_assigned := public.generate_unique_public_user_id();
    update public.users
    set public_user_id = v_assigned
    where id = v_row.id
      and (public_user_id is null or public_user_id !~ '^[0-9]{9}$');
  end loop;
end $$;

-- 1.7 Enforce exact 9-digit format, uniqueness, and NOT NULL
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'users_public_user_id_format_check'
      and conrelid = 'public.users'::regclass
  ) then
    alter table public.users
      add constraint users_public_user_id_format_check
      check (public_user_id ~ '^[0-9]{9}$');
  end if;
end $$;

create unique index if not exists idx_users_public_user_id_unique
  on public.users (public_user_id);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'users_public_user_id_key'
      and conrelid = 'public.users'::regclass
  ) then
    alter table public.users
      add constraint users_public_user_id_key
      unique using index idx_users_public_user_id_unique;
  end if;
end $$;

alter table public.users
  alter column public_user_id set not null;

comment on column public.users.public_user_id is
  'Permanent, unique, immutable 9-digit BetonHisab public user ID. Distinct from Supabase Auth UUID, email, and factory worker_id.';

-- ============================================================================
-- SECTION 2: STRICT PER-USER RLS ON ALL 12 PERSONAL USER-OWNED TABLES
-- Removes ALL known live & historical permissive policies containing is_admin().
-- Preserves `public.is_admin()` function and unrelated catalog/reference policies.
-- ============================================================================

-- 2.1 public.users
alter table public.users enable row level security;

drop policy if exists "users_select_self_or_admin" on public.users;
drop policy if exists "users_update_self_or_admin" on public.users;
drop policy if exists "users_delete_admin" on public.users;
drop policy if exists "users_insert_self" on public.users;
drop policy if exists "Users view own record or admins view all" on public.users;
drop policy if exists "Users insert own record" on public.users;
drop policy if exists "Users update own language preference" on public.users;
drop policy if exists "Admins delete users" on public.users;
drop policy if exists "users_select_owner_strict" on public.users;
drop policy if exists "users_insert_owner_strict" on public.users;
drop policy if exists "users_update_owner_strict" on public.users;

create policy "users_select_owner_strict"
  on public.users for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "users_insert_owner_strict"
  on public.users for insert
  to authenticated
  with check (
    (select auth.uid()) = id
    and role = 'worker'
    and is_banned = false
    and lower(email) = lower(coalesce((select auth.jwt() ->> 'email'), ''))
    and btrim(email) <> ''
  );
-- Note: handle_new_auth_user() runs as SECURITY DEFINER (owner: postgres) and bypasses
-- RLS, while trg_users_assign_public_user_id still assigns a server-generated 9-digit ID.
-- Caveat: INSERT ... ON CONFLICT DO UPDATE checks the INSERT policy even on conflict;
-- after an email change before JWT refresh, client upsert may briefly fail (non-fatal warning).

create policy "users_update_owner_strict"
  on public.users for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id and role = 'worker' and is_banned = false);
-- Intentionally NO client DELETE policy on public.users.

-- 2.2 public.profiles
alter table public.profiles enable row level security;

drop policy if exists "profiles_select_self" on public.profiles;
drop policy if exists "profiles_insert_self" on public.profiles;
drop policy if exists "profiles_update_self" on public.profiles;
drop policy if exists "profiles_delete_self" on public.profiles;
drop policy if exists "Workers view own profile or admins view all" on public.profiles;
drop policy if exists "Workers insert own profile" on public.profiles;
drop policy if exists "Workers update own profile or admins update all" on public.profiles;
drop policy if exists "Workers delete own profile or admins delete all" on public.profiles;
drop policy if exists "profiles_select_owner_strict" on public.profiles;
drop policy if exists "profiles_insert_owner_strict" on public.profiles;
drop policy if exists "profiles_update_owner_strict" on public.profiles;
drop policy if exists "profiles_delete_owner_strict" on public.profiles;

create policy "profiles_select_owner_strict"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "profiles_insert_owner_strict"
  on public.profiles for insert
  to authenticated
  with check ((select auth.uid()) = id);

create policy "profiles_update_owner_strict"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create policy "profiles_delete_owner_strict"
  on public.profiles for delete
  to authenticated
  using ((select auth.uid()) = id);

-- 2.3 public.worker_preferences
alter table public.worker_preferences enable row level security;

drop policy if exists "worker_preferences_all_self" on public.worker_preferences;
drop policy if exists "Workers manage own preferences" on public.worker_preferences;
drop policy if exists "worker_preferences_select_owner_strict" on public.worker_preferences;
drop policy if exists "worker_preferences_insert_owner_strict" on public.worker_preferences;
drop policy if exists "worker_preferences_update_owner_strict" on public.worker_preferences;
drop policy if exists "worker_preferences_delete_owner_strict" on public.worker_preferences;

create policy "worker_preferences_select_owner_strict"
  on public.worker_preferences for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "worker_preferences_insert_owner_strict"
  on public.worker_preferences for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "worker_preferences_update_owner_strict"
  on public.worker_preferences for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "worker_preferences_delete_owner_strict"
  on public.worker_preferences for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 2.4 public.attendance
alter table public.attendance enable row level security;

drop policy if exists "attendance_owner_all" on public.attendance;
drop policy if exists "Workers read own attendance" on public.attendance;
drop policy if exists "Workers insert own attendance" on public.attendance;
drop policy if exists "Workers update own attendance" on public.attendance;
drop policy if exists "Workers delete own attendance" on public.attendance;
drop policy if exists "attendance_select_owner_strict" on public.attendance;
drop policy if exists "attendance_insert_owner_strict" on public.attendance;
drop policy if exists "attendance_update_owner_strict" on public.attendance;
drop policy if exists "attendance_delete_owner_strict" on public.attendance;

create policy "attendance_select_owner_strict"
  on public.attendance for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "attendance_insert_owner_strict"
  on public.attendance for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "attendance_update_owner_strict"
  on public.attendance for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "attendance_delete_owner_strict"
  on public.attendance for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 2.5 public.overtime
alter table public.overtime enable row level security;

drop policy if exists "overtime_owner_all" on public.overtime;
drop policy if exists "Workers read own overtime" on public.overtime;
drop policy if exists "Workers insert own overtime" on public.overtime;
drop policy if exists "Workers update own overtime" on public.overtime;
drop policy if exists "Workers delete own overtime" on public.overtime;
drop policy if exists "overtime_select_owner_strict" on public.overtime;
drop policy if exists "overtime_insert_owner_strict" on public.overtime;
drop policy if exists "overtime_update_owner_strict" on public.overtime;
drop policy if exists "overtime_delete_owner_strict" on public.overtime;

create policy "overtime_select_owner_strict"
  on public.overtime for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "overtime_insert_owner_strict"
  on public.overtime for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "overtime_update_owner_strict"
  on public.overtime for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "overtime_delete_owner_strict"
  on public.overtime for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 2.6 public.pay_slips (strict ownership + unlocked-only UPDATE/DELETE defense-in-depth)
--     Trigger `trg_pay_slips_immutable_when_locked` (migration 010/011) remains intact.
alter table public.pay_slips enable row level security;

drop policy if exists "payslips_select_owner" on public.pay_slips;
drop policy if exists "payslips_insert_owner" on public.pay_slips;
drop policy if exists "payslips_update_unlocked_owner" on public.pay_slips;
drop policy if exists "payslips_delete_unlocked_owner" on public.pay_slips;
drop policy if exists "Workers view own pay slips or admins view all" on public.pay_slips;
drop policy if exists "Workers insert own pay slips" on public.pay_slips;
drop policy if exists "Workers update own pay slips or admins update" on public.pay_slips;
drop policy if exists "Workers delete own pay slips or admins delete" on public.pay_slips;
drop policy if exists "payslips_select_owner_strict" on public.pay_slips;
drop policy if exists "payslips_insert_owner_strict" on public.pay_slips;
drop policy if exists "payslips_update_unlocked_owner_strict" on public.pay_slips;
drop policy if exists "payslips_delete_unlocked_owner_strict" on public.pay_slips;

create policy "payslips_select_owner_strict"
  on public.pay_slips for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "payslips_insert_owner_strict"
  on public.pay_slips for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "payslips_update_unlocked_owner_strict"
  on public.pay_slips for update
  to authenticated
  using ((select auth.uid()) = user_id and locked = false)
  with check ((select auth.uid()) = user_id);

create policy "payslips_delete_unlocked_owner_strict"
  on public.pay_slips for delete
  to authenticated
  using ((select auth.uid()) = user_id and locked = false);

-- 2.7 public.leaves (all 7 self-tracked statuses preserved; strict owner-only)
alter table public.leaves enable row level security;

drop policy if exists "leaves_owner_all" on public.leaves;
drop policy if exists "Workers read own leaves or admins read all" on public.leaves;
drop policy if exists "Workers submit own leave requests" on public.leaves;
drop policy if exists "Workers update own pending leaves or admins review" on public.leaves;
drop policy if exists "Workers update own leaves or admins review" on public.leaves;
drop policy if exists "Workers delete own leaves or admins delete" on public.leaves;
drop policy if exists "leaves_select_owner_strict" on public.leaves;
drop policy if exists "leaves_insert_owner_strict" on public.leaves;
drop policy if exists "leaves_update_owner_strict" on public.leaves;
drop policy if exists "leaves_delete_owner_strict" on public.leaves;

create policy "leaves_select_owner_strict"
  on public.leaves for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "leaves_insert_owner_strict"
  on public.leaves for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "leaves_update_owner_strict"
  on public.leaves for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "leaves_delete_owner_strict"
  on public.leaves for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 2.8 public.notifications (private owner CRUD + read-only global broadcasts)
alter table public.notifications enable row level security;

drop policy if exists "notifications_select_owner_or_global" on public.notifications;
drop policy if exists "notifications_insert_owner_or_admin" on public.notifications;
drop policy if exists "notifications_update_owner_or_admin" on public.notifications;
drop policy if exists "notifications_delete_owner_or_admin" on public.notifications;
drop policy if exists "Workers read own and global notifications" on public.notifications;
drop policy if exists "Workers insert own or admins broadcast global" on public.notifications;
drop policy if exists "Workers update own or admins update all notifications" on public.notifications;
drop policy if exists "Workers delete own or admins delete notifications" on public.notifications;
drop policy if exists "notifications_select_owner_or_global_strict" on public.notifications;
drop policy if exists "notifications_insert_private_owner_strict" on public.notifications;
drop policy if exists "notifications_update_private_owner_strict" on public.notifications;
drop policy if exists "notifications_delete_private_owner_strict" on public.notifications;

create policy "notifications_select_owner_or_global_strict"
  on public.notifications for select
  to authenticated
  using ((select auth.uid()) = user_id or is_global = true);

create policy "notifications_insert_private_owner_strict"
  on public.notifications for insert
  to authenticated
  with check ((select auth.uid()) = user_id and is_global = false);

create policy "notifications_update_private_owner_strict"
  on public.notifications for update
  to authenticated
  using ((select auth.uid()) = user_id and is_global = false)
  with check ((select auth.uid()) = user_id and is_global = false);

create policy "notifications_delete_private_owner_strict"
  on public.notifications for delete
  to authenticated
  using ((select auth.uid()) = user_id and is_global = false);

-- 2.9 public.leave_category_rules (strict owner-only CRUD; user_id is NOT NULL in live & repo schema)
alter table public.leave_category_rules enable row level security;

drop policy if exists "leave_rules_owner_all" on public.leave_category_rules;
drop policy if exists "Users read own leave rules" on public.leave_category_rules;
drop policy if exists "Users insert own leave rules" on public.leave_category_rules;
drop policy if exists "Users update own leave rules" on public.leave_category_rules;
drop policy if exists "Users delete own leave rules" on public.leave_category_rules;
drop policy if exists "leave_rules_select_owner_or_shared_strict" on public.leave_category_rules;
drop policy if exists "leave_rules_select_owner_strict" on public.leave_category_rules;
drop policy if exists "leave_rules_insert_owner_strict" on public.leave_category_rules;
drop policy if exists "leave_rules_update_owner_strict" on public.leave_category_rules;
drop policy if exists "leave_rules_delete_owner_strict" on public.leave_category_rules;

create policy "leave_rules_select_owner_strict"
  on public.leave_category_rules for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "leave_rules_insert_owner_strict"
  on public.leave_category_rules for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "leave_rules_update_owner_strict"
  on public.leave_category_rules for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "leave_rules_delete_owner_strict"
  on public.leave_category_rules for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 2.10 public.leave_balance_adjustments
alter table public.leave_balance_adjustments enable row level security;

drop policy if exists "leave_adjustments_owner_all" on public.leave_balance_adjustments;
drop policy if exists "Users read own leave adjustments" on public.leave_balance_adjustments;
drop policy if exists "Users insert own leave adjustments" on public.leave_balance_adjustments;
drop policy if exists "Users update own leave adjustments" on public.leave_balance_adjustments;
drop policy if exists "Users delete own leave adjustments" on public.leave_balance_adjustments;
drop policy if exists "leave_adjustments_select_owner_strict" on public.leave_balance_adjustments;
drop policy if exists "leave_adjustments_insert_owner_strict" on public.leave_balance_adjustments;
drop policy if exists "leave_adjustments_update_owner_strict" on public.leave_balance_adjustments;
drop policy if exists "leave_adjustments_delete_owner_strict" on public.leave_balance_adjustments;

create policy "leave_adjustments_select_owner_strict"
  on public.leave_balance_adjustments for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "leave_adjustments_insert_owner_strict"
  on public.leave_balance_adjustments for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "leave_adjustments_update_owner_strict"
  on public.leave_balance_adjustments for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "leave_adjustments_delete_owner_strict"
  on public.leave_balance_adjustments for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 2.11 public.holiday_events
alter table public.holiday_events enable row level security;

drop policy if exists "holiday_events_owner_all" on public.holiday_events;
drop policy if exists "Users read own holiday events" on public.holiday_events;
drop policy if exists "Users insert own holiday events" on public.holiday_events;
drop policy if exists "Users update own holiday events" on public.holiday_events;
drop policy if exists "Users delete own holiday events" on public.holiday_events;
drop policy if exists "holiday_events_select_owner_strict" on public.holiday_events;
drop policy if exists "holiday_events_insert_owner_strict" on public.holiday_events;
drop policy if exists "holiday_events_update_owner_strict" on public.holiday_events;
drop policy if exists "holiday_events_delete_owner_strict" on public.holiday_events;

create policy "holiday_events_select_owner_strict"
  on public.holiday_events for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "holiday_events_insert_owner_strict"
  on public.holiday_events for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "holiday_events_update_owner_strict"
  on public.holiday_events for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "holiday_events_delete_owner_strict"
  on public.holiday_events for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 2.12 public.leave_policy_settings
alter table public.leave_policy_settings enable row level security;

drop policy if exists "leave_policy_owner_all" on public.leave_policy_settings;
drop policy if exists "Users read own leave policy settings" on public.leave_policy_settings;
drop policy if exists "Users insert own leave policy settings" on public.leave_policy_settings;
drop policy if exists "Users update own leave policy settings" on public.leave_policy_settings;
drop policy if exists "Users delete own leave policy settings" on public.leave_policy_settings;
drop policy if exists "leave_policy_select_owner_strict" on public.leave_policy_settings;
drop policy if exists "leave_policy_insert_owner_strict" on public.leave_policy_settings;
drop policy if exists "leave_policy_update_owner_strict" on public.leave_policy_settings;
drop policy if exists "leave_policy_delete_owner_strict" on public.leave_policy_settings;

create policy "leave_policy_select_owner_strict"
  on public.leave_policy_settings for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "leave_policy_insert_owner_strict"
  on public.leave_policy_settings for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "leave_policy_update_owner_strict"
  on public.leave_policy_settings for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "leave_policy_delete_owner_strict"
  on public.leave_policy_settings for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- End of Phase 2 migration (DO NOT EXECUTE AUTOMATICALLY)
