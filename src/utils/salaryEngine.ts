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
  aggregateMonthlyLeaveMetrics,
  calculateGrossFromGrade,
  calculateHourlyOtRate,
  resolveAllowanceRates,
  resolveOvertimeEntryPurePay,
  roundCurrency,
  sanitizeNonNegativeNumber,
} from './calculations';
import {
  dedupeAttendanceByDate,
  isExtraWageHolidayDutyRecord,
  isGeneralDutyRecord,
  isOvertimeOnlyDutyRecord,
} from './fridayDutyEngine';
import { countFestivalHolidayDutiesInMonth } from './leaveHolidayEngine';

export interface SalaryEngineDataSources {
  profile: WorkerProfile;
  grade?: Pick<WageGrade, 'basic_wage' | 'house_rent' | 'medical' | 'conveyance' | 'food'>;
  attendance: AttendanceRecord[];
  overtime: OvertimeRecord[];
  leaves?: LeaveRequest[];
  holidayEvents?: HolidayEvent[];
  manualTargetBonus?: number;
  advanceDeduction?: number;
  otherDeduction?: number;
  includeFestivalBonus?: boolean;
}

export interface CalculatedMonthSalary {
  userId: string;
  month: number;
  year: number;
  monthYear: string;
  baseSalary: number;
  basicWage: number;
  otHours: number;
  hourlyOtRate: number;
  otAmount: number;
  snackBillCount: number;
  nightBillCount: number;
  snackAllowance: number;
  nightAllowance: number;
  allowances: number;
  unadjustedHolidayDutyDays?: number;
  holidayDutyBonus?: number;
  presentDays: number;
  generalDutyDays: number;
  fridayOvertimeDays: number;
  fridayOvertimeHours: number;
  absentDays: number;
  attendanceBonusEligible: boolean;
  attendanceBonus: number;
  targetBonus: number;
  festivalBonus: number;
  advanceDeduction: number;
  otherDeduction: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  unpaidLeaveDeduction: number;
  festivalHolidayDutyDays: number;
  deductions: number;
  grossEarnings: number;
  netPay: number;
}

/**
 * Master Financial Calculation Engine for Bangladesh RMG Pay Slips.
 * - Base Salary: profiles.base_salary (fallback to grade gross if unset)
 * - OT & Allowances: sums OT pay + snack_bill (40 Tk) + night_bill (100 Tk) without double-counting
 * - Attendance Bonus: adds profiles.attendance_bonus (default 300 Tk) iff absent_days == 0 AND present_days >= 26
 * - Net Pay: Base + Total OT + Allowances + Attendance Bonus + Target Bonus + Festival Bonus - Deductions
 */
