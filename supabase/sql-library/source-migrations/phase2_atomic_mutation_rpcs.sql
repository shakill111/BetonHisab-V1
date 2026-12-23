-- ============================================================================
-- Query Name in Supabase SQL Editor: 11_phase2_atomic_mutation_rpcs
-- Migration: Phase 2 Final Correction — Atomic multi-step PostgreSQL RPCs
--            & additive hardening for locked payslip trigger function
--
-- Scope (minimal, additive, idempotent, zero destructive operations):
--   1. Atomic SECURITY INVOKER RPCs (strictly scoped to auth.uid(), safe
--      search_path, PUBLIC/ANON execute revoked, authenticated granted):
--        - public.rpc_mark_quick_attendance
--        - public.rpc_upsert_overtime_only
--        - public.rpc_upsert_attendance_and_ot
--        - public.rpc_delete_day_log
--        - public.rpc_mark_all_notifications_read
--        - public.rpc_dismiss_notification
--   2. Additive hardening of public.enforce_locked_payslip_immutability()
--      from migration 010 (explicit search_path + revoked public/anon execute).
--      Does NOT modify or relax migration 010's trigger or RLS policies.
--   3. Preserves all existing tables, data, constraints, triggers, and
--      legitimate RLS policies (including public.leaves INSERT in 009).
-- ============================================================================

-- 0. Additive hardening of migration 010's trigger function (non-destructive)
alter function public.enforce_locked_payslip_immutability()
  set search_path = public, pg_temp;
revoke all on function public.enforce_locked_payslip_immutability() from public, anon;

-- 1. Atomic markQuickAttendance: attendance upsert + optional overtime delete
create or replace function public.rpc_mark_quick_attendance(
  p_date date,
  p_status text,
  p_note text default '',
  p_is_holiday_adjustment boolean default false,
  p_duty_type text default 'normal'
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
  v_deleted_ot integer := 0;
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

  v_status := p_status::public.attendance_status;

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
    null,
    ''
  )
  on conflict (user_id, date) do update set
    status = excluded.status,
    note = excluded.note,
    is_holiday_adjustment = excluded.is_holiday_adjustment,
    duty_type = excluded.duty_type,
    alternative_holiday_date = null,
    holiday_reason = ''
  returning id into v_att_id;

  if v_status = 'absent' then
    delete from public.overtime
    where user_id = v_uid and date = p_date;
    get diagnostics v_deleted_ot = row_count;
  end if;

  return jsonb_build_object(
    'ok', true,
    'attendance_id', v_att_id,
    'deleted_overtime_count', v_deleted_ot
  );
end;
$$;

revoke all on function public.rpc_mark_quick_attendance(date, text, text, boolean, text) from public, anon;
grant execute on function public.rpc_mark_quick_attendance(date, text, text, boolean, text) to authenticated;

-- 2. Atomic upsertOvertimeOnly: optional attendance delete + OT upsert/delete + optional attendance fallback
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
  p_ensure_attendance_fallback boolean default false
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
  date, numeric, boolean, boolean, numeric, text, text, text, text, integer, boolean, boolean
) from public, anon;
grant execute on function public.rpc_upsert_overtime_only(
  date, numeric, boolean, boolean, numeric, text, text, text, text, integer, boolean, boolean
) to authenticated;

-- 3. Atomic upsertAttendanceAndOt: optional holiday-conflict clear + attendance upsert + OT upsert/delete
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
  p_ot_break_duration integer default 0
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
  else
    v_safe_hours := least(16, greatest(0, coalesce(p_ot_hours, 0)))::numeric(5, 2);
    v_snack := coalesce(p_snack_bill, false);
    v_night := coalesce(p_night_bill, false);
    v_safe_amount := greatest(0, coalesce(p_calculated_amount, 0))::numeric(10, 2);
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
  date, text, text, boolean, text, date, text, date, numeric, boolean, boolean, numeric, text, text, text, text, integer
) from public, anon;
grant execute on function public.rpc_upsert_attendance_and_ot(
  date, text, text, boolean, text, date, text, date, numeric, boolean, boolean, numeric, text, text, text, text, integer
) to authenticated;

