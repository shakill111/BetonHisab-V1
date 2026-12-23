import type {
  AttendanceRecord,
  HolidayEvent,
  LeaveRequest,
  OvertimeRecord,
  WageGrade,
  WorkerProfile,
} from '../types/rmg';
import {
  belongsToOwner,
  dedupeAttendanceByDate,
  dedupeOvertimeRecords,
  isExtraWageHolidayDutyRecord,
  isGeneralDutyRecord,
  isOvertimeOnlyDutyRecord,
} from './fridayDutyEngine';

export { belongsToOwner };
import {
  ACTIVE_LEAVE_STATUSES,
  addLeaveDayOccupancy,
  countFestivalHolidayDutiesInMonth,
  createLeaveDayOccupancyMap,
  expandLeaveDates,
  getLeaveDayOccupancyWeight,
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

function parseNullableNonNegativeNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return value;
  }
  return null;
}

/**
 * Normalizes overtime metadata fields hydrated from Supabase/PostgREST
 * (handling Postgres numeric strings, nulls, NaN, and negative values safely).
 */
export function normalizeOvertimeRecord(record: OvertimeRecord): OvertimeRecord {
  const parseNumericField = (raw: unknown): number | null => {
    if (raw === null || raw === undefined || raw === '') return null;
    const parsed = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
    return Number.isFinite(parsed) && parsed >= 0 ? roundCurrency(parsed) : null;
  };
  const includesRaw = record.calculated_amount_includes_allowances;
  return {
    ...record,
    hourly_ot_rate: parseNumericField(record.hourly_ot_rate),
    allowance_pay: parseNumericField(record.allowance_pay),
    calculated_amount_includes_allowances: typeof includesRaw === 'boolean' ? includesRaw : null,
  };
}

/**
 * Splits a resolved allowance total into deterministic non-negative snack and night
 * components that always sum strictly to `totalAllowance`.
 */
function splitAllowanceBreakdown(params: {
  totalAllowance: number;
  snackBill: boolean;
  nightBill: boolean;
  derivedSnack: number;
  derivedNight: number;
}): { snackAllowance: number; nightAllowance: number } {
  const total = roundCurrency(Math.max(0, params.totalAllowance));
  const derivedTotal = roundCurrency(params.derivedSnack + params.derivedNight);
  if (total === derivedTotal) {
    return {
      snackAllowance: roundCurrency(params.derivedSnack),
      nightAllowance: roundCurrency(params.derivedNight),
    };
  }
  if (params.snackBill && !params.nightBill) {
    return { snackAllowance: total, nightAllowance: 0 };
  }
  if (!params.snackBill && params.nightBill) {
    return { snackAllowance: 0, nightAllowance: total };
  }
  if (derivedTotal > 0) {
    const snackAllowance = roundCurrency(total * (params.derivedSnack / derivedTotal));
    return {
      snackAllowance,
      nightAllowance: roundCurrency(Math.max(0, total - snackAllowance)),
    };
  }
  // Inconsistent snapshot: allowance_pay > 0 with neither flag set
  return { snackAllowance: total, nightAllowance: 0 };
}

/**
 * Canonical OT reconciliation shared by payroll, salary, yearly report, history,
 * and final settlement engines.
 *
 * Deterministic metadata precedence (P4-13):
 * 1. If `safeHours <= 0`, `pureOtPay` is ALWAYS `0` (daily cap is never bypassed).
 * 2. When `calculatedAmountIncludesAllowances === true` (explicit combined format):
 *    - Embedded allowance = valid non-negative `snapshotAllowancePay` (else `derivedAllowances`).
 *    - `historicalPureOt = max(0, storedAmount - embeddedAllowance)` when `storedAmount > 0`.
 *    - `rowAllowances = embeddedAllowance`.
 * 3. When `calculatedAmountIncludesAllowances === false` (explicit pure-OT-only format):
 *    - Nothing is subtracted from `storedAmount` (even if `snapshotAllowancePay` is nonzero).
 *    - `historicalPureOt = storedAmount` when `storedAmount > 0`.
 *    - `rowAllowances = derivedAllowances` (applicable allowances added once).
 * 4. When `calculatedAmountIncludesAllowances` is `null`/`undefined` (legacy unlabeled rows):
 *    - Treated deterministically as the canonical combined production contract.
 *    - NEVER infers pure-OT-only merely because `storedAmount` matches the current hourly rate.
 * 5. When `storedAmount <= 0` (missing, null, NaN, negative, or zero):
 *    - Falls back to `safeHours * (validSnapshotHourlyOtRate ?? currentHourlyOtRate)`.
 * 6. When `safeHours < safeRecordedHours`:
 *    - Prorates `historicalPureOt * (safeHours / safeRecordedHours)`.
 */
