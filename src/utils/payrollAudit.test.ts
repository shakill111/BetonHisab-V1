import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  AttendanceRecord,
  HolidayEvent,
  LeavePolicySettings,
  LeaveRequest,
  OvertimeRecord,
  WageGrade,
  WorkerProfile,
} from '../types/rmg';
import {
  calculateDailyEarningBreakdown,
  calculateDailyTotalEarned,
  calculateHourlyOtRate,
  calculateMonthlyPayroll,
  resolveOvertimeEntryPurePay,
  roundCurrency,
  sanitizeNonNegativeNumber,
} from './calculations';
import {
  calculateEarnedLeaveFromAttendance,
  calculateFinalSettlement,
  getDefaultEarnedLeaveDivisor,
  reconcileAppDataForSettlement,
} from './finalSettlementEngine';
import {
  calculateAuthoritativeEarnedLeave,
  countEligibleWorkedDaysForEarnedLeave,
  resolveEffectiveLeaveRules,
} from './leaveHolidayEngine';
import { buildPaySlipMonthSummaries, calculateMonthSalary } from './salaryEngine';
import { buildYearlyReportData } from './yearlyReportEngine';

const GRADE_2_2026: WageGrade = {
  id: 'grade-2',
  grade_name: 'Grade 2 (RMG 2026)',
  basic_wage: 11200,
  house_rent: 5600,
  medical: 750,
  conveyance: 450,
  food: 2000,
  default_ot_rate: roundCurrency((11200 / 208) * 2),
};

const BASE_PROFILE: WorkerProfile = {
  id: 'worker-p3',
  full_name: 'Test Worker',
  worker_id: 'BH-300',
  company_id: 'comp-1',
  branch: 'Line A',
  join_date: '2023-01-01',
  wage_schedule_id: 'rmg-2026',
  grade_id: 'grade-2',
  base_salary: 20000,
  dearness_allowance: 1500,
  custom_ot_rate: null,
  snack_bill_rate: 50,
  night_bill_rate: 120,
  target_bonus: 500,
  attendance_bonus: 800,
  festival_bonus: 5600,
};

const BASE_POLICY: LeavePolicySettings = {
  establishment_type: 'factory',
  weekly_off_day: 5,
  earned_leave_divisor: 18,
  earned_leave_max_cap: 40,
  maternity_entitlement_days: 120,
  festival_holiday_entitlement_days: 13,
  reserve_pending_balance: false,
  allow_intentional_overlap: false,
};

test('sanitizeNonNegativeNumber handles NaN, Infinity, negative, and non-numeric values safely', () => {
  assert.equal(sanitizeNonNegativeNumber(42), 42);
  assert.equal(sanitizeNonNegativeNumber(0), 0);
  assert.equal(sanitizeNonNegativeNumber(-10, 5), 5);
  assert.equal(sanitizeNonNegativeNumber(Number.NaN, 12), 12);
  assert.equal(sanitizeNonNegativeNumber(Number.POSITIVE_INFINITY, 7), 7);
  assert.equal(sanitizeNonNegativeNumber('100', 0), 0);
  assert.equal(sanitizeNonNegativeNumber(-1, -5), 0);
});

