import test from 'node:test';
import assert from 'node:assert/strict';
import { OFFICIAL_2023_GRADES, RMG_2026_GRADES } from '../data/rmgReference';
import type { AttendanceRecord, OvertimeRecord, WorkerProfile } from '../types/rmg';
import {
  calculateDailyEarningBreakdown,
  calculateDailyOtAmount,
  calculateMonthlyPayroll,
  calculatePresentDaysForMonth,
} from './calculations';
import { formatClockTimeDisplay } from './dateHelpers';
import {
  buildAlternativeHolidayLinks,
  calculateGeneralDutyOtFromTimeRange,
  calculateTimeRangeDuration,
  checkOvertimeDutyConflict,
  isGeneralDutyRecord,
  isOvertimeOnlyDutyRecord,
  isWeeklyOffDate,
  resolveAlternativeHolidayStatus,
  resolveInitialFridayMenuExpanded,
  validateGeneralDutyInput,
} from './fridayDutyEngine';
import { buildMonthlyGroupedHistory } from './historyGrouping';
import { calculateMonthSalary } from './salaryEngine';

const grade4_2026 = RMG_2026_GRADES[3]; // ৳17,000 gross, ৳9,180 basic, ৳88.27/hr OT
const grade4_2023 = OFFICIAL_2023_GRADES[3]; // ৳12,500 gross, ৳6,700 basic, ৳64.42/hr OT

const workerProfile: WorkerProfile = {
  id: 'worker-1',
  full_name: 'Rahima Akter',
  company_id: 'comp-1',
  branch: 'Gazipur Unit-1',
  worker_id: 'RMG-2026-101',
  join_date: '2024-01-01',
  wage_schedule_id: 'rmg-2026',
  grade_id: grade4_2026.id,
  base_salary: 17000,
  custom_ot_rate: null,
  attendance_bonus: 300,
  target_bonus: 0,
  festival_bonus: 9180,
};

function makePresentMonth(count: number, monthYear = '2026-12'): AttendanceRecord[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `att-n-${idx + 1}`,
    user_id: 'worker-1',
    date: `${monthYear}-${String(idx + 1).padStart(2, '0')}`,
    status: 'present' as const,
    note: '',
    is_holiday_adjustment: false,
    duty_type: 'normal' as const,
  }));
}

test('Test 1: General Duty with future Alternative Holiday saves cleanly without note & links scheduled holiday', () => {
  const workDate = '2026-12-11'; // Friday
  const altHoliday = '2026-12-17'; // Future Thursday
  const todayIso = '2026-12-12';

  assert.equal(isWeeklyOffDate(workDate), true);
  assert.equal(isWeeklyOffDate(altHoliday), false);

  const validation = validateGeneralDutyInput({
    workDate,
    alternativeHolidayDate: altHoliday,
    attendance: [],
    overtime: [],
  });
  assert.equal(validation.valid, true);
  assert.equal(validation.errors.length, 0);

  const record: AttendanceRecord = {
    id: 'att-gd-1',
    user_id: 'worker-1',
    date: workDate,
    status: 'present',
    duty_type: 'general_duty',
    alternative_holiday_date: altHoliday,
    holiday_reason: '', // optional & empty
    alternative_holiday_status: resolveAlternativeHolidayStatus(altHoliday, todayIso),
    note: '',
    is_holiday_adjustment: false,
  };

  assert.equal(isGeneralDutyRecord(record), true);
  assert.equal(record.alternative_holiday_status, 'scheduled');

  const links = buildAlternativeHolidayLinks([record], todayIso);
  assert.equal(links.scheduledCount, 1);
  assert.equal(links.takenCount, 0);
  assert.equal(links.byHolidayDate.get(altHoliday)?.workDate, workDate);
  assert.equal(links.byHolidayDate.get(altHoliday)?.status, 'scheduled');

  // General Duty follows normal working-day rules: 1 present day, normal daily share (17000/26), NO extra Basic/30 bonus
  const breakdown = calculateDailyEarningBreakdown({
    status: record.status,
    dutyType: record.duty_type,
    alternativeHolidayDate: record.alternative_holiday_date,
    grade: grade4_2026,
    otEarned: 0,
  });
  assert.equal(breakdown.formulaType, 'present');
  assert.equal(breakdown.baseWageComponent, 653.85);
  assert.equal(breakdown.total, 653.85);

  const payroll = calculateMonthlyPayroll({
    monthYear: '2026-12',
    profile: workerProfile,
    grade: grade4_2026,
    attendance: [record],
    overtime: [],
  });
  assert.equal(payroll.generalDutyDays, 1);
  assert.equal(payroll.presentDays, 1);
  assert.equal(payroll.holidayDutyBonus, 0); // No automatic extra holiday bonus
});

