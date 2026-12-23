import type {
  AttendanceRecord,
  HolidayEvent,
  LeaveRequest,
  OvertimeRecord,
  WageGrade,
  WorkerProfile,
} from '../types/rmg';
import {
  dedupeAttendanceByDate,
  isExtraWageHolidayDutyRecord,
  isGeneralDutyRecord,
  isOvertimeOnlyDutyRecord,
} from './fridayDutyEngine';
import {
  ACTIVE_LEAVE_STATUSES,
  countFestivalHolidayDutiesInMonth,
  expandLeaveDates,
} from './leaveHolidayEngine';

export const RMG_MONTHLY_OT_DIVISOR = 208; // 26 working days * 8 hours/day (Bangladesh Labour Act Sec. 108 & Labour Rules 2015 Rule 102)
export const DEFAULT_SNACK_BILL_BDT = 40;
export const DEFAULT_NIGHT_BILL_BDT = 100;
export const STANDARD_SHIFT_END_MINUTES = 17 * 60; // 5:00 PM standard RMG off-time

/**
 * Standard Bangladesh RMG Overtime Formula (Sec. 108 & Rule 102):
 * hourly_ot_rate = ((basic_wage + dearness_allowance) / 208) * 2
 * Excludes house rent, medical, conveyance, and food allowances from the OT base.
 */
export function calculateHourlyOtRate(
  basicWage: number,
  customOtRate?: number | null,
  dearnessAllowance = 0
): number {
  if (typeof customOtRate === 'number' && Number.isFinite(customOtRate) && customOtRate > 0) {
    return roundCurrency(customOtRate);
  }
  const safeDearness = Number.isFinite(dearnessAllowance) && dearnessAllowance > 0 ? dearnessAllowance : 0;
  if (!Number.isFinite(basicWage) || basicWage <= 0) {
    return 0;
  }
  const rate = ((basicWage + safeDearness) / RMG_MONTHLY_OT_DIVISOR) * 2;
  return roundCurrency(rate);
}

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

/**
 * Sanitizes any numeric input into a finite non-negative number.
 */
export function sanitizeNonNegativeNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return value;
  }
  const safeFallback =
    typeof fallback === 'number' && Number.isFinite(fallback) && fallback >= 0 ? fallback : 0;
  return safeFallback;
}

/**
 * Resolves canonical snack, night, and dearness allowance rates from a worker profile.
 */
export function resolveAllowanceRates(
  profile?: Pick<WorkerProfile, 'snack_bill_rate' | 'night_bill_rate' | 'dearness_allowance'> | null
): {
  snackRate: number;
  nightRate: number;
  dearnessAllowance: number;
} {
  return {
    snackRate: sanitizeNonNegativeNumber(profile?.snack_bill_rate, DEFAULT_SNACK_BILL_BDT),
    nightRate: sanitizeNonNegativeNumber(profile?.night_bill_rate, DEFAULT_NIGHT_BILL_BDT),
    dearnessAllowance: sanitizeNonNegativeNumber(profile?.dearness_allowance, 0),
  };
}

/**
 * Canonical OT reconciliation shared by salaryEngine and finalSettlementEngine.
 * Preserves historical stored calculated_amount when present and strips embedded
 * snack/night allowances cleanly (regardless of whether a WageGrade object is passed)
 * so allowances are never double-counted.
 */
