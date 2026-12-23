import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  AttendanceRecord,
  HolidayEvent,
  LeaveBalanceAdjustment,
  LeaveRequest,
  OvertimeRecord,
  WageGrade,
  WorkerProfile,
} from '../types/rmg';
import { aggregateMonthlyLeaveMetrics, calculateMonthlyPayroll } from './calculations';
import { DEMO_WORKER_ID, sanitizeDemoSnapshot } from './authSessionHelpers';
import type { PersistedAppState } from './authSessionHelpers';
import { reconcileAppDataForSettlement } from './finalSettlementEngine';
import { buildAlternativeHolidayLinks, buildApprovedLeaveDateSet, isWeeklyOffDate } from './fridayDutyEngine';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyLeaveStatusTransition,
  calculateAuthoritativeEarnedLeave,
  classifyCalendarDay,
  computeAllLeaveBalances,
  computeCarryForwardPlan,
  computeCarryForwardToNextYear,
  computeLeaveBalanceForRule,
  countEligibleWorkedDaysForEarnedLeave,
  countLeaveDaysInYear,
  createDefaultLeavePolicySettings,
  doesLeaveOverlapYear,
  evaluateMaternityEligibility,
  getLeaveRecordDayCount,
  getLeaveRecordYears,
  getStatutoryEarnedLeaveCapOrNull,
  isStatutoryEarnedLeaveCapDefined,
  normalizeLoadedLeavePolicy,
  resolveEarnedLeaveCapDraftForPolicy,
  resolveEarnedLeaveCapForSave,
  resolveEffectiveLeaveRules,
  validateHolidayEvent,
  validateLeaveApplication,
} from './leaveHolidayEngine';
import { calculateMonthSalary } from './salaryEngine';

const sampleGrade: WageGrade = {
  id: 'g4',
  grade_name: 'Grade 4',
  basic_wage: 8100,
  house_rent: 4050,
  medical: 750,
  conveyance: 450,
  food: 1250,
  default_ot_rate: 77.88,
};

const sampleProfile: WorkerProfile = {
  id: 'user-a',
  full_name: 'Test Worker',
  company_id: null,
  branch: 'Unit 1',
  worker_id: 'W-01',
  join_date: '2024-01-01',
  grade_id: 'g4',
  base_salary: 14600,
  custom_ot_rate: null,
  attendance_bonus: 300,
  target_bonus: 0,
  festival_bonus: 8100,
  gender: 'female',
};

test('TEST A: Casual Leave balance & no carry-forward', () => {
  const policy = createDefaultLeavePolicySettings();
  const rules = resolveEffectiveLeaveRules({ year: 2026, policy });
  const casualRule = rules.find((r) => r.leave_type === 'casual')!;
  const leaves: LeaveRequest[] = [
    {
      id: 'l1',
      user_id: 'user-a',
      leave_type: 'casual',
      start_date: '2026-03-01',
      end_date: '2026-03-02',
      status: 'approved',
      reason: 'Family',
    },
  ];
  const snap = computeLeaveBalanceForRule({
    rule: casualRule,
    year: 2026,
    leaves,
    adjustments: [],
  });
  assert.equal(snap.annual_entitlement, 10);
  assert.equal(snap.used_leave, 2);
  assert.equal(snap.remaining_balance, 8);
  assert.equal(computeCarryForwardToNextYear({ rule: casualRule, fromYearSnapshot: snap }), 0);
});

test('TEST B: Sick Leave status transitions preserve history and deduct only active statuses', () => {
  const policy = createDefaultLeavePolicySettings();
  const sickRule = resolveEffectiveLeaveRules({ year: 2026, policy }).find(
    (r) => r.leave_type === 'sick'
  )!;
  const draft: LeaveRequest = {
    id: 'l-sick',
    user_id: 'user-a',
    leave_type: 'sick',
    start_date: '2026-04-10',
    end_date: '2026-04-11',
    status: 'draft',
    reason: 'Fever',
  };
  const pending = applyLeaveStatusTransition({
    record: draft,
    nextStatus: 'pending',
    nowIso: '2026-04-09T08:00:00.000Z',
  });
  const approved = applyLeaveStatusTransition({
    record: pending,
    nextStatus: 'approved',
    nowIso: '2026-04-09T10:00:00.000Z',
  });
  const idempotent = applyLeaveStatusTransition({
    record: approved,
    nextStatus: 'approved',
    nowIso: '2026-04-09T11:00:00.000Z',
  });

  assert.equal(pending.status_history?.length, 1);
  assert.equal(approved.status_history?.length, 2);
  assert.equal(idempotent.status_history?.length, 2);

  assert.equal(
    computeLeaveBalanceForRule({ rule: sickRule, year: 2026, leaves: [draft], adjustments: [] })
      .used_leave,
    0
  );
  assert.equal(
    computeLeaveBalanceForRule({ rule: sickRule, year: 2026, leaves: [pending], adjustments: [] })
      .pending_leave,
    2
  );
  assert.equal(
    computeLeaveBalanceForRule({ rule: sickRule, year: 2026, leaves: [approved], adjustments: [] })
      .remaining_balance,
    12
  );
});

test('TEST C: Earned Leave accrual excludes absent, unpaid leave, OT-only duty, and holiday adjustments', () => {
  const attendance: AttendanceRecord[] = [
    ...Array.from({ length: 18 }, (_, i) => ({
      id: `p-${i}`,
      user_id: 'user-a',
      date: `2026-01-${String(i + 1).padStart(2, '0')}`,
      status: 'present' as const,
      note: '',
      is_holiday_adjustment: false,
    })),
    {
      id: 'abs-1',
      user_id: 'user-a',
      date: '2026-01-19',
      status: 'absent',
      note: '',
      is_holiday_adjustment: false,
    },
    {
      id: 'adj-1',
      user_id: 'user-a',
      date: '2026-01-20',
      status: 'present',
      note: '',
      is_holiday_adjustment: true,
    },
    {
      id: 'gd-1',
      user_id: 'user-a',
      date: '2026-01-23',
      status: 'friday_duty',
      duty_type: 'general_duty',
      alternative_holiday_date: '2026-01-25',
      note: '',
      is_holiday_adjustment: false,
    },
  ];
  const overtime: OvertimeRecord[] = [
    {
      id: 'ot-only-1',
      user_id: 'user-a',
      date: '2026-01-30',
      hours: 5,
      snack_bill: true,
      night_bill: false,
      calculated_amount: 429,
      duty_type: 'overtime_duty',
    },
  ];
  const leaves: LeaveRequest[] = [
    {
      id: 'lwp-1',
      user_id: 'user-a',
      leave_type: 'unpaid',
      start_date: '2026-01-18',
      end_date: '2026-01-18',
      status: 'approved',
      reason: 'Personal',
    },
  ];
  // Jan 1..18 includes 3 Fridays (Jan 2, Jan 9, Jan 16) excluded for regular status='present'.
  // 18 - 3 Fridays - 1 unpaid leave (Jan 18) + 1 general duty (Jan 23) = 15 eligible worked days.
  const worked = countEligibleWorkedDaysForEarnedLeave({
    attendance,
    overtime,
    leaves,
    joinDate: '2024-01-01',
    asOfDate: '2026-01-31',
  });
  assert.equal(worked, 15);
  const el = calculateAuthoritativeEarnedLeave({
    joinDate: '2024-01-01',
    asOfDate: '2026-01-31',
    eligibleWorkedDays: worked,
    divisor: 18,
    maxAccumulationCap: 40,
  });
  assert.equal(el.grossAccruedDays, 0);
  assert.equal(el.remainingDays, 0);
});

