import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type {
  AttendanceRecord,
  HolidayEvent,
  LeaveRequest,
  OvertimeRecord,
  PaySlip,
  WageGrade,
  WorkerProfile,
} from '../types/rmg';
import {
  DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS,
  calculateHourlyOtRate,
  calculateMonthlyPayroll,
  normalizeOvertimeRecord,
  resolveOvertimeEntryPurePay,
} from './calculations';
import { createInitialSeedData } from '../data/rmgReference';
import {
  buildAlternativeHolidayLinks,
  calculateTimeRangeDuration,
  checkOvertimeDutyConflict,
  isOvertimeOnlyDutyForDate,
  isOvertimeOnlyDutyRecord,
  validateGeneralDutyInput,
} from './fridayDutyEngine';
import { buildMonthlyGroupedHistory } from './historyGrouping';
import { classifyCalendarDay } from './leaveHolidayEngine';
import { buildPaySlipMonthSummaries, calculateMonthSalary } from './salaryEngine';
import { buildYearlyReportData } from './yearlyReportEngine';
import { reconcileAppDataForSettlement } from './finalSettlementEngine';
import { DEMO_WORKER_ID } from './authSessionHelpers';

const OWNER = 'user-phase4-owner';
const OTHER = 'user-phase4-other';

const GRADE: WageGrade = {
  id: 'g4',
  grade_name: 'Grade 4',
  grade_name_bn: 'গ্রেড ৪',
  basic_wage: 8114,
  house_rent: 4057,
  medical: 750,
  conveyance: 450,
  food: 1250,
  default_ot_rate: calculateHourlyOtRate(8114, null, 0),
};

const PROFILE: WorkerProfile = {
  id: OWNER,
  full_name: 'Phase 4 Worker',
  worker_id: 'BH-P4-001',
  company_id: 'comp-1',
  branch: 'Dhaka',
  grade_id: 'g4',
  designation: 'operator',
  join_date: '2024-01-01',
  base_salary: 14621,
  attendance_bonus: 500,
  target_bonus: 0,
  festival_bonus: 0,
  dearness_allowance: 0,
  snack_bill_rate: 40,
  night_bill_rate: 100,
  custom_ot_rate: null,
};

const HOURLY_OT_RATE = calculateHourlyOtRate(GRADE.basic_wage, null, 0);

// ============================================================================
// P4-01: Split-shift stored historical OT amount respects daily cap & strips allowances once
// ============================================================================
test('P4-01: resolveOvertimeEntryPurePay prorates historical stored amount under cap without double-counting allowances', () => {
  const recordedHours = 10;
  const cappedHours = 6;
  const storedAtRecorded = Number((recordedHours * HOURLY_OT_RATE + 40 + 100).toFixed(2));

  const resolved = resolveOvertimeEntryPurePay({
    hours: cappedHours,
    recordedHours,
    hourlyOtRate: HOURLY_OT_RATE,
    snackBill: true,
    nightBill: true,
    storedCalculatedAmount: storedAtRecorded,
    snackRate: 40,
    nightRate: 100,
  });

  const expectedPure = Number((cappedHours * HOURLY_OT_RATE).toFixed(2));
  assert.ok(
    Math.abs(resolved.pureOtPay - expectedPure) < 0.05,
    `Expected prorated pure OT ~${expectedPure}, got ${resolved.pureOtPay}`
  );
  assert.equal(resolved.rowAllowances, 140);
  assert.equal(resolved.combinedPay, Number((resolved.pureOtPay + 140).toFixed(2)));
});

test('P4-01: resolveOvertimeEntryPurePay preserves historical stored rate when capped proportionally', () => {
  const historicalRate = 100;
  const recordedHours = 10;
  const cappedHours = 6;
  // Pass a DIFFERENT current grade rate so we verify historical stored rate is preserved
  const resolved = resolveOvertimeEntryPurePay({
    hours: cappedHours,
    recordedHours,
    hourlyOtRate: 120,
    snackBill: false,
    nightBill: false,
    storedCalculatedAmount: historicalRate * recordedHours,
    snackRate: 40,
    nightRate: 100,
  });

  assert.equal(resolved.pureOtPay, 600);
  assert.equal(resolved.combinedPay, 600);
});

test('P4-01: resolveOvertimeEntryPurePay returns 0 pure OT when capped hours is 0', () => {
  const resolved = resolveOvertimeEntryPurePay({
    hours: 0,
    recordedHours: 4,
    hourlyOtRate: HOURLY_OT_RATE,
    snackBill: true,
    nightBill: false,
    storedCalculatedAmount: 4 * HOURLY_OT_RATE + 40,
    snackRate: 40,
    nightRate: 100,
  });

  assert.equal(resolved.pureOtPay, 0);
  assert.equal(resolved.hours, 0);
});

test('P4-01: calculateMonthlyPayroll caps cumulative split-shift OT at 16h/day even with stored calculated_amount', () => {
  const att: AttendanceRecord[] = [
    {
      id: 'a1',
      user_id: OWNER,
      date: '2026-03-02',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
      duty_type: 'normal',
    },
  ];
  const ot: OvertimeRecord[] = [
    {
      id: 'o1',
      user_id: OWNER,
      date: '2026-03-02',
      hours: 10,
      snack_bill: true,
      night_bill: false,
      calculated_amount: Number((10 * HOURLY_OT_RATE + 40).toFixed(2)),
      duty_type: 'regular_ot',
    },
    {
      id: 'o2',
      user_id: OWNER,
      date: '2026-03-02',
      hours: 10,
      snack_bill: false,
      night_bill: true,
      calculated_amount: Number((10 * HOURLY_OT_RATE + 100).toFixed(2)),
      duty_type: 'regular_ot',
    },
  ];

  const payroll = calculateMonthlyPayroll({
    userId: OWNER,
    monthYear: '2026-03',
    profile: PROFILE,
    grade: GRADE,
    attendance: att,
    overtime: ot,
  });

  assert.equal(payroll.recordedOtHours, 20);
  assert.equal(payroll.payableOtHours, DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS);
  assert.equal(payroll.snackBillCount, 1);
  assert.equal(payroll.nightBillCount, 1);
  assert.ok(
    Math.abs(payroll.otAmount - DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS * HOURLY_OT_RATE) < 0.1,
    `Expected capped OT pay ~${DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS * HOURLY_OT_RATE}, got ${payroll.otAmount}`
  );
});

// ============================================================================
// P4-02: Absent day with lingering OT pays 0 OT, 0 bills, 0 OT-only duty days across engines
// ============================================================================
test('P4-02: absent day with lingering OT yields zero OT pay, zero bills, and zero OT-only days across all engines', () => {
  const attendance: AttendanceRecord[] = [
    {
      id: 'a-present',
      user_id: OWNER,
      date: '2026-03-01',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
      duty_type: 'normal',
    },
    {
      id: 'a-absent',
      user_id: OWNER,
      date: '2026-03-02',
      status: 'absent',
      note: 'Absent',
      is_holiday_adjustment: false,
      duty_type: 'normal',
    },
  ];
  const overtime: OvertimeRecord[] = [
    {
      id: 'o-absent-linger',
      user_id: OWNER,
      date: '2026-03-02',
      hours: 5,
      snack_bill: true,
      night_bill: true,
      calculated_amount: Number((5 * HOURLY_OT_RATE + 140).toFixed(2)),
      duty_type: 'overtime_duty',
    },
  ];

  const payroll = calculateMonthlyPayroll({
    userId: OWNER,
    monthYear: '2026-03',
    profile: PROFILE,
    grade: GRADE,
    attendance,
    overtime,
  });
  assert.equal(payroll.recordedOtHours, 0);
  assert.equal(payroll.payableOtHours, 0);
  assert.equal(payroll.otAmount, 0);
  assert.equal(payroll.snackBillCount, 0);
  assert.equal(payroll.nightBillCount, 0);
  assert.equal(payroll.fridayOvertimeDutyDays, 0);

  const salary = calculateMonthSalary(OWNER, 3, 2026, {
    profile: PROFILE,
    grade: GRADE,
    attendance,
    overtime,
  });
  assert.equal(salary.otHours, 0);
  assert.equal(salary.otAmount, 0);
  assert.equal(salary.allowances, 0);

  const history = buildMonthlyGroupedHistory({
    attendance,
    overtime,
    grade: GRADE,
    ownerUserId: OWNER,
    profile: PROFILE,
  });
  const march = history.find((g) => g.monthYear === '2026-03');
  assert.ok(march);
  assert.equal(march.totalOtHours, 0);
  assert.equal(march.fridayOvertimeOnlyCount, 0);
  const absentLog = march.logs.find((l) => l.date === '2026-03-02');
  assert.ok(absentLog);
  assert.equal(absentLog.payableOtHours, 0);
  assert.equal(absentLog.breakdown.otComponent, 0);

  const settlement = reconcileAppDataForSettlement({
    profile: PROFILE,
    grade: GRADE,
    attendance,
    overtime,
    leaves: [],
    holidayEvents: [],
    leaveAdjustments: [],
    paySlips: [],
    joinDate: '2024-01-01',
    separationDate: '2026-03-31',
    userId: OWNER,
  });
  assert.equal(settlement.lifetimeStats.totalOtHours, 0);
  assert.equal(settlement.lifetimeStats.snackCount, 0);
  assert.equal(settlement.lifetimeStats.nightCount, 0);
  assert.equal(settlement.lifetimeStats.totalOtAndBillPay, 0);
  const marchUnpaid = settlement.unpaid.unpaidMonths.find((m) => m.monthYear === '2026-03');
  assert.ok(marchUnpaid);
  assert.equal(marchUnpaid.otHours, 0);
  assert.equal(marchUnpaid.snackNightPay, 0);
});