test('calculateMonthlyPayroll isolates user_id, sanitizes invalid OT/rates, and reconciles otAllowancePay', () => {
  const attendance: AttendanceRecord[] = [
    {
      id: 'a1',
      user_id: BASE_PROFILE.id,
      date: '2026-03-01',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
    },
    {
      id: 'a-foreign',
      user_id: 'other-user',
      date: '2026-03-02',
      status: 'absent',
      note: '',
      is_holiday_adjustment: false,
    },
  ];
  const overtime: OvertimeRecord[] = [
    {
      id: 'o1',
      user_id: BASE_PROFILE.id,
      date: '2026-03-01',
      hours: 2,
      snack_bill: true,
      night_bill: true,
      calculated_amount: 0,
    },
    {
      id: 'o-bad',
      user_id: BASE_PROFILE.id,
      date: '2026-03-03',
      hours: Number.NaN,
      snack_bill: false,
      night_bill: false,
      calculated_amount: -100,
    },
    {
      id: 'o-neg',
      user_id: BASE_PROFILE.id,
      date: '2026-03-04',
      hours: -5,
      snack_bill: false,
      night_bill: false,
      calculated_amount: 0,
    },
    {
      id: 'o-foreign',
      user_id: 'other-user',
      date: '2026-03-05',
      hours: 10,
      snack_bill: true,
      night_bill: false,
      calculated_amount: 5000,
    },
  ];
  const leaves: LeaveRequest[] = [
    {
      id: 'l-foreign',
      user_id: 'other-user',
      leave_type: 'unpaid',
      start_date: '2026-03-06',
      end_date: '2026-03-10',
      status: 'approved',
      reason: 'Foreign LWP',
    },
  ];

  const summary = calculateMonthlyPayroll({
    monthYear: '2026-03',
    profile: { ...BASE_PROFILE, snack_bill_rate: -20, night_bill_rate: Number.NaN },
    grade: GRADE_2_2026,
    attendance,
    overtime,
    leaves,
  });

  assert.equal(summary.presentDays, 1);
  assert.equal(summary.absentDays, 0);
  assert.equal(summary.unpaidLeaveDays, 0);
  assert.equal(summary.totalOtHours, 2);
  // Invalid negative snack_bill_rate falls back to DEFAULT_SNACK_BILL_BDT (40); NaN night_bill_rate falls back to 100
  assert.equal(summary.otBillsPay, 140);
  assert.equal(
    summary.otAllowancePay,
    roundCurrency((summary.gradeNonBasicAllowances ?? 0) + (summary.otBillsPay ?? 0))
  );
  assert.equal(Number.isFinite(summary.netSalary), true);
});

test('calculateDailyEarningBreakdown & calculateDailyTotalEarned include dearnessAllowance on holiday duties', () => {
  const rate = calculateHourlyOtRate(GRADE_2_2026.basic_wage, null, 1500);
  const otEarned = roundCurrency(2 * rate);
  const expectedHolidayShare = roundCurrency((GRADE_2_2026.basic_wage + 1500) / 30);

  const fridayBreakdown = calculateDailyEarningBreakdown({
    status: 'friday_duty',
    isHolidayAdjustment: false,
    grade: GRADE_2_2026,
    dearnessAllowance: 1500,
    otEarned,
  });
  assert.equal(fridayBreakdown.formulaType, 'friday_or_holiday');
  assert.equal(fridayBreakdown.baseWageComponent, expectedHolidayShare);
  assert.equal(
    fridayBreakdown.total,
    calculateDailyTotalEarned({
      status: 'friday_duty',
      isHolidayAdjustment: false,
      grade: GRADE_2_2026,
      dearnessAllowance: 1500,
      otEarned,
    })
  );

  // general_duty uses regular daily gross / 26, not (basic + DA) / 30 holiday share
  const generalBreakdown = calculateDailyEarningBreakdown({
    status: 'friday_duty',
    dutyType: 'general_duty',
    alternativeHolidayDate: '2026-03-15',
    isHolidayAdjustment: false,
    grade: GRADE_2_2026,
    dearnessAllowance: 1500,
    otEarned: 0,
  });
  assert.equal(generalBreakdown.formulaType, 'present');
  assert.equal(generalBreakdown.baseWageComponent, roundCurrency(20000 / 26));
});