test('TEST D: Earned Leave carry-forward honors factory ordinary cap (40) and preserves refused leave beyond cap (Sec. 117(7))', () => {
  const elFactory = calculateAuthoritativeEarnedLeave({
    joinDate: '2020-01-01',
    asOfDate: '2026-12-31',
    eligibleWorkedDays: 900, // 50 days at 1:18
    divisor: 18,
    maxAccumulationCap: 40,
  });
  assert.equal(elFactory.cappedAtLimit, true);
  assert.equal(elFactory.remainingDays, 40);

  const elRefused = calculateAuthoritativeEarnedLeave({
    joinDate: '2020-01-01',
    asOfDate: '2026-12-31',
    eligibleWorkedDays: 900,
    divisor: 18,
    maxAccumulationCap: 40,
    refusedLeaveAdjustments: 15,
  });
  assert.equal(elRefused.maxAccumulationCap, 40);
  assert.equal(elRefused.refusedLeaveProtectedDays, 15);
  assert.equal(elRefused.effectiveCapWithRefused, 55);
  assert.equal(elRefused.cappedAtLimit, true);
  assert.equal(elRefused.remainingDays, 55);
});

test('TEST E: Maternity eligibility checks 6-month service and 2026 120-day vs legacy 112-day rule', () => {
  const shortTenure = evaluateMaternityEligibility({
    joinDate: '2026-09-01',
    referenceDate: '2026-12-01',
    gender: 'female',
  });
  assert.equal(shortTenure.serviceEligible, false);

  const fullTenure = evaluateMaternityEligibility({
    joinDate: '2025-01-01',
    referenceDate: '2026-12-01',
    gender: 'female',
  });
  assert.equal(fullTenure.serviceEligible, true);

  const policy = createDefaultLeavePolicySettings();
  const rules2026 = resolveEffectiveLeaveRules({ year: 2026, policy });
  const rules2024 = resolveEffectiveLeaveRules({ year: 2024, policy });
  assert.equal(rules2026.find((r) => r.leave_type === 'maternity')?.annual_entitlement, 120);
  assert.equal(rules2024.find((r) => r.leave_type === 'maternity')?.annual_entitlement, 112);
});

test('TEST F: Partial / half-day leave counts 0.5 day and allows complementary halves', () => {
  const policy = createDefaultLeavePolicySettings();
  const rules = resolveEffectiveLeaveRules({ year: 2026, policy });
  const firstHalf: LeaveRequest = {
    id: 'h1',
    user_id: 'user-a',
    leave_type: 'casual',
    start_date: '2026-05-10',
    end_date: '2026-05-10',
    day_portion: 'first_half',
    status: 'approved',
    reason: 'Morning errand',
  };
  assert.equal(getLeaveRecordDayCount(firstHalf), 0.5);

  const secondHalfCheck = validateLeaveApplication({
    leaveType: 'casual',
    startDate: '2026-05-10',
    endDate: '2026-05-10',
    dayPortion: 'second_half',
    status: 'approved',
    reason: 'Afternoon',
    rules,
    balances: [],
    existingLeaves: [firstHalf],
    attendance: [],
  });
  assert.equal(secondHalfCheck.valid, true);
  assert.equal(secondHalfCheck.requestedDays, 0.5);

  const multiDayHalfCheck = validateLeaveApplication({
    leaveType: 'casual',
    startDate: '2026-05-10',
    endDate: '2026-05-11',
    dayPortion: 'first_half',
    status: 'approved',
    reason: 'Invalid range',
    rules,
    balances: [],
    existingLeaves: [],
    attendance: [],
  });
  assert.equal(multiDayHalfCheck.valid, false);
  assert.ok(multiDayHalfCheck.errors.includes('invalid_partial_day_range'));
});

test('TEST G, H, I, J: Govt, Factory, Festival, Weekly Holiday & Compensatory Weekly Holiday duplicate guard', () => {
  const govtEvent: HolidayEvent = {
    id: 'h-govt',
    user_id: 'user-a',
    date: '2026-03-26',
    name_en: 'Independence Day',
    name_bn: 'স্বাধীনতা দিবস',
    event_type: 'government_holiday',
    is_paid: true,
    effective_year: 2026,
    status: 'active',
  };
  const factoryEvent: HolidayEvent = {
    id: 'h-fac',
    user_id: 'user-a',
    date: '2026-03-27',
    name_en: 'Factory Maintenance Off',
    name_bn: 'কারখানা রক্ষণাবেক্ষণ ছুটি',
    event_type: 'factory_declared_holiday',
    is_paid: true,
    effective_year: 2026,
    status: 'active',
  };
  const cwh1: HolidayEvent = {
    id: 'h-cwh-1',
    user_id: 'user-a',
    date: '2026-04-06',
    name_en: 'Compensatory Weekly Off',
    name_bn: 'ক্ষতিপূরণমূলক সাপ্তাহিক ছুটি',
    event_type: 'compensatory_weekly_holiday',
    is_paid: true,
    effective_year: 2026,
    linked_duty_date: '2026-04-03',
    status: 'active',
  };

  assert.equal(
    classifyCalendarDay({ isoDate: '2026-03-26', holidayEventsForDate: [govtEvent] }),
    'government_holiday'
  );
  assert.equal(
    classifyCalendarDay({ isoDate: '2026-03-27', holidayEventsForDate: [factoryEvent] }),
    'factory_declared_holiday'
  );
  assert.equal(isWeeklyOffDate('2026-04-03', 5), true); // Friday
  assert.equal(isWeeklyOffDate('2026-04-04', 6), true); // Saturday configurable
  assert.equal(
    classifyCalendarDay({ isoDate: '2026-04-06', holidayEventsForDate: [cwh1] }),
    'compensatory_weekly_holiday'
  );

  const duplicateCwh = validateHolidayEvent({
    event: {
      date: '2026-04-08',
      name_en: 'Duplicate CWH',
      name_bn: 'ডুপ্লিকেট',
      event_type: 'compensatory_weekly_holiday',
      is_paid: true,
      effective_year: 2026,
      linked_duty_date: '2026-04-03',
      status: 'active',
    },
    existingEvents: [cwh1],
  });
  assert.equal(duplicateCwh.valid, false);
  assert.equal(duplicateCwh.error, 'duplicate_cwh_link');
});

test('TEST K, L, M: General Duty Alt Holiday, OT-Only Duty, and General Duty + Additional OT stay distinct', () => {
  const attendance: AttendanceRecord[] = [
    {
      id: 'gd-past',
      user_id: 'user-a',
      date: '2026-12-04',
      status: 'friday_duty',
      duty_type: 'general_duty',
      alternative_holiday_date: '2026-12-06',
      note: 'General duty',
      is_holiday_adjustment: false,
    },
    {
      id: 'gd-future',
      user_id: 'user-a',
      date: '2026-12-11',
      status: 'friday_duty',
      duty_type: 'general_duty',
      alternative_holiday_date: '2026-12-28',
      note: 'General duty future',
      is_holiday_adjustment: false,
    },
  ];
  const overtime: OvertimeRecord[] = [
    {
      id: 'ot-gd',
      user_id: 'user-a',
      date: '2026-12-04',
      hours: 3,
      snack_bill: true,
      night_bill: false,
      calculated_amount: 273.64,
      duty_type: 'general_duty_ot',
    },
    {
      id: 'ot-only',
      user_id: 'user-a',
      date: '2026-12-18',
      hours: 5,
      snack_bill: true,
      night_bill: false,
      calculated_amount: 429.4,
      duty_type: 'overtime_duty',
    },
  ];

  const links = buildAlternativeHolidayLinks(attendance, '2026-12-15');
  assert.equal(links.takenCount, 1);
  assert.equal(links.scheduledCount, 1);

  assert.equal(
    classifyCalendarDay({ isoDate: '2026-12-04', att: attendance[0], ot: overtime[0] }),
    'general_duty'
  );
  assert.equal(
    classifyCalendarDay({ isoDate: '2026-12-18', ot: overtime[1] }),
    'overtime_only_duty'
  );
  assert.equal(
    classifyCalendarDay({ isoDate: '2026-12-28', hasLinkedAltHoliday: true }),
    'alternative_holiday'
  );
});