test('P4-02: reconcileAppDataForSettlement enforces cumulative daily 16h payable cap on split-shift OT', () => {
  const attendance: AttendanceRecord[] = [
    {
      id: 'a1',
      user_id: OWNER,
      date: '2026-03-05',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
      duty_type: 'normal',
    },
  ];
  const overtime: OvertimeRecord[] = [
    {
      id: 'o1',
      user_id: OWNER,
      date: '2026-03-05',
      hours: 12,
      snack_bill: true,
      night_bill: false,
      calculated_amount: Number((12 * HOURLY_OT_RATE + 40).toFixed(2)),
      duty_type: 'regular_ot',
    },
    {
      id: 'o2',
      user_id: OWNER,
      date: '2026-03-05',
      hours: 8,
      snack_bill: false,
      night_bill: true,
      calculated_amount: Number((8 * HOURLY_OT_RATE + 100).toFixed(2)),
      duty_type: 'regular_ot',
    },
  ];

  const settlement = reconcileAppDataForSettlement({
    profile: PROFILE,
    grade: GRADE,
    attendance,
    overtime,
    leaves: [],
    holidayEvents: [],
    leaveAdjustments: [],
    paySlips: [],
    joinDate: '2024-01-01',
    separationDate: '2026-03-31',
    userId: OWNER,
  });

  // Recorded hours kept in lifetimeStats, payable hours capped at 16h in unpaidMonths & pay
  assert.equal(settlement.lifetimeStats.totalOtHours, 20);
  const expectedCappedPay = Number((DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS * HOURLY_OT_RATE + 140).toFixed(2));
  assert.ok(
    Math.abs(settlement.lifetimeStats.totalOtAndBillPay - expectedCappedPay) < 0.1,
    `Expected capped settlement OT+bill ~${expectedCappedPay}, got ${settlement.lifetimeStats.totalOtAndBillPay}`
  );
  const march = settlement.unpaid.unpaidMonths.find((m) => m.monthYear === '2026-03');
  assert.ok(march);
  assert.equal(march.otHours, DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS);
});

// ============================================================================
// P4-03: buildMonthlyGroupedHistory dedupes attendance, aggregates OT, scopes owner, caps daily OT
// ============================================================================
test('P4-03: buildMonthlyGroupedHistory aggregates split-shift OT, dedupes attendance, excludes foreign owner rows, and caps payable hours', () => {
  const attendance: AttendanceRecord[] = [
    {
      id: 'a-old',
      user_id: OWNER,
      date: '2026-04-02',
      status: 'absent',
      note: 'old',
      is_holiday_adjustment: false,
      created_at: '2026-04-02T08:00:00Z',
    },
    {
      id: 'a-new',
      user_id: OWNER,
      date: '2026-04-02',
      status: 'present',
      note: 'new',
      is_holiday_adjustment: false,
      created_at: '2026-04-02T12:00:00Z',
    },
    {
      id: 'a-foreign',
      user_id: OTHER,
      date: '2026-04-03',
      status: 'present',
      note: 'foreign',
      is_holiday_adjustment: false,
    },
  ];
  const overtime: OvertimeRecord[] = [
    {
      id: 'o1',
      user_id: OWNER,
      date: '2026-04-02',
      hours: 10,
      snack_bill: true,
      night_bill: false,
      calculated_amount: Number((10 * HOURLY_OT_RATE + 40).toFixed(2)),
      duty_type: 'regular_ot',
    },
    {
      id: 'o2',
      user_id: OWNER,
      date: '2026-04-02',
      hours: 9,
      snack_bill: false,
      night_bill: true,
      calculated_amount: Number((9 * HOURLY_OT_RATE + 100).toFixed(2)),
      duty_type: 'regular_ot',
    },
    {
      id: 'o-foreign',
      user_id: OTHER,
      date: '2026-04-03',
      hours: 4,
      snack_bill: true,
      night_bill: false,
      calculated_amount: 500,
      duty_type: 'overtime_duty',
    },
  ];

  const groups = buildMonthlyGroupedHistory({
    attendance,
    overtime,
    grade: GRADE,
    ownerUserId: OWNER,
    profile: PROFILE,
  });

  assert.equal(groups.length, 1);
  const april = groups[0];
  assert.equal(april.monthYear, '2026-04');
  assert.equal(april.logs.length, 1, 'Foreign owner row must be excluded');
  const day = april.logs[0];
  assert.equal(day.att?.id, 'a-new', 'Newest attendance record must win dedupe');
  assert.equal(day.otEntries?.length, 2);
  assert.equal(day.recordedOtHours, 19);
  assert.equal(day.payableOtHours, DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS);
  assert.equal(day.ot?.hours, 19);
});

// ============================================================================
// P4-06: fridayDutyEngine invariants
// ============================================================================
test('P4-06: isOvertimeOnlyDutyRecord and isOvertimeOnlyDutyForDate return false when attendance exists (including absent)', () => {
  const ot: OvertimeRecord = {
    id: 'o1',
    user_id: OWNER,
    date: '2026-05-01',
    hours: 4,
    snack_bill: false,
    night_bill: false,
    calculated_amount: 300,
    duty_type: 'overtime_duty',
  };
  const absentAtt: AttendanceRecord = {
    id: 'a1',
    user_id: OWNER,
    date: '2026-05-01',
    status: 'absent',
    note: '',
    is_holiday_adjustment: false,
    duty_type: 'normal',
  };

  assert.equal(isOvertimeOnlyDutyRecord(ot, null), true);
  assert.equal(isOvertimeOnlyDutyRecord(ot, absentAtt), false);
  assert.equal(isOvertimeOnlyDutyForDate([ot], null), true);
  assert.equal(isOvertimeOnlyDutyForDate([ot], absentAtt), false);
});

test('P4-06: calculateTimeRangeDuration rejects zero-length range and computes overnight + break correctly', () => {
  const zeroRange = calculateTimeRangeDuration({ startTime: '08:00', endTime: '08:00', breakMinutes: 0 });
  assert.equal(zeroRange.isValid, false);
  assert.equal(zeroRange.hours, 0);

  const overnight = calculateTimeRangeDuration({ startTime: '22:00', endTime: '02:00', breakMinutes: 30 });
  assert.equal(overnight.isValid, true);
  assert.equal(overnight.spansMidnight, true);
  assert.equal(overnight.netMinutes, 210);
  assert.equal(overnight.hours, 3.5);
});