export function calculateMonthSalary(
  userId: string,
  month: number,
  year: number,
  sources: SalaryEngineDataSources
): CalculatedMonthSalary {
  const {
    profile,
    grade,
    attendance,
    overtime,
    leaves = [],
    holidayEvents = [],
    manualTargetBonus = 0,
    advanceDeduction = 0,
    otherDeduction = 0,
    includeFestivalBonus = false,
  } = sources;

  const safeMonth = Math.max(1, Math.min(12, Math.round(month)));
  const monthYear = `${year}-${String(safeMonth).padStart(2, '0')}`;

  const baseSalary =
    typeof profile.base_salary === 'number' && profile.base_salary > 0
      ? roundCurrency(profile.base_salary)
      : grade
      ? calculateGrossFromGrade(grade)
      : 0;

  const basicWage = grade ? roundCurrency(grade.basic_wage) : roundCurrency(baseSalary * 0.54);
  const { snackRate, nightRate, dearnessAllowance } = resolveAllowanceRates(profile);
  const hourlyOtRate = calculateHourlyOtRate(
    basicWage,
    profile.custom_ot_rate,
    dearnessAllowance
  );

  const monthAttendance = dedupeAttendanceByDate(
    attendance.filter((a) => a.user_id === userId && a.date.startsWith(monthYear))
  );
  const monthOvertime = overtime.filter(
    (o) => o.user_id === userId && o.date.startsWith(monthYear)
  );

  const attByDate = new Map<string, AttendanceRecord>();
  for (const a of monthAttendance) {
    if (a.date) attByDate.set(a.date, a);
  }

  let otHours = 0;
  let otAmount = 0;
  let snackBillCount = 0;
  let nightBillCount = 0;
  let fridayOvertimeDays = 0;
  let fridayOvertimeHours = 0;

  for (const entry of monthOvertime) {
    const resolved = resolveOvertimeEntryPurePay({
      hours: entry.hours,
      hourlyOtRate,
      snackBill: entry.snack_bill,
      nightBill: entry.night_bill,
      storedCalculatedAmount: entry.calculated_amount,
      snackRate,
      nightRate,
    });
    otHours += resolved.hours;
    otAmount += resolved.pureOtPay;

    const attForDate = attByDate.get(entry.date);
    if (isOvertimeOnlyDutyRecord(entry, attForDate)) {
      fridayOvertimeDays += 1;
      fridayOvertimeHours += resolved.hours;
    }

    if (entry.snack_bill) snackBillCount += 1;
    if (entry.night_bill) nightBillCount += 1;
  }

  otHours = roundCurrency(otHours);
  fridayOvertimeHours = roundCurrency(fridayOvertimeHours);
  otAmount = roundCurrency(otAmount);

  const snackAllowance = roundCurrency(snackBillCount * snackRate);
  const nightAllowance = roundCurrency(nightBillCount * nightRate);
  const allowances = roundCurrency(snackAllowance + nightAllowance);

  const generalDutyDays = monthAttendance.filter((a) => isGeneralDutyRecord(a)).length;
  const presentDays = monthAttendance.filter(
    (a) => a.status === 'present' || a.status === 'friday_duty' || a.status === 'holiday_duty'
  ).length;
  const absentDays = monthAttendance.filter((a) => a.status === 'absent').length;

  const unadjustedHolidayDutyDays = monthAttendance.filter((a) =>
    isExtraWageHolidayDutyRecord(a)
  ).length;
  const holidayDutyBonus = roundCurrency(
    ((sanitizeNonNegativeNumber(basicWage, 0) + dearnessAllowance) / 30) *
      unadjustedHolidayDutyDays
  );

  const attendanceBonusEligible = absentDays === 0 && presentDays >= 26;
  const configuredBonus =
    typeof profile.attendance_bonus === 'number' && Number.isFinite(profile.attendance_bonus)
      ? Math.max(0, profile.attendance_bonus)
      : 300;
  const attendanceBonus = attendanceBonusEligible ? roundCurrency(configuredBonus) : 0;

  const targetBonus = roundCurrency(sanitizeNonNegativeNumber(manualTargetBonus, 0));
  const festivalBonus = includeFestivalBonus
    ? roundCurrency(sanitizeNonNegativeNumber(profile.festival_bonus, 0))
    : 0;

  const absentDateSet = new Set(
    monthAttendance.filter((a) => a.status === 'absent').map((a) => a.date)
  );
  const { paidLeaveDays, unpaidLeaveDays } = aggregateMonthlyLeaveMetrics({
    leaves,
    userId,
    monthYear,
    absentDateSet,
  });
  const unpaidLeaveDeduction = roundCurrency((basicWage / 30) * unpaidLeaveDays);
  const festivalHolidayDutyDays = countFestivalHolidayDutiesInMonth(
    monthAttendance,
    holidayEvents,
    monthYear,
    monthOvertime
  );

  const cleanAdvance = roundCurrency(sanitizeNonNegativeNumber(advanceDeduction, 0));
  const cleanOther = roundCurrency(sanitizeNonNegativeNumber(otherDeduction, 0));
  const deductions = roundCurrency(cleanAdvance + cleanOther + unpaidLeaveDeduction);

  const grossEarnings = roundCurrency(
    baseSalary +
      otAmount +
      allowances +
      holidayDutyBonus +
      attendanceBonus +
      targetBonus +
      festivalBonus
  );
  const netPay = roundCurrency(Math.max(0, grossEarnings - deductions));

  return {
    userId,
    month: safeMonth,
    year,
    monthYear,
    baseSalary,
    basicWage,
    otHours,
    hourlyOtRate,
    otAmount,
    snackBillCount,
    nightBillCount,
    snackAllowance,
    nightAllowance,
    allowances,
    unadjustedHolidayDutyDays,
    holidayDutyBonus,
    presentDays,
    generalDutyDays,
    fridayOvertimeDays,
    fridayOvertimeHours,
    absentDays,
    attendanceBonusEligible,
    attendanceBonus,
    targetBonus,
    festivalBonus,
    advanceDeduction: cleanAdvance,
    otherDeduction: cleanOther,
    paidLeaveDays,
    unpaidLeaveDays,
    unpaidLeaveDeduction,
    festivalHolidayDutyDays,
    deductions,
    grossEarnings,
    netPay,
  };
}