export function resolveOvertimeEntryPurePay(params: {
  hours: number;
  hourlyOtRate: number;
  snackBill?: boolean;
  nightBill?: boolean;
  storedCalculatedAmount?: number | null;
  snackRate?: number;
  nightRate?: number;
}): {
  hours: number;
  expectedPureOt: number;
  pureOtPay: number;
  snackAllowance: number;
  nightAllowance: number;
  rowAllowances: number;
  combinedPay: number;
} {
  const safeHours = sanitizeNonNegativeNumber(params.hours, 0);
  const safeRate = sanitizeNonNegativeNumber(params.hourlyOtRate, 0);
  const safeSnackRate = sanitizeNonNegativeNumber(params.snackRate, DEFAULT_SNACK_BILL_BDT);
  const safeNightRate = sanitizeNonNegativeNumber(params.nightRate, DEFAULT_NIGHT_BILL_BDT);

  const snackAllowance = params.snackBill ? safeSnackRate : 0;
  const nightAllowance = params.nightBill ? safeNightRate : 0;
  const rowAllowances = roundCurrency(snackAllowance + nightAllowance);

  const expectedPureOt = roundCurrency(safeHours * safeRate);
  const storedAmount = sanitizeNonNegativeNumber(params.storedCalculatedAmount, 0);

  let pureOtPay = expectedPureOt;
  if (storedAmount > 0) {
    if (
      rowAllowances > 0 &&
      Math.abs(storedAmount - (expectedPureOt + rowAllowances)) < 1.5
    ) {
      pureOtPay = Math.max(0, roundCurrency(storedAmount - rowAllowances));
    } else {
      pureOtPay = roundCurrency(storedAmount);
    }
  }

  return {
    hours: safeHours,
    expectedPureOt,
    pureOtPay,
    snackAllowance: roundCurrency(snackAllowance),
    nightAllowance: roundCurrency(nightAllowance),
    rowAllowances,
    combinedPay: roundCurrency(pureOtPay + rowAllowances),
  };
}

/**
 * Canonical monthly leave metric aggregation shared by calculations.ts and salaryEngine.ts.
 * Enforces user_id isolation when provided, active leave statuses, half-day weighting,
 * and single LWP deduction (excluding dates already marked absent).
 */
export function aggregateMonthlyLeaveMetrics(params: {
  leaves: LeaveRequest[];
  userId?: string | null;
  monthYear: string;
  absentDateSet: ReadonlySet<string>;
}): {
  paidLeaveDays: number;
  unpaidLeaveDays: number;
} {
  const { leaves, userId, monthYear, absentDateSet } = params;
  const paidByDate = new Map<string, number>();
  const unpaidByDate = new Map<string, number>();

  for (const lv of leaves) {
    if (userId && lv.user_id && lv.user_id !== userId) continue;
    if (!ACTIVE_LEAVE_STATUSES.has(lv.status)) continue;
    const dates = expandLeaveDates(lv);
    const isHalfDay =
      dates.length === 1 && (lv.day_portion === 'first_half' || lv.day_portion === 'second_half');
    const weight = isHalfDay ? 0.5 : 1;
    for (const d of dates) {
      if (!d.startsWith(monthYear)) continue;
      if (lv.leave_type === 'unpaid') {
        if (!absentDateSet.has(d)) {
          const prev = unpaidByDate.get(d) ?? 0;
          unpaidByDate.set(d, Math.min(1, roundCurrency(prev + weight)));
        }
      } else {
        const prev = paidByDate.get(d) ?? 0;
        paidByDate.set(d, Math.min(1, roundCurrency(prev + weight)));
      }
    }
  }

  let paidLeaveDays = 0;
  for (const w of paidByDate.values()) {
    paidLeaveDays += w;
  }

  // Never double-count paid + unpaid weight above 1.0 on the same calendar date
  let unpaidLeaveDays = 0;
  for (const [d, w] of unpaidByDate.entries()) {
    const paidW = paidByDate.get(d) ?? 0;
    const allowedUnpaid = Math.max(0, roundCurrency(1 - paidW));
    unpaidLeaveDays += Math.min(w, allowedUnpaid);
  }

  return {
    paidLeaveDays: roundCurrency(paidLeaveDays),
    unpaidLeaveDays: roundCurrency(unpaidLeaveDays),
  };
}

/**
 * Calculates OT hours from a HH:mm (24h) end time relative to 17:00 (5:00 PM) off-time.
 * Times between 00:00 and 06:00 are treated as post-midnight shift extensions (+24h).
 */