test('P4-06: buildAlternativeHolidayLinks, validateGeneralDutyInput, and checkOvertimeDutyConflict enforce owner scoping & surface conflicts', () => {
  const records: AttendanceRecord[] = [
    {
      id: 'w1',
      user_id: OWNER,
      date: '2026-05-01',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
      duty_type: 'general_duty',
      alternative_holiday_date: '2026-05-05',
      holiday_reason: 'Factory shift',
    },
    {
      id: 'w2',
      user_id: OWNER,
      date: '2026-05-08',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
      duty_type: 'general_duty',
      alternative_holiday_date: '2026-05-05',
      holiday_reason: 'Duplicate alt holiday',
    },
    {
      id: 'w-foreign',
      user_id: OTHER,
      date: '2026-05-15',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
      duty_type: 'general_duty',
      alternative_holiday_date: '2026-05-18',
      holiday_reason: 'Other worker',
    },
  ];

  const links = buildAlternativeHolidayLinks(records, '2026-05-20', OWNER);
  assert.equal(links.links.length, 2, 'Foreign owner general duty link must be ignored');
  assert.equal(links.conflicts.length, 1, 'Duplicate alternative holiday date must be reported');
  assert.equal(links.conflicts[0].holidayDate, '2026-05-05');

  const val = validateGeneralDutyInput({
    workDate: '2026-05-22',
    alternativeHolidayDate: '2026-05-18',
    attendance: records,
    overtime: [],
    ownerUserId: OWNER,
  });
  assert.equal(val.holidayConflictWith, null, 'Foreign owner link must not trigger conflict');

  const foreignAtt: AttendanceRecord[] = [
    {
      id: 'af',
      user_id: OTHER,
      date: '2026-05-22',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
      duty_type: 'general_duty',
    },
  ];
  const otConflict = checkOvertimeDutyConflict({
    workDate: '2026-05-22',
    attendance: foreignAtt,
    overtime: [],
    ownerUserId: OWNER,
  });
  assert.equal(
    otConflict.hasExistingGeneralOrAttendance,
    false,
    'Foreign owner attendance must not trigger OT conflict'
  );
});

// ============================================================================
// P4-08: classifyCalendarDay precedence
// ============================================================================
test('P4-08: classifyCalendarDay prioritizes absent over lingering OT, festival over government holiday, excludes cancelled holidays, and respects weekly_off_override', () => {
  const absentAtt: AttendanceRecord = {
    id: 'a1',
    user_id: OWNER,
    date: '2026-03-26',
    status: 'absent',
    note: '',
    is_holiday_adjustment: false,
    duty_type: 'normal',
  };
  const lingeringOt: OvertimeRecord = {
    id: 'o1',
    user_id: OWNER,
    date: '2026-03-26',
    hours: 3,
    snack_bill: false,
    night_bill: false,
    calculated_amount: 200,
    duty_type: 'overtime_duty',
  };
  assert.equal(
    classifyCalendarDay({ isoDate: '2026-03-26', att: absentAtt, otEntries: [lingeringOt] }),
    'absent'
  );

  const festivalEvent: HolidayEvent = {
    id: 'h-fest',
    user_id: OWNER,
    date: '2026-03-26',
    name_en: 'Eid-ul-Fitr',
    name_bn: 'ঈদুল ফিতর',
    event_type: 'festival_holiday',
    is_paid: true,
    status: 'active',
    effective_year: 2026,
  };
  const govtEvent: HolidayEvent = {
    id: 'h-govt',
    user_id: OWNER,
    date: '2026-03-26',
    name_en: 'Independence Day',
    name_bn: 'স্বাধীনতা দিবস',
    event_type: 'government_holiday',
    is_paid: true,
    status: 'active',
    effective_year: 2026,
  };
  assert.equal(
    classifyCalendarDay({
      isoDate: '2026-03-26',
      holidayEventsForDate: [govtEvent, festivalEvent],
    }),
    'festival_holiday'
  );

  assert.equal(
    classifyCalendarDay({
      isoDate: '2026-03-26',
      holidayEventsForDate: [{ ...festivalEvent, status: 'cancelled' }],
    }),
    'none'
  );

  const weeklyOffOverride: HolidayEvent = {
    id: 'h-override',
    user_id: OWNER,
    date: '2026-03-25', // Wednesday
    name_en: 'Shifted weekly off',
    name_bn: 'পরিবর্তিত সাপ্তাহিক ছুটি',
    event_type: 'weekly_off_override',
    is_paid: true,
    status: 'active',
    effective_year: 2026,
  };
  assert.equal(
    classifyCalendarDay({
      isoDate: '2026-03-25',
      holidayEventsForDate: [weeklyOffOverride],
      weeklyOffDay: 5,
    }),
    'weekly_off'
  );
});

// ============================================================================
// P4-09: BLA Sec. 118(3) festival holiday breakdown exposed separately without double-counting
// ============================================================================
test('P4-09: BLA Sec. 118(3) festival holiday breakdown is exposed separately without double-counting holidayDutyBonus', () => {
  const attendance: AttendanceRecord[] = [
    {
      id: 'a-fest',
      user_id: OWNER,
      date: '2026-03-20',
      status: 'holiday_duty',
      note: 'Eid duty',
      is_holiday_adjustment: false,
      duty_type: 'holiday_duty',
    },
  ];
  const holidayEvents: HolidayEvent[] = [
    {
      id: 'h-fest',
      user_id: OWNER,
      date: '2026-03-20',
      name_en: 'Eid-ul-Fitr',
      name_bn: 'ঈদুল ফিতর',
      event_type: 'festival_holiday',
      is_paid: true,
      status: 'active',
      effective_year: 2026,
    },
  ];

  const payroll = calculateMonthlyPayroll({
    userId: OWNER,
    monthYear: '2026-03',
    profile: PROFILE,
    grade: GRADE,
    attendance,
    overtime: [],
    holidayEvents,
  });

  assert.equal(payroll.festivalHolidayDutyDays, 1);
  assert.equal(payroll.festivalHolidaySubstituteHolidaysEarned, 1);
  assert.equal(payroll.festivalHolidayCompensatoryWageDays, 2);
  const expectedOneDayWage = Number((GRADE.basic_wage / 30).toFixed(2));
  const expectedTwoDayWage = Number(((GRADE.basic_wage / 30) * 2).toFixed(2));
  assert.equal(payroll.holidayDutyBonus, expectedOneDayWage);
  assert.equal(payroll.festivalHolidayCompensatoryWageEstimate, expectedTwoDayWage);
  // netSalary must include legacy holidayDutyBonus ONCE and MUST NOT double-add festivalHolidayCompensatoryWageEstimate
  assert.equal(payroll.netSalary, Number((payroll.grossBaseSalary + payroll.holidayDutyBonus + payroll.attendanceBonusEarned).toFixed(2)));

  const salary = calculateMonthSalary(OWNER, 3, 2026, {
    profile: PROFILE,
    grade: GRADE,
    attendance,
    overtime: [],
    holidayEvents,
  });
  assert.equal(salary.festivalHolidaySubstituteHolidaysEarned, 1);
  assert.equal(salary.festivalHolidayCompensatoryWageDays, 2);
  assert.equal(salary.festivalHolidayCompensatoryWageEstimate, expectedTwoDayWage);
  // Payslip uses zero_absence_and_min_present (26+ days); live monthly projection uses zero_absence by default.
  assert.equal(salary.netPay, Number((payroll.netSalary - payroll.attendanceBonusEarned).toFixed(2)));
});