export interface PaySlipMonthSummary {
  monthYear: string;
  monthNumber: number;
  yearNumber: number;
  isCurrent: boolean;
  isPast: boolean;
  isFuture: boolean;
  hasLogs: boolean;
  hasData: boolean;
  isLocked: boolean;
  savedSlip?: PaySlip;
  estimatedNet: number | null;
  otHours: number;
}

export function buildPaySlipMonthSummaries(params: {
  userId: string;
  selectedYear: number;
  currentMonthYear: string;
  profile: WorkerProfile;
  grade?: Pick<WageGrade, 'basic_wage' | 'house_rent' | 'medical' | 'conveyance' | 'food'>;
  attendance: AttendanceRecord[];
  overtime: OvertimeRecord[];
  leaves?: LeaveRequest[];
  holidayEvents?: HolidayEvent[];
  paySlips: PaySlip[];
}): PaySlipMonthSummary[] {
  const {
    userId,
    selectedYear,
    currentMonthYear,
    profile,
    grade,
    attendance,
    overtime,
    leaves = [],
    holidayEvents = [],
    paySlips,
  } = params;

  const [currentYearNum, currentMonthNum] = currentMonthYear.split('-').map(Number);

  const slipByMonth = new Map<string, PaySlip>();
  for (const slip of paySlips) {
    if (!slip.user_id || slip.user_id === userId) {
      slipByMonth.set(slip.month_year, slip);
    }
  }

  const months: PaySlipMonthSummary[] = [];

  for (let m = 12; m >= 1; m--) {
    const monthYear = `${selectedYear}-${String(m).padStart(2, '0')}`;
    const isCurrent = monthYear === currentMonthYear;
    const isPast =
      selectedYear < currentYearNum || (selectedYear === currentYearNum && m < currentMonthNum);
    const isFuture =
      selectedYear > currentYearNum || (selectedYear === currentYearNum && m > currentMonthNum);

    const savedSlip = slipByMonth.get(monthYear);
    const hasLogs =
      attendance.some(
        (a) => (!a.user_id || a.user_id === userId) && a.date.startsWith(monthYear)
      ) ||
      overtime.some(
        (o) => (!o.user_id || o.user_id === userId) && o.date.startsWith(monthYear)
      );
    const hasData = Boolean(savedSlip) || hasLogs;
    const isLocked = Boolean(savedSlip && savedSlip.locked !== false);

    if (!hasData) {
      months.push({
        monthYear,
        monthNumber: m,
        yearNumber: selectedYear,
        isCurrent,
        isPast,
        isFuture,
        hasLogs: false,
        hasData: false,
        isLocked: false,
        savedSlip: undefined,
        estimatedNet: null,
        otHours: 0,
      });
      continue;
    }

    const liveCalc = calculateMonthSalary(userId, m, selectedYear, {
      profile,
      grade,
      attendance,
      overtime,
      leaves,
      holidayEvents,
      manualTargetBonus: profile.target_bonus ?? 0,
    });

    months.push({
      monthYear,
      monthNumber: m,
      yearNumber: selectedYear,
      isCurrent,
      isPast,
      isFuture,
      hasLogs,
      hasData: true,
      isLocked,
      savedSlip,
      estimatedNet: savedSlip ? savedSlip.net_salary : liveCalc.netPay,
      otHours: savedSlip ? (savedSlip.ot_hours ?? liveCalc.otHours) : liveCalc.otHours,
    });
  }

  return months;
}
