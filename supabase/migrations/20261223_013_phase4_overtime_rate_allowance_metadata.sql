-- Phase 4 (P4-13): Additive Overtime Rate & Allowance Snapshot Metadata
-- Preserves historical hourly OT rate, included allowance total, and storage format flag
-- on public.overtime without rewriting any existing legacy rows.
--
-- IMPORTANT:
-- - Additive & idempotent DDL only (NO UPDATE/DELETE data rewrites, NO DROP TABLE, NO TRUNCATE).
-- - Existing legacy rows remain NULL for all three columns and are treated as canonical combined
--   format by resolveOvertimeEntryPurePay() unless explicitly tagged false.
-- - Recreates rpc_upsert_overtime_only (12 -> 15 args) and rpc_upsert_attendance_and_ot
--   (17 -> 20 args) with trailing DEFAULT NULL parameters after dropping the prior exact
--   signatures so PostgREST never encounters ambiguous overload resolution.
-- - On conflict (user_id, date), the three metadata columns always reflect the write that
--   produced calculated_amount so stale rate/format metadata can never pair with a new total.
-- - Preserves live ACL on both recreated functions: owner (postgres) retains full ownership
--   and EXECUTE; explicit GRANT EXECUTE to authenticated, service_role; explicit REVOKE ALL
--   from public, anon. No RLS policies, table grants, or unrelated objects are modified.

begin;

-- 1. Additive nullable snapshot columns on public.overtime
alter table public.overtime
  add column if not exists hourly_ot_rate numeric(10, 2) null,
  add column if not exists allowance_pay numeric(10, 2) null,
  add column if not exists calculated_amount_includes_allowances boolean null;

-- 2. Idempotent non-negative CHECK constraints (preserving existing CHECKs & UNIQUE (user_id, date))
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'overtime_hourly_ot_rate_check'
      and conrelid = 'public.overtime'::regclass
  ) then
    alter table public.overtime
      add constraint overtime_hourly_ot_rate_check
      check (hourly_ot_rate is null or hourly_ot_rate >= 0);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'overtime_allowance_pay_check'
      and conrelid = 'public.overtime'::regclass
  ) then
    alter table public.overtime
      add constraint overtime_allowance_pay_check
      check (allowance_pay is null or allowance_pay >= 0);
  end if;
end;
$$;

-- 3. Replace rpc_upsert_overtime_only with 3 optional trailing metadata parameters
drop function if exists public.rpc_upsert_overtime_only(
  date, numeric, boolean, boolean, numeric, text, text, text, text, integer, boolean, boolean
);