export function calculateOtFromEndTime(endTimeHHMM: string): {
  hours: number;
  endsAfter8Pm: boolean;
  endsAfterMidnight: boolean;
} {
  const match = /^(\d{2}):(\d{2})$/.exec(endTimeHHMM.trim());
  if (!match) {
    return { hours: 0, endsAfter8Pm: false, endsAfterMidnight: false };
  }
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return { hours: 0, endsAfter8Pm: false, endsAfterMidnight: false };
  }

  let totalMinutes = hh * 60 + mm;
  const endsAfterMidnight = hh < 6 || (hh === 0 && mm > 0);
  if (hh < 6) {
    // Overnight OT past 12:00 AM (e.g. 00:30 -> 24:30, 02:00 -> 26:00)
    totalMinutes += 24 * 60;
  }

  const otMinutes = Math.max(0, totalMinutes - STANDARD_SHIFT_END_MINUTES);
  const hours = roundCurrency(otMinutes / 60);
  const endsAfter8Pm = totalMinutes >= 20 * 60; // At or after 8:00 PM (3+ hrs OT from 5 PM)

  return { hours, endsAfter8Pm, endsAfterMidnight };
}

/**
 * Smart RMG allowance defaults (Main duty 8:00 AM – 5:00 PM):
 * - Ends at/after 8:00 PM (or >= 3 hrs OT from 5 PM) -> Snacks auto-enabled
 * - Ends at/after 12:00 AM (or >= 7 hrs OT from 5 PM) -> Night Bill + Snacks auto-enabled
 */
export function getSmartAllowancesForOt(params: {
  mode: 'hours' | 'endTime';
  hours: number;
  endTime?: string;
}): { snackBill: boolean; nightBill: boolean } {
  if (params.mode === 'endTime' && params.endTime) {
    const parsed = calculateOtFromEndTime(params.endTime);
    if (parsed.endsAfterMidnight) {
      return { snackBill: true, nightBill: true };
    }
    return { snackBill: parsed.endsAfter8Pm, nightBill: false };
  }

  const safeHours = Math.max(0, Number(params.hours) || 0);
  if (safeHours >= 7) {
    return { snackBill: true, nightBill: true };
  }
  if (safeHours >= 3) {
    return { snackBill: true, nightBill: false };
  }
  return { snackBill: false, nightBill: false };
}

export interface DailyEarningBreakdown {
  formulaType: 'present' | 'friday_or_holiday' | 'holiday_adjustment' | 'overtime_only' | 'absent';
  baseWageComponent: number;
  otComponent: number;
  total: number;
}

