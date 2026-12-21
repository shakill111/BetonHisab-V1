-- ============================================================================
-- Query Name in Supabase SQL Editor: 03_worker_profiles_and_preferences
-- Migration: Worker employment profiles (all fields) & notification/goal prefs
-- ============================================================================

-- 1. Worker employment, personal, and salary profile
create table if not exists public.profiles (
  id uuid primary key references public.users(id) on delete cascade,
  full_name text not null,
  company_id uuid references public.companies(id) on delete set null,
  company_code text not null default '',
  branch text not null default '',
  worker_id text not null default '',
  join_date date not null default current_date,
  wage_schedule_id text not null default 'rmg-2026',
  grade_id uuid references public.grades(id) on delete set null,
  grade_code text not null default 'grade-4',
  designation text not null default 'general-helper',
  gender text not null default '' check (gender in ('', 'male', 'female')),
  blood_group text not null default '',
  height text not null default '',
  weight numeric(5, 1) check (weight is null or weight > 0),
  address text not null default '',
  base_salary numeric(10, 2) not null default 17000 check (base_salary >= 0),
  custom_ot_rate numeric(10, 2) check (custom_ot_rate is null or custom_ot_rate >= 0),
  dearness_allowance numeric(10, 2) not null default 0 check (dearness_allowance >= 0),
  snack_bill_rate numeric(10, 2) not null default 40 check (snack_bill_rate >= 0),
  night_bill_rate numeric(10, 2) not null default 100 check (night_bill_rate >= 0),
  attendance_bonus numeric(10, 2) not null default 300 check (attendance_bonus >= 0),
  target_bonus numeric(10, 2) not null default 0 check (target_bonus >= 0),
  festival_bonus numeric(10, 2) not null default 0 check (festival_bonus >= 0),
  emergency_contact_name text not null default '',
  emergency_contact_phone text not null default '',
  photo_url text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists photo_url text not null default '';

alter table public.profiles
  add column if not exists gender text not null default '';

drop trigger if exists set_profiles_updated_at on public.profiles;
create trigger set_profiles_updated_at
  before update on public.profiles
  for each row execute function public.handle_updated_at();

-- 2. Worker reminder preferences & holiday compensation target
create table if not exists public.worker_preferences (
  user_id uuid primary key references public.users(id) on delete cascade,
  push_enabled boolean not null default false,
  daily_log_reminder boolean not null default true,
  payday_alert boolean not null default true,
  holiday_comp_alert boolean not null default true,
  holiday_compensation_target integer not null default 2 check (holiday_compensation_target >= 0 and holiday_compensation_target <= 30),
  dismissed_notification_ids text[] not null default '{}',
  read_global_notification_ids text[] not null default '{}',
  updated_at timestamptz not null default now()
);

drop trigger if exists set_worker_preferences_updated_at on public.worker_preferences;
create trigger set_worker_preferences_updated_at
  before update on public.worker_preferences
  for each row execute function public.handle_updated_at();

-- 3. RLS Policies
alter table public.profiles enable row level security;
alter table public.worker_preferences enable row level security;

drop policy if exists "Workers view own profile or admins view all" on public.profiles;
create policy "Workers view own profile or admins view all"
  on public.profiles for select
  using (auth.uid() = id or public.is_admin());

drop policy if exists "Workers insert own profile" on public.profiles;
create policy "Workers insert own profile"
  on public.profiles for insert
  with check (auth.uid() = id or public.is_admin());

drop policy if exists "Workers update own profile or admins update all" on public.profiles;
create policy "Workers update own profile or admins update all"
  on public.profiles for update
  using (auth.uid() = id or public.is_admin())
  with check (auth.uid() = id or public.is_admin());

drop policy if exists "Workers delete own profile or admins delete all" on public.profiles;
create policy "Workers delete own profile or admins delete all"
  on public.profiles for delete
  using (auth.uid() = id or public.is_admin());

drop policy if exists "Workers manage own preferences" on public.worker_preferences;
create policy "Workers manage own preferences"
  on public.worker_preferences for all
  using (auth.uid() = user_id or public.is_admin())
  with check (auth.uid() = user_id or public.is_admin());
