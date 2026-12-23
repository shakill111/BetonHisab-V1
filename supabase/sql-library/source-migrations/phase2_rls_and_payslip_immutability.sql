-- ============================================================================
-- Query Name in Supabase SQL Editor: 10_phase2_rls_and_payslip_immutability
-- Migration: Phase 2 database integrity & locked payslip immutability guards
--
-- Scope (minimal, additive, idempotent, zero destructive operations):
--   1. Enforce database-level immutability on locked rows in public.pay_slips
--      via a BEFORE UPDATE OR DELETE trigger so direct client requests,
--      upserts, or attempts to flip `locked` from true -> false are rejected.
--   2. Prevent changing `user_id` ownership on any existing public.pay_slips row.
--   3. Align public.pay_slips UPDATE & DELETE RLS policies with `locked = false`
--      as defense-in-depth while preserving legitimate unlocked writes, locked
--      inserts (first-time snapshot), and viewing.
--
-- Note on existing RLS policies intentionally preserved:
--   - public.leaves INSERT policy (`auth.uid() = user_id or public.is_admin()`)
--     from 20261218_009_leave_and_holiday_management.sql is intentionally kept
--     because individual workers self-record leaves across statuses ('draft',
--     'pending', 'approved', 'taken', 'partially_taken', 'cancelled'). Enforcing
--     `status = 'pending'` would break legitimate self-service workflows.
--   - All user-owned tables already enforce `auth.uid() = user_id` (or `id` on
--     users/profiles). Anonymous requests (auth.uid() IS NULL) are denied.
--   - This migration does NOT drop, recreate, or reset any existing table data.
-- ============================================================================

-- 1. Trigger function enforcing immutability for locked payslips and owner ID
create or replace function public.enforce_locked_payslip_immutability()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    if old.locked = true then
      raise exception 'LOCKED_PAYSLIP_IMMUTABLE: Locked payslips cannot be deleted.'
        using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if old.locked = true then
      raise exception 'LOCKED_PAYSLIP_IMMUTABLE: Locked payslips cannot be modified or unlocked.'
        using errcode = '42501';
    end if;
    if new.user_id is distinct from old.user_id then
      raise exception 'PAYSLIP_OWNER_IMMUTABLE: Payslip ownership cannot be changed.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_pay_slips_immutable_when_locked on public.pay_slips;
create trigger trg_pay_slips_immutable_when_locked
  before update or delete on public.pay_slips
  for each row execute function public.enforce_locked_payslip_immutability();

-- 2. Defense-in-depth RLS alignment for public.pay_slips
--    (Preserves SELECT and INSERT ownership rules; restricts UPDATE/DELETE to unlocked rows)
alter table public.pay_slips enable row level security;

drop policy if exists "Workers update own pay slips or admins update" on public.pay_slips;
create policy "Workers update own pay slips or admins update"
  on public.pay_slips for update
  using ((auth.uid() = user_id or public.is_admin()) and locked = false)
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Workers delete own pay slips or admins delete" on public.pay_slips;
create policy "Workers delete own pay slips or admins delete"
  on public.pay_slips for delete
  using ((auth.uid() = user_id or public.is_admin()) and locked = false);