test('calculateMonthSalary strips embedded OT allowances even when grade is omitted and adds holidayDutyBonus only for unadjusted duties', () => {
  const inferredBasic = roundCurrency(BASE_PROFILE.base_salary * 0.54);
  const rate = calculateHourlyOtRate(inferredBasic, null, BASE_PROFILE.dearness_allowance ?? 0);
  const embeddedStored = roundCurrency(2 * rate + 50 + 120); // pure OT + snack (50) + night (120)

  const resolved = resolveOvertimeEntryPurePay({
    hours: 2,
    hourlyOtRate: rate,
    snackBill: true,
    nightBill: true,
    storedCalculatedAmount: embeddedStored,
    snackRate: 50,
    nightRate: 120,
  });
  assert.equal(resolved.rowAllowances, 170);
  assert.equal(resolved.pureOtPay, roundCurrency(2 * rate));

  // Verify calculateMonthSalary without `grade` still strips embedded snack/night allowance (no double counting)
  const calcNoGrade = calculateMonthSalary(BASE_PROFILE.id, 3, 2026, {
    profile: BASE_PROFILE,
    attendance: [
      {
        id: 'att-legacy-hd',
        user_id: BASE_PROFILE.id,
        date: '2026-03-26',
        status: 'holiday_duty',
        note: '',
        is_holiday_adjustment: false,
      },
      {
        id: 'att-gd',
        user_id: BASE_PROFILE.id,
        date: '2026-03-13',
        status: 'friday_duty',
        duty_type: 'general_duty',
        alternative_holiday_date: '2026-03-15',
        note: '',
        is_holiday_adjustment: false,
      },
    ],
    overtime: [
      {
        id: 'ot-emb',
        user_id: BASE_PROFILE.id,
        date: '2026-03-26',
        hours: 2,
        snack_bill: true,
        night_bill: true,
        calculated_amount: embeddedStored,
      },
    ],
    manualTargetBonus: 0,
  });

  assert.equal(calcNoGrade.allowances, 170);
  assert.equal(calcNoGrade.otAmount, roundCurrency(2 * rate));
  assert.equal(calcNoGrade.unadjustedHolidayDutyDays, 1);
  // Holiday duty bonus uses (basic + DA) / 30; since grade is omitted, salaryEngine uses baseSalary * 0.54
  assert.equal(
    calcNoGrade.holidayDutyBonus,
    roundCurrency((inferredBasic + (BASE_PROFILE.dearness_allowance ?? 0)) / 30)
  );
  assert.equal(
    calcNoGrade.grossEarnings,
    roundCurrency(
      calcNoGrade.baseSalary +
        calcNoGrade.otAmount +
        calcNoGrade.allowances +
        (calcNoGrade.holidayDutyBonus ?? 0) +
        calcNoGrade.attendanceBonus +
        calcNoGrade.targetBonus +
        calcNoGrade.festivalBonus
    )
  );
});

test('countEligibleWorkedDaysForEarnedLeave excludes regular present on Fridays AND Govt Holidays while counting worked duty types', () => {
  const holidays: HolidayEvent[] = [
    {
      id: 'h-indep',
      user_id: BASE_PROFILE.id,
      name_en: 'Independence Day',
      name_bn: 'স্বাধীনতা দিবস',
      date: '2026-03-26', // Thursday
      event_type: 'festival_holiday',
      is_paid: true,
      effective_year: 2026,
      status: 'active',
    },
  ];
  const attendance: AttendanceRecord[] = [
    // Regular weekday (Wednesday) — COUNT
    {
      id: 'w1',
      user_id: BASE_PROFILE.id,
      date: '2026-03-25',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
    },
    // Regular present on Friday (weekly off, non-holiday) — EXCLUDE
    {
      id: 'f-present',
      user_id: BASE_PROFILE.id,
      date: '2026-03-20',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
    },
    // Regular present on Govt Holiday (non-Friday) — EXCLUDE
    {
      id: 'h-present',
      user_id: BASE_PROFILE.id,
      date: '2026-03-26',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
    },
    // Actual general_duty on Friday — COUNT
    {
      id: 'f-gd',
      user_id: BASE_PROFILE.id,
      date: '2026-03-27',
      status: 'friday_duty',
      duty_type: 'general_duty',
      alternative_holiday_date: '2026-03-29',
      note: '',
      is_holiday_adjustment: false,
    },
    // Actual holiday_duty on holiday — COUNT
    {
      id: 'h-duty',
      user_id: BASE_PROFILE.id,
      date: '2026-03-17',
      status: 'holiday_duty',
      note: '',
      is_holiday_adjustment: false,
    },
  ];

  const worked = countEligibleWorkedDaysForEarnedLeave({
    attendance,
    overtime: [],
    leaves: [],
    holidayEvents: holidays,
    joinDate: '2023-01-01',
    asOfDate: '2026-03-31',
  });
  assert.equal(worked, 3);
});

test('resolveEffectiveLeaveRules switches cleanly at exact 2025-11-17 boundary and respects policy overrides', () => {
  // On 2025-11-16, policy overrides for maternity (120) / festival_holiday (13) must NOT retroactively distort historical rules
  const preRules = resolveEffectiveLeaveRules({
    year: 2025,
    referenceDateIso: '2025-11-16',
    policy: {
      ...BASE_POLICY,
      maternity_entitlement_days: 120,
      festival_holiday_entitlement_days: 13,
    },
  });
  const preMat = preRules.find((r) => r.leave_type === 'maternity');
  const preFest = preRules.find((r) => r.leave_type === 'festival_holiday');
  assert.equal(preMat?.annual_entitlement, 112);
  assert.equal(preFest?.annual_entitlement, 11);

  // On exact 2025-11-17 boundary, post-amendment defaults and explicit policy overrides apply
  const postRules = resolveEffectiveLeaveRules({
    year: 2025,
    referenceDateIso: '2025-11-17',
    policy: {
      ...BASE_POLICY,
      maternity_entitlement_days: 120,
      festival_holiday_entitlement_days: 13,
    },
  });
  assert.equal(postRules.find((r) => r.leave_type === 'maternity')?.annual_entitlement, 120);
  assert.equal(postRules.find((r) => r.leave_type === 'festival_holiday')?.annual_entitlement, 13);

  // Higher custom policy override (e.g., 14 festival days) is preserved on 2026
  const customRules = resolveEffectiveLeaveRules({
    year: 2026,
    referenceDateIso: '2026-01-10',
    policy: {
      ...BASE_POLICY,
      festival_holiday_entitlement_days: 14,
    },
  });
  assert.equal(customRules.find((r) => r.leave_type === 'festival_holiday')?.annual_entitlement, 14);
});