test('TEST N & O: Leave/Attendance conflict detection & Cancellation restores balance exactly once', () => {
  const policy = createDefaultLeavePolicySettings();
  const rules = resolveEffectiveLeaveRules({ year: 2026, policy });
  const casualRule = rules.find((r) => r.leave_type === 'casual')!;
  const att: AttendanceRecord[] = [
    {
      id: 'a1',
      user_id: 'user-a',
      date: '2026-06-05',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
    },
  ];
  const conflict = validateLeaveApplication({
    leaveType: 'casual',
    startDate: '2026-06-05',
    endDate: '2026-06-05',
    dayPortion: 'full_day',
    status: 'approved',
    reason: 'Conflict test',
    rules,
    balances: [],
    existingLeaves: [],
    attendance: att,
  });
  assert.equal(conflict.valid, false);
  assert.ok(conflict.errors.includes('attendance_conflict'));

  const approved: LeaveRequest = {
    id: 'lv-cancel',
    user_id: 'user-a',
    leave_type: 'casual',
    start_date: '2026-06-10',
    end_date: '2026-06-12',
    status: 'approved',
    reason: 'Trip',
  };
  const cancelledOnce = applyLeaveStatusTransition({
    record: approved,
    nextStatus: 'cancelled',
    note: 'Plans changed',
  });
  const cancelledTwice = applyLeaveStatusTransition({
    record: cancelledOnce,
    nextStatus: 'cancelled',
  });
  const bal = computeLeaveBalanceForRule({
    rule: casualRule,
    year: 2026,
    leaves: [cancelledTwice],
    adjustments: [],
  });
  assert.equal(bal.used_leave, 0);
  assert.equal(bal.cancelled_leave, 3);
  assert.equal(bal.remaining_balance, 10);
});

test('TEST P & Q: Year transition isolates annual quotas & historical 4-category records stay compatible', () => {
  const policy = createDefaultLeavePolicySettings();
  const legacyLeave: LeaveRequest = {
    id: 'legacy-1',
    user_id: 'user-a',
    leave_type: 'casual',
    start_date: '2025-12-30',
    end_date: '2026-01-02',
    status: 'approved',
    reason: 'Year bridge',
  };
  const rules2025 = resolveEffectiveLeaveRules({ year: 2025, policy });
  const rules2026 = resolveEffectiveLeaveRules({ year: 2026, policy });
  const b2025 = computeLeaveBalanceForRule({
    rule: rules2025.find((r) => r.leave_type === 'casual')!,
    year: 2025,
    leaves: [legacyLeave],
    adjustments: [],
  });
  const b2026 = computeLeaveBalanceForRule({
    rule: rules2026.find((r) => r.leave_type === 'casual')!,
    year: 2026,
    leaves: [legacyLeave],
    adjustments: [],
  });
  assert.equal(b2025.used_leave, 2); // Dec 30, 31
  assert.equal(b2026.used_leave, 2); // Jan 1, 2
});

test('TEST R, S, T: Data isolation, payroll/settlement single-deduction for LWP, and active leave statuses', () => {
  const lwpAndPaid: LeaveRequest[] = [
    {
      id: 'l-paid',
      user_id: 'user-a',
      leave_type: 'casual',
      start_date: '2026-11-10',
      end_date: '2026-11-10',
      status: 'taken',
      reason: 'Paid casual',
    },
    {
      id: 'l-lwp',
      user_id: 'user-a',
      leave_type: 'unpaid',
      start_date: '2026-11-11',
      end_date: '2026-11-11',
      status: 'approved',
      reason: 'Unpaid',
    },
    {
      id: 'l-lwp-absent',
      user_id: 'user-a',
      leave_type: 'unpaid',
      start_date: '2026-11-12',
      end_date: '2026-11-12',
      status: 'approved',
      reason: 'Same date as absent',
    },
    {
      id: 'l-other-user',
      user_id: 'user-b',
      leave_type: 'unpaid',
      start_date: '2026-11-15',
      end_date: '2026-11-16',
      status: 'approved',
      reason: 'Other user isolation check',
    },
  ];
  const att: AttendanceRecord[] = [
    {
      id: 'att-abs',
      user_id: 'user-a',
      date: '2026-11-12',
      status: 'absent',
      note: '',
      is_holiday_adjustment: false,
    },
  ];

  // buildApprovedLeaveDateSet includes `taken` and respects `paidOnly`
  const paidDates = buildApprovedLeaveDateSet(
    lwpAndPaid.filter((l) => l.user_id === 'user-a'),
    '2026-11',
    { paidOnly: true }
  );
  assert.ok(paidDates.has('2026-11-10'));
  assert.equal(paidDates.has('2026-11-11'), false);

  // calculateMonthlyPayroll deducts ONLY Nov 11 for LWP (Nov 12 already deducted as absent!)
  const payroll = calculateMonthlyPayroll({
    monthYear: '2026-11',
    profile: sampleProfile,
    grade: sampleGrade,
    attendance: att,
    overtime: [],
    leaves: lwpAndPaid.filter((l) => l.user_id === 'user-a'),
  });
  assert.equal(payroll.paidLeaveDays, 1);
  assert.equal(payroll.unpaidLeaveDays, 1);
  assert.equal(payroll.absenceDeduction, 270); // 8100/30
  assert.equal(payroll.unpaidLeaveDeduction, 270);

  // calculateMonthSalary enforces user_id isolation & single deduction
  const salary = calculateMonthSalary('user-a', 11, 2026, {
    profile: sampleProfile,
    grade: sampleGrade,
    attendance: att,
    overtime: [],
    leaves: lwpAndPaid,
  });
  assert.equal(salary.unpaidLeaveDays, 1);
  assert.equal(salary.unpaidLeaveDeduction, 270);

  // reconcileAppDataForSettlement excludes unpaid leave from paidApprovedLeaveDays
  const recon = reconcileAppDataForSettlement({
    userId: 'user-a',
    joinDate: '2024-01-01',
    separationDate: '2026-11-30',
    profile: sampleProfile,
    grade: sampleGrade,
    attendance: att,
    overtime: [],
    leaves: lwpAndPaid,
    paySlips: [],
  });
  const nov = recon.unpaid.unpaidMonths.find((m) => m.monthYear === '2026-11');
  assert.ok(nov);
  assert.equal(nov!.paidApprovedLeaveDays, 1); // ONLY paid casual leave, NOT unpaid LWP!
});

test('P5-01: Cross-year leave visibility, year attribution, and no duplication', () => {
  const crossLeave: LeaveRequest = {
    id: 'lv-cross-1',
    user_id: 'user-a',
    leave_type: 'casual',
    start_date: '2026-12-31',
    end_date: '2027-01-02',
    status: 'approved',
    reason: 'New year trip',
    total_days: 3,
    day_portion: 'full_day',
  };

  assert.deepEqual(getLeaveRecordYears(crossLeave), [2026, 2027]);
  assert.equal(doesLeaveOverlapYear(crossLeave, 2025), false);
  assert.equal(doesLeaveOverlapYear(crossLeave, 2026), true);
  assert.equal(doesLeaveOverlapYear(crossLeave, 2027), true);
  assert.equal(doesLeaveOverlapYear(crossLeave, 2028), false);
  assert.equal(countLeaveDaysInYear(crossLeave, 2026), 1);
  assert.equal(countLeaveDaysInYear(crossLeave, 2027), 2);
  assert.equal(countLeaveDaysInYear(crossLeave, 2026) + countLeaveDaysInYear(crossLeave, 2027), 3);

  const policy = createDefaultLeavePolicySettings();
  const casual2026 = resolveEffectiveLeaveRules({ year: 2026, policy }).find((r) => r.leave_type === 'casual')!;
  const casual2027 = resolveEffectiveLeaveRules({ year: 2027, policy }).find((r) => r.leave_type === 'casual')!;

  const bal2026 = computeLeaveBalanceForRule({ rule: casual2026, year: 2026, leaves: [crossLeave], adjustments: [], ownerUserId: 'user-a' });
  const bal2027 = computeLeaveBalanceForRule({ rule: casual2027, year: 2027, leaves: [crossLeave], adjustments: [], ownerUserId: 'user-a' });

  assert.equal(bal2026.used_leave, 1);
  assert.equal(bal2026.remaining_balance, 9);
  assert.equal(bal2027.used_leave, 2);
  assert.equal(bal2027.remaining_balance, 8);
});