// ============================================================================
// P4-10 & Cross-screen parity + Locked payslip immutability + Demo Mode isolation
// ============================================================================
test('P4-10: cross-screen parity across Dashboard payroll, Salary summary/detail, and Yearly report with custom weeklyOffDay', () => {
  const attendance: AttendanceRecord[] = [
    {
      id: 'a1',
      user_id: OWNER,
      date: '2026-06-05',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
      duty_type: 'normal',
    },
  ];
  const overtime: OvertimeRecord[] = [
    {
      id: 'o1',
      user_id: OWNER,
      date: '2026-06-05',
      hours: 3,
      snack_bill: true,
      night_bill: false,
      calculated_amount: Number((3 * HOURLY_OT_RATE + 40).toFixed(2)),
      duty_type: 'regular_ot',
    },
  ];
  const leaves: LeaveRequest[] = [];
  const holidayEvents: HolidayEvent[] = [];

  const dash = calculateMonthlyPayroll({
    userId: OWNER,
    monthYear: '2026-06',
    profile: PROFILE,
    grade: GRADE,
    attendance,
    overtime,
    leaves,
    holidayEvents,
    weeklyOffDay: 4, // Thursday custom weekly off
  });
  const salDetail = calculateMonthSalary(OWNER, 6, 2026, {
    profile: PROFILE,
    grade: GRADE,
    attendance,
    overtime,
    leaves,
    holidayEvents,
    weeklyOffDay: 4,
  });
  const salList = buildPaySlipMonthSummaries({
    userId: OWNER,
    selectedYear: 2026,
    currentMonthYear: '2026-06',
    profile: PROFILE,
    grade: GRADE,
    attendance,
    overtime,
    leaves,
    holidayEvents,
    weeklyOffDay: 4,
    paySlips: [],
  }).find((m) => m.monthYear === '2026-06');
  const yearly = buildYearlyReportData({
    userId: OWNER,
    year: 2026,
    profile: PROFILE,
    grade: GRADE,
    attendance,
    overtime,
    leaves,
    holidayEvents,
    weeklyOffDay: 4,
    paySlips: [],
    language: 'en',
  }).months.find((m) => m.monthYear === '2026-06');

  assert.equal(salDetail.holidayDutyBonus, dash.holidayDutyBonus);
  assert.equal(salDetail.otHours, dash.payableOtHours);
  assert.equal(salDetail.otAmount, dash.otAmount);
  assert.equal(salDetail.allowances, dash.otBillsPay);
  // Under default live projection (zero_absence) vs payslip (zero_absence_and_min_present),
  // the only difference on 1 logged day is the attendance bonus (500).
  assert.equal(salDetail.netPay, Number((dash.netSalary - dash.attendanceBonusEarned).toFixed(2)));
  assert.ok(salList);
  assert.equal(salList.estimatedNet, salDetail.netPay);
  assert.equal(salList.otHours, dash.payableOtHours);
  assert.ok(yearly);
  assert.equal(yearly.netSalary, salDetail.netPay);
  assert.equal(yearly.otHours, dash.payableOtHours);

  // Locked payslip remains immutable in summaries & yearly report
  const lockedSlip: PaySlip = {
    id: 'ps-locked',
    user_id: OWNER,
    month_year: '2026-06',
    basic_salary: 14621,
    ot_amount: 999,
    allowances: 120,
    festival_bonus: 0,
    attendance_bonus: 500,
    target_bonus: 0,
    advance_deduction: 0,
    other_deduction: 0,
    deductions: 0,
    net_salary: 16240,
    ot_hours: 12,
    present_days: 26,
    absent_days: 0,
    locked: true,
  };
  const lockedSummary = buildPaySlipMonthSummaries({
    userId: OWNER,
    selectedYear: 2026,
    currentMonthYear: '2026-06',
    profile: PROFILE,
    grade: GRADE,
    attendance,
    overtime,
    leaves,
    holidayEvents,
    weeklyOffDay: 4,
    paySlips: [lockedSlip],
  }).find((m) => m.monthYear === '2026-06');
  assert.equal(lockedSummary?.isLocked, true);
  assert.equal(lockedSummary?.estimatedNet, 16240);
  assert.equal(lockedSummary?.otHours, 12);

  // Demo worker ID stays strictly isolated from real owner rows
  const demoPayroll = calculateMonthlyPayroll({
    userId: DEMO_WORKER_ID,
    monthYear: '2026-06',
    profile: { ...PROFILE, id: DEMO_WORKER_ID },
    grade: GRADE,
    attendance,
    overtime,
  });
  assert.equal(demoPayroll.presentDays, 0);
  assert.equal(demoPayroll.payableOtHours, 0);
});

