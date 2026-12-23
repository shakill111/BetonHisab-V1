-- ============================================================================
-- Query Name in Supabase SQL Editor: 09_leave_and_holiday_management
-- Migration: Configurable Leave & Holiday Management System
-- Backward-compatible additive migration preserving all existing leave,
-- attendance, overtime, Friday duty, payslip, and historical records.
--
-- IMPORTANT POSTGRES / SUPABASE SQL EDITOR NOTE:
-- If your SQL runner wraps the entire script in a single transaction, run
-- Section 1 (ALTER TYPE ... ADD VALUE) first, then run Sections 2–7.
-- ============================================================================

-- 1. Extend existing enums idempotently (no existing values removed)
do $$
begin
  if exists (select 1 from pg_type where typname = 'leave_category' and typnamespace = 'public'::regnamespace) then
    alter type public.leave_category add value if not exists 'unpaid';
    alter type public.leave_category add value if not exists 'festival_holiday';
    alter type public.leave_category add value if not exists 'compensatory_weekly_holiday';
    alter type public.leave_category add value if not exists 'custom';
  end if;

  if exists (select 1 from pg_type where typname = 'leave_approval_status' and typnamespace = 'public'::regnamespace) then
    alter type public.leave_approval_status add value if not exists 'draft';
    alter type public.leave_approval_status add value if not exists 'cancelled';
    alter type public.leave_approval_status add value if not exists 'taken';
    alter type public.leave_approval_status add value if not exists 'partially_taken';
  end if;
end $$;

-- Shared updated_at trigger helper (idempotent)
create or replace function public.set_leave_holiday_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 2. Additively extend public.leaves (all new columns nullable or defaulted)
alter table public.leaves
  add column if not exists leave_year integer null,
  add column if not exists day_portion text not null default 'full_day',
  add column if not exists total_days numeric(6,2) null,
  add column if not exists custom_category_id text null,
  add column if not exists supporting_doc_ref text not null default '',
  add column if not exists status_history jsonb not null default '[]'::jsonb,
  add column if not exists cancelled_at timestamptz null,
  add column if not exists cancelled_reason text not null default '',
  add column if not exists updated_at timestamptz not null default now();

-- Backfill leave_year safely for existing historical records without overwriting
update public.leaves
set leave_year = extract(year from start_date)::integer
where leave_year is null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'leaves_day_portion_check') then
    alter table public.leaves
      add constraint leaves_day_portion_check
      check (day_portion in ('full_day', 'first_half', 'second_half'));
  end if;

  if not exists (select 1 from pg_constraint where conname = 'leaves_total_days_positive_check') then
    alter table public.leaves
      add constraint leaves_total_days_positive_check
      check (total_days is null or (total_days > 0 and total_days <= 366));
  end if;

  if not exists (select 1 from pg_constraint where conname = 'leaves_year_valid_check') then
    alter table public.leaves
      add constraint leaves_year_valid_check
      check (leave_year is null or (leave_year >= 2000 and leave_year <= 2100));
  end if;
end $$;

drop trigger if exists trg_leaves_updated_at on public.leaves;
create trigger trg_leaves_updated_at
  before update on public.leaves
  for each row execute function public.set_leave_holiday_updated_at();

create index if not exists idx_leaves_user_year_dates
  on public.leaves (user_id, leave_year, start_date desc);

-- 3. Strengthen/fix RLS on public.leaves so workers can self-record their own leave statuses
-- (Strict user isolation: auth.uid() = user_id)
alter table public.leaves enable row level security;

drop policy if exists "Workers read own leaves or admins read all" on public.leaves;
create policy "Workers read own leaves or admins read all"
  on public.leaves for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Workers submit own leave requests" on public.leaves;
create policy "Workers submit own leave requests"
  on public.leaves for insert
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Workers update own leaves or admins review" on public.leaves;
create policy "Workers update own leaves or admins review"
  on public.leaves for update
  using (auth.uid() = user_id or public.is_admin())
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Workers delete own leaves or admins delete" on public.leaves;
create policy "Workers delete own leaves or admins delete"
  on public.leaves for delete
  using (auth.uid() = user_id or public.is_admin());