test('Test 2: General Duty with past Alternative Holiday records status as taken and links bidirectionally', () => {
  const workDate = '2026-12-18'; // Friday
  const pastHoliday = '2026-12-10'; // Past Thursday
  const todayIso = '2026-12-18';

  const validation = validateGeneralDutyInput({
    workDate,
    alternativeHolidayDate: pastHoliday,
    attendance: [],
    overtime: [],
  });
  assert.equal(validation.valid, true);

  const record: AttendanceRecord = {
    id: 'att-gd-2',
    user_id: 'worker-1',
    date: workDate,
    status: 'present',
    duty_type: 'general_duty',
    alternative_holiday_date: pastHoliday,
    holiday_reason: 'Factory schedule shift',
    alternative_holiday_status: resolveAlternativeHolidayStatus(pastHoliday, todayIso),
    note: 'Factory schedule shift',
    is_holiday_adjustment: false,
  };

  assert.equal(record.alternative_holiday_status, 'taken');
  const links = buildAlternativeHolidayLinks([record], todayIso);
  assert.equal(links.takenCount, 1);
  assert.equal(links.scheduledCount, 0);
  assert.equal(links.byWorkDate.get(workDate)?.holidayDate, pastHoliday);
  assert.equal(links.byHolidayDate.get(pastHoliday)?.workDate, workDate);
  assert.equal(links.byHolidayDate.get(pastHoliday)?.status, 'taken');
});