create or replace function public.rpc_upsert_overtime_only(
  p_date date,
  p_hours numeric,
  p_snack_bill boolean,
  p_night_bill boolean,
  p_calculated_amount numeric,
  p_duty_type text default 'overtime_duty',
  p_entry_method text default 'hours',
  p_start_time text default null,
  p_end_time text default null,
  p_break_duration integer default 0,
  p_remove_existing_attendance boolean default false,
  p_ensure_attendance_fallback boolean default false,
  p_hourly_ot_rate numeric default null,
  p_allowance_pay numeric default null,
  p_calculated_amount_includes_allowances boolean default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_ot_id uuid := null;
  v_att_id uuid := null;
  v_has_ot boolean;
  v_safe_hours numeric(5, 2);
  v_safe_amount numeric(10, 2);
  v_safe_break integer;
  v_safe_hourly_ot_rate numeric(10, 2);
  v_safe_allowance_pay numeric(10, 2);
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = '42501';
  end if;
  if p_date is null then
    raise exception 'INVALID_DATE: Date is required.' using errcode = '22P02';
  end if;
  if p_duty_type is null or p_duty_type not in ('regular_ot', 'general_duty_ot', 'overtime_duty') then
    raise exception 'INVALID_OT_DUTY_TYPE' using errcode = '22P02';
  end if;
  if p_entry_method is null or p_entry_method not in ('hours', 'time_range', 'end_time') then
    raise exception 'INVALID_OT_ENTRY_METHOD' using errcode = '22P02';
  end if;

  v_safe_hours := least(16, greatest(0, coalesce(p_hours, 0)))::numeric(5, 2);
  v_safe_amount := greatest(0, coalesce(p_calculated_amount, 0))::numeric(10, 2);
  v_safe_break := least(360, greatest(0, coalesce(p_break_duration, 0)));
  v_safe_hourly_ot_rate := case
    when p_hourly_ot_rate is null or p_hourly_ot_rate = 'NaN'::numeric then null
    else greatest(0, p_hourly_ot_rate)::numeric(10, 2)
  end;
  v_safe_allowance_pay := case
    when p_allowance_pay is null or p_allowance_pay = 'NaN'::numeric then null
    else greatest(0, p_allowance_pay)::numeric(10, 2)
  end;
  v_has_ot := (v_safe_hours > 0 or coalesce(p_snack_bill, false) or coalesce(p_night_bill, false));

  if coalesce(p_remove_existing_attendance, false) then
    delete from public.attendance
    where user_id = v_uid and date = p_date;
  end if;

  if v_has_ot then
    insert into public.overtime (
      user_id,
      date,
      hours,
      snack_bill,
      night_bill,
      calculated_amount,
      hourly_ot_rate,
      allowance_pay,
      calculated_amount_includes_allowances,
      duty_type,
      overtime_entry_method,
      overtime_start_time,
      overtime_end_time,
      overtime_break_duration
    ) values (
      v_uid,
      p_date,
      v_safe_hours,
      coalesce(p_snack_bill, false),
      coalesce(p_night_bill, false),
      v_safe_amount,
      v_safe_hourly_ot_rate,
      v_safe_allowance_pay,
      p_calculated_amount_includes_allowances,
      p_duty_type,
      p_entry_method,
      p_start_time,
      p_end_time,
      v_safe_break
    )
    on conflict (user_id, date) do update set
      hours = excluded.hours,
      snack_bill = excluded.snack_bill,
      night_bill = excluded.night_bill,
      calculated_amount = excluded.calculated_amount,
      hourly_ot_rate = excluded.hourly_ot_rate,
      allowance_pay = excluded.allowance_pay,
      calculated_amount_includes_allowances = excluded.calculated_amount_includes_allowances,
      duty_type = excluded.duty_type,
      overtime_entry_method = excluded.overtime_entry_method,
      overtime_start_time = excluded.overtime_start_time,
      overtime_end_time = excluded.overtime_end_time,
      overtime_break_duration = excluded.overtime_break_duration
    returning id into v_ot_id;
  else
    delete from public.overtime
    where user_id = v_uid and date = p_date;
  end if;

  if coalesce(p_ensure_attendance_fallback, false)
     and not coalesce(p_remove_existing_attendance, false)
     and v_has_ot then
    insert into public.attendance (
      user_id,
      date,
      status,
      note,
      is_holiday_adjustment,
      duty_type,
      alternative_holiday_date,
      holiday_reason
    ) values (
      v_uid,
      p_date,
      'present'::public.attendance_status,
      '',
      false,
      'normal',
      null,
      ''
    )
    on conflict (user_id, date) do nothing
    returning id into v_att_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'overtime_id', v_ot_id,
    'attendance_id', v_att_id
  );
end;
$$;

revoke all on function public.rpc_upsert_overtime_only(
  date, numeric, boolean, boolean, numeric, text, text, text, text, integer, boolean, boolean, numeric, numeric, boolean
) from public, anon;
grant execute on function public.rpc_upsert_overtime_only(
  date, numeric, boolean, boolean, numeric, text, text, text, text, integer, boolean, boolean, numeric, numeric, boolean
) to authenticated, service_role;