test('P5-02: Overlapping pending leave deduplication and incremental reservation against active dates', () => {
  const policy = createDefaultLeavePolicySettings();
  const casualRule = resolveEffectiveLeaveRules({ year: 2026, policy }).find((r) => r.leave_type === 'casual')!;

  const leaves: LeaveRequest[] = [
    // Two overlapping full-day pending requests covering Jun 1-3 total (not 4 days)
    { id: 'p1', user_id: 'user-a', leave_type: 'casual', start_date: '2026-06-01', end_date: '2026-06-02', status: 'pending', reason: 'r1' },
    { id: 'p2', user_id: 'user-a', leave_type: 'casual', start_date: '2026-06-02', end_date: '2026-06-03', status: 'pending', reason: 'r2' },
    // Duplicate identical pending request
    { id: 'p3', user_id: 'user-a', leave_type: 'casual', start_date: '2026-06-01', end_date: '2026-06-02', status: 'pending', reason: 'r3' },
    // Complementary first_half + second_half pending on Jun 10 = 1.0
    { id: 'p4', user_id: 'user-a', leave_type: 'casual', start_date: '2026-06-10', end_date: '2026-06-10', day_portion: 'first_half', status: 'pending', reason: 'am' },
    { id: 'p5', user_id: 'user-a', leave_type: 'casual', start_date: '2026-06-10', end_date: '2026-06-10', day_portion: 'second_half', status: 'pending', reason: 'pm' },
    // Duplicate identical first_half pending on Jun 11 = 0.5 (NOT 1.0)
    { id: 'p6', user_id: 'user-a', leave_type: 'casual', start_date: '2026-06-11', end_date: '2026-06-11', day_portion: 'first_half', status: 'pending', reason: 'am1' },
    { id: 'p7', user_id: 'user-a', leave_type: 'casual', start_date: '2026-06-11', end_date: '2026-06-11', day_portion: 'first_half', status: 'pending', reason: 'am2' },
    // Active approved leave overlapping Jun 03 and first_half of Jun 11
    { id: 'a1', user_id: 'user-a', leave_type: 'casual', start_date: '2026-06-03', end_date: '2026-06-03', status: 'approved', reason: 'active' },
    { id: 'a2', user_id: 'user-a', leave_type: 'casual', start_date: '2026-06-11', end_date: '2026-06-11', day_portion: 'first_half', status: 'taken', reason: 'active am' },
  ];

  // Expected pending unique occupancy: Jun 1,2,3 (3) + Jun 10 (1) + Jun 11 first_half (0.5) = 4.5
  // Expected active unique occupancy: Jun 3 (1) + Jun 11 first_half (0.5) = 1.5
  // Expected incremental reserved pending: Jun 1,2 (2) + Jun 10 (1) = 3.0
  const reserved = computeLeaveBalanceForRule({
    rule: casualRule,
    year: 2026,
    leaves,
    adjustments: [],
    reservePendingBalance: true,
    ownerUserId: 'user-a',
  });
  assert.equal(reserved.pending_leave, 4.5);
  assert.equal(reserved.used_leave, 1.5);
  assert.equal(reserved.reserved_pending_leave, 3);
  assert.equal(reserved.remaining_balance, 5.5); // 10 - 1.5 - 3

  const unreserved = computeLeaveBalanceForRule({
    rule: casualRule,
    year: 2026,
    leaves,
    adjustments: [],
    reservePendingBalance: false,
    ownerUserId: 'user-a',
  });
  assert.equal(unreserved.reserved_pending_leave, 0);
  assert.equal(unreserved.remaining_balance, 8.5); // 10 - 1.5
});

test('P5-02b: Cross-year pending requests attribute per year', () => {
  const policy = createDefaultLeavePolicySettings();
  const casualRule = resolveEffectiveLeaveRules({ year: 2026, policy }).find((r) => r.leave_type === 'casual')!;
  const pendingCross: LeaveRequest = {
    id: 'px1',
    user_id: 'user-a',
    leave_type: 'casual',
    start_date: '2026-12-30',
    end_date: '2027-01-02',
    status: 'pending',
    reason: 'Cross year pending',
  };
  const b26 = computeLeaveBalanceForRule({ rule: casualRule, year: 2026, leaves: [pendingCross], adjustments: [], reservePendingBalance: true, ownerUserId: 'user-a' });
  const b27 = computeLeaveBalanceForRule({ rule: casualRule, year: 2027, leaves: [pendingCross], adjustments: [], reservePendingBalance: true, ownerUserId: 'user-a' });
  assert.equal(b26.pending_leave, 2);
  assert.equal(b26.remaining_balance, 8);
  assert.equal(b27.pending_leave, 2);
  assert.equal(b27.remaining_balance, 8);
});

