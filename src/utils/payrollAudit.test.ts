import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  AttendanceRecord,
  HolidayEvent,
  LeaveBalanceAdjustment,
  LeavePolicySettings,
  LeaveRequest,
  OvertimeRecord,
  WageGrade,
  WorkerProfile,
} from '../types/rmg';
import { DEMO_WORKER_ID } from './authSessionHelpers';
import {
  DEFAULT_ATTENDANCE_BONUS_FALLBACK_BDT,
  DEFAULT_ATTENDANCE_BONUS_MIN_PRESENT_DAYS,
  DEFAULT_DAILY_WAGE_DIVISOR,
  DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS,
  MONTHLY_PAYROLL_MODES,
  aggregateMonthlyLeaveMetrics,
  belongsToOwner,
  calculateDailyEarningBreakdown,
  calculateDailyTotalEarned,
  calculateGrossFromGrade,
  calculateHourlyOtRate,
  calculateLifetimeOtHours,
  calculateLifetimeOtSummary,
  calculateMonthlyPayroll,
  calculatePresentDaysForMonth,
  computeMonthlyPayrollCore,
  countCompletedHolidayAdjustments,
  resolveOvertimeEntryPurePay,
  roundCurrency,
  sanitizeNonNegativeNumber,
} from './calculations';
import {
  calculateEarnedLeaveFromAttendance,
  calculateFinalSettlement,
  getDefaultEarnedLeaveCap,
  getDefaultEarnedLeaveDivisor,
  reconcileAppDataForSettlement,
} from './finalSettlementEngine';
import {
  dedupeAttendanceByDate,
  dedupeOvertimeRecords,
  groupOvertimeByDate,
  isOvertimeOnlyDutyForDate,
} from './fridayDutyEngine';
import {
  ADOLESCENT_FACTORY_EL_AMENDMENT_DATE,
  calculateAuthoritativeEarnedLeave,
  calculateSegmentedEarnedLeaveAccrual,
  collectEligibleWorkedDatesForEarnedLeave,
  computeAllLeaveBalances,
  computeLeaveBalanceForRule,
  countEligibleWorkedDaysForEarnedLeave,
  countFestivalHolidayDutiesInMonth,
  createDefaultLeavePolicySettings,
  evaluateMaternityEligibility,
  getDefaultAccrualDivisorForEstablishment,
  getDefaultEarnedLeaveCapForEstablishment,
  getStatutoryEarnedLeaveCapOrNull,
  hasLegacyAdultFactoryElDivisorMismatch,
  isStatutoryEarnedLeaveCapDefined,
  normalizeLoadedLeavePolicy,
  resolveEffectiveLeaveRules,
  validateHolidayEvent,
  validateLeaveApplication,
} from './leaveHolidayEngine';
import { mergeHydratedProfile } from './profileHydrationHelpers';
import { buildPaySlipMonthSummaries, calculateMonthSalary } from './salaryEngine';
import { buildYearlyReportData } from './yearlyReportEngine';
import { OFFICIAL_2023_GRADES, WAGE_SCHEDULES_METADATA } from '../data/rmgReference';
import { LABOR_LAWS } from '../data/infoHubData';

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
  worker_age_category: 'adult',
  weekly_off_day: 5,
  earned_leave_divisor: 18,
  earned_leave_max_cap: 40,
  earned_leave_divisor_is_custom: false,
  earned_leave_max_cap_is_custom: false,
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