test('Test 3: Friday Overtime Duty (08:00-14:00 = 6h) updates ONLY overtime — zero Present days, zero base wage, zero bonus boost', () => {
  const range = calculateTimeRangeDuration({
    startTime: '08:00',
    endTime: '14:00',
    breakMinutes: 0,
  });
  assert.equal(range.isValid, true);
  assert.equal(range.hours, 6);

  // Also test 07:00-13:00 (6h), 08:00-17:00 (9h), overnight 22:00-02:00 (4h)
  assert.equal(calculateTimeRangeDuration({ startTime: '07:00', endTime: '13:00' }).hours, 6);
  assert.equal(calculateTimeRangeDuration({ startTime: '08:00', endTime: '17:00' }).hours, 9);
  const overnight = calculateTimeRangeDuration({ startTime: '22:00', endTime: '02:00' });
  assert.equal(overnight.hours, 4);
  assert.equal(overnight.spansMidnight, true);

  // Worker has 25 regular present days (excluding Friday 2026-12-25) + 1 Friday Overtime-Only Duty (2026-12-25)
  const attendance25: AttendanceRecord[] = [
    ...makePresentMonth(24, '2026-12'),
    {
      id: 'att-n-26',
      user_id: 'worker-1',
      date: '2026-12-26',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
      duty_type: 'normal',
    },
  ];
  const otFriday: OvertimeRecord = {
    id: 'ot-fri-1',
    user_id: 'worker-1',
    date: '2026-12-25',
    hours: range.hours,
    snack_bill: false,
    night_bill: false,
    calculated_amount: 529.62, // 6 * 88.27
    duty_type: 'overtime_duty',
    overtime_entry_method: 'time_range',
    overtime_start_time: '08:00',
    overtime_end_time: '14:00',
    overtime_break_duration: 0,
  };

  assert.equal(isOvertimeOnlyDutyRecord(otFriday, null), true);

  // Present days must stay 25 (NOT 26!)
  assert.equal(calculatePresentDaysForMonth(attendance25, '2026-12'), 25);

  const salary = calculateMonthSalary('worker-1', 12, 2026, {
    profile: workerProfile,
    grade: grade4_2026,
    attendance: attendance25,
    overtime: [otFriday],
  });
  assert.equal(salary.presentDays, 25);
  assert.equal(salary.fridayOvertimeDays, 1);
  assert.equal(salary.fridayOvertimeHours, 6);
  assert.equal(salary.otHours, 6);
  assert.equal(salary.otAmount, 529.62);
  // 25 present + Friday OT-only does NOT grant 26-day attendance bonus!
  assert.equal(salary.attendanceBonusEligible, false);
  assert.equal(salary.attendanceBonus, 0);

  // History grouping & daily earning breakdown must NOT add daily base wage (gross/26 or basic/30)
  const groups = buildMonthlyGroupedHistory({
    attendance: attendance25,
    overtime: [otFriday],
    grade: grade4_2026,
  });
  const decGroup = groups[0];
  assert.equal(decGroup.presentCount, 25);
  assert.equal(decGroup.fridayOvertimeOnlyCount, 1);
  const fridayLog = decGroup.logs.find((l) => l.date === '2026-12-25');
  assert.ok(fridayLog);
  assert.equal(fridayLog.breakdown.formulaType, 'overtime_only');
  assert.equal(fridayLog.breakdown.baseWageComponent, 0);
  assert.equal(fridayLog.breakdown.otComponent, 529.62);
  assert.equal(fridayLog.breakdown.total, 529.62);
});

test('Test 4: General Duty + Additional Overtime (08:00-22:00) records both attendance and qualifying OT independently', () => {
  const workDate = '2026-12-11';
  const otFromShift = calculateGeneralDutyOtFromTimeRange({
    startTime: '08:00',
    endTime: '22:00',
    breakMinutes: 60, // 14h total - 1h break - 8h regular = 5h OT
  });
  assert.equal(otFromShift.isValid, true);
  assert.equal(otFromShift.totalSpanHours, 14);
  assert.equal(otFromShift.otHours, 5);
  assert.equal(otFromShift.endsAfter8Pm, true);

  const gdAttendance: AttendanceRecord = {
    id: 'att-gd-4',
    user_id: 'worker-1',
    date: workDate,
    status: 'present',
    duty_type: 'general_duty',
    alternative_holiday_date: '2026-12-17',
    holiday_reason: 'Factory swap',
    note: 'Factory swap',
    is_holiday_adjustment: false,
  };
  const gdOt: OvertimeRecord = {
    id: 'ot-gd-4',
    user_id: 'worker-1',
    date: workDate,
    hours: otFromShift.otHours,
    snack_bill: true,
    night_bill: false,
    calculated_amount: 481.35, // 5 * 88.27 + 40
    duty_type: 'general_duty_ot',
    overtime_entry_method: 'time_range',
    overtime_start_time: '08:00',
    overtime_end_time: '22:00',
    overtime_break_duration: 60,
  };

  // Combine with 25 other present days -> total 26 present days -> attendance bonus eligible!
  const allAttendance = [...makePresentMonth(25, '2026-12').map((a, i) =>
    a.date === workDate ? gdAttendance : a
  )];
  // Replace 25th item cleanly so dates don't collide
  const cleanAtt = [
    ...makePresentMonth(10, '2026-12'),
    gdAttendance,
    ...Array.from({ length: 15 }, (_, idx) => ({
      id: `att-extra-${idx}`,
      user_id: 'worker-1',
      date: `2026-12-${String(idx + 12).padStart(2, '0')}`,
      status: 'present' as const,
      note: '',
      is_holiday_adjustment: false,
    })),
  ];

  const salary = calculateMonthSalary('worker-1', 12, 2026, {
    profile: workerProfile,
    grade: grade4_2026,
    attendance: cleanAtt,
    overtime: [gdOt],
  });
  assert.equal(salary.presentDays, 26);
  assert.equal(salary.generalDutyDays, 1);
  assert.equal(salary.fridayOvertimeDays, 0);
  assert.equal(salary.otHours, 5);
  assert.equal(salary.attendanceBonusEligible, true);

  const payroll = calculateMonthlyPayroll({
    monthYear: '2026-12',
    profile: workerProfile,
    grade: grade4_2026,
    attendance: allAttendance.length ? cleanAtt : [gdAttendance],
    overtime: [gdOt],
  });
  assert.equal(payroll.generalDutyOtHours, 5);
  assert.equal(payroll.holidayDutyBonus, 0);
});