test('P5-03 & P5-04: Sec. 117(7) refused leave protection preserved in balances, encashment, and idempotent carry-forward', () => {
  const policy = createDefaultLeavePolicySettings();
  const annualRule = resolveEffectiveLeaveRules({ year: 2026, policy }).find((r) => r.leave_type === 'annual')!;
  const casualRule = resolveEffectiveLeaveRules({ year: 2026, policy }).find((r) => r.leave_type === 'casual')!;

  const adjs2026: LeaveBalanceAdjustment[] = [
    { id: 'op', user_id: 'user-a', leave_type: 'annual', leave_year: 2026, adjustment_type: 'opening_balance', days: 45, reason: 'Prior balance', effective_date: '2026-01-01' },
    { id: 'ref', user_id: 'user-a', leave_type: 'annual', leave_year: 2026, adjustment_type: 'refused_leave_adjustment', days: 12, reason: 'BLA Sec 117(7)', effective_date: '2026-06-01' },
    { id: 'enc', user_id: 'user-a', leave_type: 'annual', leave_year: 2026, adjustment_type: 'encashment', days: 3, reason: 'Encashed', effective_date: '2026-08-01' },
  ];

  // Ordinary: 45 - 3 = 42, capped at 40. Protected refused: 12. Total remaining = 52!
  const snap2026 = computeLeaveBalanceForRule({
    rule: annualRule,
    year: 2026,
    leaves: [],
    adjustments: adjs2026,
    eligibleWorkedDaysForYear: 0,
    joinDate: '2022-01-01',
    asOfDate: '2026-12-31',
    ownerUserId: 'user-a',
  });
  assert.equal(snap2026.ordinary_remaining_balance, 40);
  assert.equal(snap2026.refused_leave_protected, 12);
  assert.equal(snap2026.remaining_balance, 52);
  assert.equal(snap2026.capped_at_limit, true);
  assert.equal(snap2026.effective_cap_with_refused, 52);

  // Carry-forward preserves all 12 refused days on top of 40 ordinary cap = 52
  assert.equal(computeCarryForwardToNextYear({ rule: annualRule, fromYearSnapshot: snap2026 }), 52);

  // Casual leave does not allow carry-forward
  const casualSnap = computeLeaveBalanceForRule({ rule: casualRule, year: 2026, leaves: [], adjustments: [], ownerUserId: 'user-a' });
  assert.equal(computeCarryForwardToNextYear({ rule: casualRule, fromYearSnapshot: casualSnap }), 0);
  assert.equal(computeCarryForwardPlan({ rule: casualRule, fromYearSnapshot: casualSnap, existingAdjustments: [], ownerUserId: 'user-a' }).eligible, false);

  // Carry-forward plan is idempotent and prevents double-crediting
  const plan1 = computeCarryForwardPlan({ rule: annualRule, fromYearSnapshot: snap2026, existingAdjustments: adjs2026, ownerUserId: 'user-a' });
  assert.equal(plan1.ordinaryCarryForward, 40);
  assert.equal(plan1.refusedLeaveProtected, 12);
  assert.equal(plan1.totalCarryForward, 52);
  assert.equal(plan1.deltaCarryForward, 40);
  assert.equal(plan1.deltaRefusedLeave, 12);
  assert.equal(plan1.alreadyCarriedForward, false);

  const afterApply: LeaveBalanceAdjustment[] = [
    ...adjs2026,
    { id: 'cf27', user_id: 'user-a', leave_type: 'annual', leave_year: 2027, adjustment_type: 'carry_forward', days: 40, reason: 'CF', effective_date: '2027-01-01' },
    { id: 'ref27', user_id: 'user-a', leave_type: 'annual', leave_year: 2027, adjustment_type: 'refused_leave_adjustment', days: 12, reason: 'Refused CF', effective_date: '2027-01-01' },
  ];
  const plan2 = computeCarryForwardPlan({ rule: annualRule, fromYearSnapshot: snap2026, existingAdjustments: afterApply, ownerUserId: 'user-a' });
  assert.equal(plan2.deltaCarryForward, 0);
  assert.equal(plan2.deltaRefusedLeave, 0);
  assert.equal(plan2.alreadyCarriedForward, true);

  // per_service_period also protects refused leave beyond max_accumulation
  const serviceRule = {
    ...annualRule,
    id: 'custom-service',
    leave_type: 'custom' as const,
    source_type: 'company_policy' as const,
    accrual_method: 'per_service_period' as const,
    accrual_rate: 1,
    max_accumulation: 10,
  };
  const serviceSnap = computeLeaveBalanceForRule({
    rule: serviceRule,
    year: 2026,
    leaves: [],
    adjustments: [
      { id: 'sr', user_id: 'user-a', leave_type: 'custom', custom_category_id: 'custom-service', leave_year: 2026, adjustment_type: 'refused_leave_adjustment', days: 4, reason: 'refused', effective_date: '2026-07-01' },
    ],
    joinDate: '2024-01-01',
    asOfDate: '2026-12-31',
    ownerUserId: 'user-a',
  });
  assert.equal(serviceSnap.ordinary_remaining_balance, 10);
  assert.equal(serviceSnap.refused_leave_protected, 4);
  assert.equal(serviceSnap.remaining_balance, 14);
});

test('P5-05: Duplicate identical half-days never double-count in leave engine OR payroll, and contradictory total_days is sanitized', () => {
  assert.equal(getLeaveRecordDayCount({ start_date: '2026-07-10', end_date: '2026-07-10', day_portion: 'first_half', total_days: 3 }), 0.5);
  assert.equal(getLeaveRecordDayCount({ start_date: '2026-07-10', end_date: '2026-07-11', day_portion: 'full_day', total_days: 9 }), 2);

  const dupHalfLeaves: LeaveRequest[] = [
    { id: 'h1', user_id: 'user-a', leave_type: 'casual', start_date: '2026-07-10', end_date: '2026-07-10', day_portion: 'first_half', status: 'approved', reason: 'am1' },
    { id: 'h2', user_id: 'user-a', leave_type: 'casual', start_date: '2026-07-10', end_date: '2026-07-10', day_portion: 'first_half', status: 'taken', reason: 'am2' },
    { id: 'h3', user_id: 'user-a', leave_type: 'casual', start_date: '2026-07-12', end_date: '2026-07-12', day_portion: 'second_half', status: 'approved', reason: 'pm1' },
    { id: 'h4', user_id: 'user-a', leave_type: 'casual', start_date: '2026-07-12', end_date: '2026-07-12', day_portion: 'second_half', status: 'approved', reason: 'pm2' },
  ];
  const metrics = aggregateMonthlyLeaveMetrics({
    leaves: dupHalfLeaves,
    userId: 'user-a',
    monthYear: '2026-07',
    absentDateSet: new Set(),
  });
  assert.equal(metrics.paidLeaveDays, 1); // 0.5 + 0.5, NOT 2.0!

  const policy = createDefaultLeavePolicySettings();
  const casualRule = resolveEffectiveLeaveRules({ year: 2026, policy }).find((r) => r.leave_type === 'casual')!;
  const bal = computeLeaveBalanceForRule({ rule: casualRule, year: 2026, leaves: dupHalfLeaves, adjustments: [], ownerUserId: 'user-a' });
  assert.equal(bal.used_leave, 1);
});

