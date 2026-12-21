-- ============================================================================
-- Query Name in Supabase SQL Editor: 08_friday_duty_classification
-- Migration: Smart Friday Duty Classification (General Duty vs Overtime Duty)
-- Backward-compatible additive migration preserving all legacy attendance/OT rows
-- ============================================================================

-- 1. Extend public.attendance for General Duty & Bidirectional Alternative Holiday links
alter table public.attendance
  add column if not exists duty_type text not null default 'normal',
  add column if not exists alternative_holiday_date date null,
  add column if not exists holiday_reason text not null default '';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'attendance_duty_type_check'
  ) then
    alter table public.attendance
      add constraint attendance_duty_type_check
      check (duty_type in ('normal', 'general_duty', 'holiday_duty'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'attendance_alt_holiday_not_same_date_check'
  ) then
    alter table public.attendance
      add constraint attendance_alt_holiday_not_same_date_check
      check (alternative_holiday_date is null or alternative_holiday_date <> date);
  end if;
end $$;

-- Ensure a worker's alternative holiday date maps uniquely when linked
create unique index if not exists idx_attendance_user_alt_holiday_unique
  on public.attendance (user_id, alternative_holiday_date)
  where alternative_holiday_date is not null;

-- 2. Extend public.overtime for Overtime-Only Duty & Time-Range entry metadata
alter table public.overtime
  add column if not exists duty_type text not null default 'regular_ot',
  add column if not exists overtime_entry_method text not null default 'hours',
  add column if not exists overtime_start_time text null,
  add column if not exists overtime_end_time text null,
  add column if not exists overtime_break_duration integer not null default 0;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'overtime_duty_type_check'
  ) then
    alter table public.overtime
      add constraint overtime_duty_type_check
      check (duty_type in ('regular_ot', 'general_duty_ot', 'overtime_duty'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'overtime_entry_method_check'
  ) then
    alter table public.overtime
      add constraint overtime_entry_method_check
      check (overtime_entry_method in ('hours', 'time_range', 'end_time'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'overtime_break_duration_check'
  ) then
    alter table public.overtime
      add constraint overtime_break_duration_check
      check (overtime_break_duration >= 0 and overtime_break_duration <= 360);
  end if;
end $$;

-- 3. Helpful index for fast calendar holiday lookups
create index if not exists idx_attendance_duty_type
  on public.attendance (user_id, duty_type, date desc);