export function calculateDailyEarningBreakdown(params: {
  status?: AttendanceRecord['status'];
  isHolidayAdjustment?: boolean;
  dutyType?: AttendanceRecord['duty_type'];
  alternativeHolidayDate?: string | null;
  overtimeDutyType?: OvertimeRecord['duty_type'];
  grade: Pick<WageGrade, 'basic_wage' | 'house_rent' | 'medical' | 'conveyance' | 'food'>;
  dearnessAllowance?: number;
  otEarned?: number;
}): DailyEarningBreakdown {
  const {
    status,
    isHolidayAdjustment = false,
    dutyType,
    alternativeHolidayDate,
    overtimeDutyType,
    grade,
    dearnessAllowance = 0,
    otEarned = 0,
  } = params;
  const safeOt = roundCurrency(sanitizeNonNegativeNumber(otEarned, 0));
  const safeDearness = sanitizeNonNegativeNumber(dearnessAllowance, 0);

  if (!status) {
    if (safeOt > 0 || overtimeDutyType === 'overtime_duty') {
      return {
        formulaType: 'overtime_only',
        baseWageComponent: 0,
        otComponent: safeOt,
        total: safeOt,
      };
    }
    return {
      formulaType: 'absent',
      baseWageComponent: 0,
      otComponent: 0,
      total: 0,
    };
  }

  if (status === 'absent') {
    return {
      formulaType: 'absent',
      baseWageComponent: 0,
      otComponent: 0,
      total: 0,
    };
  }

  if (isHolidayAdjustment) {
    return {
      formulaType: 'holiday_adjustment',
      baseWageComponent: 0,
      otComponent: safeOt,
      total: safeOt,
    };
  }

  // General Duty (worked in exchange for an alternative holiday) follows normal working-day rules
  if (dutyType === 'general_duty' || (status === 'friday_duty' && Boolean(alternativeHolidayDate))) {
    const gross = calculateGrossFromGrade(grade);
    const baseDaily = roundCurrency(gross / 26);
    return {
      formulaType: 'present',
      baseWageComponent: baseDaily,
      otComponent: safeOt,
      total: roundCurrency(baseDaily + safeOt),
    };
  }

  if (status === 'friday_duty' || status === 'holiday_duty') {
    const fridayDailyWage = roundCurrency(
      (sanitizeNonNegativeNumber(grade.basic_wage, 0) + safeDearness) / 30
    );
    return {
      formulaType: 'friday_or_holiday',
      baseWageComponent: fridayDailyWage,
      otComponent: safeOt,
      total: roundCurrency(fridayDailyWage + safeOt),
    };
  }

  const gross = calculateGrossFromGrade(grade);
  const baseDaily = roundCurrency(gross / 26);
  return {
    formulaType: 'present',
    baseWageComponent: baseDaily,
    otComponent: safeOt,
    total: roundCurrency(baseDaily + safeOt),
  };
}

export function calculateDailyTotalEarned(params: {
  status?: AttendanceRecord['status'];
  isHolidayAdjustment?: boolean;
  dutyType?: AttendanceRecord['duty_type'];
  alternativeHolidayDate?: string | null;
  overtimeDutyType?: OvertimeRecord['duty_type'];
  grade: Pick<WageGrade, 'basic_wage' | 'house_rent' | 'medical' | 'conveyance' | 'food'>;
  dearnessAllowance?: number;
  otEarned?: number;
}): number {
  return calculateDailyEarningBreakdown(params).total;
}

export function countCompletedHolidayAdjustments(
  attendance: AttendanceRecord[],
  monthYear?: string
): number {
  const uniqueAtt = dedupeAttendanceByDate(attendance);
  return uniqueAtt.filter(
    (a) => a.is_holiday_adjustment && (!monthYear || a.date.startsWith(monthYear))
  ).length;
}

export function calculateGrossFromGrade(grade: Pick<WageGrade, 'basic_wage' | 'house_rent' | 'medical' | 'conveyance' | 'food'>): number {
  return roundCurrency(
    Math.max(0, grade.basic_wage) +
      Math.max(0, grade.house_rent) +
      Math.max(0, grade.medical) +
      Math.max(0, grade.conveyance) +
      Math.max(0, grade.food)
  );
}

export function calculateDailyOtAmount(params: {
  hours: number;
  hourlyOtRate: number;
  snackBill?: boolean;
  nightBill?: boolean;
  snackAmount?: number;
  nightAmount?: number;
}): {
  otPay: number;
  allowancePay: number;
  total: number;
} {
  const safeHours = Math.max(0, Math.min(16, sanitizeNonNegativeNumber(params.hours, 0)));
  const safeRate = sanitizeNonNegativeNumber(params.hourlyOtRate, 0);
  const otPay = roundCurrency(safeHours * safeRate);
  const snackAllowance = params.snackBill
    ? sanitizeNonNegativeNumber(params.snackAmount, DEFAULT_SNACK_BILL_BDT)
    : 0;
  const nightAllowance = params.nightBill
    ? sanitizeNonNegativeNumber(params.nightAmount, DEFAULT_NIGHT_BILL_BDT)
    : 0;
  const allowancePay = roundCurrency(snackAllowance + nightAllowance);

  return {
    otPay,
    allowancePay,
    total: roundCurrency(otPay + allowancePay),
  };
}