test('P5-06 & P5-07: Custom categories, custom annual override, validation overlap/pending warning/custom edit credit, and future attendance exclusion', () => {
  const customA = {
    ...resolveEffectiveLeaveRules({ year: 2026, policy: createDefaultLeavePolicySettings() })[0],
    id: 'cust-a',
    leave_type: 'custom' as const,
    label_en: 'Study Leave',
    label_bn: 'শিক্ষা ছুটি',
    source_type: 'company_policy' as const,
    annual_entitlement: 5,
    max_accumulation: 5,
  };
  const customB = {
    ...customA,
    id: 'cust-b',
    label_en: 'Bereavement',
    label_bn: 'শোক ছুটি',
    annual_entitlement: 3,
    max_accumulation: 3,
  };
  const customAnnualOverride = {
    ...resolveEffectiveLeaveRules({ year: 2026, policy: createDefaultLeavePolicySettings() }).find((r) => r.leave_type === 'annual')!,
    id: 'custom-annual-override',
    source_type: 'company_policy' as const,
    accrual_method: 'per_workday' as const,
    accrual_rate: 10,
    max_accumulation: 100,
    min_service_months: 0,
  };

  const att: AttendanceRecord[] = Array.from({ length: 20 }, (_, i) => ({
    id: `att-${i}`,
    user_id: 'user-a',
    date: `2026-01-${String(i + 1).padStart(2, '0')}`,
    status: 'present' as const,
    note: '',
    is_holiday_adjustment: false,
  }));
  // Future attendance record (should be excluded when asOfDate = 2026-01-20)
  att.push({ id: 'att-fut', user_id: 'user-a', date: '2027-02-01', status: 'present', note: '', is_holiday_adjustment: false });

  const balances = computeAllLeaveBalances({
    rules: [customA, customB, customAnnualOverride],
    year: 2026,
    leaves: [
      { id: 'la', user_id: 'user-a', leave_type: 'custom', custom_category_id: 'cust-a', start_date: '2026-03-01', end_date: '2026-03-04', status: 'pending', reason: 'exam' },
      { id: 'lb', user_id: 'user-a', leave_type: 'custom', custom_category_id: 'cust-b', start_date: '2026-04-01', end_date: '2026-04-01', status: 'approved', reason: 'family' },
    ],
    adjustments: [],
    attendance: att,
    policy: { ...createDefaultLeavePolicySettings(), reserve_pending_balance: true, earned_leave_divisor: 18, earned_leave_divisor_is_custom: true },
    joinDate: '2024-01-01',
    asOfDate: '2026-01-20',
    ownerUserId: 'user-a',
  });

  const ba = balances.find((b) => b.custom_category_id === 'cust-a')!;
  const bb = balances.find((b) => b.custom_category_id === 'cust-b')!;
  const bann = balances.find((b) => b.rule_id === 'custom-annual-override')!;
  assert.equal(ba.remaining_balance, 1); // 5 - 4 pending reserved
  assert.equal(bb.remaining_balance, 2); // 3 - 1 approved (completely independent)
  assert.equal(bann.accrued_leave, 1); // 17 non-Friday worked days / 10 (company_policy NOT overridden by statutory 1:18 which would yield 0!)

  // Editing cust-a pending leave from 4 days to 5 days credits back its prior 4 days (1 + 4 = 5 -> NO warning!)
  const editOk = validateLeaveApplication({
    editingId: 'la',
    leaveType: 'custom',
    customCategoryId: 'cust-a',
    startDate: '2026-03-01',
    endDate: '2026-03-05',
    dayPortion: 'full_day',
    status: 'pending',
    reason: 'updated exam',
    rules: [customA, customB],
    balances,
    existingLeaves: [
      { id: 'la', user_id: 'user-a', leave_type: 'custom', custom_category_id: 'cust-a', start_date: '2026-03-01', end_date: '2026-03-04', status: 'pending', reason: 'exam' },
    ],
    attendance: [],
    reservePendingBalance: true,
    ownerUserId: 'user-a',
  });
  assert.equal(editOk.valid, true);
  assert.equal(editOk.warnings.includes('insufficient_balance'), false);

  // Pending new leave exceeding remaining balance warns when reservePendingBalance=true
  const warnPending = validateLeaveApplication({
    leaveType: 'custom',
    customCategoryId: 'cust-a',
    startDate: '2026-05-01',
    endDate: '2026-05-02',
    dayPortion: 'full_day',
    status: 'pending',
    reason: 'extra',
    rules: [customA, customB],
    balances,
    existingLeaves: [
      { id: 'la', user_id: 'user-a', leave_type: 'custom', custom_category_id: 'cust-a', start_date: '2026-03-01', end_date: '2026-03-04', status: 'pending', reason: 'exam' },
    ],
    attendance: [],
    reservePendingBalance: true,
    ownerUserId: 'user-a',
  });
  assert.equal(warnPending.valid, true);
  assert.equal(warnPending.warnings.includes('insufficient_balance'), true);

  // allow_intentional_overlap false blocks, true warns
  const blockedOverlap = validateLeaveApplication({
    leaveType: 'custom',
    customCategoryId: 'cust-b',
    startDate: '2026-03-02',
    endDate: '2026-03-02',
    dayPortion: 'full_day',
    status: 'approved',
    reason: 'overlap',
    rules: [customA, customB],
    balances,
    existingLeaves: [
      { id: 'la', user_id: 'user-a', leave_type: 'custom', custom_category_id: 'cust-a', start_date: '2026-03-01', end_date: '2026-03-04', status: 'pending', reason: 'exam' },
    ],
    attendance: [],
    allowIntentionalOverlap: false,
    ownerUserId: 'user-a',
  });
  assert.equal(blockedOverlap.valid, false);
  assert.ok(blockedOverlap.errors.includes('overlapping_leave'));

  const allowedOverlap = validateLeaveApplication({
    leaveType: 'custom',
    customCategoryId: 'cust-b',
    startDate: '2026-03-02',
    endDate: '2026-03-02',
    dayPortion: 'full_day',
    status: 'approved',
    reason: 'overlap',
    rules: [customA, customB],
    balances,
    existingLeaves: [
      { id: 'la', user_id: 'user-a', leave_type: 'custom', custom_category_id: 'cust-a', start_date: '2026-03-01', end_date: '2026-03-04', status: 'pending', reason: 'exam' },
    ],
    attendance: [],
    allowIntentionalOverlap: true,
    ownerUserId: 'user-a',
  });
  assert.equal(allowedOverlap.valid, true);
  assert.ok(allowedOverlap.warnings.includes('overlapping_leave'));
});

test('P5-09 & P5-10: All 7 leave statuses, reactivation clears cancelled metadata, strict owner isolation, Demo policy normalization', () => {
  const policy = createDefaultLeavePolicySettings();
  const casualRule = resolveEffectiveLeaveRules({ year: 2026, policy }).find((r) => r.leave_type === 'casual')!;

  const statuses: LeaveRequest[] = [
    { id: 's1', user_id: 'user-a', leave_type: 'casual', start_date: '2026-01-01', end_date: '2026-01-01', status: 'draft', reason: 'd' },
    { id: 's2', user_id: 'user-a', leave_type: 'casual', start_date: '2026-01-02', end_date: '2026-01-02', status: 'pending', reason: 'p' },
    { id: 's3', user_id: 'user-a', leave_type: 'casual', start_date: '2026-01-03', end_date: '2026-01-03', status: 'approved', reason: 'a' },
    { id: 's4', user_id: 'user-a', leave_type: 'casual', start_date: '2026-01-04', end_date: '2026-01-04', status: 'rejected', reason: 'r' },
    { id: 's5', user_id: 'user-a', leave_type: 'casual', start_date: '2026-01-05', end_date: '2026-01-05', status: 'cancelled', reason: 'c' },
    { id: 's6', user_id: 'user-a', leave_type: 'casual', start_date: '2026-01-06', end_date: '2026-01-06', status: 'taken', reason: 't' },
    { id: 's7', user_id: 'user-a', leave_type: 'casual', start_date: '2026-01-07', end_date: '2026-01-07', status: 'partially_taken', reason: 'pt' },
    // Foreign, blank, malformed owner rows must be strictly excluded
    { id: 'f1', user_id: 'user-b', leave_type: 'casual', start_date: '2026-02-01', end_date: '2026-02-05', status: 'approved', reason: 'foreign' },
    { id: 'f2', user_id: '', leave_type: 'casual', start_date: '2026-02-06', end_date: '2026-02-08', status: 'approved', reason: 'blank' },
    { id: 'f3', user_id: '   ', leave_type: 'casual', start_date: '2026-02-09', end_date: '2026-02-10', status: 'approved', reason: 'whitespace' },
  ];

  const bal = computeLeaveBalanceForRule({
    rule: casualRule,
    year: 2026,
    leaves: statuses,
    adjustments: [],
    reservePendingBalance: false,
    ownerUserId: 'user-a',
  });
  assert.equal(bal.used_leave, 3); // approved + taken + partially_taken ONLY
  assert.equal(bal.pending_leave, 1);
  assert.equal(bal.rejected_leave, 1);
  assert.equal(bal.cancelled_leave, 1);
  assert.equal(bal.remaining_balance, 7);

  // Reactivating a cancelled leave clears active cancelled_at/cancelled_reason while preserving history
  const cancelled = applyLeaveStatusTransition({
    record: statuses[0],
    nextStatus: 'cancelled',
    note: 'Mistake',
    nowIso: '2026-01-01T10:00:00.000Z',
  });
  assert.equal(cancelled.cancelled_at, '2026-01-01T10:00:00.000Z');
  assert.equal(cancelled.cancelled_reason, 'Mistake');

  const reactivated = applyLeaveStatusTransition({
    record: cancelled,
    nextStatus: 'approved',
    note: 'Restored',
    nowIso: '2026-01-02T10:00:00.000Z',
  });
  assert.equal(reactivated.status, 'approved');
  assert.equal(reactivated.cancelled_at, null);
  assert.equal(reactivated.cancelled_reason, '');
  assert.equal(reactivated.status_history?.length, 2);
  assert.equal(reactivated.status_history?.[0].status, 'cancelled');
  assert.equal(reactivated.status_history?.[1].status, 'approved');

  // Demo Mode hydration normalizes leavePolicy safely and drops foreign records
  const demoBase: PersistedAppState = {
    user: { id: DEMO_WORKER_ID, email: 'demo@example.com', role: 'worker', language_pref: 'en', public_user_id: null },
    hasCompletedProfile: true,
    registeredAccounts: [],
    profile: { ...sampleProfile, id: DEMO_WORKER_ID },
    attendance: [],
    overtime: [],
    leaves: [],
    holidayEvents: [],
    leaveRules: [],
    leaveAdjustments: [],
    leavePolicy: createDefaultLeavePolicySettings(),
    paySlips: [],
    companies: [],
    grades: [sampleGrade],
    helplines: [],
    ads: [],
    notifications: [],
    dismissedNotificationIds: [],
    readGlobalNotificationIds: [],
    notificationPrefs: {
      pushEnabled: false,
      dailyLogReminder: false,
      paydayAlert: false,
      holidayCompAlert: false,
    },
    reminderTracker: {
      lastDailyReminderDate: null,
      lastSalaryReminderMonth: null,
    },
    holidayCompensationTarget: 0,
  };
  const hydrated = sanitizeDemoSnapshot(
    {
      ...demoBase,
      leavePolicy: {
        establishment_type: 'factory',
        weekly_off_day: 5,
        earned_leave_divisor: 18,
        earned_leave_max_cap: 40,
        maternity_entitlement_days: 120,
        festival_holiday_entitlement_days: 13,
        reserve_pending_balance: false,
        allow_intentional_overlap: false,
      },
      leaves: [{ id: 'foreign-demo', user_id: 'other-uuid', leave_type: 'casual', start_date: '2026-01-01', end_date: '2026-01-01', status: 'approved', reason: 'no' }],
    },
    demoBase,
    'en',
    '2026-12',
    '2026-12-22'
  );
  assert.equal(hydrated.leaves.length, 0);
  assert.equal(hydrated.leavePolicy.worker_age_category, 'adult');
  assert.equal(hydrated.leavePolicy.earned_leave_divisor_is_custom, undefined);
});

