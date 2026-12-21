-- ============================================================================
-- Query Name in Supabase SQL Editor: 04_attendance_overtime_and_payslips
-- Migration: Daily attendance, overtime logs, and monthly locked pay slips
-- ============================================================================

-- 1. Daily attendance log
create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  date date not null,
  status public.attendance_status not null default 'present',
  note text not null default '',
  is_holiday_adjustment boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, date)
);

-- 2. Daily overtime & snack/night bill log
create table if not exists public.overtime (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  date date not null,
  hours numeric(5, 2) not null default 0 check (hours >= 0 and hours <= 16),
  snack_bill boolean not null default false,
  night_bill boolean not null default false,
  calculated_amount numeric(10, 2) not null default 0 check (calculated_amount >= 0),
  created_at timestamptz not null default now(),
  unique (user_id, date)
);

-- 3. Monthly itemized pay slips (locked monthly snapshots)
create table if not exists public.pay_slips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  month_year text not null, -- Format: YYYY-MM
  basic_salary numeric(10, 2) not null check (basic_salary >= 0),
  ot_amount numeric(10, 2) not null default 0 check (ot_amount >= 0),
  allowances numeric(10, 2) not null default 0 check (allowances >= 0),
  festival_bonus numeric(10, 2) not null default 0 check (festival_bonus >= 0),
  attendance_bonus numeric(10, 2) not null default 0 check (attendance_bonus >= 0),
  target_bonus numeric(10, 2) not null default 0 check (target_bonus >= 0),
  advance_deduction numeric(10, 2) not null default 0 check (advance_deduction >= 0),
  other_deduction numeric(10, 2) not null default 0 check (other_deduction >= 0),
  deductions numeric(10, 2) not null default 0 check (deductions >= 0),
  net_salary numeric(10, 2) not null check (net_salary >= 0),
  ot_hours numeric(6, 2) not null default 0 check (ot_hours >= 0),
  present_days integer not null default 26 check (present_days >= 0),
  absent_days integer not null default 0 check (absent_days >= 0),
  company_name text not null default '',
  worker_name text not null default '',
  worker_id text not null default '',
  grade_name text not null default '',
  designation text not null default '',
  join_date text not null default '',
  locked boolean not null default true,
  generated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, month_year)
);

-- 4. Indexes
create index if not exists idx_attendance_user_date on public.attendance(user_id, date desc);
create index if not exists idx_overtime_user_date on public.overtime(user_id, date desc);
create index if not exists idx_payslips_user_month on public.pay_slips(user_id, month_year desc);

-- 5. RLS Policies
alter table public.attendance enable row level security;
alter table public.overtime enable row level security;
alter table public.pay_slips enable row level security;

drop policy if exists "Workers read own attendance" on public.attendance;
create policy "Workers read own attendance"
  on public.attendance for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Workers insert own attendance" on public.attendance;
create policy "Workers insert own attendance"
  on public.attendance for insert
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Workers update own attendance" on public.attendance;
create policy "Workers update own attendance"
  on public.attendance for update
  using (auth.uid() = user_id or public.is_admin())
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Workers delete own attendance" on public.attendance;
create policy "Workers delete own attendance"
  on public.attendance for delete
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Workers read own overtime" on public.overtime;
create policy "Workers read own overtime"
  on public.overtime for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Workers insert own overtime" on public.overtime;
create policy "Workers insert own overtime"
  on public.overtime for insert
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Workers update own overtime" on public.overtime;
create policy "Workers update own overtime"
  on public.overtime for update
  using (auth.uid() = user_id or public.is_admin())
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Workers delete own overtime" on public.overtime;
create policy "Workers delete own overtime"
  on public.overtime for delete
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Workers view own pay slips or admins view all" on public.pay_slips;
create policy "Workers view own pay slips or admins view all"
  on public.pay_slips for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Workers insert own pay slips" on public.pay_slips;
create policy "Workers insert own pay slips"
  on public.pay_slips for insert
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Workers update own pay slips or admins update" on public.pay_slips;
create policy "Workers update own pay slips or admins update"
  on public.pay_slips for update
  using (auth.uid() = user_id or public.is_admin())
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Workers delete own pay slips or admins delete" on public.pay_slips;
create policy "Workers delete own pay slips or admins delete"
  on public.pay_slips for delete
  using (auth.uid() = user_id or public.is_admin());