export interface MonthlyPayrollSummary {
  monthYear: string;
  basicSalary: number;
  houseRent: number;
  medical: number;
  conveyance: number;
  food: number;
  grossBaseSalary: number;
  hourlyOtRate: number;
  totalOtHours: number;
  otAmount: number;
  snackBillCount: number;
  nightBillCount: number;
  otAllowancePay: number;
  otBillsPay?: number;
  gradeNonBasicAllowances?: number;
  presentDays: number;
  normalPresentDays: number;
  generalDutyDays: number;
  fridayOvertimeDutyDays: number;
  fridayOvertimeHours: number;
  generalDutyOtHours: number;
  absentDays: number;
  fridayDutyDays: number;
  holidayDutyDays: number;
  unadjustedHolidayDutyDays: number;
  holidayDutyBonus: number;
  attendanceBonusEarned: number;
  targetBonus: number;
  festivalBonus: number;
  absenceDeduction: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  unpaidLeaveDeduction: number;
  festivalHolidayDutyDays: number;
  netSalary: number;
}

export function calculateMonthlyPayroll(params: {
  monthYear: string;
  profile: WorkerProfile;
  grade: WageGrade;
  attendance: AttendanceRecord[];
  overtime: OvertimeRecord[];
  includeFestivalBonus?: boolean;
  leaves?: LeaveRequest[];
  holidayEvents?: HolidayEvent[];
  weeklyOffDay?: number;
}): MonthlyPayrollSummary {
  const {
    monthYear,
    profile,
    grade,
    attendance,
    overtime,
    includeFestivalBonus = false,
    leaves = [],
    holidayEvents = [],
  } = params;

  const profileId = profile.id;
  const rawMonthAttendance = attendance.filter(
    (a) => (!profileId || !a.user_id || a.user_id === profileId) && a.date.startsWith(monthYear)
  );
  const monthAttendance = dedupeAttendanceByDate(rawMonthAttendance);
  const monthOvertime = overtime.filter(
    (o) => (!profileId || !o.user_id || o.user_id === profileId) && o.date.startsWith(monthYear)
  );

  const attByDate = new Map<string, AttendanceRecord>();
  for (const row of monthAttendance) {
    if (row.date) attByDate.set(row.date, row);
  }

  const generalDutyDays = monthAttendance.filter((a) => isGeneralDutyRecord(a)).length;
  const normalPresentDays = monthAttendance.filter(
    (a) => a.status === 'present' && !isGeneralDutyRecord(a)
  ).length;
  const presentDays = normalPresentDays + generalDutyDays;
  const absentDays = monthAttendance.filter((a) => a.status === 'absent').length;
  const fridayDutyDays = monthAttendance.filter(
    (a) => a.status === 'friday_duty' && !isGeneralDutyRecord(a)
  ).length;
  const holidayDutyDays = monthAttendance.filter((a) => a.status === 'holiday_duty').length;

  // Legacy unlinked Friday Duty or Govt Holiday Duty (without adjustment) retains Basic/30 bonus
  const unadjustedHolidayDutyDays = monthAttendance.filter((a) =>
    isExtraWageHolidayDutyRecord(a)
  ).length;

  const { snackRate, nightRate, dearnessAllowance } = resolveAllowanceRates(profile);
  const hourlyOtRate = calculateHourlyOtRate(
    grade.basic_wage,
    profile.custom_ot_rate,
    dearnessAllowance
  );

  let totalOtHours = 0;
  let otPayOnly = 0;
  let otBillsPay = 0;
  let snackBillCount = 0;
  let nightBillCount = 0;
  let fridayOvertimeDutyDays = 0;
  let fridayOvertimeHours = 0;
  let generalDutyOtHours = 0;

  for (const entry of monthOvertime) {
    const hrs = sanitizeNonNegativeNumber(entry.hours, 0);
    totalOtHours += hrs;
    if (entry.snack_bill) snackBillCount += 1;
    if (entry.night_bill) nightBillCount += 1;

    const attForDate = attByDate.get(entry.date);
    if (isOvertimeOnlyDutyRecord(entry, attForDate)) {
      fridayOvertimeDutyDays += 1;
      fridayOvertimeHours += hrs;
    } else if (isGeneralDutyRecord(attForDate)) {
      generalDutyOtHours += hrs;
    }

    const resolved = resolveOvertimeEntryPurePay({
      hours: Math.min(16, hrs),
      hourlyOtRate,
      snackBill: entry.snack_bill,
      nightBill: entry.night_bill,
      storedCalculatedAmount: entry.calculated_amount,
      snackRate,
      nightRate,
    });
    otPayOnly += resolved.pureOtPay;
    otBillsPay += resolved.rowAllowances;
  }

  totalOtHours = roundCurrency(totalOtHours);
  fridayOvertimeHours = roundCurrency(fridayOvertimeHours);
  generalDutyOtHours = roundCurrency(generalDutyOtHours);
  otPayOnly = roundCurrency(otPayOnly);
  otBillsPay = roundCurrency(otBillsPay);

  // Under BD RMG norms, attendance bonus requires zero unapproved absences in the month
  const attendanceBonusEarned =
    absentDays === 0 ? sanitizeNonNegativeNumber(profile.attendance_bonus, 0) : 0;

  // Daily deduction for unapproved absence is basic_wage / 30 (per Bangladesh Labour Act wage rules)
  const safeBasicWage = sanitizeNonNegativeNumber(grade.basic_wage, 0);
  const absenceDeduction = roundCurrency((safeBasicWage / 30) * absentDays);

  // Leave reconciliation (optional, zero impact when `leaves` is empty/omitted)
  // Unpaid Leave (LWP) is deducted ONCE at basic_wage / 30 and excludes dates already marked `absent`.
  const absentDateSet = new Set(
    monthAttendance.filter((a) => a.status === 'absent').map((a) => a.date)
  );
  const { paidLeaveDays, unpaidLeaveDays } = aggregateMonthlyLeaveMetrics({
    leaves,
    userId: profileId,
    monthYear,
    absentDateSet,
  });
  const unpaidLeaveDeduction = roundCurrency((safeBasicWage / 30) * unpaidLeaveDays);
  const festivalHolidayDutyDays = countFestivalHolidayDutiesInMonth(
    monthAttendance,
    holidayEvents,
    monthYear,
    monthOvertime
  );

  // Legacy unadjusted holiday/Friday duty adds 1 day of statutory wage (Basic + DA) per duty day (on top of monthly gross)
  const holidayDutyBonus = roundCurrency(
    ((safeBasicWage + dearnessAllowance) / 30) * unadjustedHolidayDutyDays
  );

  const grossBaseSalary = calculateGrossFromGrade(grade);
  const gradeNonBasicAllowances = roundCurrency(
    sanitizeNonNegativeNumber(grade.house_rent, 0) +
      sanitizeNonNegativeNumber(grade.medical, 0) +
      sanitizeNonNegativeNumber(grade.conveyance, 0) +
      sanitizeNonNegativeNumber(grade.food, 0)
  );
  const targetBonus = sanitizeNonNegativeNumber(profile.target_bonus, 0);
  const festivalBonus = includeFestivalBonus
    ? sanitizeNonNegativeNumber(profile.festival_bonus, 0)
    : 0;

  const netSalary = roundCurrency(
    Math.max(
      0,
      grossBaseSalary +
        otPayOnly +
        otBillsPay +
        holidayDutyBonus +
        attendanceBonusEarned +
        targetBonus +
        festivalBonus -
        absenceDeduction -
        unpaidLeaveDeduction
    )
  );

  return {
    monthYear,
    basicSalary: grade.basic_wage,
    houseRent: grade.house_rent,
    medical: grade.medical,
    conveyance: grade.conveyance,
    food: grade.food,
    grossBaseSalary,
    hourlyOtRate,
    totalOtHours,
    otAmount: otPayOnly,
    snackBillCount,
    nightBillCount,
    otAllowancePay: roundCurrency(gradeNonBasicAllowances + otBillsPay),
    otBillsPay,
    gradeNonBasicAllowances,
    presentDays,
    normalPresentDays,
    generalDutyDays,
    fridayOvertimeDutyDays,
    fridayOvertimeHours,
    generalDutyOtHours,
    absentDays,
    fridayDutyDays,
    holidayDutyDays,
    unadjustedHolidayDutyDays,
    holidayDutyBonus,
    attendanceBonusEarned,
    targetBonus,
    festivalBonus,
    absenceDeduction,
    paidLeaveDays,
    unpaidLeaveDays,
    unpaidLeaveDeduction,
    festivalHolidayDutyDays,
    netSalary,
  };
}