test('P5-Historical effective rules remain stable when newer rules are introduced', () => {
  const policy = createDefaultLeavePolicySettings();
  const baseRule = resolveEffectiveLeaveRules({ year: 2026, policy }).find((r) => r.leave_type === 'casual')!;
  const rules = [
    { ...baseRule, id: 'old-cl', annual_entitlement: 10, effective_from: '2024-01-01', effective_to: '2025-12-31' },
    { ...baseRule, id: 'new-cl', annual_entitlement: 12, effective_from: '2026-01-01', effective_to: null },
  ];
  const r2025 = resolveEffectiveLeaveRules({ year: 2025, policy, customRules: rules, referenceDateIso: '2025-12-31' }).find((r) => r.leave_type === 'casual')!;
  const r2026 = resolveEffectiveLeaveRules({ year: 2026, policy, customRules: rules, referenceDateIso: '2026-12-31' }).find((r) => r.leave_type === 'casual')!;
  assert.equal(r2025.annual_entitlement, 10);
  assert.equal(r2026.annual_entitlement, 12);
});

test('P5 Final Correction: Established statutory caps and undefined-cap combinations never fabricate 40 as statutory', () => {
  // 1. All established statutory cap combinations
  const statutoryMatrix = [
    ['factory', 'adult', 40],
    ['road_transport', 'adult', 40],
    ['tea_plantation', 'adult', 60],
    ['shop', 'adult', 60],
    ['commercial_industrial', 'adult', 60],
    ['factory', 'adolescent', 60],
    ['tea_plantation', 'adolescent', 60],
    ['shop', 'adolescent', 80],
    ['commercial_industrial', 'adolescent', 80],
  ] as const;

  for (const [est, age, expectedCap] of statutoryMatrix) {
    assert.equal(getStatutoryEarnedLeaveCapOrNull(est, age), expectedCap);
    assert.equal(isStatutoryEarnedLeaveCapDefined(est, age), true);

    const policy = normalizeLoadedLeavePolicy({
      establishment_type: est,
      worker_age_category: age,
      earned_leave_max_cap: 15, // stale non-custom value must sync to statutory
      earned_leave_max_cap_is_custom: false,
    });
    assert.equal(policy.earned_leave_max_cap, expectedCap);
    assert.equal(policy.earned_leave_max_cap_is_custom, false);

    const hydrated = resolveEarnedLeaveCapDraftForPolicy({
      establishmentType: est,
      ageCategory: age,
      currentCapInput: policy.earned_leave_max_cap,
      currentCapIsCustom: policy.earned_leave_max_cap_is_custom,
      mode: 'hydrate',
    });
    assert.equal(hydrated.capInput, String(expectedCap));
    assert.equal(hydrated.capIsCustom, false);
    assert.equal(hydrated.statutoryCap, expectedCap);
  }

  // 2. Every undefined-cap combination MUST return null and evaluate uncapped (never 40)
  const undefinedMatrix = [
    ['newspaper', 'adult'],
    ['custom', 'adult'],
    ['road_transport', 'adolescent'],
    ['newspaper', 'adolescent'],
    ['custom', 'adolescent'],
  ] as const;

  for (const [est, age] of undefinedMatrix) {
    assert.equal(getStatutoryEarnedLeaveCapOrNull(est, age), null);
    assert.equal(isStatutoryEarnedLeaveCapDefined(est, age), false);

    // Even if DB column holds legacy 40 solely for CHECK (1..366), UI draft must be '' (not '40')
    const hydrated = resolveEarnedLeaveCapDraftForPolicy({
      establishmentType: est,
      ageCategory: age,
      currentCapInput: 40,
      currentCapIsCustom: false,
      mode: 'hydrate',
    });
    assert.equal(hydrated.capInput, '');
    assert.equal(hydrated.capIsCustom, false);
    assert.equal(hydrated.statutoryCap, null);

    // Save + normalize round-trip keeps effectiveCapOrNull === null and balance uncapped
    const saveRes = resolveEarnedLeaveCapForSave({
      establishmentType: est,
      ageCategory: age,
      capInput: hydrated.capInput,
      capIsCustom: hydrated.capIsCustom,
      existingStoredCap: 40,
    });
    assert.equal(saveRes.effectiveCapOrNull, null);
    assert.equal(saveRes.capIsCustom, false);

    const persisted = normalizeLoadedLeavePolicy({
      establishment_type: est,
      worker_age_category: age,
      earned_leave_max_cap: saveRes.dbMaxCap,
      earned_leave_max_cap_is_custom: saveRes.capIsCustom,
    });
    const rules = resolveEffectiveLeaveRules({
      year: 2026,
      policy: persisted,
      referenceDateIso: '2026-06-01',
    });
    const annualRule = rules.find((r) => r.leave_type === 'annual')!;
    assert.equal(annualRule.max_accumulation, 0);

    // Balance calculation with 55 opening days MUST NOT cap at 40!
    const balances = computeAllLeaveBalances({
      rules,
      year: 2026,
      leaves: [],
      adjustments: [
        {
          id: `op-${est}-${age}`,
          user_id: 'user-a',
          leave_type: 'annual',
          leave_year: 2026,
          adjustment_type: 'opening_balance',
          days: 55,
          reason: 'Opening',
          effective_date: '2026-01-01',
        },
      ],
      attendance: [],
      policy: persisted,
      joinDate: '2024-01-01',
      asOfDate: '2026-06-01',
      ownerUserId: 'user-a',
    });
    const annualBal = balances.find((b) => b.leave_type === 'annual')!;
    assert.equal(annualBal.ordinary_cap, null);
    assert.equal(annualBal.capped_at_limit, false);
    assert.equal(annualBal.remaining_balance, 55);
  }
});