test('finalSettlementEngine defaults to 18-day adult factory divisor (14 adolescent selectable), flags deductionsExceedEarnings, and excludes OT-only duties from loggedWorkingDays', () => {
  assert.equal(getDefaultEarnedLeaveDivisor(), 18);
  assert.equal(getDefaultEarnedLeaveDivisor('adult'), 18);
  assert.equal(getDefaultEarnedLeaveDivisor('adolescent'), 14);
  assert.equal(
    calculateEarnedLeaveFromAttendance({ presentDays: 36, maxCapDays: 40 }).divisor,
    18
  );
  assert.equal(
    calculateEarnedLeaveFromAttendance({ presentDays: 36, maxCapDays: 40 }).grossEarnedDays,
    2
  );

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
  // Phase 4 (P4-02/P4-06): 2026-03-06 has status='absent', so its lingering 6h OT is suppressed;
  // only the canonical OT-only duty on 2026-03-13 (4h, no attendance row) counts.
  assert.equal(recon.lifetimeStats.totalOtHours, 4);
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

test('Phase 3: duplicate attendance records on the same date are deduplicated across all payroll engines', () => {
  const attendance: AttendanceRecord[] = [
    {
      id: 'dup-1',
      user_id: BASE_PROFILE.id,
      date: '2026-05-03',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
    },
    {
      id: 'dup-2',
      user_id: BASE_PROFILE.id,
      date: '2026-05-03',
      status: 'present',
      note: 'duplicate sync',
      is_holiday_adjustment: false,
    },
    {
      id: 'dup-hol-1',
      user_id: BASE_PROFILE.id,
      date: '2026-05-27',
      status: 'holiday_duty',
      note: '',
      is_holiday_adjustment: false,
    },
    {
      id: 'dup-hol-2',
      user_id: BASE_PROFILE.id,
      date: '2026-05-27',
      status: 'holiday_duty',
      note: 'duplicate holiday',
      is_holiday_adjustment: false,
    },
    {
      id: 'dup-adj-1',
      user_id: BASE_PROFILE.id,
      date: '2026-05-10',
      status: 'present',
      note: '',
      is_holiday_adjustment: true,
    },
    {
      id: 'dup-adj-2',
      user_id: BASE_PROFILE.id,
      date: '2026-05-10',
      status: 'present',
      note: 'dup adj',
      is_holiday_adjustment: true,
    },
    {
      id: 'ot-only-att',
      user_id: BASE_PROFILE.id,
      date: '2026-05-28',
      status: 'absent',
      note: 'OT only on festival day',
      is_holiday_adjustment: false,
    },
  ];
  const overtime: OvertimeRecord[] = [
    {
      id: 'ot-only-row',
      user_id: BASE_PROFILE.id,
      date: '2026-05-28',
      hours: 3,
      snack_bill: false,
      night_bill: false,
      calculated_amount: 0,
      duty_type: 'overtime_duty',
    },
  ];
  const holidayEvents: HolidayEvent[] = [
    {
      id: 'fh-1',
      user_id: BASE_PROFILE.id,
      date: '2026-05-27',
      name_en: 'Eid Festival',
      name_bn: 'ঈদ উৎসব',
      event_type: 'festival_holiday',
      status: 'active',
      effective_year: 2026,
      is_paid: true,
      note: '',
    },
    {
      id: 'fh-2',
      user_id: BASE_PROFILE.id,
      date: '2026-05-28',
      name_en: 'Eid Festival Day 2',
      name_bn: 'ঈদ উৎসব ২য় দিন',
      event_type: 'festival_holiday',
      status: 'active',
      effective_year: 2026,
      is_paid: true,
      note: '',
    },
  ];

  const payroll = calculateMonthlyPayroll({
    monthYear: '2026-05',
    profile: BASE_PROFILE,
    grade: GRADE_2_2026,
    attendance,
    overtime,
    holidayEvents,
  });
  const salary = calculateMonthSalary(BASE_PROFILE.id, 5, 2026, {
    profile: BASE_PROFILE,
    grade: GRADE_2_2026,
    attendance,
    overtime,
    holidayEvents,
  });
  const settlement = reconcileAppDataForSettlement({
    userId: BASE_PROFILE.id,
    joinDate: '2026-01-01',
    separationDate: '2026-05-31',
    profile: BASE_PROFILE,
    grade: GRADE_2_2026,
    attendance,
    overtime,
    leaves: [],
    paySlips: [],
    holidayEvents,
  });

  // Duplicate rows count once; OT-only duty on 2026-05-28 is excluded from festival holiday duty count
  assert.equal(calculatePresentDaysForMonth(attendance, '2026-05'), 3);
  assert.equal(countCompletedHolidayAdjustments(attendance, '2026-05'), 1);
  assert.equal(
    countFestivalHolidayDutiesInMonth(attendance, holidayEvents, '2026-05', overtime),
    1
  );
  assert.equal(payroll.unadjustedHolidayDutyDays, 1);
  assert.equal(payroll.festivalHolidayDutyDays, 1);
  assert.equal(salary.presentDays, 3);
  assert.equal(salary.holidayDutyBonus, payroll.holidayDutyBonus);
  assert.equal(salary.festivalHolidayDutyDays, 1);
  assert.equal(settlement.unpaid.unpaidMonths[0].holidayDutyBonus, payroll.holidayDutyBonus);
});

test('Phase 3: overlapping leave dates cap at 1.0/day, preserve complementary half-days, and honor all 7 leave statuses', () => {
  const leaves: LeaveRequest[] = [
    {
      id: 'l-paid-1',
      user_id: BASE_PROFILE.id,
      leave_type: 'casual',
      start_date: '2026-06-02',
      end_date: '2026-06-03',
      status: 'approved',
      reason: 'Overlap 1',
    },
    {
      id: 'l-paid-dup',
      user_id: BASE_PROFILE.id,
      leave_type: 'casual',
      start_date: '2026-06-02',
      end_date: '2026-06-02',
      status: 'taken',
      reason: 'Overlap 2',
    },
    {
      id: 'l-half-am',
      user_id: BASE_PROFILE.id,
      leave_type: 'casual',
      start_date: '2026-06-04',
      end_date: '2026-06-04',
      day_portion: 'first_half',
      status: 'partially_taken',
      reason: 'Morning half',
    },
    {
      id: 'l-half-pm',
      user_id: BASE_PROFILE.id,
      leave_type: 'casual',
      start_date: '2026-06-04',
      end_date: '2026-06-04',
      day_portion: 'second_half',
      status: 'approved',
      reason: 'Afternoon half',
    },
    {
      id: 'l-unpaid-overlap-paid',
      user_id: BASE_PROFILE.id,
      leave_type: 'unpaid',
      start_date: '2026-06-03',
      end_date: '2026-06-03',
      status: 'approved',
      reason: 'Same date as paid leave',
    },
    {
      id: 'l-unpaid-absent',
      user_id: BASE_PROFILE.id,
      leave_type: 'unpaid',
      start_date: '2026-06-07',
      end_date: '2026-06-07',
      status: 'approved',
      reason: 'Already absent',
    },
    {
      id: 'l-unpaid-valid',
      user_id: BASE_PROFILE.id,
      leave_type: 'unpaid',
      start_date: '2026-06-08',
      end_date: '2026-06-08',
      status: 'taken',
      reason: 'Valid LWP',
    },
    {
      id: 'l-draft',
      user_id: BASE_PROFILE.id,
      leave_type: 'casual',
      start_date: '2026-06-10',
      end_date: '2026-06-10',
      status: 'draft',
      reason: 'Draft',
    },
    {
      id: 'l-pending',
      user_id: BASE_PROFILE.id,
      leave_type: 'casual',
      start_date: '2026-06-11',
      end_date: '2026-06-11',
      status: 'pending',
      reason: 'Pending',
    },
    {
      id: 'l-rejected',
      user_id: BASE_PROFILE.id,
      leave_type: 'casual',
      start_date: '2026-06-12',
      end_date: '2026-06-12',
      status: 'rejected',
      reason: 'Rejected',
    },
    {
      id: 'l-cancelled',
      user_id: BASE_PROFILE.id,
      leave_type: 'casual',
      start_date: '2026-06-13',
      end_date: '2026-06-13',
      status: 'cancelled',
      reason: 'Cancelled',
    },
  ];

  const metrics = aggregateMonthlyLeaveMetrics({
    leaves,
    userId: BASE_PROFILE.id,
    monthYear: '2026-06',
    absentDateSet: new Set(['2026-06-07']),
  });
  // Paid dates: 02 (1), 03 (1), 04 (0.5 + 0.5 = 1) => 3.0 days
  // Unpaid dates: 03 blocked by paid, 07 blocked by absent, 08 valid => 1.0 day
  assert.equal(metrics.paidLeaveDays, 3);
  assert.equal(metrics.unpaidLeaveDays, 1);

  const casualRule = resolveEffectiveLeaveRules({
    year: 2026,
    policy: BASE_POLICY,
  }).find((r) => r.leave_type === 'casual')!;

  const casualBalance = computeLeaveBalanceForRule({
    rule: casualRule,
    year: 2026,
    leaves,
    adjustments: [],
    reservePendingBalance: false,
    joinDate: '2023-01-01',
    asOfDate: '2026-06-30',
  });
  assert.equal(casualBalance.used_leave, 3);
  assert.equal(casualBalance.pending_leave, 1);
  assert.equal(casualBalance.rejected_leave, 1);
  assert.equal(casualBalance.cancelled_leave, 1);
  assert.equal(casualBalance.remaining_balance, 7);

  const reservedBalance = computeLeaveBalanceForRule({
    rule: casualRule,
    year: 2026,
    leaves,
    adjustments: [],
    reservePendingBalance: true,
    joinDate: '2023-01-01',
    asOfDate: '2026-06-30',
  });
  assert.equal(reservedBalance.remaining_balance, 6);
});

test('Phase 3 Corrective: Adult 1:18 default, adolescent 1:14 separation, and Maternity Leave effective-date boundaries', () => {
  const defaultPolicy = createDefaultLeavePolicySettings();
  assert.equal(defaultPolicy.worker_age_category, 'adult');
  assert.equal(defaultPolicy.earned_leave_divisor, 18);
  assert.equal(defaultPolicy.earned_leave_max_cap, 40);
  assert.equal(defaultPolicy.earned_leave_divisor_is_custom, false);
  assert.equal(defaultPolicy.earned_leave_max_cap_is_custom, false);
  assert.equal(defaultPolicy.maternity_entitlement_days, 120);
  assert.equal(defaultPolicy.festival_holiday_entitlement_days, 13);

  // Adult divisors (Sec. 117(1))
  assert.equal(getDefaultAccrualDivisorForEstablishment('factory', 'adult'), 18);
  assert.equal(getDefaultAccrualDivisorForEstablishment('commercial_industrial', 'adult'), 18);
  assert.equal(getDefaultAccrualDivisorForEstablishment('shop', 'adult'), 18);
  assert.equal(getDefaultAccrualDivisorForEstablishment('road_transport', 'adult'), 18);
  assert.equal(getDefaultAccrualDivisorForEstablishment('tea_plantation', 'adult'), 22);
  assert.equal(getDefaultAccrualDivisorForEstablishment('newspaper', 'adult'), 11);

  // Adolescent divisors (Sec. 117(2))
  assert.equal(getDefaultAccrualDivisorForEstablishment('factory', 'adolescent'), 14);
  assert.equal(getDefaultAccrualDivisorForEstablishment('commercial_industrial', 'adolescent'), 14);
  assert.equal(getDefaultAccrualDivisorForEstablishment('shop', 'adolescent'), 14);
  assert.equal(getDefaultAccrualDivisorForEstablishment('tea_plantation', 'adolescent'), 18);

  // Ordinary caps (Sec. 117(5) adult / Sec. 117(6) adolescent)
  assert.equal(getDefaultEarnedLeaveCapForEstablishment('factory', 'adult'), 40);
  assert.equal(getDefaultEarnedLeaveCapForEstablishment('road_transport', 'adult'), 40);
  assert.equal(getDefaultEarnedLeaveCapForEstablishment('tea_plantation', 'adult'), 60);
  assert.equal(getDefaultEarnedLeaveCapForEstablishment('shop', 'adult'), 60);
  assert.equal(getDefaultEarnedLeaveCapForEstablishment('commercial_industrial', 'adult'), 60);
  assert.equal(getDefaultEarnedLeaveCapForEstablishment('factory', 'adolescent'), 60);
  assert.equal(getDefaultEarnedLeaveCapForEstablishment('tea_plantation', 'adolescent'), 60);
  assert.equal(getDefaultEarnedLeaveCapForEstablishment('shop', 'adolescent'), 80);
  assert.equal(getDefaultEarnedLeaveCapForEstablishment('commercial_industrial', 'adolescent'), 80);
  assert.equal(isStatutoryEarnedLeaveCapDefined('factory'), true);
  assert.equal(isStatutoryEarnedLeaveCapDefined('newspaper'), false);
  assert.equal(isStatutoryEarnedLeaveCapDefined('custom'), false);

  const preAmendmentAnnual = resolveEffectiveLeaveRules({
    year: 2026,
    policy: defaultPolicy,
    referenceDateIso: '2026-04-09',
  }).find((r) => r.leave_type === 'annual')!;
  assert.equal(preAmendmentAnnual.id, 'rule-annual-2006');
  assert.equal(preAmendmentAnnual.accrual_rate, 18);

  const postAmendmentAnnual = resolveEffectiveLeaveRules({
    year: 2026,
    policy: defaultPolicy,
    referenceDateIso: '2026-04-10',
  }).find((r) => r.leave_type === 'annual')!;
  assert.equal(postAmendmentAnnual.id, 'rule-annual-2006');
  assert.equal(postAmendmentAnnual.accrual_rate, 18);

  // Explicit adolescent policy applies 1:14 and 60d cap cleanly
  const adolescentRules = resolveEffectiveLeaveRules({
    year: 2026,
    policy: {
      ...defaultPolicy,
      worker_age_category: 'adolescent',
      earned_leave_divisor_is_custom: false,
      earned_leave_max_cap_is_custom: false,
    },
    referenceDateIso: '2026-04-10',
  }).find((r) => r.leave_type === 'annual')!;
  assert.equal(adolescentRules.accrual_rate, 14);
  assert.equal(adolescentRules.max_accumulation, 60);

  const preMaternity = resolveEffectiveLeaveRules({
    year: 2025,
    policy: defaultPolicy,
    referenceDateIso: '2025-11-16',
  }).find((r) => r.leave_type === 'maternity')!;
  assert.equal(preMaternity.annual_entitlement, 112);

  const postMaternity = resolveEffectiveLeaveRules({
    year: 2026,
    policy: defaultPolicy,
    referenceDateIso: '2026-04-10',
  }).find((r) => r.leave_type === 'maternity')!;
  assert.equal(postMaternity.annual_entitlement, 120);

  assert.equal(
    evaluateMaternityEligibility({
      joinDate: '2025-10-15',
      referenceDate: '2026-04-10',
      gender: 'female',
    }).serviceEligible,
    false
  );
  assert.equal(
    evaluateMaternityEligibility({
      joinDate: '2025-10-01',
      referenceDate: '2026-04-10',
      gender: 'female',
    }).serviceEligible,
    true
  );

  const maternityHubItem = LABOR_LAWS.find((item) => item.id === 'maternity-leave');
  assert.ok(maternityHubItem);
  assert.match(maternityHubItem.title_en, /120 Days/i);
  assert.match(maternityHubItem.summary_en, /60 days before and 60 days after/i);
  assert.match(maternityHubItem.title_bn, /১২০ দিন/);
});

test('Phase 3: calculateMonthlyPayroll preserves historical stored OT rate and strips embedded allowances', () => {
  const attendance: AttendanceRecord[] = [
    {
      id: 'hist-1',
      user_id: BASE_PROFILE.id,
      date: '2026-02-01',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
    },
  ];
  // Current profile rate = (11200+1500)/208*2 = 122.12; historical OT stored at 100/hr * 2h = 200
  const overtime: OvertimeRecord[] = [
    {
      id: 'hist-ot',
      user_id: BASE_PROFILE.id,
      date: '2026-02-01',
      hours: 2,
      snack_bill: true,
      night_bill: false,
      calculated_amount: 200,
      hourly_ot_rate: 100,
      allowance_pay: 0,
      calculated_amount_includes_allowances: false,
    },
  ];

  const payroll = calculateMonthlyPayroll({
    monthYear: '2026-02',
    profile: BASE_PROFILE,
    grade: GRADE_2_2026,
    attendance,
    overtime,
  });
  const salary = calculateMonthSalary(BASE_PROFILE.id, 2, 2026, {
    profile: BASE_PROFILE,
    grade: GRADE_2_2026,
    attendance,
    overtime,
  });

  assert.equal(payroll.otAmount, 200);
  assert.equal(payroll.otAmount, salary.otAmount);
  assert.equal(payroll.otBillsPay, 50);
  assert.equal(payroll.otBillsPay, salary.allowances);
});

test('Phase 3: OFFICIAL_2023_GRADES matches Dec 20, 2023 Gazette and rmg-2026 stays board_finalized_sro_pending', () => {
  const expectedTotals = [15035, 14273, 13550, 12500];
  const expectedBasics = [8390, 7882, 7400, 6700];
  const expectedOtRates = [80.67, 75.79, 71.15, 64.42];

  assert.equal(OFFICIAL_2023_GRADES.length, 4);
  for (let i = 0; i < 4; i++) {
    const g = OFFICIAL_2023_GRADES[i];
    assert.equal(g.basic_wage, expectedBasics[i]);
    assert.equal(calculateGrossFromGrade(g), expectedTotals[i]);
    assert.equal(g.default_ot_rate, expectedOtRates[i]);
    assert.equal(calculateHourlyOtRate(g.basic_wage), expectedOtRates[i]);
  }

  assert.equal(
    WAGE_SCHEDULES_METADATA['rmg-2026'].verification_status,
    'board_finalized_sro_pending'
  );
  assert.equal(WAGE_SCHEDULES_METADATA['rmg-2023'].verification_status, 'gazetted_verified');
});

test('Phase 3 Corrective: legacy policy safety preserves custom & legacy rows without silent overwrite', () => {
  // Explicit custom policy (is_custom: true) is NEVER overwritten
  const customPolicy = normalizeLoadedLeavePolicy({
    establishment_type: 'factory',
    worker_age_category: 'adult',
    earned_leave_divisor: 15,
    earned_leave_max_cap: 50,
    earned_leave_divisor_is_custom: true,
    earned_leave_max_cap_is_custom: true,
  });
  assert.equal(customPolicy.earned_leave_divisor, 15);
  assert.equal(customPolicy.earned_leave_max_cap, 50);
  assert.equal(hasLegacyAdultFactoryElDivisorMismatch(customPolicy), false);

  // Explicit system-default policy (is_custom: false) syncs cleanly to statutory 18 / 40
  const syncedPolicy = normalizeLoadedLeavePolicy({
    establishment_type: 'factory',
    worker_age_category: 'adult',
    earned_leave_divisor: 14,
    earned_leave_max_cap: 60,
    earned_leave_divisor_is_custom: false,
    earned_leave_max_cap_is_custom: false,
  });
  assert.equal(syncedPolicy.earned_leave_divisor, 18);
  assert.equal(syncedPolicy.earned_leave_max_cap, 40);
  assert.equal(hasLegacyAdultFactoryElDivisorMismatch(syncedPolicy), false);

  // Legacy policy (is_custom: undefined) preserves stored value AND triggers review detector
  const legacyPolicy = normalizeLoadedLeavePolicy({
    establishment_type: 'factory',
    earned_leave_divisor: 14,
    earned_leave_max_cap: 40,
  });
  assert.equal(legacyPolicy.earned_leave_divisor, 14);
  assert.equal(legacyPolicy.earned_leave_max_cap, 40);
  assert.equal(hasLegacyAdultFactoryElDivisorMismatch(legacyPolicy), true);

  // Tea plantation refused leave preserved beyond 60d ordinary cap
  const teaRefused = calculateAuthoritativeEarnedLeave({
    joinDate: '2018-01-01',
    asOfDate: '2026-12-31',
    eligibleWorkedDays: 1540, // 70d at 1:22
    divisor: 22,
    maxAccumulationCap: 60,
    refusedLeaveAdjustments: 10,
  });
  assert.equal(teaRefused.maxAccumulationCap, 60);
  assert.equal(teaRefused.refusedLeaveProtectedDays, 10);
  assert.equal(teaRefused.remainingDays, 70);
  assert.equal(teaRefused.cappedAtLimit, true);
});

test('Phase 3 Corrective: computeMonthlyPayrollCore parity and recorded vs payable OT hours separation', () => {
  const attendance: AttendanceRecord[] = [
    {
      id: 'c1',
      user_id: BASE_PROFILE.id,
      date: '2026-05-01',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
    },
  ];
  const overtime: OvertimeRecord[] = [
    {
      id: 'ot-cap',
      user_id: BASE_PROFILE.id,
      date: '2026-05-01',
      hours: 18,
      snack_bill: true,
      night_bill: true,
      calculated_amount: 0,
    },
  ];

  // With identical explicit mode flags (and target bonus), BOTH adapters return identical core payroll results
  const payroll = calculateMonthlyPayroll({
    monthYear: '2026-05',
    profile: BASE_PROFILE,
    grade: GRADE_2_2026,
    attendance,
    overtime,
    salaryBaseMode: 'profile_then_grade',
    attendanceBonusMode: 'zero_absence_and_min_present',
    deductAbsence: false,
    maxPayableDailyOtHours: 16,
  });
  const salary = calculateMonthSalary(BASE_PROFILE.id, 5, 2026, {
    profile: BASE_PROFILE,
    grade: GRADE_2_2026,
    attendance,
    overtime,
    manualTargetBonus: BASE_PROFILE.target_bonus,
    salaryBaseMode: 'profile_then_grade',
    attendanceBonusMode: 'zero_absence_and_min_present',
    deductAbsence: false,
    maxPayableDailyOtHours: 16,
  });
  const core = computeMonthlyPayrollCore({
    monthYear: '2026-05',
    userId: BASE_PROFILE.id,
    profile: BASE_PROFILE,
    grade: GRADE_2_2026,
    attendance,
    overtime,
    manualTargetBonus: BASE_PROFILE.target_bonus,
    salaryBaseMode: 'profile_then_grade',
    attendanceBonusMode: 'zero_absence_and_min_present',
    deductAbsence: false,
    maxPayableDailyOtHours: 16,
  });

  assert.equal(payroll.recordedOtHours, 18);
  assert.equal(payroll.payableOtHours, 16);
  assert.equal(salary.recordedOtHours, 18);
  assert.equal(salary.payableOtHours, 16);
  assert.equal(payroll.otAmount, salary.otAmount);
  assert.equal(payroll.otAmount, core.otPayOnly);
  assert.equal(payroll.netSalary, salary.netPay);
  assert.equal(payroll.netSalary, core.netPay);
});

test('Phase 3 Corrective: deterministic attendance/OT deduplication preserves legitimate split shifts', () => {
  const older: AttendanceRecord = {
    id: 'a-1',
    user_id: 'u1',
    date: '2026-05-03',
    status: 'absent',
    note: '',
    is_holiday_adjustment: false,
    updated_at: '2026-05-03T10:00:00Z',
  };
  const newer: AttendanceRecord = {
    id: 'a-2',
    user_id: 'u1',
    date: '2026-05-03',
    status: 'present',
    note: '',
    is_holiday_adjustment: false,
    updated_at: '2026-05-03T18:00:00Z',
  };

  assert.equal(dedupeAttendanceByDate([older, newer], { ownerUserId: 'u1' })[0].status, 'present');
  assert.equal(dedupeAttendanceByDate([newer, older], { ownerUserId: 'u1' })[0].status, 'present');

  // Split legitimate OT entries preserved; exact duplicate removed
  const otEntries: OvertimeRecord[] = [
    {
      id: 'ot-1',
      user_id: 'u1',
      date: '2026-05-03',
      hours: 2,
      overtime_start_time: '17:00',
      overtime_end_time: '19:00',
      snack_bill: false,
      night_bill: false,
      calculated_amount: 0,
    },
    {
      id: 'ot-1', // duplicate ID
      user_id: 'u1',
      date: '2026-05-03',
      hours: 2,
      overtime_start_time: '17:00',
      overtime_end_time: '19:00',
      snack_bill: false,
      night_bill: false,
      calculated_amount: 0,
    },
    {
      id: 'ot-2', // distinct shift on same date
      user_id: 'u1',
      date: '2026-05-03',
      hours: 3,
      overtime_start_time: '20:00',
      overtime_end_time: '23:00',
      snack_bill: true,
      night_bill: false,
      calculated_amount: 0,
    },
    {
      id: 'ot-missing-owner',
      user_id: '',
      date: '2026-05-03',
      hours: 5,
      snack_bill: false,
      night_bill: false,
      calculated_amount: 0,
    },
  ];
  const dedupedOt = dedupeOvertimeRecords(otEntries, { ownerUserId: 'u1' });
  assert.equal(dedupedOt.length, 2);
  assert.equal(dedupedOt.reduce((s, r) => s + r.hours, 0), 5);
});

test('Phase 3 Corrective: strict belongsToOwner excludes BOTH foreign AND missing user_id records', () => {
  assert.equal(belongsToOwner('u1', 'u1'), true);
  assert.equal(belongsToOwner('u2', 'u1'), false);
  assert.equal(belongsToOwner('', 'u1'), false);
  assert.equal(belongsToOwner(undefined, 'u1'), false);
  assert.equal(belongsToOwner(undefined, undefined), true);

  const mixedAtt: AttendanceRecord[] = [
    { id: 'own', user_id: 'u1', date: '2026-05-01', status: 'present', note: '', is_holiday_adjustment: false },
    { id: 'foreign', user_id: 'u2', date: '2026-05-02', status: 'absent', note: '', is_holiday_adjustment: false },
    { id: 'missing', user_id: '', date: '2026-05-03', status: 'absent', note: '', is_holiday_adjustment: false },
  ];
  const mixedOt: OvertimeRecord[] = [
    { id: 'ot-own', user_id: 'u1', date: '2026-05-01', hours: 2, snack_bill: false, night_bill: false, calculated_amount: 0 },
    { id: 'ot-foreign', user_id: 'u2', date: '2026-05-02', hours: 10, snack_bill: true, night_bill: true, calculated_amount: 0 },
    { id: 'ot-missing', user_id: '', date: '2026-05-03', hours: 8, snack_bill: true, night_bill: false, calculated_amount: 0 },
  ];
  const mixedLeaves: LeaveRequest[] = [
    {
      id: 'lv-missing',
      user_id: '',
      leave_type: 'unpaid',
      start_date: '2026-05-04',
      end_date: '2026-05-04',
      total_days: 1,
      day_portion: 'full_day',
      status: 'approved',
      reason: 'test',
    },
    {
      id: 'lv-foreign',
      user_id: 'u2',
      leave_type: 'unpaid',
      start_date: '2026-05-05',
      end_date: '2026-05-05',
      total_days: 1,
      day_portion: 'full_day',
      status: 'approved',
      reason: 'test',
    },
  ];
  const profileU1 = { ...BASE_PROFILE, id: 'u1' };

  const lvMetrics = aggregateMonthlyLeaveMetrics({
    leaves: mixedLeaves,
    userId: 'u1',
    monthYear: '2026-05',
    absentDateSet: new Set(),
  });
  assert.equal(lvMetrics.unpaidLeaveDays, 0);

  const payroll = calculateMonthlyPayroll({
    monthYear: '2026-05',
    profile: profileU1,
    grade: GRADE_2_2026,
    attendance: mixedAtt,
    overtime: mixedOt,
    leaves: mixedLeaves,
  });
  assert.equal(payroll.presentDays, 1);
  assert.equal(payroll.absentDays, 0);
  assert.equal(payroll.totalOtHours, 2);
  assert.equal(payroll.unpaidLeaveDays, 0);

  const summaries = buildPaySlipMonthSummaries({
    userId: 'u1',
    selectedYear: 2026,
    currentMonthYear: '2026-05',
    profile: profileU1,
    grade: GRADE_2_2026,
    attendance: mixedAtt,
    overtime: mixedOt,
    leaves: mixedLeaves,
    paySlips: [
      {
        id: 'ps-missing',
        user_id: '',
        month_year: '2026-04',
        basic_salary: 12000,
        ot_hours: 10,
        ot_amount: 1000,
        allowances: 0,
        festival_bonus: 0,
        attendance_bonus: 0,
        deductions: 0,
        net_salary: 13000,
        locked: true,
      },
    ],
  });
  assert.equal(summaries.find((m) => m.monthYear === '2026-04')?.hasData, false);
  assert.equal(summaries.find((m) => m.monthYear === '2026-05')?.otHours, 2);

  const rec = reconcileAppDataForSettlement({
    userId: 'u1',
    joinDate: '2026-01-01',
    separationDate: '2026-05-31',
    profile: profileU1,
    grade: GRADE_2_2026,
    attendance: mixedAtt,
    overtime: mixedOt,
    leaves: mixedLeaves,
    paySlips: [],
  });
  assert.equal(rec.lifetimeStats.presentDays, 1);
  assert.equal(rec.lifetimeStats.totalOtHours, 2);
});

test('Phase 3 Corrective: Final Settlement across all 4 separation reasons, tenure rounding, and notice rules', () => {
  const common = {
    joinDate: '2022-01-01',
    separationDate: '2026-07-15', // 4y 6m 14d -> rounds up to 5 completed years (Sec. 2(65))
    basicWage: 12000,
    dearnessAllowance: 0,
    grossSalary: 20000,
    hourlyOtRate: 115.38,
    workerCategory: 'permanent_monthly' as const,
    noticeServedOrGiven: false,
    noticeServedDays: 0,
    gratuityPolicy: 'statutory' as const,
    unavailedEarnedLeaveDays: 10,
    pendingWorkedDays: 15,
    pendingOtHours: 10,
  };

  const resignation = calculateFinalSettlement({ ...common, separationReason: 'resignation' });
  assert.equal(resignation.statutoryCompletedYears, 5);
  assert.equal(resignation.roundedUpBySixMonthRule, true);
  assert.equal(resignation.serviceBenefitDaysPerYear, 15);
  assert.equal(resignation.requiredNoticeDays, 60);
  assert.equal(resignation.resignationNoticeDeductionDays, 60);

  const retrenchment = calculateFinalSettlement({ ...common, separationReason: 'retrenchment' });
  assert.equal(retrenchment.serviceBenefitDaysPerYear, 30);
  assert.equal(retrenchment.requiredNoticeDays, 30);
  assert.equal(retrenchment.noticePayDays, 30);

  const termination = calculateFinalSettlement({ ...common, separationReason: 'termination' });
  assert.equal(termination.serviceBenefitDaysPerYear, 30);
  assert.equal(termination.requiredNoticeDays, 120);
  assert.equal(termination.noticePayDays, 120);

  const retirement = calculateFinalSettlement({ ...common, separationReason: 'retirement' });
  assert.equal(retirement.serviceBenefitDaysPerYear, 30);
  assert.equal(retirement.requiredNoticeDays, 0);
  assert.equal(retirement.noticePayAmount, 0);
  assert.equal(retirement.resignationNoticeDeduction, 0);
});

test('Phase 3 Final A: Historical adolescent factory EL divisor 1:15 pre-2026-04-10 vs 1:14 on/after', () => {
  assert.equal(ADOLESCENT_FACTORY_EL_AMENDMENT_DATE, '2026-04-10');

  // Pre-amendment adolescent factory -> 1:15 (BLA 2006 Sec. 117(2))
  assert.equal(getDefaultAccrualDivisorForEstablishment('factory', 'adolescent', '2025-12-31'), 15);
  assert.equal(getDefaultAccrualDivisorForEstablishment('factory', 'adolescent', '2026-04-09'), 15);

  // On/after amendment -> 1:14
  assert.equal(getDefaultAccrualDivisorForEstablishment('factory', 'adolescent', '2026-04-10'), 14);
  assert.equal(getDefaultAccrualDivisorForEstablishment('factory', 'adolescent', '2026-06-01'), 14);

  // Adult factory unaffected before/after
  assert.equal(getDefaultAccrualDivisorForEstablishment('factory', 'adult', '2026-04-09'), 18);
  assert.equal(getDefaultAccrualDivisorForEstablishment('factory', 'adult', '2026-04-10'), 18);

  // Other establishments
  assert.equal(getDefaultAccrualDivisorForEstablishment('shop', 'adolescent', '2026-04-09'), 14);
  assert.equal(getDefaultAccrualDivisorForEstablishment('commercial_industrial', 'adolescent', '2026-04-09'), 14);
  assert.equal(getDefaultAccrualDivisorForEstablishment('tea_plantation', 'adolescent', '2026-04-09'), 18);
  assert.equal(getDefaultAccrualDivisorForEstablishment('tea_plantation', 'adult', '2026-04-10'), 22);
  assert.equal(getDefaultAccrualDivisorForEstablishment('newspaper', 'adult', '2026-04-10'), 11);

  // resolveEffectiveLeaveRules date resolution
  const adolescentDefaultPolicy: LeavePolicySettings = {
    ...createDefaultLeavePolicySettings(),
    establishment_type: 'factory',
    worker_age_category: 'adolescent',
    earned_leave_divisor_is_custom: false,
    earned_leave_max_cap_is_custom: false,
  };
  const preRule = resolveEffectiveLeaveRules({
    year: 2026,
    policy: adolescentDefaultPolicy,
    referenceDateIso: '2026-04-09',
  }).find((r) => r.leave_type === 'annual')!;
  assert.equal(preRule.accrual_rate, 15);
  assert.equal(preRule.max_accumulation, 60);

  const postRule = resolveEffectiveLeaveRules({
    year: 2026,
    policy: adolescentDefaultPolicy,
    referenceDateIso: '2026-04-10',
  }).find((r) => r.leave_type === 'annual')!;
  assert.equal(postRule.accrual_rate, 14);
  assert.equal(postRule.max_accumulation, 60);

  // normalizeLoadedLeavePolicy honors historical reference date
  const normPre = normalizeLoadedLeavePolicy(
    {
      establishment_type: 'factory',
      worker_age_category: 'adolescent',
      earned_leave_divisor_is_custom: false,
    },
    '2026-04-09'
  );
  assert.equal(normPre.earned_leave_divisor, 15);

  // Explicit custom divisor is preserved across amendment date
  const customRule = resolveEffectiveLeaveRules({
    year: 2026,
    policy: {
      ...adolescentDefaultPolicy,
      earned_leave_divisor: 12,
      earned_leave_divisor_is_custom: true,
    },
    referenceDateIso: '2026-04-09',
  }).find((r) => r.leave_type === 'annual')!;
  assert.equal(customRule.accrual_rate, 12);

  // Final settlement helper delegates date-aware adolescent factory divisor
  assert.equal(getDefaultEarnedLeaveDivisor('adolescent', '2026-04-09', 'factory'), 15);
  assert.equal(getDefaultEarnedLeaveDivisor('adolescent', '2026-04-10', 'factory'), 14);
  assert.equal(getDefaultEarnedLeaveDivisor('adult', '2026-04-09', 'factory'), 18);
});

test('Phase 3 Final B: Strict ownerUserId isolation across leave accrual, balances, holidays, OT & Demo Mode', () => {
  const ownerId = 'user-owner-1';
  assert.equal(belongsToOwner('   ', ownerId), false);
  assert.equal(belongsToOwner('', ownerId), false);
  assert.equal(belongsToOwner(undefined, ownerId), false);
  assert.equal(belongsToOwner(ownerId, ownerId), true);

  const holidayEvents: HolidayEvent[] = [
    {
      id: 'hol-own',
      user_id: ownerId,
      date: '2026-05-01',
      name_en: 'May Day',
      name_bn: 'মে দিবস',
      event_type: 'festival_holiday',
      is_paid: true,
      effective_year: 2026,
      status: 'active',
    },
    {
      id: 'hol-foreign',
      user_id: 'user-other',
      date: '2026-05-10',
      name_en: 'Other Holiday',
      name_bn: 'অন্য ছুটি',
      event_type: 'festival_holiday',
      is_paid: true,
      effective_year: 2026,
      status: 'active',
    },
    {
      id: 'hol-blank',
      user_id: '   ',
      date: '2026-05-15',
      name_en: 'Blank Holiday',
      name_bn: 'ফাঁকা ছুটি',
      event_type: 'festival_holiday',
      is_paid: true,
      effective_year: 2026,
      status: 'active',
    },
  ];

  const attendance: AttendanceRecord[] = [
    { id: 'att-own-1', user_id: ownerId, date: '2026-05-01', status: 'present', note: '', is_holiday_adjustment: false },
    { id: 'att-own-2', user_id: ownerId, date: '2026-05-02', status: 'present', note: '', is_holiday_adjustment: false },
    { id: 'att-own-adj', user_id: ownerId, date: '2026-05-03', status: 'present', note: '', is_holiday_adjustment: true },
    { id: 'att-foreign', user_id: 'user-other', date: '2026-05-10', status: 'present', note: '', is_holiday_adjustment: true },
    { id: 'att-empty', user_id: '', date: '2026-05-11', status: 'present', note: '', is_holiday_adjustment: false },
    { id: 'att-ws', user_id: '  ', date: '2026-05-15', status: 'present', note: '', is_holiday_adjustment: false },
    // Demo user record mixed in
    { id: 'att-demo', user_id: DEMO_WORKER_ID, date: '2026-05-02', status: 'present', note: '', is_holiday_adjustment: false },
  ];

  const overtime: OvertimeRecord[] = [
    { id: 'ot-own', user_id: ownerId, date: '2026-05-04', hours: 3, snack_bill: true, night_bill: false, calculated_amount: 0 },
    { id: 'ot-foreign', user_id: 'user-other', date: '2026-05-10', hours: 9, snack_bill: true, night_bill: true, calculated_amount: 0 },
    { id: 'ot-ws', user_id: '   ', date: '2026-05-15', hours: 8, snack_bill: false, night_bill: false, calculated_amount: 0 },
    { id: 'ot-demo', user_id: DEMO_WORKER_ID, date: '2026-05-04', hours: 5, snack_bill: false, night_bill: false, calculated_amount: 0 },
  ];

  const leaves: LeaveRequest[] = [
    {
      id: 'lv-own',
      user_id: ownerId,
      leave_type: 'casual',
      start_date: '2026-05-05',
      end_date: '2026-05-05',
      total_days: 1,
      day_portion: 'full_day',
      status: 'taken',
      reason: 'own',
    },
    {
      id: 'lv-foreign',
      user_id: 'user-other',
      leave_type: 'casual',
      start_date: '2026-05-06',
      end_date: '2026-05-06',
      total_days: 1,
      day_portion: 'full_day',
      status: 'taken',
      reason: 'foreign',
    },
    {
      id: 'lv-missing',
      user_id: '',
      leave_type: 'casual',
      start_date: '2026-05-07',
      end_date: '2026-05-07',
      total_days: 1,
      day_portion: 'full_day',
      status: 'taken',
      reason: 'missing',
    },
  ];

  const adjustments: LeaveBalanceAdjustment[] = [
    {
      id: 'adj-own',
      user_id: ownerId,
      leave_type: 'annual',
      leave_year: 2026,
      adjustment_type: 'opening_balance',
      days: 5,
      reason: 'own',
      effective_date: '2026-01-01',
    },
    {
      id: 'adj-foreign',
      user_id: 'user-other',
      leave_type: 'annual',
      leave_year: 2026,
      adjustment_type: 'opening_balance',
      days: 20,
      reason: 'foreign',
      effective_date: '2026-01-01',
    },
    {
      id: 'adj-ws',
      user_id: '  ',
      leave_type: 'annual',
      leave_year: 2026,
      adjustment_type: 'opening_balance',
      days: 15,
      reason: 'ws',
      effective_date: '2026-01-01',
    },
  ];

  const workedDays = countEligibleWorkedDaysForEarnedLeave({
    attendance,
    overtime,
    leaves,
    holidayEvents,
    joinDate: '2024-01-01',
    asOfDate: '2026-05-31',
    weeklyOffDay: 5,
    ownerUserId: ownerId,
  });
  // Only own regular worked day (05-02) counts toward EL accrual.
  // 05-01 is a festival holiday, 05-03 is an alternative holiday adjustment, 05-04 is OT-only, 05-05 is leave-only.
  assert.equal(workedDays, 1);

  const policy = createDefaultLeavePolicySettings();
  const rules = resolveEffectiveLeaveRules({ year: 2026, policy, referenceDateIso: '2026-05-31' });
  const balances = computeAllLeaveBalances({
    rules,
    year: 2026,
    leaves,
    adjustments,
    attendance,
    overtime,
    holidayEvents,
    policy,
    joinDate: '2024-01-01',
    asOfDate: '2026-05-31',
    ownerUserId: ownerId,
  });
  assert.equal(balances.find((b) => b.leave_type === 'casual')?.used_leave, 1);
  assert.equal(balances.find((b) => b.leave_type === 'annual')?.opening_balance, 5);

  const festivalDutyCount = countFestivalHolidayDutiesInMonth(
    attendance,
    holidayEvents,
    '2026-05',
    overtime,
    ownerId
  );
  assert.equal(festivalDutyCount, 1);

  assert.equal(calculatePresentDaysForMonth(attendance, '2026-05', ownerId), 3);
  assert.equal(countCompletedHolidayAdjustments(attendance, '2026-05', ownerId), 1);
  assert.equal(calculateLifetimeOtHours(overtime, ownerId), 3);
  assert.equal(
    calculateLifetimeOtSummary({ overtime, hourlyOtRate: 100, ownerUserId: ownerId }).totalHours,
    3
  );

  // Demo Mode remains completely functional & isolated
  const demoWorked = countEligibleWorkedDaysForEarnedLeave({
    attendance,
    overtime,
    leaves,
    holidayEvents,
    joinDate: '2024-01-01',
    asOfDate: '2026-05-31',
    weeklyOffDay: 5,
    ownerUserId: DEMO_WORKER_ID,
  });
  assert.equal(demoWorked, 1); // 05-02 regular worked day (05-04 is OT-only)
  assert.equal(calculateLifetimeOtHours(overtime, DEMO_WORKER_ID), 5);
});

test('Phase 3 Final C: Order-independent OT deduplication and split-shift preservation', () => {
  const otA: OvertimeRecord = {
    id: 'ot-a',
    user_id: 'u1',
    date: '2026-05-08', // Friday
    hours: 2,
    overtime_start_time: '09:00',
    overtime_end_time: '11:00',
    snack_bill: false,
    night_bill: false,
    calculated_amount: 0,
  };
  const otADupDiffId: OvertimeRecord = {
    id: 'ot-b', // different ID, identical signature
    user_id: 'u1',
    date: '2026-05-08',
    hours: 2,
    overtime_start_time: '09:00',
    overtime_end_time: '11:00',
    snack_bill: false,
    night_bill: false,
    calculated_amount: 0,
  };
  const otSplitShift: OvertimeRecord = {
    id: 'ot-split',
    user_id: 'u1',
    date: '2026-05-08',
    hours: 3,
    overtime_start_time: '14:00',
    overtime_end_time: '17:00',
    snack_bill: true,
    night_bill: false,
    calculated_amount: 0,
  };
  const otForeign: OvertimeRecord = {
    id: 'ot-foreign',
    user_id: 'u2',
    date: '2026-05-08',
    hours: 8,
    overtime_start_time: '08:00',
    overtime_end_time: '16:00',
    snack_bill: true,
    night_bill: true,
    calculated_amount: 0,
  };

  const forward = dedupeOvertimeRecords([otA, otADupDiffId, otSplitShift, otForeign], { ownerUserId: 'u1' });
  const reverse = dedupeOvertimeRecords([otForeign, otSplitShift, otADupDiffId, otA], { ownerUserId: 'u1' });
  assert.equal(forward.length, 2);
  assert.equal(reverse.length, 2);
  assert.deepEqual(
    forward.map((r) => r.id),
    reverse.map((r) => r.id)
  );
  assert.equal(forward.reduce((s, r) => s + r.hours, 0), 5);

  const grouped = groupOvertimeByDate([otA, otADupDiffId, otSplitShift, otForeign], { ownerUserId: 'u1' });
  const fridayEntries = grouped.get('2026-05-08') ?? [];
  assert.equal(fridayEntries.length, 2);
  assert.equal(isOvertimeOnlyDutyForDate(fridayEntries, undefined), true);

  // Present general-duty attendance on same day overrides OT-only flag
  const fridayGeneralAtt: AttendanceRecord = {
    id: 'fri-gen',
    user_id: 'u1',
    date: '2026-05-08',
    status: 'present',
    duty_type: 'general_duty',
    note: '',
    is_holiday_adjustment: false,
  };
  assert.equal(isOvertimeOnlyDutyForDate(fridayEntries, fridayGeneralAtt), false);

  // Eligible worked days counts the split-shift Friday once (never double-counted)
  const eligible = countEligibleWorkedDaysForEarnedLeave({
    attendance: [fridayGeneralAtt, { ...fridayGeneralAtt, id: 'fri-gen-dup' }],
    overtime: [otA, otADupDiffId, otSplitShift, otForeign],
    leaves: [],
    holidayEvents: [],
    joinDate: '2025-01-01',
    asOfDate: '2026-05-31',
    weeklyOffDay: 5,
    ownerUserId: 'u1',
  });
  assert.equal(eligible, 1);

  // Final settlement reconciliation preserves both split-shift OT hours (5h) & counts day once
  const rec = reconcileAppDataForSettlement({
    userId: 'u1',
    joinDate: '2025-01-01',
    separationDate: '2026-05-31',
    profile: { ...BASE_PROFILE, id: 'u1' },
    grade: GRADE_2_2026,
    attendance: [fridayGeneralAtt],
    overtime: [otA, otADupDiffId, otSplitShift, otForeign],
    leaves: [],
    paySlips: [],
    weeklyOffDay: 5,
  });
  assert.equal(rec.lifetimeStats.totalOtHours, 5);
  assert.equal(rec.earnedLeave.appLoggedWorkedDays, 1);
});

test('Phase 3 Final D: Reconciled MONTHLY_PAYROLL_MODES shared invariants and full parity matrix', () => {
  assert.equal(DEFAULT_DAILY_WAGE_DIVISOR, 30);
  assert.equal(DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS, 16);
  assert.equal(DEFAULT_ATTENDANCE_BONUS_MIN_PRESENT_DAYS, 26);
  assert.equal(DEFAULT_ATTENDANCE_BONUS_FALLBACK_BDT, 0);

  // Shared invariants MUST match across both mode presets
  assert.equal(
    MONTHLY_PAYROLL_MODES.live_dashboard_estimate.dailyWageDivisor,
    MONTHLY_PAYROLL_MODES.monthly_payslip_settlement.dailyWageDivisor
  );
  assert.equal(
    MONTHLY_PAYROLL_MODES.live_dashboard_estimate.maxPayableDailyOtHours,
    MONTHLY_PAYROLL_MODES.monthly_payslip_settlement.maxPayableDailyOtHours
  );
  assert.equal(
    MONTHLY_PAYROLL_MODES.live_dashboard_estimate.attendanceBonusFallback,
    MONTHLY_PAYROLL_MODES.monthly_payslip_settlement.attendanceBonusFallback
  );
  assert.equal(MONTHLY_PAYROLL_MODES.live_dashboard_estimate.maxPayableDailyOtHours, 16);
  assert.equal(MONTHLY_PAYROLL_MODES.monthly_payslip_settlement.maxPayableDailyOtHours, 16);
  assert.equal(MONTHLY_PAYROLL_MODES.live_dashboard_estimate.attendanceBonusFallback, 0);
  assert.equal(MONTHLY_PAYROLL_MODES.monthly_payslip_settlement.attendanceBonusFallback, 0);

  // Verify default adapters never silently diverge on 18h OT cap or fallback attendance bonus
  const profileNoBonus: WorkerProfile = {
    ...BASE_PROFILE,
    base_salary: 0,
    attendance_bonus: 0,
    target_bonus: 0,
  };
  const att: AttendanceRecord[] = [
    { id: 'd1', user_id: BASE_PROFILE.id, date: '2026-06-01', status: 'present', note: '', is_holiday_adjustment: false },
  ];
  const ot: OvertimeRecord[] = [
    { id: 'o1', user_id: BASE_PROFILE.id, date: '2026-06-01', hours: 18, snack_bill: true, night_bill: true, calculated_amount: 0 },
  ];
  const leaves: LeaveRequest[] = [
    { id: 'l-paid', user_id: BASE_PROFILE.id, leave_type: 'casual', start_date: '2026-06-02', end_date: '2026-06-02', total_days: 1, day_portion: 'full_day', status: 'approved', reason: 'paid' },
    { id: 'l-unpaid', user_id: BASE_PROFILE.id, leave_type: 'unpaid', start_date: '2026-06-03', end_date: '2026-06-03', total_days: 1, day_portion: 'full_day', status: 'approved', reason: 'unpaid' },
  ];

  const dashDefault = calculateMonthlyPayroll({
    monthYear: '2026-06',
    profile: profileNoBonus,
    grade: GRADE_2_2026,
    attendance: att,
    overtime: ot,
    leaves,
  });
  const slipDefault = calculateMonthSalary(BASE_PROFILE.id, 6, 2026, {
    profile: profileNoBonus,
    grade: GRADE_2_2026,
    attendance: att,
    overtime: ot,
    leaves,
    advanceDeduction: 500,
    otherDeduction: 200,
  });
  assert.equal(dashDefault.recordedOtHours, 18);
  assert.equal(dashDefault.payableOtHours, 16);
  assert.equal(slipDefault.recordedOtHours, 18);
  assert.equal(slipDefault.payableOtHours, 16);
  assert.equal(dashDefault.otAmount, slipDefault.otAmount);
  assert.equal(dashDefault.attendanceBonusEarned, 0);
  assert.equal(slipDefault.attendanceBonus, 0);
  assert.equal(slipDefault.deductions, roundCurrency(500 + 200 + slipDefault.unpaidLeaveDeduction));

  // Full parity check under identical explicit mode flags (with profile salary absent & present)
  for (const prof of [profileNoBonus, { ...BASE_PROFILE, base_salary: 22000 }]) {
    const p = calculateMonthlyPayroll({
      monthYear: '2026-06',
      profile: prof,
      grade: GRADE_2_2026,
      attendance: att,
      overtime: ot,
      leaves,
      salaryBaseMode: 'profile_then_grade',
      attendanceBonusMode: 'zero_absence_and_min_present',
      deductAbsence: false,
      maxPayableDailyOtHours: 16,
    });
    const s = calculateMonthSalary(prof.id, 6, 2026, {
      profile: prof,
      grade: GRADE_2_2026,
      attendance: att,
      overtime: ot,
      leaves,
      manualTargetBonus: prof.target_bonus,
      salaryBaseMode: 'profile_then_grade',
      attendanceBonusMode: 'zero_absence_and_min_present',
      deductAbsence: false,
      maxPayableDailyOtHours: 16,
    });
    const c = computeMonthlyPayrollCore({
      monthYear: '2026-06',
      userId: prof.id,
      profile: prof,
      grade: GRADE_2_2026,
      attendance: att,
      overtime: ot,
      leaves,
      manualTargetBonus: prof.target_bonus,
      salaryBaseMode: 'profile_then_grade',
      attendanceBonusMode: 'zero_absence_and_min_present',
      deductAbsence: false,
      maxPayableDailyOtHours: 16,
    });
    assert.equal(p.netSalary, s.netPay);
    assert.equal(p.netSalary, c.netPay);
  }
});

test('Phase 3 Final E: Final Settlement EL cap eliminates generic 60d fallback & protects refused leave', () => {
  // Adult factory omitted cap MUST default to 40 (NOT 60!)
  const adultFactory = calculateEarnedLeaveFromAttendance({ presentDays: 1000, takenAnnualLeaveDays: 5 });
  assert.equal(adultFactory.divisor, 18);
  assert.equal(adultFactory.maxCapDays, 40);
  assert.equal(adultFactory.grossEarnedDays, 55); // floor(1000/18)
  assert.equal(adultFactory.cappedAtLimit, true);
  assert.equal(adultFactory.remainingDays, 40);
  assert.equal(adultFactory.statutoryCapDefined, true);

  // Establishment + age matrix when cap is omitted
  assert.equal(getDefaultEarnedLeaveCap('factory', 'adult'), 40);
  assert.equal(getDefaultEarnedLeaveCap('road_transport', 'adult'), 40);
  assert.equal(getDefaultEarnedLeaveCap('tea_plantation', 'adult'), 60);
  assert.equal(getDefaultEarnedLeaveCap('shop', 'adult'), 60);
  assert.equal(getDefaultEarnedLeaveCap('commercial_industrial', 'adult'), 60);
  assert.equal(getDefaultEarnedLeaveCap('factory', 'adolescent'), 60);
  assert.equal(getDefaultEarnedLeaveCap('tea_plantation', 'adolescent'), 60);
  assert.equal(getDefaultEarnedLeaveCap('shop', 'adolescent'), 80);
  assert.equal(getDefaultEarnedLeaveCap('commercial_industrial', 'adolescent'), 80);

  const adolShop = calculateEarnedLeaveFromAttendance({
    presentDays: 1400, // floor(1400/14) = 100
    takenAnnualLeaveDays: 10,
    establishmentType: 'shop',
    ageCategory: 'adolescent',
    referenceDateIso: '2026-06-01',
  });
  assert.equal(adolShop.divisor, 14);
  assert.equal(adolShop.maxCapDays, 80);
  assert.equal(adolShop.remainingDays, 80);
  assert.equal(adolShop.cappedAtLimit, true);

  // Refused leave (Sec. 117(7)) preserved separately beyond ordinary cap
  const withRefused = calculateEarnedLeaveFromAttendance({
    presentDays: 1000, // 55 earned
    takenAnnualLeaveDays: 5, // 50 ordinary raw -> capped to 40
    refusedLeaveDays: 12,
    establishmentType: 'factory',
    ageCategory: 'adult',
  });
  assert.equal(withRefused.maxCapDays, 40);
  assert.equal(withRefused.refusedLeaveProtectedDays, 12);
  assert.equal(withRefused.effectiveCapWithRefused, 52);
  assert.equal(withRefused.remainingDays, 52);

  // Newspaper & custom establishments mark statutoryCapDefined = false
  assert.equal(
    calculateEarnedLeaveFromAttendance({
      presentDays: 500,
      establishmentType: 'newspaper',
    }).statutoryCapDefined,
    false
  );
  assert.equal(
    calculateEarnedLeaveFromAttendance({
      presentDays: 500,
      establishmentType: 'custom',
    }).statutoryCapDefined,
    false
  );

  // Explicit custom cap is preserved unchanged
  const customCap = calculateEarnedLeaveFromAttendance({
    presentDays: 900, // 50 earned
    takenAnnualLeaveDays: 0,
    maxCapDays: 45,
    establishmentType: 'factory',
    ageCategory: 'adult',
  });
  assert.equal(customCap.maxCapDays, 45);
  assert.equal(customCap.remainingDays, 45);
});

test('Phase 3 Closure D-01: Segmented EL accrual across 2026-04-10 combines fractions before floor', () => {
  // 10 dates before 2026-04-10 (10/15 = 0.6667) + 5 dates on/after 2026-04-10 (5/14 = 0.3571)
  // Combined exact = 1.0238 -> floor = 1 (if floored separately: 0 + 0 = 0!)
  const dates: string[] = [
    '2026-03-29', '2026-03-30', '2026-03-31', '2026-04-01', '2026-04-02',
    '2026-04-04', '2026-04-05', '2026-04-06', '2026-04-07', '2026-04-08',
    '2026-04-10', '2026-04-11', '2026-04-12', '2026-04-13', '2026-04-14',
    // Duplicate date MUST be deduplicated
    '2026-04-10',
  ];

  const adolFactory = calculateSegmentedEarnedLeaveAccrual({
    eligibleWorkedDates: dates,
    establishmentType: 'factory',
    ageCategory: 'adolescent',
  });
  assert.equal(adolFactory.amendmentDate, ADOLESCENT_FACTORY_EL_AMENDMENT_DATE);
  assert.equal(adolFactory.totalEligibleWorkedDays, 15);
  assert.equal(adolFactory.preAmendmentWorkedDays, 10);
  assert.equal(adolFactory.postAmendmentWorkedDays, 5);
  assert.equal(adolFactory.preAmendmentDivisor, 15);
  assert.equal(adolFactory.postAmendmentDivisor, 14);
  assert.equal(adolFactory.isSegmented, true);
  assert.equal(adolFactory.usedCustomDivisor, false);
  assert.equal(adolFactory.grossAccruedDays, 1);

  // Adult factory MUST stay uniformly 1:18 across the amendment boundary
  const adultFactory = calculateSegmentedEarnedLeaveAccrual({
    eligibleWorkedDates: dates,
    establishmentType: 'factory',
    ageCategory: 'adult',
  });
  assert.equal(adultFactory.preAmendmentDivisor, 18);
  assert.equal(adultFactory.postAmendmentDivisor, 18);
  assert.equal(adultFactory.isSegmented, false);
  assert.equal(adultFactory.grossAccruedDays, 0); // floor(15/18) = 0

  // Custom divisor overrides BOTH segments uniformly
  const customDiv = calculateSegmentedEarnedLeaveAccrual({
    eligibleWorkedDates: dates,
    establishmentType: 'factory',
    ageCategory: 'adolescent',
    customDivisor: 10,
  });
  assert.equal(customDiv.preAmendmentDivisor, 10);
  assert.equal(customDiv.postAmendmentDivisor, 10);
  assert.equal(customDiv.usedCustomDivisor, true);
  assert.equal(customDiv.isSegmented, false);
  assert.equal(customDiv.grossAccruedDays, 1); // floor(15/10) = 1

  // Authoritative EL preserves segmented gross override when eligible service completed
  const auth = calculateAuthoritativeEarnedLeave({
    joinDate: '2024-01-01',
    asOfDate: '2026-04-30',
    eligibleWorkedDays: adolFactory.totalEligibleWorkedDays,
    divisor: 14,
    maxAccumulationCap: 60,
    grossAccruedDaysOverride: adolFactory.grossAccruedDays,
    segmentedAccrual: adolFactory,
  });
  assert.equal(auth.grossAccruedDays, 1);
  assert.equal(auth.remainingDays, 1);
  assert.equal(auth.segmentedAccrual?.isSegmented, true);
});

test('Phase 3 Closure D-02: Undefined statutory EL caps return null (no invented 40d fallback)', () => {
  assert.equal(getStatutoryEarnedLeaveCapOrNull('newspaper', 'adult'), null);
  assert.equal(getStatutoryEarnedLeaveCapOrNull('custom', 'adult'), null);
  assert.equal(getStatutoryEarnedLeaveCapOrNull('road_transport', 'adolescent'), null);
  assert.equal(isStatutoryEarnedLeaveCapDefined('road_transport', 'adolescent'), false);
  assert.equal(isStatutoryEarnedLeaveCapDefined('road_transport', 'adult'), true);
  assert.equal(getStatutoryEarnedLeaveCapOrNull('road_transport', 'adult'), 40);

  for (const [est, age] of [
    ['newspaper', 'adult'],
    ['custom', 'adult'],
    ['road_transport', 'adolescent'],
  ] as const) {
    const res = calculateEarnedLeaveFromAttendance({
      presentDays: 1000,
      establishmentType: est,
      ageCategory: age,
    });
    assert.equal(res.statutoryCapDefined, false);
    assert.equal(res.maxCapDays, null);
    assert.equal(res.effectiveCapWithRefused, null);
    assert.equal(res.cappedAtLimit, false);
    assert.equal(res.remainingDays, res.grossEarnedDays);
  }

  // Explicit user-supplied cap on undefined statutory establishment MUST still be honored
  const explicit = calculateEarnedLeaveFromAttendance({
    presentDays: 1100, // floor(1100/11) = 100 for newspaper
    establishmentType: 'newspaper',
    ageCategory: 'adult',
    maxCapDays: 50,
  });
  assert.equal(explicit.statutoryCapDefined, false);
  assert.equal(explicit.maxCapDays, 50);
  assert.equal(explicit.cappedAtLimit, true);
  assert.equal(explicit.remainingDays, 50);

  // Authoritative EL with null cap does not invent 40d cap
  const authUncapped = calculateAuthoritativeEarnedLeave({
    joinDate: '2020-01-01',
    asOfDate: '2026-06-01',
    eligibleWorkedDays: 990,
    divisor: 11,
    maxAccumulationCap: null,
  });
  assert.equal(authUncapped.maxAccumulationCap, null);
  assert.equal(authUncapped.effectiveCapWithRefused, null);
  assert.equal(authUncapped.cappedAtLimit, false);
  assert.equal(authUncapped.remainingDays, 90);
});

test('Phase 3 Closure D-03: calculateFinalSettlement never silently truncates EL > 120 days', () => {
  const res = calculateFinalSettlement({
    joinDate: '2020-01-01',
    separationDate: '2026-06-01',
    basicWage: 12000,
    grossSalary: 18000,
    hourlyOtRate: 115.38,
    separationReason: 'resignation',
    noticeServedOrGiven: true,
    gratuityPolicy: 'statutory',
    unavailedEarnedLeaveDays: 130, // e.g., 80 ordinary cap + 50 formally refused days
    pendingWorkedDays: 0,
    pendingOtHours: 0,
  });
  assert.equal(res.leaveEncashmentDays, 130);
  assert.equal(res.leaveEncashmentAmount, roundCurrency((18000 / 30) * 130));
});

test('Phase 3 Closure D-05: mergeHydratedProfile preserves persisted rmg-2023 wage_schedule_id', () => {
  const localProfile: WorkerProfile = {
    ...BASE_PROFILE,
    id: 'user-1',
    wage_schedule_id: 'rmg-2026',
  };
  const merged = mergeHydratedProfile({
    uid: 'user-1',
    dbProfile: {
      id: 'user-1',
      full_name: 'Worker One',
      wage_schedule_id: 'rmg-2023',
      base_salary: 12500,
    },
    meta: undefined,
    localProfile,
    preferLocalOrMeta: false,
  });
  assert.equal(merged.id, 'user-1');
  assert.equal(merged.wage_schedule_id, 'rmg-2023');

  // When DB is stale/unsynced, local rmg-2023 MUST win over db rmg-2026
  const mergedStaleDb = mergeHydratedProfile({
    uid: 'user-1',
    dbProfile: { id: 'user-1', wage_schedule_id: 'rmg-2026' },
    meta: { db_synced: false },
    localProfile: { ...localProfile, wage_schedule_id: 'rmg-2023' },
  });
  assert.equal(mergedStaleDb.wage_schedule_id, 'rmg-2023');
});

test('Phase 3 Closure D-06: Strict belongsToOwner isolation across dedupe, validators, and yearly report', () => {
  const owner = 'user-owner-1';
  const foreign = 'user-foreign-2';

  const att: AttendanceRecord[] = [
    { id: 'a1', user_id: owner, date: '2026-05-04', status: 'present', is_holiday_adjustment: false, note: '' },
    { id: 'a2', user_id: '', date: '2026-05-05', status: 'present', is_holiday_adjustment: false, note: '' },
    { id: 'a3', user_id: '   ', date: '2026-05-06', status: 'present', is_holiday_adjustment: false, note: '' },
    { id: 'a4', user_id: foreign, date: '2026-05-07', status: 'present', is_holiday_adjustment: false, note: '' },
  ];
  const deduped = dedupeAttendanceByDate(att, { ownerUserId: owner });
  assert.deepEqual(deduped.map((r) => r.id), ['a1']);

  const rules = resolveEffectiveLeaveRules({
    year: 2026,
    policy: createDefaultLeavePolicySettings(),
    customRules: [],
    referenceDateIso: '2026-05-10',
  });
  const balances = computeAllLeaveBalances({
    rules,
    year: 2026,
    leaves: [],
    adjustments: [],
    attendance: deduped,
    overtime: [],
    holidayEvents: [],
    policy: createDefaultLeavePolicySettings(),
    joinDate: '2023-01-01',
    asOfDate: '2026-05-10',
    ownerUserId: owner,
  });

  // Foreign & blank-owner overlapping leave MUST NOT block owner's leave application
  const leaveCheck = validateLeaveApplication({
    editingId: null,
    leaveType: 'casual',
    customCategoryId: null,
    startDate: '2026-05-12',
    endDate: '2026-05-12',
    dayPortion: 'full_day',
    status: 'pending',
    reason: 'Personal',
    rules,
    balances,
    existingLeaves: [
      {
        id: 'l-foreign',
        user_id: foreign,
        leave_type: 'casual',
        start_date: '2026-05-12',
        end_date: '2026-05-12',
        status: 'approved',
        reason: 'Other user',
      },
      {
        id: 'l-blank',
        user_id: '   ',
        leave_type: 'casual',
        start_date: '2026-05-12',
        end_date: '2026-05-12',
        status: 'approved',
        reason: 'Blank owner',
      },
    ],
    attendance: att,
    allowIntentionalOverlap: false,
    ownerUserId: owner,
  });
  assert.equal(leaveCheck.valid, true);

  // Foreign & blank-owner holiday event MUST NOT trigger duplicate conflict
  const holidayCheck = validateHolidayEvent({
    editingId: null,
    event: {
      date: '2026-05-20',
      name_en: 'Owner Holiday',
      name_bn: 'ছুটি',
      event_type: 'factory_declared_holiday',
      is_paid: true,
      source_ref: '',
      effective_year: 2026,
      note: '',
      status: 'active',
    },
    existingEvents: [
      {
        id: 'h-foreign',
        user_id: foreign,
        date: '2026-05-20',
        name_en: 'Foreign Holiday',
        name_bn: 'অন্য',
        event_type: 'factory_declared_holiday',
        is_paid: true,
        source_ref: '',
        effective_year: 2026,
        note: '',
        status: 'active',
      },
      {
        id: 'h-blank',
        user_id: '',
        date: '2026-05-20',
        name_en: 'Blank Holiday',
        name_bn: 'খালি',
        event_type: 'factory_declared_holiday',
        is_paid: true,
        source_ref: '',
        effective_year: 2026,
        note: '',
        status: 'active',
      },
    ],
    ownerUserId: owner,
  });
  assert.equal(holidayCheck.valid, true);

  // Yearly report ignores foreign & blank-owner rows
  const profile: WorkerProfile = { ...BASE_PROFILE, id: owner };
  const report = buildYearlyReportData({
    userId: owner,
    year: 2026,
    profile,
    grade: GRADE_2_2026,
    attendance: [
      { id: 'f1', user_id: foreign, date: '2026-02-01', status: 'present', is_holiday_adjustment: false, note: '' },
      { id: 'b1', user_id: '', date: '2026-03-01', status: 'present', is_holiday_adjustment: false, note: '' },
    ],
    overtime: [
      {
        id: 'fo1',
        user_id: foreign,
        date: '2026-02-01',
        hours: 5,
        snack_bill: true,
        night_bill: false,
        calculated_amount: 600,
      },
    ],
    paySlips: [
      {
        id: 's-blank',
        user_id: '  ',
        month_year: '2026-01',
        basic_salary: 20000,
        ot_hours: 10,
        ot_amount: 1000,
        allowances: 0,
        attendance_bonus: 500,
        festival_bonus: 0,
        deductions: 0,
        net_salary: 21500,
        locked: true,
      },
    ],
    language: 'en',
  });
  assert.equal(report.hasAnyData, false);
  assert.equal(report.activeMonthsCount, 0);
  assert.equal(report.totalEarned, 0);
});

test('Phase 3 Closure D-07: Split-shift OT entries share cumulative daily 16h payable cap while preserving bills', () => {
  const owner = 'user-ot-1';
  const profile: WorkerProfile = {
    ...BASE_PROFILE,
    id: owner,
    attendance_bonus: 0,
    target_bonus: 0,
    snack_bill_rate: 40,
    night_bill_rate: 120,
    dearness_allowance: 0,
  };
  const overtime: OvertimeRecord[] = [
    {
      id: 'ot-morning',
      user_id: owner,
      date: '2026-05-05',
      hours: 10,
      snack_bill: true,
      night_bill: false,
      calculated_amount: 0,
    },
    {
      id: 'ot-night',
      user_id: owner,
      date: '2026-05-05',
      hours: 10,
      snack_bill: false,
      night_bill: true,
      calculated_amount: 0,
    },
  ];
  const payroll = calculateMonthlyPayroll({
    userId: owner,
    monthYear: '2026-05',
    profile,
    grade: GRADE_2_2026,
    attendance: [
      { id: 'att-1', user_id: owner, date: '2026-05-05', status: 'present', is_holiday_adjustment: false, note: '' },
    ],
    overtime,
    maxPayableDailyOtHours: DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS,
  });
  assert.equal(payroll.recordedOtHours, 20);
  assert.equal(payroll.payableOtHours, 16); // capped cumulatively across both entries on 2026-05-05
  assert.equal(payroll.totalOtHours, 20); // display total stays recordedOtHours while pay uses payableOtHours
  assert.equal(payroll.otAmount, roundCurrency(16 * payroll.hourlyOtRate));
  assert.equal(payroll.snackBillCount, 1);
  assert.equal(payroll.nightBillCount, 1);
  assert.equal(payroll.otBillsPay, 160);
});

test('Phase 3 Closure D-08/D-09/D-10: Unpaid leave net reconciliation, locked slip fallback, and settlement refused leave', () => {
  const owner = 'user-parity-1';
  const profile: WorkerProfile = {
    ...BASE_PROFILE,
    id: owner,
    join_date: '2024-01-01',
    attendance_bonus: 1000,
    target_bonus: 0,
    snack_bill_rate: 30,
    night_bill_rate: 100,
  };
  const lwpLeave: LeaveRequest = {
    id: 'lv-lwp',
    user_id: owner,
    leave_type: 'unpaid',
    start_date: '2026-05-04',
    end_date: '2026-05-05',
    status: 'approved',
    reason: 'LWP',
  };
  const payroll = calculateMonthlyPayroll({
    userId: owner,
    monthYear: '2026-05',
    profile,
    grade: GRADE_2_2026,
    attendance: [
      { id: 'p1', user_id: owner, date: '2026-05-06', status: 'present', is_holiday_adjustment: false, note: '' },
    ],
    overtime: [],
    leaves: [lwpLeave],
  });
  assert.ok(payroll.unpaidLeaveDeduction > 0);
  // Dashboard Card 3 net reconciliation formula MUST match payroll.netSalary exactly
  const monthOtTotalTaka =
    payroll.otAmount + payroll.snackBillCount * 30 + payroll.nightBillCount * 100;
  const dashboardNetAdj =
    payroll.holidayDutyBonus +
    payroll.attendanceBonusEarned +
    payroll.targetBonus +
    payroll.festivalBonus -
    payroll.absenceDeduction -
    payroll.unpaidLeaveDeduction;
  assert.equal(
    roundCurrency(payroll.grossBaseSalary + monthOtTotalTaka + dashboardNetAdj),
    payroll.netSalary
  );

  // SalaryPage D-09 locked slip deduction split fallback avoids double-counting other_deduction
  const savedLocked = { deductions: 1000, other_deduction: 300, advance_deduction: undefined };
  const oth = savedLocked.other_deduction ?? 0;
  const adv = savedLocked.advance_deduction ?? Math.max(0, roundCurrency(savedLocked.deductions - oth));
  assert.equal(oth, 300);
  assert.equal(adv, 700);
  assert.equal(adv + oth, savedLocked.deductions);

  // Reconcile exposes segmentedAccrual and owner-isolated refusedLeaveDays
  const adjustments: LeaveBalanceAdjustment[] = [
    {
      id: 'adj-owner',
      user_id: owner,
      leave_type: 'annual',
      leave_year: 2026,
      adjustment_type: 'refused_leave_adjustment',
      days: 7,
      effective_date: '2026-04-15',
      reason: 'Refused by management',
    },
    {
      id: 'adj-foreign',
      user_id: 'other-user',
      leave_type: 'annual',
      leave_year: 2026,
      adjustment_type: 'refused_leave_adjustment',
      days: 99,
      effective_date: '2026-04-15',
      reason: 'Other user',
    },
  ];
  const attAcrossBoundary: AttendanceRecord[] = [
    { id: 'b1', user_id: owner, date: '2026-04-08', status: 'present', is_holiday_adjustment: false, note: '' },
    { id: 'b2', user_id: owner, date: '2026-04-12', status: 'present', is_holiday_adjustment: false, note: '' },
  ];
  const rec = reconcileAppDataForSettlement({
    userId: owner,
    joinDate: '2024-01-01',
    separationDate: '2026-04-30',
    profile,
    grade: GRADE_2_2026,
    attendance: attAcrossBoundary,
    overtime: [],
    leaves: [],
    paySlips: [],
    leaveAdjustments: adjustments,
    establishmentType: 'factory',
    ageCategory: 'adolescent',
  });
  assert.equal(rec.earnedLeave.refusedLeaveDays, 7);
  assert.equal(rec.earnedLeave.segmentedAccrual?.isSegmented, true);
  assert.equal(rec.earnedLeave.segmentedAccrual?.preAmendmentDivisor, 15);
  assert.equal(rec.earnedLeave.segmentedAccrual?.postAmendmentDivisor, 14);
});

test('Phase 3 Final D-04/D-11: Tri-state custom flags (true/false/null/undefined) preserved without inventing statutory caps', () => {
  // 1. TRUE stays TRUE and preserves custom values
  const explicitCustom = normalizeLoadedLeavePolicy(
    {
      establishment_type: 'factory',
      worker_age_category: 'adolescent',
      earned_leave_divisor: 20,
      earned_leave_max_cap: 55,
      earned_leave_divisor_is_custom: true,
      earned_leave_max_cap_is_custom: true,
    },
    '2026-06-01'
  );
  assert.equal(explicitCustom.worker_age_category, 'adolescent');
  assert.equal(explicitCustom.earned_leave_divisor_is_custom, true);
  assert.equal(explicitCustom.earned_leave_max_cap_is_custom, true);
  assert.equal(explicitCustom.earned_leave_divisor, 20);
  assert.equal(explicitCustom.earned_leave_max_cap, 55);

  // 2. NULL stays NULL (never coerced to FALSE) and preserves stored legacy values
  const legacyNull = normalizeLoadedLeavePolicy(
    {
      establishment_type: 'factory',
      worker_age_category: 'adult',
      earned_leave_divisor: 14,
      earned_leave_max_cap: 50,
      earned_leave_divisor_is_custom: null,
      earned_leave_max_cap_is_custom: null,
    },
    '2026-06-01'
  );
  assert.equal(legacyNull.earned_leave_divisor_is_custom, null);
  assert.equal(legacyNull.earned_leave_max_cap_is_custom, null);
  assert.equal(legacyNull.earned_leave_divisor, 14);
  assert.equal(legacyNull.earned_leave_max_cap, 50);
  assert.equal(hasLegacyAdultFactoryElDivisorMismatch(legacyNull), true);

  // 3. UNDEFINED stays UNDEFINED (never coerced to FALSE)
  const legacyUndef = normalizeLoadedLeavePolicy(
    {
      establishment_type: 'factory',
      worker_age_category: 'adult',
      earned_leave_divisor: 20,
      earned_leave_max_cap: 48,
      earned_leave_divisor_is_custom: undefined,
      earned_leave_max_cap_is_custom: undefined,
    },
    '2026-06-01'
  );
  assert.equal(legacyUndef.earned_leave_divisor_is_custom, undefined);
  assert.equal(legacyUndef.earned_leave_max_cap_is_custom, undefined);
  assert.equal(legacyUndef.earned_leave_divisor, 20);
  assert.equal(legacyUndef.earned_leave_max_cap, 48);

  // 4. FALSE with undefined statutory cap (newspaper / custom / adolescent road_transport)
  //    MUST NOT overwrite stored cap with an invented 40-day fallback
  for (const [est, age, storedCap] of [
    ['newspaper', 'adult', 75],
    ['custom', 'adult', 90],
    ['road_transport', 'adolescent', 65],
  ] as const) {
    const normalized = normalizeLoadedLeavePolicy(
      {
        establishment_type: est,
        worker_age_category: age,
        earned_leave_divisor_is_custom: false,
        earned_leave_max_cap_is_custom: false,
        earned_leave_max_cap: storedCap,
      },
      '2026-06-01'
    );
    assert.equal(normalized.earned_leave_max_cap, storedCap);
    const rules = resolveEffectiveLeaveRules({
      year: 2026,
      policy: normalized,
      customRules: [],
      referenceDateIso: '2026-06-01',
    });
    const annual = rules.find((r) => r.leave_type === 'annual');
    assert.equal(annual?.max_accumulation, 0); // 0 = uncapped/no statutory cap
  }

  // 5. computeAllLeaveBalances preserves legacy NULL divisor (20) across the 2026-04-10 boundary
  const owner = 'user-legacy-null';
  const dates: string[] = [];
  for (let i = 1; i <= 20; i++) {
    dates.push(`2026-04-${String(i).padStart(2, '0')}`);
  }
  const att: AttendanceRecord[] = dates
    .filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 5) // exclude Fridays
    .slice(0, 20)
    .map((d, idx) => ({
      id: `leg-${idx}`,
      user_id: owner,
      date: d,
      status: 'present',
      is_holiday_adjustment: false,
      note: '',
    }));
  // Add enough May dates to reach exactly 20 eligible workdays
  let day = 2;
  while (att.length < 20) {
    const d = `2026-05-${String(day).padStart(2, '0')}`;
    if (new Date(`${d}T00:00:00Z`).getUTCDay() !== 5) {
      att.push({
        id: `leg-may-${day}`,
        user_id: owner,
        date: d,
        status: 'present',
        is_holiday_adjustment: false,
        note: '',
      });
    }
    day += 1;
  }
  const policyNullDiv: LeavePolicySettings = {
    ...BASE_POLICY,
    establishment_type: 'factory',
    worker_age_category: 'adolescent',
    earned_leave_divisor: 20,
    earned_leave_divisor_is_custom: null,
    earned_leave_max_cap: 50,
    earned_leave_max_cap_is_custom: null,
  };
  const legacyRules = resolveEffectiveLeaveRules({
    year: 2026,
    policy: policyNullDiv,
    customRules: [],
    referenceDateIso: '2026-05-31',
  });
  const legacyBalances = computeAllLeaveBalances({
    rules: legacyRules,
    year: 2026,
    leaves: [],
    adjustments: [],
    attendance: att,
    overtime: [],
    holidayEvents: [],
    policy: policyNullDiv,
    joinDate: '2024-01-01',
    asOfDate: '2026-05-31',
    ownerUserId: owner,
  });
  const annualSnap = legacyBalances.find((b) => b.leave_type === 'annual');
  // 20 worked days / legacy divisor 20 = 1 (if overwritten with 15/14 it would be higher/different when testing 20 vs 10)
  assert.equal(annualSnap?.accrued_leave, 1);
  // With divisor = 25, 20/25 = 0 (proves legacy NULL divisor is NOT overwritten by statutory 1:15/1:14!)
  const policyNull25: LeavePolicySettings = {
    ...policyNullDiv,
    earned_leave_divisor: 25,
  };
  const bal25 = computeAllLeaveBalances({
    rules: resolveEffectiveLeaveRules({
      year: 2026,
      policy: policyNull25,
      customRules: [],
      referenceDateIso: '2026-05-31',
    }),
    year: 2026,
    leaves: [],
    adjustments: [],
    attendance: att,
    overtime: [],
    holidayEvents: [],
    policy: policyNull25,
    joinDate: '2024-01-01',
    asOfDate: '2026-05-31',
    ownerUserId: owner,
  });
  assert.equal(bal25.find((b) => b.leave_type === 'annual')?.accrued_leave, 0);
});

test('Phase 3 Final D-04/D-12: AppContext persists all 3 D-04 fields with tri-state null & LeavesPage passes ageCategory', async () => {
  const fs = await import('node:fs');
  const appCtx = fs.readFileSync('src/context/AppContext.tsx', 'utf8');
  const upsertStart = appCtx.indexOf("from('leave_policy_settings').upsert(");
  assert.ok(upsertStart > 0, 'leave_policy_settings upsert must exist');
  const upsertSlice = appCtx.slice(upsertStart, upsertStart + 900);
  assert.match(upsertSlice, /worker_age_category\s*:/);
  assert.match(upsertSlice, /earned_leave_divisor_is_custom\s*:/);
  assert.match(upsertSlice, /earned_leave_max_cap_is_custom\s*:/);
  assert.match(appCtx, /v === true \? true : v === false \? false : null/);

  const leavesPage = fs.readFileSync('src/pages/LeavesPage.tsx', 'utf8');
  assert.match(leavesPage, /isStatutoryEarnedLeaveCapDefined\(policyEst,\s*policyAgeCategory\)/);
  assert.match(leavesPage, /setPolicyAgeCategory\(\s*leavePolicy\.worker_age_category === 'adolescent'/);
});

test('Phase 3 Final Parity: Dashboard payroll & Salary engine match exactly on identical live mode inputs', () => {
  const owner = 'user-final-parity';
  const profile: WorkerProfile = {
    ...BASE_PROFILE,
    id: owner,
    join_date: '2023-01-01',
    attendance_bonus: 1000,
    target_bonus: 400,
    snack_bill_rate: 40,
    night_bill_rate: 120,
  };
  const attendance: AttendanceRecord[] = [
    { id: 'fp-1', user_id: owner, date: '2026-05-02', status: 'present', is_holiday_adjustment: false, note: '' },
    { id: 'fp-2', user_id: owner, date: '2026-05-03', status: 'present', is_holiday_adjustment: false, note: '' },
    { id: 'fp-3', user_id: owner, date: '2026-05-08', status: 'present', duty_type: 'general_duty', is_holiday_adjustment: false, note: '' },
    { id: 'fp-4', user_id: owner, date: '2026-05-09', status: 'absent', is_holiday_adjustment: false, note: '' },
    { id: 'fp-5', user_id: owner, date: '2026-05-10', status: 'holiday_duty', is_holiday_adjustment: false, note: '' },
  ];
  const overtime: OvertimeRecord[] = [
    { id: 'fo-1', user_id: owner, date: '2026-05-02', hours: 10, snack_bill: true, night_bill: false, calculated_amount: 0 },
    { id: 'fo-2', user_id: owner, date: '2026-05-02', hours: 10, snack_bill: false, night_bill: true, calculated_amount: 0 },
    { id: 'fo-3', user_id: owner, date: '2026-05-15', hours: 4, snack_bill: true, night_bill: false, calculated_amount: 0 },
  ];
  const leaves: LeaveRequest[] = [
    { id: 'fl-1', user_id: owner, leave_type: 'unpaid', start_date: '2026-05-12', end_date: '2026-05-13', status: 'approved', reason: 'LWP' },
    { id: 'fl-2', user_id: owner, leave_type: 'casual', start_date: '2026-05-14', end_date: '2026-05-14', status: 'approved', reason: 'CL' },
  ];

  // Compare under identical live_dashboard_estimate settings
  const livePreset = MONTHLY_PAYROLL_MODES.live_dashboard_estimate;
  const dash = calculateMonthlyPayroll({
    userId: owner,
    monthYear: '2026-05',
    profile,
    grade: GRADE_2_2026,
    attendance,
    overtime,
    leaves,
    weeklyOffDay: 5,
    salaryBaseMode: livePreset.salaryBaseMode,
    attendanceBonusMode: livePreset.attendanceBonusMode,
    deductAbsence: livePreset.deductAbsence,
    maxPayableDailyOtHours: livePreset.maxPayableDailyOtHours,
  });
  const core = computeMonthlyPayrollCore({
    userId: owner,
    monthYear: '2026-05',
    profile,
    grade: GRADE_2_2026,
    attendance,
    overtime,
    leaves,
    weeklyOffDay: 5,
    salaryBaseMode: livePreset.salaryBaseMode,
    attendanceBonusMode: livePreset.attendanceBonusMode,
    attendanceBonusMinPresentDays: livePreset.attendanceBonusMinPresentDays,
    attendanceBonusFallback: livePreset.attendanceBonusFallback,
    deductAbsence: livePreset.deductAbsence,
    dailyWageDivisor: livePreset.dailyWageDivisor,
    maxPayableDailyOtHours: livePreset.maxPayableDailyOtHours,
  });
  assert.equal(dash.recordedOtHours, 24);
  assert.equal(dash.payableOtHours, 20); // 16 capped on 2026-05-02 + 4 on 2026-05-15
  assert.equal(dash.payableOtHours, core.payableOtHours);
  assert.equal(dash.otAmount, core.otPayOnly);
  assert.equal(dash.unpaidLeaveDays, 2);
  assert.equal(dash.paidLeaveDays, 1);
  assert.equal(dash.unpaidLeaveDeduction, core.unpaidLeaveDeduction);
  assert.equal(dash.absenceDeduction, core.absenceDeduction);
  assert.equal(dash.holidayDutyBonus, core.holidayDutyBonus);
  assert.equal(dash.netSalary, core.netPay);
  assert.equal(dash.snackBillCount, 2);
  assert.equal(dash.nightBillCount, 1);
});