test('calculateAuthoritativeEarnedLeave rejects missing or invalid joinDate when minServiceMonths > 0', () => {
  const missingJoin = calculateAuthoritativeEarnedLeave({
    joinDate: '',
    asOfDate: '2026-03-31',
    eligibleWorkedDays: 200,
    divisor: 18,
    maxAccumulationCap: 40,
    minServiceMonths: 12,
  });
  assert.equal(missingJoin.eligibleServiceCompleted, false);
  assert.equal(missingJoin.serviceMonths, 0);
  assert.equal(missingJoin.grossAccruedDays, 0);

  const invalidJoin = calculateAuthoritativeEarnedLeave({
    joinDate: 'not-a-date',
    asOfDate: '2026-03-31',
    eligibleWorkedDays: 200,
    divisor: 18,
    maxAccumulationCap: 40,
    minServiceMonths: 12,
  });
  assert.equal(invalidJoin.eligibleServiceCompleted, false);
  assert.equal(invalidJoin.grossAccruedDays, 0);
});

test('finalSettlementEngine defaults to 18-day divisor, flags deductionsExceedEarnings, and excludes OT-only duties from loggedWorkingDays', () => {
  assert.equal(getDefaultEarnedLeaveDivisor(), 18);

  const el18 = calculateEarnedLeaveFromAttendance({ presentDays: 36, divisor: 18, maxCapDays: 40 });
  const el14 = calculateEarnedLeaveFromAttendance({ presentDays: 36, divisor: 14, maxCapDays: 40 });
  assert.equal(el18.grossEarnedDays, 2);
  assert.equal(el14.grossEarnedDays, 2);
  assert.equal(
    calculateEarnedLeaveFromAttendance({ presentDays: 18, divisor: 18, maxCapDays: 40 }).grossEarnedDays,
    1
  );
  assert.equal(
    calculateEarnedLeaveFromAttendance({ presentDays: 14, divisor: 14, maxCapDays: 40 }).grossEarnedDays,
    1
  );

  // Deductions exceed earnings
  const negativeNet = calculateFinalSettlement({
    joinDate: '2025-10-01',
    separationDate: '2026-03-31',
    basicWage: 11200,
    dearnessAllowance: 0,
    grossSalary: 20000,
    hourlyOtRate: 107.69,
    separationReason: 'resignation',
    workerCategory: 'permanent_monthly',
    noticeServedOrGiven: false,
    noticeServedDays: 0,
    gratuityPolicy: 'statutory',
    unavailedEarnedLeaveDays: 0,
    pendingWorkedDays: 5,
    pendingOtHours: 0,
    advanceDeduction: 10000,
  });
  assert.equal(negativeNet.deductionsExceedEarnings, true);
  assert.equal(negativeNet.rawNetSettlement < 0, true);
  assert.equal(negativeNet.netSettlement, 0);

  // 6-month rounding + worker category matrix + total reconciliation
  const retrenchment = calculateFinalSettlement({
    joinDate: '2022-01-01',
    separationDate: '2025-07-15', // 3 yrs 6 mos -> rounds to 4 yrs
    basicWage: 11200,
    dearnessAllowance: 1500,
    grossSalary: 20000,
    hourlyOtRate: 122.12,
    separationReason: 'retrenchment',
    workerCategory: 'permanent_monthly',
    noticeServedOrGiven: false,
    noticeServedDays: 0,
    gratuityPolicy: 'statutory',
    unavailedEarnedLeaveDays: 10,
    pendingWorkedDays: 15,
    pendingOtHours: 10,
    pendingAllowances: 500,
    festivalBonusDue: 2000,
    providentFundDue: 5000,
    advanceDeduction: 1000,
    otherDeduction: 250,
  });
  assert.equal(retrenchment.roundedUpBySixMonthRule, true);
  assert.equal(retrenchment.statutoryCompletedYears, 4);
  assert.equal(retrenchment.requiredNoticeDays, 30);
  assert.equal(
    retrenchment.totalEarnings,
    roundCurrency(
      retrenchment.serviceBenefitAmount +
        retrenchment.noticePayAmount +
        retrenchment.leaveEncashmentAmount +
        retrenchment.pendingWagesAmount +
        retrenchment.pendingOtAmount +
        retrenchment.pendingAllowances +
        retrenchment.festivalBonusDue +
        retrenchment.providentFundDue
    )
  );
  assert.equal(
    retrenchment.rawNetSettlement,
    roundCurrency(retrenchment.totalEarnings - retrenchment.totalDeductions)
  );

  // Temporary worker categories get 0 service benefit & distinct notice days
  const tempResign = calculateFinalSettlement({
    joinDate: '2022-01-01',
    separationDate: '2026-01-01',
    basicWage: 11200,
    grossSalary: 20000,
    hourlyOtRate: 107.69,
    separationReason: 'resignation',
    workerCategory: 'temporary_other',
    noticeServedOrGiven: false,
    gratuityPolicy: 'statutory',
    unavailedEarnedLeaveDays: 0,
    pendingWorkedDays: 10,
    pendingOtHours: 0,
  });
  assert.equal(tempResign.serviceBenefitEligible, false);
  assert.equal(tempResign.requiredNoticeDays, 14);

  const termPermOther = calculateFinalSettlement({
    joinDate: '2022-01-01',
    separationDate: '2026-01-01',
    basicWage: 11200,
    grossSalary: 20000,
    hourlyOtRate: 107.69,
    separationReason: 'termination',
    workerCategory: 'permanent_other',
    noticeServedOrGiven: false,
    gratuityPolicy: 'statutory',
    unavailedEarnedLeaveDays: 0,
    pendingWorkedDays: 10,
    pendingOtHours: 0,
  });
  assert.equal(termPermOther.requiredNoticeDays, 60);

  // OT-only duty (no working attendance row, overtime.duty_type === 'overtime_duty') excluded from loggedWorkingDays
  const recon = reconcileAppDataForSettlement({
    userId: BASE_PROFILE.id,
    joinDate: '2026-01-01',
    separationDate: '2026-03-31',
    profile: BASE_PROFILE,
    grade: GRADE_2_2026,
    attendance: [
      {
        id: 'p1',
        user_id: BASE_PROFILE.id,
        date: '2026-03-02',
        status: 'present',
        note: '',
        is_holiday_adjustment: false,
      },
      {
        id: 'ot-only-att',
        user_id: BASE_PROFILE.id,
        date: '2026-03-06',
        status: 'absent',
        note: '',
        is_holiday_adjustment: false,
      },
    ],
    overtime: [
      {
        id: 'ot-only-row',
        user_id: BASE_PROFILE.id,
        date: '2026-03-06',
        hours: 6,
        snack_bill: true,
        night_bill: false,
        calculated_amount: 0,
        duty_type: 'overtime_duty',
      },
      {
        id: 'ot-only-no-att',
        user_id: BASE_PROFILE.id,
        date: '2026-03-13',
        hours: 4,
        snack_bill: true,
        night_bill: false,
        calculated_amount: 0,
        duty_type: 'overtime_duty',
      },
    ],
    leaves: [],
    paySlips: [],
  });
  assert.equal(recon.lifetimeStats.presentDays, 1);
  assert.equal(recon.lifetimeStats.totalOtHours, 10);
  assert.equal(recon.unpaid.unpaidMonths[0]?.loggedWorkingDays, 1);
});