export function resolveOvertimeEntryPurePay(params: {
  hours: number;
  recordedHours?: number;
  hourlyOtRate: number;
  snackBill?: boolean;
  nightBill?: boolean;
  storedCalculatedAmount?: number | null;
  snapshotHourlyOtRate?: number | null;
  snapshotAllowancePay?: number | null;
  calculatedAmountIncludesAllowances?: boolean | null;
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
  const safeRecordedHours =
    params.recordedHours !== undefined
      ? sanitizeNonNegativeNumber(params.recordedHours, safeHours)
      : safeHours;
  const safeRate = sanitizeNonNegativeNumber(params.hourlyOtRate, 0);
  const safeSnackRate = sanitizeNonNegativeNumber(params.snackRate, DEFAULT_SNACK_BILL_BDT);
  const safeNightRate = sanitizeNonNegativeNumber(params.nightRate, DEFAULT_NIGHT_BILL_BDT);

  const hasSnackBill = Boolean(params.snackBill);
  const hasNightBill = Boolean(params.nightBill);
  const derivedSnack = hasSnackBill ? safeSnackRate : 0;
  const derivedNight = hasNightBill ? safeNightRate : 0;
  const derivedAllowances = roundCurrency(derivedSnack + derivedNight);

  const validSnapshotRate = parseNullableNonNegativeNumber(params.snapshotHourlyOtRate);
  const validSnapshotAllowance = parseNullableNonNegativeNumber(params.snapshotAllowancePay);
  const isExplicitPureOtOnly = params.calculatedAmountIncludesAllowances === false;

  const rowAllowances = isExplicitPureOtOnly
    ? derivedAllowances
    : validSnapshotAllowance !== null
      ? roundCurrency(validSnapshotAllowance)
      : derivedAllowances;
  const { snackAllowance, nightAllowance } = splitAllowanceBreakdown({
    totalAllowance: rowAllowances,
    snackBill: hasSnackBill,
    nightBill: hasNightBill,
    derivedSnack,
    derivedNight,
  });

  const expectedPureOt = roundCurrency(safeHours * safeRate);
  const storedAmount = sanitizeNonNegativeNumber(params.storedCalculatedAmount, 0);

  let pureOtPay = roundCurrency(safeHours * (validSnapshotRate ?? safeRate));
  if (safeHours <= 0) {
    pureOtPay = 0;
  } else if (storedAmount > 0) {
    const historicalPureOt = isExplicitPureOtOnly
      ? roundCurrency(storedAmount)
      : Math.max(0, roundCurrency(storedAmount - rowAllowances));

    if (safeHours < safeRecordedHours) {
      pureOtPay =
        safeRecordedHours > 0
          ? roundCurrency(historicalPureOt * (safeHours / safeRecordedHours))
          : 0;
    } else {
      pureOtPay = historicalPureOt;
    }
  }

  return {
    hours: safeHours,
    expectedPureOt,
    pureOtPay,
    snackAllowance,
    nightAllowance,
    rowAllowances,
    combinedPay: roundCurrency(pureOtPay + rowAllowances),
  };
}

/**
 * Canonical monthly leave metric aggregation shared by calculations.ts and salaryEngine.ts.
 * Enforces strict user_id isolation when provided, active leave statuses, half-day weighting,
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
  const paidOccByDate = createLeaveDayOccupancyMap();
  const unpaidOccByDate = createLeaveDayOccupancyMap();

  for (const lv of leaves) {
    if (!belongsToOwner(lv.user_id, userId)) continue;
    if (!ACTIVE_LEAVE_STATUSES.has(lv.status)) continue;
    const dates = expandLeaveDates(lv);
    const isSingleDay = dates.length === 1;
    for (const d of dates) {
      if (!d.startsWith(monthYear)) continue;
      if (lv.leave_type === 'unpaid') {
        if (!absentDateSet.has(d)) {
          addLeaveDayOccupancy(unpaidOccByDate, d, lv.day_portion, isSingleDay);
        }
      } else {
        addLeaveDayOccupancy(paidOccByDate, d, lv.day_portion, isSingleDay);
      }
    }
  }

  let paidLeaveDays = 0;
  for (const occ of paidOccByDate.values()) {
    paidLeaveDays += getLeaveDayOccupancyWeight(occ);
  }

  // Never double-count paid + unpaid weight above 1.0 on the same calendar date
  let unpaidLeaveDays = 0;
  for (const [d, unpaidOcc] of unpaidOccByDate.entries()) {
    const paidW = getLeaveDayOccupancyWeight(paidOccByDate.get(d));
    const unpaidW = getLeaveDayOccupancyWeight(unpaidOcc);
    const allowedUnpaid = Math.max(0, roundCurrency(1 - paidW));
    unpaidLeaveDays += Math.min(unpaidW, allowedUnpaid);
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
  monthYear?: string,
  ownerUserId?: string | null
): number {
  const uniqueAtt = dedupeAttendanceByDate(attendance, {
    ownerUserId: ownerUserId || undefined,
  });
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

export type SalaryBaseMode = 'grade_gross' | 'profile_then_grade';
export type AttendanceBonusMode = 'zero_absence_only' | 'zero_absence_and_min_present';

export const DEFAULT_DAILY_WAGE_DIVISOR = 30;
/**
 * Application/payability guardrail matching the database CHECK (hours >= 0 and hours <= 16) constraint.
 * NOTE: This is NOT a Bangladesh Labour Act statutory limit — BLA Sec. 100/102/108 specify 8h normal
 * (max 10h inclusive of OT) daily and 48h normal (max 60h) weekly limits.
 */
export const DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS = 16;
export const DEFAULT_ATTENDANCE_BONUS_MIN_PRESENT_DAYS = 26;
export const DEFAULT_ATTENDANCE_BONUS_FALLBACK_BDT = 0;

/**
 * Explicit named presets documenting the ONLY intentional context differences between
 * the live month-to-date Dashboard/History estimate and the finalized Monthly PaySlip view.
 * Shared invariants across BOTH presets:
 * - dailyWageDivisor: 30
 * - maxPayableDailyOtHours: 16 (recordedOtHours stays uncapped)
 * - attendanceBonusFallback: 0 (no unexplained hardcoded bonus if unset on profile)
 * - attendanceBonusMinPresentDays: 26
 */
export const MONTHLY_PAYROLL_MODES = {
  /** Dashboard / History live month-to-date projection: reflects immediate absence deduction and projected bonus while 0 absences. */
  live_dashboard_estimate: {
    salaryBaseMode: 'grade_gross' as SalaryBaseMode,
    attendanceBonusMode: 'zero_absence_only' as AttendanceBonusMode,
    attendanceBonusMinPresentDays: DEFAULT_ATTENDANCE_BONUS_MIN_PRESENT_DAYS,
    attendanceBonusFallback: DEFAULT_ATTENDANCE_BONUS_FALLBACK_BDT,
    deductAbsence: true,
    dailyWageDivisor: DEFAULT_DAILY_WAGE_DIVISOR,
    maxPayableDailyOtHours: DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS,
  },
  /** Monthly PaySlip / Yearly Report settlement view: honors profile.base_salary (fallback grade gross), requires 26 present days + 0 absences for bonus, manual target bonus input. */
  monthly_payslip_settlement: {
    salaryBaseMode: 'profile_then_grade' as SalaryBaseMode,
    attendanceBonusMode: 'zero_absence_and_min_present' as AttendanceBonusMode,
    attendanceBonusMinPresentDays: DEFAULT_ATTENDANCE_BONUS_MIN_PRESENT_DAYS,
    attendanceBonusFallback: DEFAULT_ATTENDANCE_BONUS_FALLBACK_BDT,
    deductAbsence: false,
    dailyWageDivisor: DEFAULT_DAILY_WAGE_DIVISOR,
    maxPayableDailyOtHours: DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS,
  },
} as const;

export interface MonthlyPayrollCoreParams {
  monthYear: string;
  userId?: string | null;
  profile: WorkerProfile;
  grade?: Pick<WageGrade, 'basic_wage' | 'house_rent' | 'medical' | 'conveyance' | 'food'>;
  attendance: AttendanceRecord[];
  overtime: OvertimeRecord[];
  leaves?: LeaveRequest[];
  holidayEvents?: HolidayEvent[];
  weeklyOffDay?: number;
  salaryBaseMode: SalaryBaseMode;
  attendanceBonusMode: AttendanceBonusMode;
  attendanceBonusMinPresentDays?: number;
  attendanceBonusFallback?: number;
  deductAbsence: boolean;
  dailyWageDivisor?: number;
  maxPayableDailyOtHours?: number | null;
  manualTargetBonus?: number;
  advanceDeduction?: number;
  otherDeduction?: number;
  includeFestivalBonus?: boolean;
}

export interface MonthlyPayrollCoreResult {
  monthYear: string;
  basicSalary: number;
  houseRent: number;
  medical: number;
  conveyance: number;
  food: number;
  grossBaseSalary: number;
  gradeNonBasicAllowances: number;
  hourlyOtRate: number;
  recordedOtHours: number;
  payableOtHours: number;
  totalOtHours: number;
  otPayOnly: number;
  snackBillCount: number;
  nightBillCount: number;
  snackAllowance: number;
  nightAllowance: number;
  otBillsPay: number;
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
  attendanceBonusEligible: boolean;
  attendanceBonusEarned: number;
  targetBonus: number;
  festivalBonus: number;
  absenceDeduction: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  unpaidLeaveDeduction: number;
  festivalHolidayDutyDays: number;
  /** Separate BLA Sec. 118(3) statutory breakdown (1 substitute holiday + 2 days compensatory wages per duty day; NOT double-counted into netPay). */
  festivalHolidaySubstituteHolidaysEarned: number;
  festivalHolidayCompensatoryWageDays: number;
  festivalHolidayCompensatoryWageEstimate: number;
  advanceDeduction: number;
  otherDeduction: number;
  totalDeductions: number;
  grossEarnings: number;
  netPay: number;
}

/**
 * Single authoritative monthly payroll core shared by both `calculateMonthlyPayroll`
 * (dashboard / quick payroll) and `calculateMonthSalary` (payslip engine).
 * All intentional differences are explicit typed inputs rather than hidden diverging formulas.
 */
export function computeMonthlyPayrollCore(
  params: MonthlyPayrollCoreParams
): MonthlyPayrollCoreResult {
  const {
    monthYear,
    userId,
    profile,
    grade,
    attendance,
    overtime,
    leaves = [],
    holidayEvents = [],
    salaryBaseMode,
    attendanceBonusMode,
    attendanceBonusMinPresentDays = 26,
    attendanceBonusFallback = 0,
    deductAbsence,
    dailyWageDivisor = 30,
    maxPayableDailyOtHours = 16,
    manualTargetBonus,
    advanceDeduction = 0,
    otherDeduction = 0,
    includeFestivalBonus = false,
  } = params;

  const ownerUserId = userId ?? profile.id ?? undefined;
  const safeDivisor =
    typeof dailyWageDivisor === 'number' && Number.isFinite(dailyWageDivisor) && dailyWageDivisor > 0
      ? dailyWageDivisor
      : 30;

  const rawMonthAttendance = attendance.filter(
    (a) => belongsToOwner(a.user_id, ownerUserId) && a.date.startsWith(monthYear)
  );
  const monthAttendance = dedupeAttendanceByDate(rawMonthAttendance, { ownerUserId });

  const rawMonthOvertime = overtime.filter(
    (o) => belongsToOwner(o.user_id, ownerUserId) && o.date.startsWith(monthYear)
  );
  const monthOvertime = dedupeOvertimeRecords(rawMonthOvertime, { ownerUserId });

  const attByDate = new Map<string, AttendanceRecord>();
  for (const row of monthAttendance) {
    if (row.date) attByDate.set(row.date, row);
  }

  const generalDutyDays = monthAttendance.filter((a) => isGeneralDutyRecord(a)).length;
  const normalPresentDays = monthAttendance.filter(
    (a) => a.status === 'present' && !isGeneralDutyRecord(a)
  ).length;
  const presentDays = monthAttendance.filter(
    (a) => a.status === 'present' || a.status === 'friday_duty' || a.status === 'holiday_duty'
  ).length;
  const absentDays = monthAttendance.filter((a) => a.status === 'absent').length;
  const fridayDutyDays = monthAttendance.filter(
    (a) => a.status === 'friday_duty' && !isGeneralDutyRecord(a)
  ).length;
  const holidayDutyDays = monthAttendance.filter((a) => a.status === 'holiday_duty').length;
  const unadjustedHolidayDutyDays = monthAttendance.filter((a) =>
    isExtraWageHolidayDutyRecord(a)
  ).length;

  const gradeGross = grade ? calculateGrossFromGrade(grade) : 0;
  const grossBaseSalary =
    salaryBaseMode === 'profile_then_grade'
      ? typeof profile.base_salary === 'number' && profile.base_salary > 0
        ? roundCurrency(profile.base_salary)
        : gradeGross
      : gradeGross;

  const houseRent = grade ? sanitizeNonNegativeNumber(grade.house_rent, 0) : 0;
  const medical = grade ? sanitizeNonNegativeNumber(grade.medical, 0) : 0;
  const conveyance = grade ? sanitizeNonNegativeNumber(grade.conveyance, 0) : 0;
  const food = grade ? sanitizeNonNegativeNumber(grade.food, 0) : 0;
  const gradeNonBasicAllowances = roundCurrency(houseRent + medical + conveyance + food);
  const safeBasicWage = grade
    ? roundCurrency(sanitizeNonNegativeNumber(grade.basic_wage, 0))
    : roundCurrency(grossBaseSalary * 0.54);

  const { snackRate, nightRate, dearnessAllowance } = resolveAllowanceRates(profile);
  const hourlyOtRate = calculateHourlyOtRate(
    safeBasicWage,
    profile.custom_ot_rate,
    dearnessAllowance
  );

  let recordedOtHours = 0;
  let payableOtHours = 0;
  let otPayOnly = 0;
  let snackBillCount = 0;
  let nightBillCount = 0;
  let snackAllowance = 0;
  let nightAllowance = 0;
  let otBillsPay = 0;
  let fridayOvertimeDutyDays = 0;
  let fridayOvertimeHours = 0;
  let generalDutyOtHours = 0;

  const usedPayableHoursByDate = new Map<string, number>();

  for (const entry of monthOvertime) {
    const attForDate = attByDate.get(entry.date);
    // Consistent with calculateDailyEarningBreakdown & atomic DB RPCs: absent days never pay OT or allowances.
    if (attForDate?.status === 'absent') {
      continue;
    }

    const rawHours = sanitizeNonNegativeNumber(entry.hours, 0);
    let cappedHours = rawHours;
    if (typeof maxPayableDailyOtHours === 'number' && Number.isFinite(maxPayableDailyOtHours)) {
      const dailyLimit = Math.max(0, maxPayableDailyOtHours);
      const alreadyUsed = usedPayableHoursByDate.get(entry.date) ?? 0;
      const remaining = Math.max(0, dailyLimit - alreadyUsed);
      cappedHours = Math.min(remaining, rawHours);
      usedPayableHoursByDate.set(entry.date, alreadyUsed + cappedHours);
    }

    recordedOtHours += rawHours;
    payableOtHours += cappedHours;

    if (entry.snack_bill) snackBillCount += 1;
    if (entry.night_bill) nightBillCount += 1;

    if (isOvertimeOnlyDutyRecord(entry, attForDate)) {
      fridayOvertimeDutyDays += 1;
      fridayOvertimeHours += rawHours;
    } else if (isGeneralDutyRecord(attForDate)) {
      generalDutyOtHours += rawHours;
    }

    const resolved = resolveOvertimeEntryPurePay({
      hours: cappedHours,
      recordedHours: rawHours,
      hourlyOtRate,
      snackBill: entry.snack_bill,
      nightBill: entry.night_bill,
      storedCalculatedAmount: entry.calculated_amount,
      snapshotHourlyOtRate: entry.hourly_ot_rate,
      snapshotAllowancePay: entry.allowance_pay,
      calculatedAmountIncludesAllowances: entry.calculated_amount_includes_allowances,
      snackRate,
      nightRate,
    });
    otPayOnly += resolved.pureOtPay;
    snackAllowance += resolved.snackAllowance;
    nightAllowance += resolved.nightAllowance;
    otBillsPay += resolved.rowAllowances;
  }

  recordedOtHours = roundCurrency(recordedOtHours);
  payableOtHours = roundCurrency(payableOtHours);
  fridayOvertimeHours = roundCurrency(fridayOvertimeHours);
  generalDutyOtHours = roundCurrency(generalDutyOtHours);
  otPayOnly = roundCurrency(otPayOnly);

  snackAllowance = roundCurrency(snackAllowance);
  nightAllowance = roundCurrency(nightAllowance);
  otBillsPay = roundCurrency(otBillsPay);

  const attendanceBonusEligible =
    attendanceBonusMode === 'zero_absence_and_min_present'
      ? absentDays === 0 && presentDays >= attendanceBonusMinPresentDays
      : absentDays === 0;
  const configuredBonus =
    typeof profile.attendance_bonus === 'number' && Number.isFinite(profile.attendance_bonus)
      ? Math.max(0, profile.attendance_bonus)
      : attendanceBonusFallback;
  const attendanceBonusEarned = attendanceBonusEligible ? roundCurrency(configuredBonus) : 0;

  const absenceDeduction = deductAbsence
    ? roundCurrency((safeBasicWage / safeDivisor) * absentDays)
    : 0;

  const absentDateSet = new Set(
    monthAttendance.filter((a) => a.status === 'absent').map((a) => a.date)
  );
  const { paidLeaveDays, unpaidLeaveDays } = aggregateMonthlyLeaveMetrics({
    leaves,
    userId: ownerUserId,
    monthYear,
    absentDateSet,
  });
  const unpaidLeaveDeduction = roundCurrency((safeBasicWage / safeDivisor) * unpaidLeaveDays);
  const festivalHolidayDutyDays = countFestivalHolidayDutiesInMonth(
    monthAttendance,
    holidayEvents,
    monthYear,
    monthOvertime,
    ownerUserId
  );
  // BLA Sec. 118(3) statutory breakdown kept separately so legacy holidayDutyBonus is never double-counted.
  const festivalHolidaySubstituteHolidaysEarned = festivalHolidayDutyDays;
  const festivalHolidayCompensatoryWageDays = festivalHolidayDutyDays * 2;
  const festivalHolidayCompensatoryWageEstimate = roundCurrency(
    ((safeBasicWage + dearnessAllowance) / safeDivisor) * festivalHolidayCompensatoryWageDays
  );

  // Legacy unadjusted holiday/Friday duty adds 1 day of statutory wage (Basic + DA) per duty day
  const holidayDutyBonus = roundCurrency(
    ((safeBasicWage + dearnessAllowance) / safeDivisor) * unadjustedHolidayDutyDays
  );

  const targetBonus = roundCurrency(
    sanitizeNonNegativeNumber(
      manualTargetBonus !== undefined ? manualTargetBonus : profile.target_bonus,
      0
    )
  );
  const festivalBonus = includeFestivalBonus
    ? roundCurrency(sanitizeNonNegativeNumber(profile.festival_bonus, 0))
    : 0;

  const cleanAdvance = roundCurrency(sanitizeNonNegativeNumber(advanceDeduction, 0));
  const cleanOther = roundCurrency(sanitizeNonNegativeNumber(otherDeduction, 0));
  const totalDeductions = roundCurrency(
    absenceDeduction + unpaidLeaveDeduction + cleanAdvance + cleanOther
  );

  const grossEarnings = roundCurrency(
    grossBaseSalary +
      otPayOnly +
      otBillsPay +
      holidayDutyBonus +
      attendanceBonusEarned +
      targetBonus +
      festivalBonus
  );
  const netPay = roundCurrency(Math.max(0, grossEarnings - totalDeductions));

  return {
    monthYear,
    basicSalary: safeBasicWage,
    houseRent,
    medical,
    conveyance,
    food,
    grossBaseSalary,
    gradeNonBasicAllowances,
    hourlyOtRate,
    recordedOtHours,
    payableOtHours,
    totalOtHours: recordedOtHours,
    otPayOnly,
    snackBillCount,
    nightBillCount,
    snackAllowance,
    nightAllowance,
    otBillsPay,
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
    attendanceBonusEligible,
    attendanceBonusEarned,
    targetBonus,
    festivalBonus,
    absenceDeduction,
    paidLeaveDays,
    unpaidLeaveDays,
    unpaidLeaveDeduction,
    festivalHolidayDutyDays,
    festivalHolidaySubstituteHolidaysEarned,
    festivalHolidayCompensatoryWageDays,
    festivalHolidayCompensatoryWageEstimate,
    advanceDeduction: cleanAdvance,
    otherDeduction: cleanOther,
    totalDeductions,
    grossEarnings,
    netPay,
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
  recordedOtHours?: number;
  payableOtHours?: number;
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
  festivalHolidaySubstituteHolidaysEarned?: number;
  festivalHolidayCompensatoryWageDays?: number;
  festivalHolidayCompensatoryWageEstimate?: number;
  netSalary: number;
}

export function calculateMonthlyPayroll(params: {
  monthYear: string;
  userId?: string;
  profile: WorkerProfile;
  grade: WageGrade;
  attendance: AttendanceRecord[];
  overtime: OvertimeRecord[];
  includeFestivalBonus?: boolean;
  leaves?: LeaveRequest[];
  holidayEvents?: HolidayEvent[];
  weeklyOffDay?: number;
  salaryBaseMode?: SalaryBaseMode;
  attendanceBonusMode?: AttendanceBonusMode;
  attendanceBonusMinPresentDays?: number;
  deductAbsence?: boolean;
  dailyWageDivisor?: number;
  maxPayableDailyOtHours?: number | null;
}): MonthlyPayrollSummary {
  const preset = MONTHLY_PAYROLL_MODES.live_dashboard_estimate;
  const core = computeMonthlyPayrollCore({
    monthYear: params.monthYear,
    userId: params.userId ?? params.profile.id,
    profile: params.profile,
    grade: params.grade,
    attendance: params.attendance,
    overtime: params.overtime,
    leaves: params.leaves,
    holidayEvents: params.holidayEvents,
    weeklyOffDay: params.weeklyOffDay,
    salaryBaseMode: params.salaryBaseMode ?? preset.salaryBaseMode,
    attendanceBonusMode: params.attendanceBonusMode ?? preset.attendanceBonusMode,
    attendanceBonusMinPresentDays:
      params.attendanceBonusMinPresentDays ?? preset.attendanceBonusMinPresentDays,
    attendanceBonusFallback: preset.attendanceBonusFallback,
    deductAbsence: params.deductAbsence ?? preset.deductAbsence,
    dailyWageDivisor: params.dailyWageDivisor ?? preset.dailyWageDivisor,
    maxPayableDailyOtHours:
      params.maxPayableDailyOtHours === undefined
        ? preset.maxPayableDailyOtHours
        : params.maxPayableDailyOtHours,
    includeFestivalBonus: params.includeFestivalBonus ?? false,
  });

  // Preserve historical dashboard display count (normalPresentDays + generalDutyDays)
  const normalPlusGeneralPresent = core.normalPresentDays + core.generalDutyDays;

  return {
    monthYear: core.monthYear,
    basicSalary: core.basicSalary,
    houseRent: core.houseRent,
    medical: core.medical,
    conveyance: core.conveyance,
    food: core.food,
    grossBaseSalary: core.grossBaseSalary,
    hourlyOtRate: core.hourlyOtRate,
    totalOtHours: core.recordedOtHours,
    recordedOtHours: core.recordedOtHours,
    payableOtHours: core.payableOtHours,
    otAmount: core.otPayOnly,
    snackBillCount: core.snackBillCount,
    nightBillCount: core.nightBillCount,
    otAllowancePay: roundCurrency(core.gradeNonBasicAllowances + core.otBillsPay),
    otBillsPay: core.otBillsPay,
    gradeNonBasicAllowances: core.gradeNonBasicAllowances,
    presentDays: normalPlusGeneralPresent,
    normalPresentDays: core.normalPresentDays,
    generalDutyDays: core.generalDutyDays,
    fridayOvertimeDutyDays: core.fridayOvertimeDutyDays,
    fridayOvertimeHours: core.fridayOvertimeHours,
    generalDutyOtHours: core.generalDutyOtHours,
    absentDays: core.absentDays,
    fridayDutyDays: core.fridayDutyDays,
    holidayDutyDays: core.holidayDutyDays,
    unadjustedHolidayDutyDays: core.unadjustedHolidayDutyDays,
    holidayDutyBonus: core.holidayDutyBonus,
    attendanceBonusEarned: core.attendanceBonusEarned,
    targetBonus: core.targetBonus,
    festivalBonus: core.festivalBonus,
    absenceDeduction: core.absenceDeduction,
    paidLeaveDays: core.paidLeaveDays,
    unpaidLeaveDays: core.unpaidLeaveDays,
    unpaidLeaveDeduction: core.unpaidLeaveDeduction,
    festivalHolidayDutyDays: core.festivalHolidayDutyDays,
    festivalHolidaySubstituteHolidaysEarned: core.festivalHolidaySubstituteHolidaysEarned,
    festivalHolidayCompensatoryWageDays: core.festivalHolidayCompensatoryWageDays,
    festivalHolidayCompensatoryWageEstimate: core.festivalHolidayCompensatoryWageEstimate,
    netSalary: core.netPay,
  };
}

export function calculateLifetimeOtHours(
  overtime: OvertimeRecord[],
  ownerUserId?: string | null
): number {
  const deduped = dedupeOvertimeRecords(overtime, { ownerUserId });
  const total = deduped.reduce((sum, entry) => sum + Math.max(0, Number(entry.hours) || 0), 0);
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
  ownerUserId?: string | null;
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

  const dedupedOt = dedupeOvertimeRecords(params.overtime, { ownerUserId: params.ownerUserId });

  let totalHours = 0;
  let otPayOnly = 0;
  let snackCount = 0;
  let nightCount = 0;

  for (const entry of dedupedOt) {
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

export function calculatePresentDaysForMonth(
  attendance: AttendanceRecord[],
  monthYear: string,
  ownerUserId?: string | null
): number {
  const uniqueMonthAtt = dedupeAttendanceByDate(
    attendance.filter((a) => a.date.startsWith(monthYear)),
    { ownerUserId: ownerUserId || undefined }
  );
  return uniqueMonthAtt.filter(
    (a) => a.status === 'present' || a.status === 'friday_duty' || a.status === 'holiday_duty'
  ).length;
}