-- 4. Configurable Leave Category Rules (statutory overrides & company-specific categories)
create table if not exists public.leave_category_rules (
  id text not null,
  user_id uuid not null references public.users(id) on delete cascade,
  leave_type text not null check (leave_type in (
    'casual', 'sick', 'annual', 'maternity', 'unpaid',
    'festival_holiday', 'compensatory_weekly_holiday', 'custom'
  )),
  label_en text not null,
  label_bn text not null,
  source_type text not null default 'company_policy' check (source_type in ('statutory', 'company_policy')),
  is_paid boolean not null default true,
  annual_entitlement numeric(6,2) not null default 0 check (annual_entitlement >= 0 and annual_entitlement <= 366),
  accrual_method text not null default 'fixed_annual' check (accrual_method in (
    'fixed_annual', 'per_workday', 'per_service_period', 'manual', 'company_defined'
  )),
  accrual_rate numeric(8,3) not null default 0 check (accrual_rate >= 0),
  min_service_months integer not null default 0 check (min_service_months >= 0 and min_service_months <= 240),
  carry_forward_allowed boolean not null default false,
  max_accumulation numeric(6,2) not null default 0 check (max_accumulation >= 0 and max_accumulation <= 366),
  encashment_eligible boolean not null default false,
  requires_medical_doc boolean not null default false,
  partial_day_allowed boolean not null default true,
  effective_from date not null default '2026-01-01',
  effective_to date null,
  is_active boolean not null default true,
  establishment_types text[] not null default array['factory']::text[],
  legal_source text not null default 'Company Policy',
  legal_section text not null default 'N/A',
  verification_status text not null default 'company_policy' check (verification_status in (
    'verified_gazetted', 'secondary_verified_pending_gazette', 'unverified', 'company_policy'
  )),
  verification_note_en text not null default '',
  verification_note_bn text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  check (effective_to is null or effective_to >= effective_from)
);

drop trigger if exists trg_leave_category_rules_updated_at on public.leave_category_rules;
create trigger trg_leave_category_rules_updated_at
  before update on public.leave_category_rules
  for each row execute function public.set_leave_holiday_updated_at();

create index if not exists idx_leave_rules_user_active
  on public.leave_category_rules (user_id, is_active, leave_type);

alter table public.leave_category_rules enable row level security;

drop policy if exists "Users read own leave rules" on public.leave_category_rules;
create policy "Users read own leave rules"
  on public.leave_category_rules for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Users insert own leave rules" on public.leave_category_rules;
create policy "Users insert own leave rules"
  on public.leave_category_rules for insert
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Users update own leave rules" on public.leave_category_rules;
create policy "Users update own leave rules"
  on public.leave_category_rules for update
  using (auth.uid() = user_id or public.is_admin())
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Users delete own leave rules" on public.leave_category_rules;
create policy "Users delete own leave rules"
  on public.leave_category_rules for delete
  using (auth.uid() = user_id or public.is_admin());

-- 5. Leave Balance Ledger Adjustments (opening, carry-forward, manual, refused, encashment)
create table if not exists public.leave_balance_adjustments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  leave_type text not null check (leave_type in (
    'casual', 'sick', 'annual', 'maternity', 'unpaid',
    'festival_holiday', 'compensatory_weekly_holiday', 'custom'
  )),
  custom_category_id text null,
  leave_year integer not null check (leave_year >= 2000 and leave_year <= 2100),
  adjustment_type text not null check (adjustment_type in (
    'opening_balance', 'carry_forward', 'manual_adjustment',
    'refused_leave_adjustment', 'encashment'
  )),
  days numeric(6,2) not null check (days >= -366 and days <= 366),
  reason text not null default '',
  effective_date date not null default current_date,
  created_at timestamptz not null default now()
);

create index if not exists idx_leave_adjustments_user_year
  on public.leave_balance_adjustments (user_id, leave_year, leave_type);

alter table public.leave_balance_adjustments enable row level security;

drop policy if exists "Users read own leave adjustments" on public.leave_balance_adjustments;
create policy "Users read own leave adjustments"
  on public.leave_balance_adjustments for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Users insert own leave adjustments" on public.leave_balance_adjustments;
create policy "Users insert own leave adjustments"
  on public.leave_balance_adjustments for insert
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Users update own leave adjustments" on public.leave_balance_adjustments;
create policy "Users update own leave adjustments"
  on public.leave_balance_adjustments for update
  using (auth.uid() = user_id or public.is_admin())
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Users delete own leave adjustments" on public.leave_balance_adjustments;
create policy "Users delete own leave adjustments"
  on public.leave_balance_adjustments for delete
  using (auth.uid() = user_id or public.is_admin());