test('cross-module parity: SalaryPage, YearlyReport, and Settlement agree on OT, bills, holidayDutyBonus, and user isolation', () => {
  const attendance: AttendanceRecord[] = [
    {
      id: 'm1',
      user_id: BASE_PROFILE.id,
      date: '2026-04-01',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
    },
    {
      id: 'm2',
      user_id: BASE_PROFILE.id,
      date: '2026-04-03', // Friday legacy unadjusted duty
      status: 'friday_duty',
      note: '',
      is_holiday_adjustment: false,
    },
    {
      id: 'm3',
      user_id: BASE_PROFILE.id,
      date: '2026-04-10', // Friday general_duty (no extra bonus)
      status: 'friday_duty',
      duty_type: 'general_duty',
      alternative_holiday_date: '2026-04-12',
      note: '',
      is_holiday_adjustment: false,
    },
    {
      id: 'm-foreign',
      user_id: 'someone-else',
      date: '2026-04-15',
      status: 'holiday_duty',
      note: '',
      is_holiday_adjustment: false,
    },
  ];
  const rate = calculateHourlyOtRate(GRADE_2_2026.basic_wage, null, BASE_PROFILE.dearness_allowance ?? 0);
  const overtime: OvertimeRecord[] = [
    {
      id: 'o-m2',
      user_id: BASE_PROFILE.id,
      date: '2026-04-03',
      hours: 3,
      snack_bill: true,
      night_bill: false,
      calculated_amount: roundCurrency(3 * rate + 50), // embedded snack bill
    },
    {
      id: 'o-foreign',
      user_id: 'someone-else',
      date: '2026-04-15',
      hours: 8,
      snack_bill: true,
      night_bill: true,
      calculated_amount: 1500,
    },
  ];
  const leaves: LeaveRequest[] = [
    {
      id: 'lv-paid',
      user_id: BASE_PROFILE.id,
      leave_type: 'casual',
      start_date: '2026-04-02',
      end_date: '2026-04-02',
      status: 'approved',
      reason: 'Personal',
    },
    {
      id: 'lv-lwp',
      user_id: BASE_PROFILE.id,
      leave_type: 'unpaid',
      start_date: '2026-04-04',
      end_date: '2026-04-04',
      status: 'approved',
      reason: 'Emergency',
    },
  ];

  const calc = calculateMonthSalary(BASE_PROFILE.id, 4, 2026, {
    profile: BASE_PROFILE,
    grade: GRADE_2_2026,
    attendance,
    overtime,
    leaves,
    manualTargetBonus: BASE_PROFILE.target_bonus,
  });

  const summaries = buildPaySlipMonthSummaries({
    userId: BASE_PROFILE.id,
    selectedYear: 2026,
    currentMonthYear: '2026-04',
    profile: BASE_PROFILE,
    grade: GRADE_2_2026,
    attendance,
    overtime,
    leaves,
    paySlips: [],
  });
  const aprilSummary = summaries.find((s) => s.monthYear === '2026-04');

  const yearly = buildYearlyReportData({
    userId: BASE_PROFILE.id,
    year: 2026,
    profile: BASE_PROFILE,
    grade: GRADE_2_2026,
    attendance,
    overtime,
    leaves,
    paySlips: [],
    language: 'en',
  });
  const aprilYearly = yearly.months[3];

  const settlement = reconcileAppDataForSettlement({
    userId: BASE_PROFILE.id,
    joinDate: '2026-01-01',
    separationDate: '2026-04-30',
    profile: BASE_PROFILE,
    grade: GRADE_2_2026,
    attendance,
    overtime,
    leaves,
    paySlips: [],
  });
  const aprilUnpaid = settlement.unpaid.unpaidMonths[0];

  const expectedHolidayBonus = roundCurrency(
    (GRADE_2_2026.basic_wage + (BASE_PROFILE.dearness_allowance ?? 0)) / 30
  );

  // Exact parity across SalaryEngine, PaySlipSummaries, YearlyReport, and FinalSettlement
  assert.equal(calc.otHours, 3);
  assert.equal(calc.allowances, 50);
  assert.equal(calc.holidayDutyBonus, expectedHolidayBonus);
  assert.equal(aprilSummary?.estimatedNet, calc.netPay);
  assert.equal(aprilYearly.netSalary, calc.netPay);
  assert.equal(aprilYearly.allowances, roundCurrency(50 + expectedHolidayBonus));
  assert.equal(aprilYearly.otHours, 3);
  assert.equal(
    roundCurrency(
      aprilYearly.baseSalary +
        aprilYearly.otAndAllowances +
        aprilYearly.totalBonuses -
        aprilYearly.deductions
    ),
    aprilYearly.netSalary
  );
  assert.equal(aprilUnpaid.otHours, 3);
  assert.equal(aprilUnpaid.snackNightPay, 50);
  assert.equal(aprilUnpaid.holidayDutyBonus, expectedHolidayBonus);
  assert.equal(aprilUnpaid.paidApprovedLeaveDays, 1);
});