test('P5 Final Correction: Establishment & age-category transitions, custom preservation, legacy compatibility, and Demo Mode', () => {
  // Capped -> Undefined-cap establishment transition clears input to '' (never leaves 40)
  const factoryToNewspaper = resolveEarnedLeaveCapDraftForPolicy({
    establishmentType: 'newspaper',
    ageCategory: 'adult',
    currentCapInput: '40',
    currentCapIsCustom: false,
    mode: 'transition',
  });
  assert.deepEqual(factoryToNewspaper, { capInput: '', capIsCustom: false, statutoryCap: null });

  const factoryToCustom = resolveEarnedLeaveCapDraftForPolicy({
    establishmentType: 'custom',
    ageCategory: 'adult',
    currentCapInput: '40',
    currentCapIsCustom: false,
    mode: 'transition',
  });
  assert.deepEqual(factoryToCustom, { capInput: '', capIsCustom: false, statutoryCap: null });

  // Undefined-cap -> Capped establishment transition adopts authoritative statutory cap
  const newspaperToShop = resolveEarnedLeaveCapDraftForPolicy({
    establishmentType: 'shop',
    ageCategory: 'adult',
    currentCapInput: '',
    currentCapIsCustom: false,
    mode: 'transition',
  });
  assert.deepEqual(newspaperToShop, { capInput: '60', capIsCustom: false, statutoryCap: 60 });

  // Adult -> Adolescent transitions
  assert.deepEqual(
    resolveEarnedLeaveCapDraftForPolicy({
      establishmentType: 'factory',
      ageCategory: 'adolescent',
      currentCapInput: '40',
      currentCapIsCustom: false,
      mode: 'transition',
    }),
    { capInput: '60', capIsCustom: false, statutoryCap: 60 }
  );
  assert.deepEqual(
    resolveEarnedLeaveCapDraftForPolicy({
      establishmentType: 'shop',
      ageCategory: 'adolescent',
      currentCapInput: '60',
      currentCapIsCustom: false,
      mode: 'transition',
    }),
    { capInput: '80', capIsCustom: false, statutoryCap: 80 }
  );
  assert.deepEqual(
    resolveEarnedLeaveCapDraftForPolicy({
      establishmentType: 'road_transport',
      ageCategory: 'adolescent',
      currentCapInput: '40',
      currentCapIsCustom: false,
      mode: 'transition',
    }),
    { capInput: '', capIsCustom: false, statutoryCap: null }
  );

  // Adolescent -> Adult transitions
  assert.deepEqual(
    resolveEarnedLeaveCapDraftForPolicy({
      establishmentType: 'factory',
      ageCategory: 'adult',
      currentCapInput: '60',
      currentCapIsCustom: false,
      mode: 'transition',
    }),
    { capInput: '40', capIsCustom: false, statutoryCap: 40 }
  );
  assert.deepEqual(
    resolveEarnedLeaveCapDraftForPolicy({
      establishmentType: 'road_transport',
      ageCategory: 'adult',
      currentCapInput: '',
      currentCapIsCustom: false,
      mode: 'transition',
    }),
    { capInput: '40', capIsCustom: false, statutoryCap: 40 }
  );

  // Explicit custom cap preserved across establishment & age transitions (including undefined-cap targets)
  const customKept = resolveEarnedLeaveCapDraftForPolicy({
    establishmentType: 'newspaper',
    ageCategory: 'adolescent',
    currentCapInput: '72',
    currentCapIsCustom: true,
    mode: 'transition',
  });
  assert.deepEqual(customKept, { capInput: '72', capIsCustom: true, statutoryCap: null });

  const customSave = resolveEarnedLeaveCapForSave({
    establishmentType: 'newspaper',
    ageCategory: 'adolescent',
    capInput: customKept.capInput,
    capIsCustom: customKept.capIsCustom,
    existingStoredCap: 40,
  });
  assert.deepEqual(customSave, { dbMaxCap: 72, capIsCustom: true, effectiveCapOrNull: 72 });

  // Saving empty undefined-cap does NOT overwrite an existing valid stored custom cap with 40
  const keepExistingOnEmptySave = resolveEarnedLeaveCapForSave({
    establishmentType: 'custom',
    ageCategory: 'adult',
    capInput: '',
    capIsCustom: false,
    existingStoredCap: 75,
  });
  assert.deepEqual(keepExistingOnEmptySave, {
    dbMaxCap: 75,
    capIsCustom: false,
    effectiveCapOrNull: null,
  });

  // Legacy provenance (null / undefined) preserved untouched across hydrate, transition, and save
  for (const legacyFlag of [null, undefined] as const) {
    const legacyHydrated = resolveEarnedLeaveCapDraftForPolicy({
      establishmentType: 'newspaper',
      ageCategory: 'adult',
      currentCapInput: 65,
      currentCapIsCustom: legacyFlag,
      mode: 'hydrate',
    });
    assert.deepEqual(legacyHydrated, { capInput: '65', capIsCustom: legacyFlag, statutoryCap: null });

    const legacyTrans = resolveEarnedLeaveCapDraftForPolicy({
      establishmentType: 'road_transport',
      ageCategory: 'adolescent',
      currentCapInput: legacyHydrated.capInput,
      currentCapIsCustom: legacyHydrated.capIsCustom,
      mode: 'transition',
    });
    assert.deepEqual(legacyTrans, { capInput: '65', capIsCustom: legacyFlag, statutoryCap: null });

    const legacySave = resolveEarnedLeaveCapForSave({
      establishmentType: 'road_transport',
      ageCategory: 'adolescent',
      capInput: legacyTrans.capInput,
      capIsCustom: legacyTrans.capIsCustom,
      existingStoredCap: 65,
    });
    assert.deepEqual(legacySave, {
      dbMaxCap: 65,
      capIsCustom: legacyFlag,
      effectiveCapOrNull: 65,
    });
  }

  // Demo Mode normalization preserves undefined-cap semantics and never forces statutory 40
  const demoBase: PersistedAppState = {
    user: { id: DEMO_WORKER_ID, email: 'demo@example.com', role: 'worker', language_pref: 'en', public_user_id: null },
    hasCompletedProfile: true,
    registeredAccounts: [],
    profile: { ...sampleProfile, id: DEMO_WORKER_ID },
    attendance: [],
    overtime: [],
    leaves: [],
    holidayEvents: [],
    leaveRules: [],
    leaveAdjustments: [],
    leavePolicy: createDefaultLeavePolicySettings(),
    paySlips: [],
    companies: [],
    grades: [sampleGrade],
    helplines: [],
    ads: [],
    notifications: [],
    dismissedNotificationIds: [],
    readGlobalNotificationIds: [],
    notificationPrefs: {
      pushEnabled: false,
      dailyLogReminder: false,
      paydayAlert: false,
      holidayCompAlert: false,
    },
    reminderTracker: {
      lastDailyReminderDate: null,
      lastSalaryReminderMonth: null,
    },
    holidayCompensationTarget: 0,
  };
  const demoHydrated = sanitizeDemoSnapshot(
    {
      ...demoBase,
      leavePolicy: {
        establishment_type: 'road_transport',
        worker_age_category: 'adolescent',
        weekly_off_day: 5,
        earned_leave_divisor: 18,
        earned_leave_max_cap: 70,
        earned_leave_divisor_is_custom: false,
        earned_leave_max_cap_is_custom: false,
        maternity_entitlement_days: 120,
        festival_holiday_entitlement_days: 13,
        reserve_pending_balance: false,
        allow_intentional_overlap: false,
      },
    },
    demoBase,
    'en',
    '2026-12',
    '2026-12-23'
  );
  assert.equal(demoHydrated.leavePolicy.earned_leave_max_cap_is_custom, false);
  assert.equal(demoHydrated.leavePolicy.earned_leave_max_cap, 70); // untouched, NOT overwritten with 40
  const demoRules = resolveEffectiveLeaveRules({
    year: 2026,
    policy: demoHydrated.leavePolicy,
    referenceDateIso: '2026-12-23',
  });
  assert.equal(demoRules.find((r) => r.leave_type === 'annual')?.max_accumulation, 0);

  // Static check: LeavesPage.tsx must NEVER call getDefaultEarnedLeaveCapForEstablishment()
  const leavesPageSource = fs.readFileSync(path.resolve('src/pages/LeavesPage.tsx'), 'utf8');
  assert.equal(leavesPageSource.includes('getDefaultEarnedLeaveCapForEstablishment'), false);
  assert.match(leavesPageSource, /resolveEarnedLeaveCapDraftForPolicy\(/);
  assert.match(leavesPageSource, /resolveEarnedLeaveCapForSave\(/);
});