// ============================================================================
// P4-04 / P4-05 / P4-07 / P4-11: Static source contract assertions
// ============================================================================
test('P4-04/P4-05/P4-11: AppContext shares daylog:${date} mutex and enforces belongsToOwner across day-log and savePaySlip mutations', () => {
  const src = readFileSync(resolve(process.cwd(), 'src/context/AppContext.tsx'), 'utf8');
  assert.equal(src.includes('daylog-delete:'), false, 'deleteDayLog must not use a separate mutex key');
  const sharedMutexMatches = src.match(/runExclusive\(`daylog:\$\{/g) ?? [];
  assert.ok(sharedMutexMatches.length >= 4, `Expected >= 4 shared daylog mutex guards, found ${sharedMutexMatches.length}`);
  assert.ok(
    src.includes('const ownedPaySlips = curState.paySlips.filter((p) => belongsToOwner(p.user_id, userId));'),
    'savePaySlip must scope lock check to owned payslips'
  );
});

test('P4-07: DailyLogBottomSheet passes holiday_duty dutyType and ownerUserId scoping', () => {
  const src = readFileSync(resolve(process.cwd(), 'src/components/DailyLogBottomSheet.tsx'), 'utf8');
  assert.ok(
    src.includes("dutyType: activeChoiceMeta.status === 'holiday_duty' ? 'holiday_duty' : 'normal'"),
    'DailyLogBottomSheet must send dutyType: holiday_duty for holiday_duty status'
  );
  assert.ok(src.includes('ownerUserId = user?.id ?? profile.id'));
  assert.ok(src.includes('buildAlternativeHolidayLinks(attendance, todayIso, ownerUserId)'));
  assert.ok(src.includes('[attendance, entrySource, leavePolicy.weekly_off_day, overtime, ownerUserId]'));
});

// ============================================================================
// P4-12: Historical OT Rate + Snack/Night Allowance Reconciliation (Tests A–J)
// ============================================================================
const P412_CURRENT_PROFILE: WorkerProfile = {
  ...PROFILE,
  custom_ot_rate: 120,
  snack_bill_rate: 40,
  night_bill_rate: 100,
};

test('P4-12 Test A: historical rate (৳100/h) vs current rate (৳120/h) with both allowances returns ৳1,140, not ৳1,280', () => {
  const res = resolveOvertimeEntryPurePay({
    hours: 10,
    recordedHours: 10,
    hourlyOtRate: 120,
    snackBill: true,
    nightBill: true,
    storedCalculatedAmount: 1140, // 10 * 100 + 40 + 100
    snackRate: 40,
    nightRate: 100,
  });

  assert.equal(res.pureOtPay, 1000);
  assert.equal(res.snackAllowance, 40);
  assert.equal(res.nightAllowance, 100);
  assert.equal(res.rowAllowances, 140);
  assert.equal(res.combinedPay, 1140);
});

test('P4-12 Test B: historical rate split entries (20h recorded) capped at 16h/day prorates historical pure OT cleanly', () => {
  const att: AttendanceRecord[] = [
    {
      id: 'p412-att-b',
      user_id: OWNER,
      date: '2026-07-02',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
      duty_type: 'normal',
    },
  ];
  const ot: OvertimeRecord[] = [
    {
      id: 'p412-ot-b1',
      user_id: OWNER,
      date: '2026-07-02',
      hours: 10,
      snack_bill: true,
      night_bill: true,
      calculated_amount: 1140, // 10 * 100 + 40 + 100
      duty_type: 'regular_ot',
    },
    {
      id: 'p412-ot-b2',
      user_id: OWNER,
      date: '2026-07-02',
      hours: 10,
      snack_bill: true,
      night_bill: false,
      calculated_amount: 1040, // 10 * 100 + 40 -> capped to 6h => pure 600 + 40 snack
      duty_type: 'regular_ot',
    },
  ];

  const payroll = calculateMonthlyPayroll({
    userId: OWNER,
    monthYear: '2026-07',
    profile: P412_CURRENT_PROFILE,
    grade: GRADE,
    attendance: att,
    overtime: ot,
  });

  assert.equal(payroll.recordedOtHours, 20);
  assert.equal(payroll.payableOtHours, 16);
  assert.equal(payroll.otAmount, 1600);
  assert.equal(payroll.otBillsPay, 180); // 2 snacks (80) + 1 night (100)
});

test('P4-12 Test C: historical rate with Snack allowance only does not double-count Snack', () => {
  const res = resolveOvertimeEntryPurePay({
    hours: 10,
    recordedHours: 10,
    hourlyOtRate: 120,
    snackBill: true,
    nightBill: false,
    storedCalculatedAmount: 1040, // 10 * 100 + 40
    snackRate: 40,
    nightRate: 100,
  });

  assert.equal(res.pureOtPay, 1000);
  assert.equal(res.rowAllowances, 40);
  assert.equal(res.combinedPay, 1040);
});

test('P4-12 Test D: historical rate with Night allowance only does not double-count Night', () => {
  const res = resolveOvertimeEntryPurePay({
    hours: 10,
    recordedHours: 10,
    hourlyOtRate: 120,
    snackBill: false,
    nightBill: true,
    storedCalculatedAmount: 1100, // 10 * 100 + 100
    snackRate: 40,
    nightRate: 100,
  });

  assert.equal(res.pureOtPay, 1000);
  assert.equal(res.rowAllowances, 100);
  assert.equal(res.combinedPay, 1100);
});

test('P4-12 Test E: historical rate with no allowances preserves exact historical pure OT', () => {
  const res = resolveOvertimeEntryPurePay({
    hours: 10,
    recordedHours: 10,
    hourlyOtRate: 120,
    snackBill: false,
    nightBill: false,
    storedCalculatedAmount: 1000, // 10 * 100
    snackRate: 40,
    nightRate: 100,
  });

  assert.equal(res.pureOtPay, 1000);
  assert.equal(res.rowAllowances, 0);
  assert.equal(res.combinedPay, 1000);
});

test('P4-12 Test F: current-rate stored records keep exact calculation (combined and legacy pure-OT-only)', () => {
  const combined = resolveOvertimeEntryPurePay({
    hours: 10,
    recordedHours: 10,
    hourlyOtRate: 120,
    snackBill: true,
    nightBill: true,
    storedCalculatedAmount: 1340, // 10 * 120 + 40 + 100
    snackRate: 40,
    nightRate: 100,
  });
  assert.equal(combined.pureOtPay, 1200);
  assert.equal(combined.rowAllowances, 140);
  assert.equal(combined.combinedPay, 1340);

  // Legacy pure-OT-only format explicitly tagged with metadata flag (e.g., salaryEngine.test.ts Case B)
  const legacyPure = resolveOvertimeEntryPurePay({
    hours: 8,
    recordedHours: 8,
    hourlyOtRate: 64.42,
    snackBill: true,
    nightBill: true,
    storedCalculatedAmount: 515.36, // 8 * 64.42 (no allowances included)
    snapshotHourlyOtRate: 64.42,
    snapshotAllowancePay: 0,
    calculatedAmountIncludesAllowances: false,
    snackRate: 40,
    nightRate: 100,
  });
  assert.equal(legacyPure.pureOtPay, 515.36);
  assert.equal(legacyPure.rowAllowances, 140);
  assert.equal(legacyPure.combinedPay, 655.36);
});

test('P4-12 Test G: zero payable hours yields zero pure OT and never bypasses the cap', () => {
  const cappedToZero = resolveOvertimeEntryPurePay({
    hours: 0,
    recordedHours: 4,
    hourlyOtRate: 120,
    snackBill: true,
    nightBill: false,
    storedCalculatedAmount: 440,
    snackRate: 40,
    nightRate: 100,
  });
  assert.equal(cappedToZero.pureOtPay, 0);
  assert.equal(cappedToZero.combinedPay, 40);

  const zeroBoth = resolveOvertimeEntryPurePay({
    hours: 0,
    recordedHours: 0,
    hourlyOtRate: 120,
    snackBill: false,
    nightBill: false,
    storedCalculatedAmount: 500,
    snackRate: 40,
    nightRate: 100,
  });
  assert.equal(zeroBoth.pureOtPay, 0);
  assert.equal(zeroBoth.combinedPay, 0);
});

test('P4-12 Test H: missing, null, NaN, or negative storedCalculatedAmount safely falls back to current rate', () => {
  for (const invalid of [undefined, null, 0, Number.NaN, -250]) {
    const res = resolveOvertimeEntryPurePay({
      hours: 5,
      recordedHours: 5,
      hourlyOtRate: 120,
      snackBill: true,
      nightBill: false,
      storedCalculatedAmount: invalid as number | null | undefined,
      snackRate: 40,
      nightRate: 100,
    });
    assert.equal(res.pureOtPay, 600);
    assert.equal(res.rowAllowances, 40);
    assert.equal(res.combinedPay, 640);
  }
});

test('P4-12 Test I: single canonical (user_id, date) row and split-shift legacy rows remain consistent under Model A', () => {
  const att: AttendanceRecord[] = [
    {
      id: 'p412-att-i',
      user_id: OWNER,
      date: '2026-07-05',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
      duty_type: 'normal',
    },
  ];
  const canonicalRow: OvertimeRecord[] = [
    {
      id: 'p412-ot-canon',
      user_id: OWNER,
      date: '2026-07-05',
      hours: 10,
      snack_bill: true,
      night_bill: true,
      calculated_amount: 1140, // 10 * 100 + 140
      duty_type: 'regular_ot',
    },
  ];
  const splitRows: OvertimeRecord[] = [
    {
      id: 'p412-ot-s1',
      user_id: OWNER,
      date: '2026-07-05',
      hours: 6,
      snack_bill: true,
      night_bill: false,
      calculated_amount: 640, // 6 * 100 + 40
      duty_type: 'regular_ot',
    },
    {
      id: 'p412-ot-s2',
      user_id: OWNER,
      date: '2026-07-05',
      hours: 4,
      snack_bill: false,
      night_bill: true,
      calculated_amount: 500, // 4 * 100 + 100
      duty_type: 'regular_ot',
    },
  ];

  const pCanon = calculateMonthlyPayroll({
    userId: OWNER,
    monthYear: '2026-07',
    profile: P412_CURRENT_PROFILE,
    grade: GRADE,
    attendance: att,
    overtime: canonicalRow,
  });
  const pSplit = calculateMonthlyPayroll({
    userId: OWNER,
    monthYear: '2026-07',
    profile: P412_CURRENT_PROFILE,
    grade: GRADE,
    attendance: att,
    overtime: splitRows,
  });

  assert.equal(pSplit.payableOtHours, pCanon.payableOtHours);
  assert.equal(pSplit.otAmount, pCanon.otAmount);
  assert.equal(pSplit.otBillsPay, pCanon.otBillsPay);
  assert.equal(pSplit.otAmount, 1000);
  assert.equal(pSplit.otBillsPay, 140);
});

test('P4-12 Test J: cross-engine parity for historical OT rate + allowances across all 6 engines', () => {
  const attendance: AttendanceRecord[] = [
    {
      id: 'p412-att-j',
      user_id: OWNER,
      date: '2026-08-10',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
      duty_type: 'normal',
    },
  ];
  const overtime: OvertimeRecord[] = [
    {
      id: 'p412-ot-j',
      user_id: OWNER,
      date: '2026-08-10',
      hours: 10,
      snack_bill: true,
      night_bill: true,
      calculated_amount: 1140, // historical ৳100/h * 10 + ৳40 snack + ৳100 night
      duty_type: 'regular_ot',
    },
  ];

  // 1. calculateMonthlyPayroll
  const payroll = calculateMonthlyPayroll({
    userId: OWNER,
    monthYear: '2026-08',
    profile: P412_CURRENT_PROFILE,
    grade: GRADE,
    attendance,
    overtime,
  });
  assert.equal(payroll.payableOtHours, 10);
  assert.equal(payroll.otAmount, 1000);
  assert.equal(payroll.otBillsPay, 140);

  // 2. calculateMonthSalary
  const salary = calculateMonthSalary(OWNER, 8, 2026, {
    profile: P412_CURRENT_PROFILE,
    grade: GRADE,
    attendance,
    overtime,
  });
  assert.equal(salary.otHours, 10);
  assert.equal(salary.otAmount, 1000);
  assert.equal(salary.allowances, 140);

  // 3. buildPaySlipMonthSummaries
  const summary = buildPaySlipMonthSummaries({
    userId: OWNER,
    selectedYear: 2026,
    currentMonthYear: '2026-08',
    profile: P412_CURRENT_PROFILE,
    grade: GRADE,
    attendance,
    overtime,
    paySlips: [],
  }).find((m) => m.monthYear === '2026-08');
  assert.ok(summary);
  assert.equal(summary.otHours, 10);
  assert.equal(summary.estimatedNet, salary.netPay);

  // 4. buildYearlyReportData
  const yearly = buildYearlyReportData({
    userId: OWNER,
    year: 2026,
    profile: P412_CURRENT_PROFILE,
    grade: GRADE,
    attendance,
    overtime,
    paySlips: [],
    language: 'en',
  }).months.find((m) => m.monthYear === '2026-08');
  assert.ok(yearly);
  assert.equal(yearly.otHours, 10);
  assert.equal(yearly.otAmount, 1000);
  assert.equal(yearly.allowances, 140);
  assert.equal(yearly.otAndAllowances, 1140);

  // 5. buildMonthlyGroupedHistory
  const history = buildMonthlyGroupedHistory({
    attendance,
    overtime,
    grade: GRADE,
    ownerUserId: OWNER,
    profile: P412_CURRENT_PROFILE,
  }).find((g) => g.monthYear === '2026-08');
  assert.ok(history);
  assert.equal(history.totalOtHours, 10);
  assert.equal(history.logs[0].payableOtHours, 10);
  assert.equal(history.logs[0].breakdown.otComponent, 1140);

  // 6. reconcileAppDataForSettlement
  const settlement = reconcileAppDataForSettlement({
    profile: P412_CURRENT_PROFILE,
    grade: GRADE,
    attendance,
    overtime,
    leaves: [],
    holidayEvents: [],
    leaveAdjustments: [],
    paySlips: [],
    joinDate: '2024-01-01',
    separationDate: '2026-08-31',
    userId: OWNER,
  });
  assert.equal(settlement.lifetimeStats.totalOtHours, 10);
  assert.equal(settlement.lifetimeStats.totalOtAndBillPay, 1140);
  const augUnpaid = settlement.unpaid.unpaidMonths.find((m) => m.monthYear === '2026-08');
  assert.ok(augUnpaid);
  assert.equal(augUnpaid.otHours, 10);
  assert.equal(augUnpaid.snackNightPay, 140);
});

// ============================================================================
// P4-13: Persisted Historical OT Rate & Allowance Snapshot Metadata
// ============================================================================
test('P4-13 Test 1: explicit combined metadata (true) preserves historical rate and strips snapshot allowance_pay without double-counting', () => {
  const res = resolveOvertimeEntryPurePay({
    hours: 10,
    recordedHours: 10,
    hourlyOtRate: 120,
    snackBill: true,
    nightBill: true,
    storedCalculatedAmount: 1140,
    snapshotHourlyOtRate: 100,
    snapshotAllowancePay: 140,
    calculatedAmountIncludesAllowances: true,
    snackRate: 60, // changed current rate must NOT override snapshot allowance_pay
    nightRate: 150,
  });
  assert.equal(res.pureOtPay, 1000);
  assert.equal(res.rowAllowances, 140);
  assert.equal(res.snackAllowance + res.nightAllowance, 140);
  assert.equal(res.combinedPay, 1140);
});

test('P4-13 Test 2: explicit pure-OT-only metadata (false) with different historical rate never subtracts allowances', () => {
  const res = resolveOvertimeEntryPurePay({
    hours: 10,
    recordedHours: 10,
    hourlyOtRate: 120,
    snackBill: true,
    nightBill: true,
    storedCalculatedAmount: 1000,
    snapshotHourlyOtRate: 100,
    snapshotAllowancePay: 0,
    calculatedAmountIncludesAllowances: false,
    snackRate: 40,
    nightRate: 100,
  });
  assert.equal(res.pureOtPay, 1000);
  assert.equal(res.snackAllowance, 40);
  assert.equal(res.nightAllowance, 100);
  assert.equal(res.rowAllowances, 140);
  assert.equal(res.combinedPay, 1140);
});

test('P4-13 Test 3: explicit pure-OT-only metadata (false) preserves lower historical rate (2h * 75 + 40 = 190)', () => {
  const res = resolveOvertimeEntryPurePay({
    hours: 2,
    recordedHours: 2,
    hourlyOtRate: 100.96,
    snackBill: true,
    nightBill: false,
    storedCalculatedAmount: 150,
    snapshotHourlyOtRate: 75,
    snapshotAllowancePay: 0,
    calculatedAmountIncludesAllowances: false,
    snackRate: 40,
    nightRate: 100,
  });
  assert.equal(res.pureOtPay, 150);
  assert.equal(res.rowAllowances, 40);
  assert.equal(res.combinedPay, 190);
});

test('P4-13 Test 4: legacy null/undefined metadata matching current-rate pure OT (1200 === 10 * 120) is NOT misclassified as pure-OT-only', () => {
  for (const metaFlag of [null, undefined] as const) {
    const res = resolveOvertimeEntryPurePay({
      hours: 10,
      recordedHours: 10,
      hourlyOtRate: 120,
      snackBill: true,
      nightBill: true,
      storedCalculatedAmount: 1200, // historical 106/h * 10 + 140 = 1200, coincidentally equal to 10 * 120
      snapshotHourlyOtRate: null,
      snapshotAllowancePay: null,
      calculatedAmountIncludesAllowances: metaFlag,
      snackRate: 40,
      nightRate: 100,
    });
    assert.equal(res.pureOtPay, 1060);
    assert.equal(res.rowAllowances, 140);
    assert.equal(res.combinedPay, 1200);
  }
});

test('P4-13 Test 5: legacy null metadata with snack-only, night-only, and no-allowance rows follows canonical combined format', () => {
  const snackOnly = resolveOvertimeEntryPurePay({
    hours: 5,
    recordedHours: 5,
    hourlyOtRate: 120,
    snackBill: true,
    nightBill: false,
    storedCalculatedAmount: 600, // coincides with 5 * 120; must still treat as combined (560 + 40)
    calculatedAmountIncludesAllowances: null,
    snackRate: 40,
    nightRate: 100,
  });
  assert.equal(snackOnly.pureOtPay, 560);
  assert.equal(snackOnly.rowAllowances, 40);
  assert.equal(snackOnly.combinedPay, 600);

  const nightOnly = resolveOvertimeEntryPurePay({
    hours: 5,
    recordedHours: 5,
    hourlyOtRate: 120,
    snackBill: false,
    nightBill: true,
    storedCalculatedAmount: 600, // coincides with 5 * 120; must still treat as combined (500 + 100)
    calculatedAmountIncludesAllowances: null,
    snackRate: 40,
    nightRate: 100,
  });
  assert.equal(nightOnly.pureOtPay, 500);
  assert.equal(nightOnly.rowAllowances, 100);
  assert.equal(nightOnly.combinedPay, 600);

  const noAllow = resolveOvertimeEntryPurePay({
    hours: 5,
    recordedHours: 5,
    hourlyOtRate: 120,
    snackBill: false,
    nightBill: false,
    storedCalculatedAmount: 500,
    calculatedAmountIncludesAllowances: null,
    snackRate: 40,
    nightRate: 100,
  });
  assert.equal(noAllow.pureOtPay, 500);
  assert.equal(noAllow.rowAllowances, 0);
  assert.equal(noAllow.combinedPay, 500);
});

test('P4-13 Test 6: explicit combined metadata with null allowance_pay falls back deterministically to derived allowances', () => {
  const res = resolveOvertimeEntryPurePay({
    hours: 6,
    recordedHours: 6,
    hourlyOtRate: 120,
    snackBill: true,
    nightBill: false,
    storedCalculatedAmount: 640, // 6 * 100 + 40
    snapshotHourlyOtRate: 100,
    snapshotAllowancePay: null,
    calculatedAmountIncludesAllowances: true,
    snackRate: 40,
    nightRate: 100,
  });
  assert.equal(res.pureOtPay, 600);
  assert.equal(res.snackAllowance, 40);
  assert.equal(res.nightAllowance, 0);
  assert.equal(res.rowAllowances, 40);
  assert.equal(res.combinedPay, 640);
});

test('P4-13 Test 7: explicit combined metadata with inconsistent allowance_pay > storedCalculatedAmount clamps pureOtPay >= 0', () => {
  const res = resolveOvertimeEntryPurePay({
    hours: 2,
    recordedHours: 2,
    hourlyOtRate: 120,
    snackBill: true,
    nightBill: true,
    storedCalculatedAmount: 100,
    snapshotHourlyOtRate: 100,
    snapshotAllowancePay: 140,
    calculatedAmountIncludesAllowances: true,
    snackRate: 40,
    nightRate: 100,
  });
  assert.equal(res.pureOtPay, 0);
  assert.equal(res.rowAllowances, 140);
  assert.equal(res.combinedPay, 140);
});

test('P4-13 Test 8: explicit pure-OT-only flag (false) wins over inconsistent nonzero allowance_pay', () => {
  const res = resolveOvertimeEntryPurePay({
    hours: 4,
    recordedHours: 4,
    hourlyOtRate: 120,
    snackBill: true,
    nightBill: false,
    storedCalculatedAmount: 400,
    snapshotHourlyOtRate: 100,
    snapshotAllowancePay: 99,
    calculatedAmountIncludesAllowances: false,
    snackRate: 40,
    nightRate: 100,
  });
  assert.equal(res.pureOtPay, 400);
  assert.equal(res.rowAllowances, 40);
  assert.equal(res.combinedPay, 440);
});

test('P4-13 Test 9: combined metadata with allowance_pay > 0 and neither bill flag set maintains snack + night === rowAllowances', () => {
  const res = resolveOvertimeEntryPurePay({
    hours: 4,
    recordedHours: 4,
    hourlyOtRate: 120,
    snackBill: false,
    nightBill: false,
    storedCalculatedAmount: 440,
    snapshotHourlyOtRate: 100,
    snapshotAllowancePay: 40,
    calculatedAmountIncludesAllowances: true,
    snackRate: 40,
    nightRate: 100,
  });
  assert.equal(res.pureOtPay, 400);
  assert.equal(res.rowAllowances, 40);
  assert.equal(res.snackAllowance + res.nightAllowance, 40);
  assert.equal(res.combinedPay, 440);
});

test('P4-13 Test 10: invalid/missing/zero storedCalculatedAmount uses snapshotHourlyOtRate when valid, else current hourlyOtRate', () => {
  for (const invalid of [undefined, null, 0, Number.NaN, -100]) {
    const withSnapshot = resolveOvertimeEntryPurePay({
      hours: 5,
      recordedHours: 5,
      hourlyOtRate: 120,
      snackBill: true,
      nightBill: false,
      storedCalculatedAmount: invalid as number | null | undefined,
      snapshotHourlyOtRate: 90,
      snapshotAllowancePay: 40,
      calculatedAmountIncludesAllowances: true,
      snackRate: 50,
      nightRate: 100,
    });
    assert.equal(withSnapshot.pureOtPay, 450);
    assert.equal(withSnapshot.rowAllowances, 40);
    assert.equal(withSnapshot.combinedPay, 490);

    const withoutSnapshot = resolveOvertimeEntryPurePay({
      hours: 5,
      recordedHours: 5,
      hourlyOtRate: 120,
      snackBill: true,
      nightBill: false,
      storedCalculatedAmount: invalid as number | null | undefined,
      snapshotHourlyOtRate: null,
      snapshotAllowancePay: null,
      calculatedAmountIncludesAllowances: null,
      snackRate: 50,
      nightRate: 100,
    });
    assert.equal(withoutSnapshot.pureOtPay, 600);
    assert.equal(withoutSnapshot.rowAllowances, 50);
    assert.equal(withoutSnapshot.combinedPay, 650);
  }
});

test('P4-13 Test 11: daily cap proration preserves historical pure OT for both explicit true and explicit false metadata', () => {
  const cappedCombined = resolveOvertimeEntryPurePay({
    hours: 6,
    recordedHours: 10,
    hourlyOtRate: 150,
    snackBill: true,
    nightBill: false,
    storedCalculatedAmount: 1040, // 10 * 100 + 40
    snapshotHourlyOtRate: 100,
    snapshotAllowancePay: 40,
    calculatedAmountIncludesAllowances: true,
    snackRate: 60,
    nightRate: 120,
  });
  assert.equal(cappedCombined.pureOtPay, 600);
  assert.equal(cappedCombined.rowAllowances, 40);
  assert.equal(cappedCombined.combinedPay, 640);

  const cappedPure = resolveOvertimeEntryPurePay({
    hours: 6,
    recordedHours: 10,
    hourlyOtRate: 150,
    snackBill: true,
    nightBill: false,
    storedCalculatedAmount: 1000, // 10 * 100 pure
    snapshotHourlyOtRate: 100,
    snapshotAllowancePay: 0,
    calculatedAmountIncludesAllowances: false,
    snackRate: 60,
    nightRate: 120,
  });
  assert.equal(cappedPure.pureOtPay, 600);
  assert.equal(cappedPure.rowAllowances, 60);
  assert.equal(cappedPure.combinedPay, 660);
});

test('P4-13 Test 12: zero payable hours always yields pureOtPay = 0 regardless of metadata flag', () => {
  for (const flag of [true, false, null, undefined] as const) {
    const res = resolveOvertimeEntryPurePay({
      hours: 0,
      recordedHours: 8,
      hourlyOtRate: 120,
      snackBill: true,
      nightBill: false,
      storedCalculatedAmount: 840,
      snapshotHourlyOtRate: 100,
      snapshotAllowancePay: flag === false ? 0 : 40,
      calculatedAmountIncludesAllowances: flag,
      snackRate: 40,
      nightRate: 100,
    });
    assert.equal(res.pureOtPay, 0);
    assert.equal(res.rowAllowances, 40);
    assert.equal(res.combinedPay, 40);
  }
});

test('P4-13 Test 13: normalizeOvertimeRecord handles Postgres numeric strings, invalid numbers, and booleans safely', () => {
  const fromStrings = normalizeOvertimeRecord({
    id: 'n1',
    user_id: OWNER,
    date: '2026-09-01',
    hours: 4,
    snack_bill: true,
    night_bill: false,
    calculated_amount: 440,
    hourly_ot_rate: '100.50' as unknown as number,
    allowance_pay: '40.00' as unknown as number,
    calculated_amount_includes_allowances: true,
  });
  assert.equal(fromStrings.hourly_ot_rate, 100.5);
  assert.equal(fromStrings.allowance_pay, 40);
  assert.equal(fromStrings.calculated_amount_includes_allowances, true);

  const fromInvalid = normalizeOvertimeRecord({
    id: 'n2',
    user_id: OWNER,
    date: '2026-09-02',
    hours: 4,
    snack_bill: false,
    night_bill: false,
    calculated_amount: 400,
    hourly_ot_rate: -15,
    allowance_pay: Number.NaN,
    calculated_amount_includes_allowances: 'yes' as unknown as boolean,
  });
  assert.equal(fromInvalid.hourly_ot_rate, null);
  assert.equal(fromInvalid.allowance_pay, null);
  assert.equal(fromInvalid.calculated_amount_includes_allowances, null);
});

test('P4-13 Test 14: profile OT rate and snack/night rate changes NEVER mutate historical snapshot OT pay across all 6 engines', () => {
  const attendance: AttendanceRecord[] = [
    {
      id: 'p413-att',
      user_id: OWNER,
      date: '2026-08-12',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
      duty_type: 'normal',
    },
  ];
  const historicalOvertime: OvertimeRecord[] = [
    {
      id: 'p413-ot',
      user_id: OWNER,
      date: '2026-08-12',
      hours: 10,
      snack_bill: true,
      night_bill: true,
      calculated_amount: 1140, // historical 100/h * 10 + 40 snack + 100 night
      hourly_ot_rate: 100,
      allowance_pay: 140,
      calculated_amount_includes_allowances: true,
      duty_type: 'regular_ot',
    },
  ];

  // Dramatically changed profile rates (OT: 100 -> 180, snack: 40 -> 75, night: 100 -> 200)
  const updatedProfile: WorkerProfile = {
    ...PROFILE,
    custom_ot_rate: 180,
    snack_bill_rate: 75,
    night_bill_rate: 200,
  };

  const payroll = calculateMonthlyPayroll({
    userId: OWNER,
    monthYear: '2026-08',
    profile: updatedProfile,
    grade: GRADE,
    attendance,
    overtime: historicalOvertime,
  });
  assert.equal(payroll.otAmount, 1000);
  assert.equal(payroll.otBillsPay, 140);

  const salary = calculateMonthSalary(OWNER, 8, 2026, {
    profile: updatedProfile,
    grade: GRADE,
    attendance,
    overtime: historicalOvertime,
  });
  assert.equal(salary.otAmount, 1000);
  assert.equal(salary.allowances, 140);

  const summary = buildPaySlipMonthSummaries({
    userId: OWNER,
    selectedYear: 2026,
    currentMonthYear: '2026-08',
    profile: updatedProfile,
    grade: GRADE,
    attendance,
    overtime: historicalOvertime,
    paySlips: [],
  }).find((m) => m.monthYear === '2026-08');
  assert.ok(summary);
  assert.equal(summary.estimatedNet, salary.netPay);

  const yearly = buildYearlyReportData({
    userId: OWNER,
    year: 2026,
    profile: updatedProfile,
    grade: GRADE,
    attendance,
    overtime: historicalOvertime,
    paySlips: [],
    language: 'en',
  }).months.find((m) => m.monthYear === '2026-08');
  assert.ok(yearly);
  assert.equal(yearly.otAmount, 1000);
  assert.equal(yearly.allowances, 140);
  assert.equal(yearly.otAndAllowances, 1140);

  const history = buildMonthlyGroupedHistory({
    attendance,
    overtime: historicalOvertime,
    grade: GRADE,
    ownerUserId: OWNER,
    profile: updatedProfile,
  }).find((g) => g.monthYear === '2026-08');
  assert.ok(history);
  assert.equal(history.logs[0].breakdown.otComponent, 1140);

  const settlement = reconcileAppDataForSettlement({
    profile: updatedProfile,
    grade: GRADE,
    attendance,
    overtime: historicalOvertime,
    leaves: [],
    holidayEvents: [],
    leaveAdjustments: [],
    paySlips: [],
    joinDate: '2024-01-01',
    separationDate: '2026-08-31',
    userId: OWNER,
  });
  assert.equal(settlement.lifetimeStats.totalOtAndBillPay, 1140);
  const aug = settlement.unpaid.unpaidMonths.find((m) => m.monthYear === '2026-08');
  assert.ok(aug);
  assert.equal(aug.snackNightPay, 140);
});

test('P4-13 Test 15: all demo overtime seeds carry explicit valid snapshot metadata matching calculated_amount', () => {
  const seed = createInitialSeedData('2026-08', '2026-08-15');
  assert.ok(seed.overtime.length > 0);
  for (const row of seed.overtime) {
    assert.equal(typeof row.hourly_ot_rate, 'number');
    assert.equal(typeof row.allowance_pay, 'number');
    assert.equal(row.calculated_amount_includes_allowances, true);
    const expected = Number(((row.hours * (row.hourly_ot_rate ?? 0)) + (row.allowance_pay ?? 0)).toFixed(2));
    assert.ok(
      Math.abs(row.calculated_amount - expected) <= 0.02,
      `Demo row ${row.id}: ${row.calculated_amount} != ${expected}`
    );
  }
});

test('P4-13 Test 16: static verification of migration 013 SQL (signatures, ACL preserving service_role, SECURITY INVOKER, no data rewrite, no RLS change)', () => {
  const sqlPath = resolve(
    process.cwd(),
    'supabase/migrations/20261223_013_phase4_overtime_rate_allowance_metadata.sql'
  );
  const sql = readFileSync(sqlPath, 'utf8');
  const sqlNoComments = sql.replace(/--.*$/gm, '');
  const normalizeWs = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const norm = normalizeWs(sqlNoComments);

  // Additive nullable columns + non-negative CHECK constraints
  assert.match(sqlNoComments, /add column if not exists hourly_ot_rate numeric\(10, 2\) null/i);
  assert.match(sqlNoComments, /add column if not exists allowance_pay numeric\(10, 2\) null/i);
  assert.match(sqlNoComments, /add column if not exists calculated_amount_includes_allowances boolean null/i);
  assert.match(sqlNoComments, /overtime_hourly_ot_rate_check/i);
  assert.match(sqlNoComments, /overtime_allowance_pay_check/i);

  const oldOtOnlySig =
    'date, numeric, boolean, boolean, numeric, text, text, text, text, integer, boolean, boolean';
  const newOtOnlySig =
    'date, numeric, boolean, boolean, numeric, text, text, text, text, integer, boolean, boolean, numeric, numeric, boolean';
  const oldAttOtSig =
    'date, text, text, boolean, text, date, text, date, numeric, boolean, boolean, numeric, text, text, text, text, integer';
  const newAttOtSig =
    'date, text, text, boolean, text, date, text, date, numeric, boolean, boolean, numeric, text, text, text, text, integer, numeric, numeric, boolean';

  // 1. Both old exact signatures are dropped
  assert.ok(norm.includes(`drop function if exists public.rpc_upsert_overtime_only( ${oldOtOnlySig} );`));
  assert.ok(norm.includes(`drop function if exists public.rpc_upsert_attendance_and_ot( ${oldAttOtSig} );`));

  // 2. Both new exact signatures are created (15 args and 20 args)
  assert.match(sqlNoComments, /create or replace function public\.rpc_upsert_overtime_only\([\s\S]*?p_hourly_ot_rate numeric default null,[\s\S]*?p_allowance_pay numeric default null,[\s\S]*?p_calculated_amount_includes_allowances boolean default null\s*\)/i);
  assert.match(sqlNoComments, /create or replace function public\.rpc_upsert_attendance_and_ot\([\s\S]*?p_hourly_ot_rate numeric default null,[\s\S]*?p_allowance_pay numeric default null,[\s\S]*?p_calculated_amount_includes_allowances boolean default null\s*\)/i);

  // 3. authenticated and service_role receive EXECUTE on both exact new signatures
  assert.ok(
    norm.includes(`grant execute on function public.rpc_upsert_overtime_only( ${newOtOnlySig} ) to authenticated, service_role;`)
  );
  assert.ok(
    norm.includes(`grant execute on function public.rpc_upsert_attendance_and_ot( ${newAttOtSig} ) to authenticated, service_role;`)
  );
  assert.equal((sqlNoComments.match(/\bservice_role\b/gi) ?? []).length, 2, 'service_role must appear ONLY in the two explicit GRANT EXECUTE statements');

  // 4. PUBLIC and anon do NOT receive EXECUTE on either recreated function
  assert.ok(
    norm.includes(`revoke all on function public.rpc_upsert_overtime_only( ${newOtOnlySig} ) from public, anon;`)
  );
  assert.ok(
    norm.includes(`revoke all on function public.rpc_upsert_attendance_and_ot( ${newAttOtSig} ) from public, anon;`)
  );
  assert.doesNotMatch(sqlNoComments, /\bgrant\b[^;]*\bto\s+[^;]*\b(public|anon)\b/i);

  // 5. Both functions remain SECURITY INVOKER (no SECURITY DEFINER)
  assert.equal((sqlNoComments.match(/^\s*security invoker\s*$/gim) ?? []).length, 2);
  assert.doesNotMatch(sqlNoComments, /security definer/i);

  // 6. search_path remains public, pg_temp on both functions
  assert.equal((sqlNoComments.match(/set search_path = public, pg_temp/gi) ?? []).length, 2);

  // 7. auth.uid() authentication guard remains in both functions
  assert.equal((sqlNoComments.match(/v_uid uuid := auth\.uid\(\);/gi) ?? []).length, 2);
  assert.equal((sqlNoComments.match(/if v_uid is null then\s+raise exception 'NOT_AUTHENTICATED'/gi) ?? []).length, 2);

  // 8. No existing table data is rewritten or destroyed
  assert.doesNotMatch(sqlNoComments, /\bupdate\s+public\.overtime\b/i);
  assert.doesNotMatch(sqlNoComments, /\bdrop\s+table\b/i);
  assert.doesNotMatch(sqlNoComments, /\bdrop\s+constraint\b/i);
  assert.doesNotMatch(sqlNoComments, /\btruncate\b/i);

  // 9. No existing RLS policies or unrelated grants/ownership are modified
  assert.doesNotMatch(sqlNoComments, /\b(create|alter|drop)\s+policy\b/i);
  assert.doesNotMatch(sqlNoComments, /\b(enable|disable)\s+row\s+level\s+security\b/i);
  assert.doesNotMatch(sqlNoComments, /\b(grant|revoke)\b[^;]*\bon\s+(table|schema|database|all\s+tables|all\s+functions)\b/i);
  assert.doesNotMatch(sqlNoComments, /\balter\s+function\b/i);
  assert.doesNotMatch(sqlNoComments, /\bowner\s+to\b/i);
});

test('P4-13 Test 17: AppContext persists all 3 metadata fields across all OT write paths and calculations.ts removes current-rate pure-OT heuristic', () => {
  const appCtx = readFileSync(resolve(process.cwd(), 'src/context/AppContext.tsx'), 'utf8');
  assert.equal((appCtx.match(/p_hourly_ot_rate:/g) ?? []).length, 2);
  assert.equal((appCtx.match(/p_allowance_pay:/g) ?? []).length, 2);
  assert.equal((appCtx.match(/p_calculated_amount_includes_allowances:/g) ?? []).length, 2);
  assert.equal((appCtx.match(/calculated_amount_includes_allowances: true/g) ?? []).length, 6); // 2 full fallback + 2 catch recon + 2 state update
  assert.ok(appCtx.includes('normalizeOvertimeRecord(row)'));
  assert.ok(appCtx.includes('pre013OtPayload'));

  const calcs = readFileSync(resolve(process.cwd(), 'src/utils/calculations.ts'), 'utf8');
  assert.equal(calcs.includes('matchesPureCurrent'), false, 'Current-rate pure-OT heuristic must be removed');
  assert.equal(calcs.includes('matchesCombinedCurrent'), false, 'Current-rate combined heuristic must be removed');
});


