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
  MONTHLY_PAYROLL_MODES,
  belongsToOwner,
  computeMonthlyPayrollCore,
  type AttendanceBonusMode,
  type SalaryBaseMode,
} from './calculations';

export interface SalaryEngineDataSources {
  profile: WorkerProfile;
  grade?: Pick<WageGrade, 'basic_wage' | 'house_rent' | 'medical' | 'conveyance' | 'food'>;
  attendance: AttendanceRecord[];
  overtime: OvertimeRecord[];
  leaves?: LeaveRequest[];
  holidayEvents?: HolidayEvent[];
  weeklyOffDay?: number;
  manualTargetBonus?: number;
  advanceDeduction?: number;
  otherDeduction?: number;
  includeFestivalBonus?: boolean;
  salaryBaseMode?: SalaryBaseMode;
  attendanceBonusMode?: AttendanceBonusMode;
  attendanceBonusMinPresentDays?: number;
  deductAbsence?: boolean;
  dailyWageDivisor?: number;
  maxPayableDailyOtHours?: number | null;
}

export interface CalculatedMonthSalary {
  userId: string;
  month: number;
  year: number;
  monthYear: string;
  baseSalary: number;
  basicWage: number;
  otHours: number;
  recordedOtHours?: number;
  payableOtHours?: number;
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
  festivalHolidaySubstituteHolidaysEarned?: number;
  festivalHolidayCompensatoryWageDays?: number;
  festivalHolidayCompensatoryWageEstimate?: number;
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

  const preset = MONTHLY_PAYROLL_MODES.monthly_payslip_settlement;
  const core = computeMonthlyPayrollCore({
    monthYear,
    userId,
    profile,
    grade,
    attendance,
    overtime,
    leaves,
    holidayEvents,
    weeklyOffDay: sources.weeklyOffDay,
    salaryBaseMode: sources.salaryBaseMode ?? preset.salaryBaseMode,
    attendanceBonusMode: sources.attendanceBonusMode ?? preset.attendanceBonusMode,
    attendanceBonusMinPresentDays:
      sources.attendanceBonusMinPresentDays ?? preset.attendanceBonusMinPresentDays,
    attendanceBonusFallback: preset.attendanceBonusFallback,
    deductAbsence: sources.deductAbsence ?? preset.deductAbsence,
    dailyWageDivisor: sources.dailyWageDivisor ?? preset.dailyWageDivisor,
    maxPayableDailyOtHours:
      sources.maxPayableDailyOtHours === undefined
        ? preset.maxPayableDailyOtHours
        : sources.maxPayableDailyOtHours,
    manualTargetBonus,
    advanceDeduction,
    otherDeduction,
    includeFestivalBonus,
  });

  return {
    userId,
    month: safeMonth,
    year,
    monthYear: core.monthYear,
    baseSalary: core.grossBaseSalary,
    basicWage: core.basicSalary,
    otHours: core.recordedOtHours,
    recordedOtHours: core.recordedOtHours,
    payableOtHours: core.payableOtHours,
    hourlyOtRate: core.hourlyOtRate,
    otAmount: core.otPayOnly,
    snackBillCount: core.snackBillCount,
    nightBillCount: core.nightBillCount,
    snackAllowance: core.snackAllowance,
    nightAllowance: core.nightAllowance,
    allowances: core.otBillsPay,
    unadjustedHolidayDutyDays: core.unadjustedHolidayDutyDays,
    holidayDutyBonus: core.holidayDutyBonus,
    presentDays: core.presentDays,
    generalDutyDays: core.generalDutyDays,
    fridayOvertimeDays: core.fridayOvertimeDutyDays,
    fridayOvertimeHours: core.fridayOvertimeHours,
    absentDays: core.absentDays,
    attendanceBonusEligible: core.attendanceBonusEligible,
    attendanceBonus: core.attendanceBonusEarned,
    targetBonus: core.targetBonus,
    festivalBonus: core.festivalBonus,
    advanceDeduction: core.advanceDeduction,
    otherDeduction: core.otherDeduction,
    paidLeaveDays: core.paidLeaveDays,
    unpaidLeaveDays: core.unpaidLeaveDays,
    unpaidLeaveDeduction: core.unpaidLeaveDeduction,
    festivalHolidayDutyDays: core.festivalHolidayDutyDays,
    festivalHolidaySubstituteHolidaysEarned: core.festivalHolidaySubstituteHolidaysEarned,
    festivalHolidayCompensatoryWageDays: core.festivalHolidayCompensatoryWageDays,
    festivalHolidayCompensatoryWageEstimate: core.festivalHolidayCompensatoryWageEstimate,
    deductions: core.totalDeductions,
    grossEarnings: core.grossEarnings,
    netPay: core.netPay,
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
  weeklyOffDay?: number;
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
    weeklyOffDay,
    paySlips,
  } = params;

  const [currentYearNum, currentMonthNum] = currentMonthYear.split('-').map(Number);

  const slipByMonth = new Map<string, PaySlip>();
  for (const slip of paySlips) {
    if (belongsToOwner(slip.user_id, userId)) {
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
        (a) => belongsToOwner(a.user_id, userId) && a.date.startsWith(monthYear)
      ) ||
      overtime.some(
        (o) => belongsToOwner(o.user_id, userId) && o.date.startsWith(monthYear)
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
      weeklyOffDay,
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