export function calculateLifetimeOtHours(overtime: OvertimeRecord[]): number {
  const total = overtime.reduce((sum, entry) => sum + Math.max(0, Number(entry.hours) || 0), 0);
  return roundCurrency(total);
}

export interface LifetimeOtSummary {
  totalHours: number;
  hourlyOtRate: number;
  otPayOnly: number;
  snackCount: number;
  snackRate: number;
  snackPay: number;
  nightCount: number;
  nightRate: number;
  nightPay: number;
  totalCombinedPay: number;
}

export function calculateLifetimeOtSummary(params: {
  overtime: OvertimeRecord[];
  hourlyOtRate: number;
  snackRate?: number;
  nightRate?: number;
}): LifetimeOtSummary {
  const safeRate = Math.max(0, Number.isFinite(params.hourlyOtRate) ? params.hourlyOtRate : 0);
  const safeSnackRate =
    typeof params.snackRate === 'number' && Number.isFinite(params.snackRate) && params.snackRate >= 0
      ? params.snackRate
      : DEFAULT_SNACK_BILL_BDT;
  const safeNightRate =
    typeof params.nightRate === 'number' && Number.isFinite(params.nightRate) && params.nightRate >= 0
      ? params.nightRate
      : DEFAULT_NIGHT_BILL_BDT;

  let totalHours = 0;
  let otPayOnly = 0;
  let snackCount = 0;
  let nightCount = 0;

  for (const entry of params.overtime) {
    const hrs = Math.max(0, Number(entry.hours) || 0);
    totalHours += hrs;
    if (entry.snack_bill) snackCount += 1;
    if (entry.night_bill) nightCount += 1;
    otPayOnly += roundCurrency(hrs * safeRate);
  }

  totalHours = roundCurrency(totalHours);
  otPayOnly = roundCurrency(otPayOnly);
  const snackPay = roundCurrency(snackCount * safeSnackRate);
  const nightPay = roundCurrency(nightCount * safeNightRate);
  const totalCombinedPay = roundCurrency(otPayOnly + snackPay + nightPay);

  return {
    totalHours,
    hourlyOtRate: safeRate,
    otPayOnly,
    snackCount,
    snackRate: safeSnackRate,
    snackPay,
    nightCount,
    nightRate: safeNightRate,
    nightPay,
    totalCombinedPay,
  };
}

export function calculatePresentDaysForMonth(attendance: AttendanceRecord[], monthYear: string): number {
  const uniqueMonthAtt = dedupeAttendanceByDate(
    attendance.filter((a) => a.date.startsWith(monthYear))
  );
  return uniqueMonthAtt.filter(
    (a) => a.status === 'present' || a.status === 'friday_duty' || a.status === 'holiday_duty'
  ).length;
}