test('Test 5: Direct Total Overtime Hours entry (4h Friday OT without start/end time) calculates accurately', () => {
  const otDirect: OvertimeRecord = {
    id: 'ot-direct-5',
    user_id: 'worker-1',
    date: '2026-12-25',
    hours: 4,
    snack_bill: true,
    night_bill: false,
    calculated_amount: 393.08, // 4 * 88.27 + 40
    duty_type: 'overtime_duty',
    overtime_entry_method: 'hours',
    overtime_start_time: null,
    overtime_end_time: null,
    overtime_break_duration: 0,
  };

  const payroll = calculateMonthlyPayroll({
    monthYear: '2026-12',
    profile: workerProfile,
    grade: grade4_2026,
    attendance: [],
    overtime: [otDirect],
  });

  assert.equal(payroll.presentDays, 0);
  assert.equal(payroll.fridayOvertimeDutyDays, 1);
  assert.equal(payroll.fridayOvertimeHours, 4);
  assert.equal(payroll.totalOtHours, 4);
  assert.equal(payroll.otAmount, 353.08);
});

test('Test 6: Editing existing General Duty & changing linked alternative holiday cleanly unlinks old date', () => {
  const originalRecord: AttendanceRecord = {
    id: 'att-edit-1',
    user_id: 'worker-1',
    date: '2026-12-11',
    status: 'present',
    duty_type: 'general_duty',
    alternative_holiday_date: '2026-12-17',
    holiday_reason: 'Initial note',
    note: 'Initial note',
    is_holiday_adjustment: false,
  };

  const editedRecord: AttendanceRecord = {
    ...originalRecord,
    alternative_holiday_date: '2026-12-24',
    holiday_reason: 'Moved to Dec 24',
    note: 'Moved to Dec 24',
  };

  const linksAfterEdit = buildAlternativeHolidayLinks([editedRecord], '2026-12-12');
  assert.equal(linksAfterEdit.byHolidayDate.has('2026-12-17'), false);
  assert.equal(linksAfterEdit.byHolidayDate.get('2026-12-24')?.workDate, '2026-12-11');
  assert.equal(linksAfterEdit.links.length, 1);
});

