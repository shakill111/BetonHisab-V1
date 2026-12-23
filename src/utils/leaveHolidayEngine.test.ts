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
import { calculateMonthlyPayroll } from './calculations';
import { reconcileAppDataForSettlement } from './finalSettlementEngine';
import { buildAlternativeHolidayLinks, buildApprovedLeaveDateSet, isWeeklyOffDate } from './fridayDutyEngine';
import {
  applyLeaveStatusTransition,
  calculateAuthoritativeEarnedLeave,
  classifyCalendarDay,
  computeAllLeaveBalances,
  computeCarryForwardToNextYear,
  computeLeaveBalanceForRule,
  countEligibleWorkedDaysForEarnedLeave,
  createDefaultLeavePolicySettings,
  evaluateMaternityEligibility,
  getLeaveRecordDayCount,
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
