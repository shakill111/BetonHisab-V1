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
  DEFAULT_NIGHT_BILL_BDT,
  DEFAULT_SNACK_BILL_BDT,
  calculateGrossFromGrade,
  calculateHourlyOtRate,
  roundCurrency,
} from './calculations';
import { isGeneralDutyRecord, isOvertimeOnlyDutyRecord } from './fridayDutyEngine';
import {
  ACTIVE_LEAVE_STATUSES,
  countFestivalHolidayDutiesInMonth,
  expandLeaveDates,
} from './leaveHolidayEngine';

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
  const hourlyOtRate = calculateHourlyOtRate(
    basicWage,
    profile.custom_ot_rate,
    profile.dearness_allowance ?? 0
  );
  const snackRate =
    typeof profile.snack_bill_rate === 'number' && Number.isFinite(profile.snack_bill_rate) && profile.snack_bill_rate >= 0
      ? profile.snack_bill_rate
      : DEFAULT_SNACK_BILL_BDT;
  const nightRate =
    typeof profile.night_bill_rate === 'number' && Number.isFinite(profile.night_bill_rate) && profile.night_bill_rate >= 0
      ? profile.night_bill_rate
      : DEFAULT_NIGHT_BILL_BDT;

  const monthAttendance = attendance.filter(
    (a) => a.user_id === userId && a.date.startsWith(monthYear)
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
    const hrs = Math.max(0, Number(entry.hours) || 0);
    otHours += hrs;

    const attForDate = attByDate.get(entry.date);
    if (isOvertimeOnlyDutyRecord(entry, attForDate)) {
      fridayOvertimeDays += 1;
      fridayOvertimeHours += hrs;
    }

    const rowSnack = entry.snack_bill ? snackRate : 0;
    const rowNight = entry.night_bill ? nightRate : 0;
    const rowAllowances = rowSnack + rowNight;
    if (entry.snack_bill) snackBillCount += 1;
    if (entry.night_bill) nightBillCount += 1;

    const storedAmount = Math.max(0, Number(entry.calculated_amount) || 0);
    const expectedPureOt = roundCurrency(hrs * hourlyOtRate);

    // If stored calculated_amount already includes snack/night allowances, strip them cleanly so we don't double-count
    if (
      grade &&
      rowAllowances > 0 &&
      Math.abs(storedAmount - (expectedPureOt + rowAllowances)) < 1.5
    ) {
      otAmount += Math.max(0, roundCurrency(storedAmount - rowAllowances));
    } else if (storedAmount > 0) {
      otAmount += storedAmount;
    } else {
      otAmount += expectedPureOt;
    }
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

  const attendanceBonusEligible = absentDays === 0 && presentDays >= 26;
  const configuredBonus =
    typeof profile.attendance_bonus === 'number' && Number.isFinite(profile.attendance_bonus)
      ? Math.max(0, profile.attendance_bonus)
      : 300;
  const attendanceBonus = attendanceBonusEligible ? roundCurrency(configuredBonus) : 0;

  const targetBonus = Math.max(0, roundCurrency(Number(manualTargetBonus) || 0));
  const festivalBonus = includeFestivalBonus
    ? Math.max(0, roundCurrency(Number(profile.festival_bonus) || 0))
    : 0;

  const absentDateSet = new Set(
    monthAttendance.filter((a) => a.status === 'absent').map((a) => a.date)
  );
  let paidLeaveDays = 0;
  let unpaidLeaveDays = 0;
  for (const lv of leaves) {
    if (lv.user_id && userId && lv.user_id !== userId) continue;
    if (!ACTIVE_LEAVE_STATUSES.has(lv.status)) continue;
    const dates = expandLeaveDates(lv);
    const isHalfDay =
      dates.length === 1 && (lv.day_portion === 'first_half' || lv.day_portion === 'second_half');
    const weight = isHalfDay ? 0.5 : 1;
    for (const d of dates) {
      if (!d.startsWith(monthYear)) continue;
      if (lv.leave_type === 'unpaid') {
        if (!absentDateSet.has(d)) unpaidLeaveDays += weight;
      } else {
        paidLeaveDays += weight;
      }
    }
  }
  paidLeaveDays = roundCurrency(paidLeaveDays);
  unpaidLeaveDays = roundCurrency(unpaidLeaveDays);
  const unpaidLeaveDeduction = roundCurrency((basicWage / 30) * unpaidLeaveDays);
  const festivalHolidayDutyDays = countFestivalHolidayDutiesInMonth(
    monthAttendance,
    holidayEvents,
    monthYear
  );

  const cleanAdvance = Math.max(0, roundCurrency(Number(advanceDeduction) || 0));
  const cleanOther = Math.max(0, roundCurrency(Number(otherDeduction) || 0));
  const deductions = roundCurrency(cleanAdvance + cleanOther + unpaidLeaveDeduction);

  const grossEarnings = roundCurrency(
    baseSalary + otAmount + allowances + attendanceBonus + targetBonus + festivalBonus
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