test('Test 7: Duplicate prevention & holiday-link conflict detection', () => {
  const existingRecord: AttendanceRecord = {
    id: 'att-dup-1',
    user_id: 'worker-1',
    date: '2026-12-11',
    status: 'present',
    duty_type: 'general_duty',
    alternative_holiday_date: '2026-12-17',
    holiday_reason: 'Victory Day adjustment',
    note: 'Victory Day adjustment',
    is_holiday_adjustment: false,
  };

  // Same-date alternative holiday invalid
  const sameDate = validateGeneralDutyInput({
    workDate: '2026-12-18',
    alternativeHolidayDate: '2026-12-18',
    attendance: [existingRecord],
    overtime: [],
  });
  assert.equal(sameDate.valid, false);
  assert.ok(sameDate.errors.includes('same_date_not_allowed'));

  // Missing alternative holiday invalid
  const missingAlt = validateGeneralDutyInput({
    workDate: '2026-12-18',
    alternativeHolidayDate: '',
    attendance: [existingRecord],
    overtime: [],
  });
  assert.equal(missingAlt.valid, false);
  assert.ok(missingAlt.errors.includes('missing_alternative_holiday'));

  // Linking another work date to already-linked 2026-12-17 triggers conflict
  const holidayConflict = validateGeneralDutyInput({
    workDate: '2026-12-18',
    alternativeHolidayDate: '2026-12-17',
    attendance: [existingRecord],
    overtime: [],
  });
  assert.equal(holidayConflict.valid, true);
  assert.equal(holidayConflict.holidayConflictWith?.date, '2026-12-11');

  // Switching an existing General Duty day to Overtime Duty detects conflict
  const switchConflict = checkOvertimeDutyConflict({
    workDate: '2026-12-11',
    attendance: [existingRecord],
    overtime: [],
  });
  assert.equal(switchConflict.hasExistingGeneralOrAttendance, true);
  assert.equal(switchConflict.existingAttendance?.duty_type, 'general_duty');
});

test('Test 8: Historical legacy friday_duty records without duty_type retain exact legacy calculations', () => {
  const legacyFriday: AttendanceRecord = {
    id: 'legacy-fri-1',
    user_id: 'worker-1',
    date: '2026-11-06',
    status: 'friday_duty',
    note: 'Legacy urgent shipment',
    is_holiday_adjustment: false,
  };
  const legacyOt: OvertimeRecord = {
    id: 'legacy-ot-1',
    user_id: 'worker-1',
    date: '2026-11-06',
    hours: 2,
    snack_bill: true,
    night_bill: false,
    calculated_amount: 168.84,
  };

  assert.equal(isGeneralDutyRecord(legacyFriday), false);
  const breakdown = calculateDailyEarningBreakdown({
    status: legacyFriday.status,
    isHolidayAdjustment: legacyFriday.is_holiday_adjustment,
    grade: grade4_2023,
    otEarned: legacyOt.calculated_amount,
  });
  assert.equal(breakdown.formulaType, 'friday_or_holiday');
  assert.equal(breakdown.baseWageComponent, 223.33); // 6700 / 30 preserved

  const payroll = calculateMonthlyPayroll({
    monthYear: '2026-11',
    profile: { ...workerProfile, base_salary: 12500 },
    grade: grade4_2023,
    attendance: [legacyFriday],
    overtime: [legacyOt],
  });
  assert.equal(payroll.fridayDutyDays, 1);
  assert.equal(payroll.generalDutyDays, 0);
  assert.equal(payroll.holidayDutyBonus, 223.33);
});