-- 6. Independent Holiday Events (Govt, Festival, Factory, Weekly Off Override, Compensatory Weekly Holiday)
create table if not exists public.holiday_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  date date not null,
  name_en text not null default '',
  name_bn text not null default '',
  event_type text not null check (event_type in (
    'government_holiday', 'festival_holiday', 'factory_declared_holiday',
    'weekly_off_override', 'compensatory_weekly_holiday', 'alternative_holiday'
  )),
  is_paid boolean not null default true,
  source_ref text not null default '',
  effective_year integer not null check (effective_year >= 2000 and effective_year <= 2100),
  note text not null default '',
  linked_duty_date date null,
  status text not null default 'active' check (status in ('scheduled', 'active', 'taken', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (linked_duty_date is null or linked_duty_date <> date)
);

drop trigger if exists trg_holiday_events_updated_at on public.holiday_events;
create trigger trg_holiday_events_updated_at
  before update on public.holiday_events
  for each row execute function public.set_leave_holiday_updated_at();

create index if not exists idx_holiday_events_user_date
  on public.holiday_events (user_id, effective_year, date);

-- Prevent duplicate active compensatory weekly holiday links for the same missed weekly-off date
create unique index if not exists idx_holiday_events_unique_cwh_link
  on public.holiday_events (user_id, linked_duty_date)
  where event_type = 'compensatory_weekly_holiday'
    and status <> 'cancelled'
    and linked_duty_date is not null;

alter table public.holiday_events enable row level security;

drop policy if exists "Users read own holiday events" on public.holiday_events;
create policy "Users read own holiday events"
  on public.holiday_events for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Users insert own holiday events" on public.holiday_events;
create policy "Users insert own holiday events"
  on public.holiday_events for insert
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Users update own holiday events" on public.holiday_events;
create policy "Users update own holiday events"
  on public.holiday_events for update
  using (auth.uid() = user_id or public.is_admin())
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Users delete own holiday events" on public.holiday_events;
create policy "Users delete own holiday events"
  on public.holiday_events for delete
  using (auth.uid() = user_id or public.is_admin());

-- 7. Per-User Leave & Holiday Policy Settings
create table if not exists public.leave_policy_settings (
  user_id uuid primary key references public.users(id) on delete cascade,
  establishment_type text not null default 'factory' check (establishment_type in (
    'factory', 'commercial_industrial', 'shop', 'road_transport',
    'tea_plantation', 'newspaper', 'custom'
  )),
  weekly_off_day integer not null default 5 check (weekly_off_day >= 0 and weekly_off_day <= 6),
  earned_leave_divisor integer not null default 18 check (earned_leave_divisor >= 1 and earned_leave_divisor <= 60),
  earned_leave_max_cap integer not null default 40 check (earned_leave_max_cap >= 1 and earned_leave_max_cap <= 366),
  maternity_entitlement_days integer not null default 120 check (maternity_entitlement_days >= 1 and maternity_entitlement_days <= 366),
  festival_holiday_entitlement_days integer not null default 13 check (festival_holiday_entitlement_days >= 0 and festival_holiday_entitlement_days <= 60),
  reserve_pending_balance boolean not null default false,
  allow_intentional_overlap boolean not null default false,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_leave_policy_settings_updated_at on public.leave_policy_settings;
create trigger trg_leave_policy_settings_updated_at
  before update on public.leave_policy_settings
  for each row execute function public.set_leave_holiday_updated_at();

alter table public.leave_policy_settings enable row level security;

drop policy if exists "Users read own leave policy settings" on public.leave_policy_settings;
create policy "Users read own leave policy settings"
  on public.leave_policy_settings for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Users insert own leave policy settings" on public.leave_policy_settings;
create policy "Users insert own leave policy settings"
  on public.leave_policy_settings for insert
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Users update own leave policy settings" on public.leave_policy_settings;
create policy "Users update own leave policy settings"
  on public.leave_policy_settings for update
  using (auth.uid() = user_id or public.is_admin())
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Users delete own leave policy settings" on public.leave_policy_settings;
create policy "Users delete own leave policy settings"
  on public.leave_policy_settings for delete
  using (auth.uid() = user_id or public.is_admin());