-- 4. Atomic deleteDayLog: deletes attendance + overtime together in one transaction
create or replace function public.rpc_delete_day_log(
  p_date date
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_deleted_att integer := 0;
  v_deleted_ot integer := 0;
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = '42501';
  end if;
  if p_date is null then
    raise exception 'INVALID_DATE: Date is required.' using errcode = '22P02';
  end if;

  delete from public.attendance where user_id = v_uid and date = p_date;
  get diagnostics v_deleted_att = row_count;

  delete from public.overtime where user_id = v_uid and date = p_date;
  get diagnostics v_deleted_ot = row_count;

  return jsonb_build_object(
    'ok', true,
    'deleted_attendance_count', v_deleted_att,
    'deleted_overtime_count', v_deleted_ot
  );
end;
$$;

revoke all on function public.rpc_delete_day_log(date) from public, anon;
grant execute on function public.rpc_delete_day_log(date) to authenticated;

-- 5. Atomic markAllNotificationsRead: marks personal notifications read + merges global read IDs
create or replace function public.rpc_mark_all_notifications_read(
  p_global_ids text[] default '{}'
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_updated_count integer := 0;
  v_merged_globals text[] := '{}';
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = '42501';
  end if;

  update public.notifications
  set is_read = true
  where user_id = v_uid and is_read = false;
  get diagnostics v_updated_count = row_count;

  if coalesce(array_length(p_global_ids, 1), 0) > 0 then
    insert into public.worker_preferences (user_id, read_global_notification_ids)
    values (
      v_uid,
      (
        select coalesce(array_agg(distinct x), '{}')
        from unnest(coalesce(p_global_ids, '{}')) as x
        where x is not null and btrim(x) <> ''
      )
    )
    on conflict (user_id) do update set
      read_global_notification_ids = (
        select coalesce(array_agg(distinct x), '{}')
        from unnest(
          coalesce(public.worker_preferences.read_global_notification_ids, '{}') ||
          coalesce(excluded.read_global_notification_ids, '{}')
        ) as x
        where x is not null and btrim(x) <> ''
      )
    returning read_global_notification_ids into v_merged_globals;
  else
    select coalesce(read_global_notification_ids, '{}')
    into v_merged_globals
    from public.worker_preferences
    where user_id = v_uid;
  end if;

  return jsonb_build_object(
    'ok', true,
    'updated_notifications_count', v_updated_count,
    'read_global_notification_ids', coalesce(v_merged_globals, '{}')
  );
end;
$$;

revoke all on function public.rpc_mark_all_notifications_read(text[]) from public, anon;
grant execute on function public.rpc_mark_all_notifications_read(text[]) to authenticated;

-- 6. Atomic dismissNotification: deletes personal notification (if UUID & non-global) + records dismissed ID
create or replace function public.rpc_dismiss_notification(
  p_notification_id text,
  p_is_global boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_clean_id text := btrim(coalesce(p_notification_id, ''));
  v_deleted_count integer := 0;
  v_merged_dismissed text[] := '{}';
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = '42501';
  end if;
  if v_clean_id = '' then
    raise exception 'INVALID_NOTIFICATION_ID' using errcode = '22P02';
  end if;

  if not coalesce(p_is_global, false)
     and v_clean_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    delete from public.notifications
    where id = v_clean_id::uuid
      and user_id = v_uid
      and is_global = false;
    get diagnostics v_deleted_count = row_count;
  end if;

  insert into public.worker_preferences (user_id, dismissed_notification_ids)
  values (v_uid, array[v_clean_id])
  on conflict (user_id) do update set
    dismissed_notification_ids = (
      select coalesce(array_agg(distinct x), '{}')
      from unnest(
        coalesce(public.worker_preferences.dismissed_notification_ids, '{}') ||
        array[v_clean_id]
      ) as x
      where x is not null and btrim(x) <> ''
    )
  returning dismissed_notification_ids into v_merged_dismissed;

  return jsonb_build_object(
    'ok', true,
    'deleted_notification_count', v_deleted_count,
    'dismissed_notification_ids', coalesce(v_merged_dismissed, '{}')
  );
end;
$$;

revoke all on function public.rpc_dismiss_notification(text, boolean) from public, anon;
grant execute on function public.rpc_dismiss_notification(text, boolean) to authenticated;

-- ============================================================================
-- Reproducible manual verification procedure (run separately as an authenticated
-- worker in a transaction that ends with ROLLBACK — do NOT leave test rows):
--
-- begin;
--   -- 1) Attendance + OT atomicity:
--   select public.rpc_upsert_attendance_and_ot(
--     '2099-01-15', 'present', 'verify', false, 'normal',
--     null, '', null, 2, true, false, 200, 'regular_ot', 'hours', null, null, 0
--   );
--   -- 2) Mark absent removes OT in the same transaction:
--   select public.rpc_mark_quick_attendance('2099-01-15', 'absent', 'verify', false, 'normal');
--   select count(*) = 0 as ot_cleared from public.overtime where user_id = auth.uid() and date = '2099-01-15';
--   -- 3) Locked payslip immutability check (migration 010):
--   insert into public.pay_slips (user_id, month_year, basic_salary, net_salary, locked)
--   values (auth.uid(), '2099-01', 10000, 10000, true);
--   -- Expect error 42501:
--   -- update public.pay_slips set locked = false where user_id = auth.uid() and month_year = '2099-01';
--   -- delete from public.pay_slips where user_id = auth.uid() and month_year = '2099-01';
--   -- 4) Delete day log atomically:
--   select public.rpc_delete_day_log('2099-01-15');
-- rollback;
-- ============================================================================