test('Test 9: Second-pass regression — 16h OT clamp, break > duration, clock display, and separate holiday_reason', () => {
  // >16h range clamps safely to 16h
  const longRange = calculateTimeRangeDuration({
    startTime: '06:00',
    endTime: '04:00', // 22h overnight
    breakMinutes: 0,
  });
  assert.equal(longRange.hours, 16);
  assert.equal(longRange.spansMidnight, true);

  // Break exceeding span never produces negative hours or OT
  const hugeBreak = calculateTimeRangeDuration({
    startTime: '08:00',
    endTime: '10:00',
    breakMinutes: 300,
  });
  assert.equal(hugeBreak.hours, 0);
  assert.equal(hugeBreak.netMinutes, 0);

  const generalHugeBreak = calculateGeneralDutyOtFromTimeRange({
    startTime: '08:00',
    endTime: '14:00',
    breakMinutes: 400,
  });
  assert.equal(generalHugeBreak.otHours, 0);

  // calculateDailyOtAmount clamps >16h to 16h consistently
  const clampedOt = calculateDailyOtAmount({
    hours: 20,
    hourlyOtRate: 100,
    snackBill: false,
    nightBill: false,
  });
  assert.equal(clampedOt.otPay, 1600);

  // Shared clock formatting works in both EN and BN
  assert.equal(formatClockTimeDisplay('08:00', 'en'), '8:00 AM');
  assert.equal(formatClockTimeDisplay('22:00', 'en'), '10:00 PM');
  assert.equal(formatClockTimeDisplay('08:00', 'bn'), 'সকাল ৮:০০');
  assert.equal(formatClockTimeDisplay('22:00', 'bn'), 'রাত ১০:০০');

  // General Duty link keeps holiday_reason distinct while preserving legacy note fallback
  const separateReasonRecord: AttendanceRecord = {
    id: 'att-sep-1',
    user_id: 'worker-1',
    date: '2026-12-11',
    status: 'present',
    duty_type: 'general_duty',
    alternative_holiday_date: '2026-12-17',
    holiday_reason: 'Factory special off',
    note: '',
    is_holiday_adjustment: false,
  };
  const links = buildAlternativeHolidayLinks([separateReasonRecord], '2026-12-12');
  assert.equal(links.byWorkDate.get('2026-12-11')?.reason, 'Factory special off');
  assert.equal(links.byHolidayDate.get('2026-12-17')?.reason, 'Factory special off');
});

test('Test 10: resolveInitialFridayMenuExpanded handles Calendar vs Daily Log and disables non-Fridays', () => {
  const sundayIso = '2026-12-13';
  const fridayIso = '2026-12-18';

  // Non-Fridays never expand the Friday classification menu regardless of source
  assert.equal(
    resolveInitialFridayMenuExpanded({ isoDate: sundayIso, entrySource: 'daily_log' }),
    false
  );
  assert.equal(
    resolveInitialFridayMenuExpanded({ isoDate: sundayIso, entrySource: 'calendar' }),
    false
  );

  // Calendar Friday opens straight into Friday classification choices
  assert.equal(
    resolveInitialFridayMenuExpanded({ isoDate: fridayIso, entrySource: 'calendar' }),
    true
  );

  // Daily Log Friday keeps the Weekly Off entry card visible below Present until tapped
  assert.equal(
    resolveInitialFridayMenuExpanded({ isoDate: fridayIso, entrySource: 'daily_log' }),
    false
  );

  // Existing Friday General Duty, Overtime-Only Duty, or Legacy Friday records expand directly
  assert.equal(
    resolveInitialFridayMenuExpanded({
      isoDate: fridayIso,
      entrySource: 'daily_log',
      existingAttendance: {
        id: 'att-gd',
        user_id: 'worker-1',
        date: fridayIso,
        status: 'present',
        duty_type: 'general_duty',
        alternative_holiday_date: '2026-12-24',
        note: '',
        is_holiday_adjustment: false,
      },
    }),
    true
  );
  assert.equal(
    resolveInitialFridayMenuExpanded({
      isoDate: fridayIso,
      entrySource: 'daily_log',
      existingOvertime: {
        id: 'ot-fri',
        user_id: 'worker-1',
        date: fridayIso,
        hours: 4,
        snack_bill: true,
        night_bill: false,
        calculated_amount: 393.08,
        duty_type: 'overtime_duty',
      },
    }),
    true
  );
  assert.equal(
    resolveInitialFridayMenuExpanded({
      isoDate: fridayIso,
      entrySource: 'daily_log',
      existingAttendance: {
        id: 'att-leg',
        user_id: 'worker-1',
        date: fridayIso,
        status: 'friday_duty',
        note: '',
        is_holiday_adjustment: false,
      },
    }),
    true
  );
});