-- 4. Replace rpc_upsert_attendance_and_ot with 3 optional trailing metadata parameters
drop function if exists public.rpc_upsert_attendance_and_ot(
  date, text, text, boolean, text, date, text, date, numeric, boolean, boolean, numeric, text, text, text, text, integer
);

create or replace function public.rpc_upsert_attendance_and_ot(
  p_date date,
  p_status text,
  p_note text,
  p_is_holiday_adjustment boolean,
  p_duty_type text,
  p_alternative_holiday_date date default null,
  p_holiday_reason text default '',
  p_replace_holiday_conflict_date date default null,
  p_ot_hours numeric default 0,
  p_snack_bill boolean default false,
  p_night_bill boolean default false,
  p_calculated_amount numeric default 0,
  p_ot_duty_type text default 'regular_ot',
  p_ot_entry_method text default 'hours',
  p_ot_start_time text default null,
  p_ot_end_time text default null,
  p_ot_break_duration integer default 0,
  p_hourly_ot_rate numeric default null,
  p_allowance_pay numeric default null,
  p_calculated_amount_includes_allowances boolean default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_status public.attendance_status;
  v_att_id uuid;
  v_ot_id uuid := null;
  v_cleared_conflict_count integer := 0;
  v_safe_hours numeric(5, 2);
  v_safe_amount numeric(10, 2);
  v_safe_break integer;
  v_snack boolean;
  v_night boolean;
  v_safe_hourly_ot_rate numeric(10, 2);
  v_safe_allowance_pay numeric(10, 2);
  v_safe_includes_allowances boolean;
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = '42501';
  end if;
  if p_date is null then
    raise exception 'INVALID_DATE: Date is required.' using errcode = '22P02';
  end if;
  if p_status is null or p_status not in ('present', 'absent', 'friday_duty', 'holiday_duty') then
    raise exception 'INVALID_STATUS: Unsupported attendance status.' using errcode = '22P02';
  end if;
  if p_duty_type is null or p_duty_type not in ('normal', 'general_duty', 'holiday_duty') then
    raise exception 'INVALID_DUTY_TYPE: Unsupported attendance duty type.' using errcode = '22P02';
  end if;
  if p_duty_type = 'general_duty' and p_alternative_holiday_date is not null and p_alternative_holiday_date = p_date then
    raise exception 'ALT_HOLIDAY_SAME_DATE' using errcode = '23514';
  end if;
  if p_ot_duty_type is null or p_ot_duty_type not in ('regular_ot', 'general_duty_ot', 'overtime_duty') then
    raise exception 'INVALID_OT_DUTY_TYPE' using errcode = '22P02';
  end if;
  if p_ot_entry_method is null or p_ot_entry_method not in ('hours', 'time_range', 'end_time') then
    raise exception 'INVALID_OT_ENTRY_METHOD' using errcode = '22P02';
  end if;

  v_status := p_status::public.attendance_status;
  if v_status = 'absent' then
    v_safe_hours := 0;
    v_snack := false;
    v_night := false;
    v_safe_amount := 0;
    v_safe_hourly_ot_rate := null;
    v_safe_allowance_pay := null;
    v_safe_includes_allowances := null;
  else
    v_safe_hours := least(16, greatest(0, coalesce(p_ot_hours, 0)))::numeric(5, 2);
    v_snack := coalesce(p_snack_bill, false);
    v_night := coalesce(p_night_bill, false);
    v_safe_amount := greatest(0, coalesce(p_calculated_amount, 0))::numeric(10, 2);
    v_safe_hourly_ot_rate := case
      when p_hourly_ot_rate is null or p_hourly_ot_rate = 'NaN'::numeric then null
      else greatest(0, p_hourly_ot_rate)::numeric(10, 2)
    end;
    v_safe_allowance_pay := case
      when p_allowance_pay is null or p_allowance_pay = 'NaN'::numeric then null
      else greatest(0, p_allowance_pay)::numeric(10, 2)
    end;
    v_safe_includes_allowances := p_calculated_amount_includes_allowances;
  end if;
  v_safe_break := least(360, greatest(0, coalesce(p_ot_break_duration, 0)));

  -- Only clear a prior general-duty conflict row that actually references the
  -- new entry's alternative_holiday_date (never unrelated, normal, or stale rows).
  if p_duty_type = 'general_duty'
     and p_alternative_holiday_date is not null
     and p_replace_holiday_conflict_date is not null
     and p_replace_holiday_conflict_date <> p_date then
    update public.attendance
    set alternative_holiday_date = null,
        duty_type = 'normal',
        holiday_reason = ''
    where user_id = v_uid
      and date = p_replace_holiday_conflict_date
      and duty_type = 'general_duty'
      and alternative_holiday_date = p_alternative_holiday_date;
    get diagnostics v_cleared_conflict_count = row_count;
  end if;

  insert into public.attendance (
    user_id,
    date,
    status,
    note,
    is_holiday_adjustment,
    duty_type,
    alternative_holiday_date,
    holiday_reason
  ) values (
    v_uid,
    p_date,
    v_status,
    coalesce(p_note, ''),
    coalesce(p_is_holiday_adjustment, false),
    p_duty_type,
    case when p_duty_type = 'general_duty' then p_alternative_holiday_date else null end,
    case when p_duty_type = 'general_duty' then coalesce(p_holiday_reason, '') else '' end
  )
  on conflict (user_id, date) do update set
    status = excluded.status,
    note = excluded.note,
    is_holiday_adjustment = excluded.is_holiday_adjustment,
    duty_type = excluded.duty_type,
    alternative_holiday_date = excluded.alternative_holiday_date,
    holiday_reason = excluded.holiday_reason
  returning id into v_att_id;

  if v_safe_hours > 0 or v_snack or v_night then
    insert into public.overtime (
      user_id,
      date,
      hours,
      snack_bill,
      night_bill,
      calculated_amount,
      hourly_ot_rate,
      allowance_pay,
      calculated_amount_includes_allowances,
      duty_type,
      overtime_entry_method,
      overtime_start_time,
      overtime_end_time,
      overtime_break_duration
    ) values (
      v_uid,
      p_date,
      v_safe_hours,
      v_snack,
      v_night,
      v_safe_amount,
      v_safe_hourly_ot_rate,
      v_safe_allowance_pay,
      v_safe_includes_allowances,
      p_ot_duty_type,
      p_ot_entry_method,
      p_ot_start_time,
      p_ot_end_time,
      v_safe_break
    )
    on conflict (user_id, date) do update set
      hours = excluded.hours,
      snack_bill = excluded.snack_bill,
      night_bill = excluded.night_bill,
      calculated_amount = excluded.calculated_amount,
      hourly_ot_rate = excluded.hourly_ot_rate,
      allowance_pay = excluded.allowance_pay,
      calculated_amount_includes_allowances = excluded.calculated_amount_includes_allowances,
      duty_type = excluded.duty_type,
      overtime_entry_method = excluded.overtime_entry_method,
      overtime_start_time = excluded.overtime_start_time,
      overtime_end_time = excluded.overtime_end_time,
      overtime_break_duration = excluded.overtime_break_duration
    returning id into v_ot_id;
  else
    delete from public.overtime
    where user_id = v_uid and date = p_date;
  end if;

  return jsonb_build_object(
    'ok', true,
    'attendance_id', v_att_id,
    'overtime_id', v_ot_id,
    'cleared_conflict_count', v_cleared_conflict_count
  );
end;
$$;

revoke all on function public.rpc_upsert_attendance_and_ot(
  date, text, text, boolean, text, date, text, date, numeric, boolean, boolean, numeric, text, text, text, text, integer, numeric, numeric, boolean
) from public, anon;
grant execute on function public.rpc_upsert_attendance_and_ot(
  date, text, text, boolean, text, date, text, date, numeric, boolean, boolean, numeric, text, text, text, text, integer, numeric, numeric, boolean
) to authenticated, service_role;

commit;
