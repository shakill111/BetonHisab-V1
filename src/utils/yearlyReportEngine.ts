import type {
  AttendanceRecord,
  HolidayEvent,
  LanguagePref,
  LeaveRequest,
  OvertimeRecord,
  PaySlip,
  WageGrade,
  WorkerProfile,
} from '../types/rmg';
import { calculateMonthSalary } from './salaryEngine';
import { formatMonthYearLocalized, toBengaliDigits } from './dateHelpers';
import { belongsToOwner } from './fridayDutyEngine';

const EN_SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const BN_SHORT_MONTHS = [
  'জানু',
  'ফেব',
  'মার্চ',
  'এপ্রি',
  'মে',
  'জুন',
  'জুলা',
  'আগ',
  'সেপ',
  'অক্ট',
  'নভ',
  'ডিস',
];

export interface YearlyMonthReportRow {
  month: number;
  year: number;
  monthYear: string;
  monthShort: string;
  monthFull: string;
  hasData: boolean;
  isLocked: boolean;
  presentDays: number;
  absentDays: number;
  otHours: number;
  baseSalary: number;
  otAmount: number;
  allowances: number;
  otAndAllowances: number;
  attendanceBonus: number;
  targetBonus: number;
  festivalBonus: number;
  totalBonuses: number;
  deductions: number;
  netSalary: number;
}

export interface IncomeBreakdownSlice {
  key: 'basic' | 'overtime' | 'bonuses';
  name: string;
  value: number;
  percentage: number;
  color: string;
}

export interface YearlyReportSummary {
  year: number;
  activeMonthsCount: number;
  hasAnyData: boolean;
  hasOtData: boolean;
  totalEarned: number;
  totalOtHours: number;
  totalBonuses: number;
  totalBaseSalary: number;
  totalOtAndAllowances: number;
  months: YearlyMonthReportRow[];
  breakdown: IncomeBreakdownSlice[];
}

export interface BuildYearlyReportParams {
  userId: string;
  year: number;
  profile: WorkerProfile;
  grade?: Pick<WageGrade, 'basic_wage' | 'house_rent' | 'medical' | 'conveyance' | 'food'>;
  attendance: AttendanceRecord[];
  overtime: OvertimeRecord[];
  leaves?: LeaveRequest[];
  holidayEvents?: HolidayEvent[];
  weeklyOffDay?: number;
  paySlips: PaySlip[];
  language: LanguagePref;
  labels?: {
    basic: string;
    overtime: string;
    bonuses: string;
  };
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function buildYearlyReportData(params: BuildYearlyReportParams): YearlyReportSummary {
  const {
    userId,
    year,
    profile,
    grade,
    attendance,
    overtime,
    leaves = [],
    holidayEvents = [],
    weeklyOffDay,
    paySlips,
    language,
    labels = {
      basic: language === 'bn' ? 'মূল বেতন' : 'Basic Salary',
      overtime: language === 'bn' ? 'ওভারটাইম ও ভাতা' : 'Overtime & Bills',
      bonuses: language === 'bn' ? 'বোনাস' : 'Bonuses',
    },
  } = params;

  const slipMap = new Map<string, PaySlip>();
  for (const slip of paySlips) {
    if (belongsToOwner(slip.user_id, userId) && slip.month_year.startsWith(`${year}-`)) {
      slipMap.set(slip.month_year, slip);
    }
  }

  const months: YearlyMonthReportRow[] = [];
  let totalEarned = 0;
  let totalOtHours = 0;
  let totalBonuses = 0;
  let totalBaseSalary = 0;
  let totalOtAndAllowances = 0;
  let activeMonthsCount = 0;

  for (let m = 1; m <= 12; m++) {
    const monthYear = `${year}-${String(m).padStart(2, '0')}`;
    const monthShort = language === 'bn' ? BN_SHORT_MONTHS[m - 1] : EN_SHORT_MONTHS[m - 1];
    const monthFull = formatMonthYearLocalized(monthYear, language);

    const saved = slipMap.get(monthYear);
    const hasMonthAttOrOt =
      attendance.some((a) => belongsToOwner(a.user_id, userId) && a.date.startsWith(monthYear)) ||
      overtime.some((o) => belongsToOwner(o.user_id, userId) && o.date.startsWith(monthYear));

    if (saved) {
      const attBonus = round2(Number(saved.attendance_bonus) || 0);
      const tgtBonus = round2(Number(saved.target_bonus) || 0);
      const festBonus = round2(Number(saved.festival_bonus) || 0);
      const bonuses = round2(attBonus + tgtBonus + festBonus);
      const baseSal = round2(Number(saved.basic_salary) || 0);
      const otAmt = round2(Number(saved.ot_amount) || 0);
      const allowAmt = round2(Number(saved.allowances) || 0);
      const otCombined = round2(otAmt + allowAmt);
      const otHrs = round2(Number(saved.ot_hours) || 0);
      const netSal = round2(Number(saved.net_salary) || 0);
      const deductions = round2(Number(saved.deductions) || 0);

      activeMonthsCount += 1;
      totalEarned = round2(totalEarned + netSal);
      totalOtHours = round2(totalOtHours + otHrs);
      totalBonuses = round2(totalBonuses + bonuses);
      totalBaseSalary = round2(totalBaseSalary + baseSal);
      totalOtAndAllowances = round2(totalOtAndAllowances + otCombined);

      months.push({
        month: m,
        year,
        monthYear,
        monthShort,
        monthFull,
        hasData: true,
        isLocked: saved.locked !== false,
        presentDays: Number(saved.present_days) || 0,
        absentDays: Number(saved.absent_days) || 0,
        otHours: otHrs,
        baseSalary: baseSal,
        otAmount: otAmt,
        allowances: allowAmt,
        otAndAllowances: otCombined,
        attendanceBonus: attBonus,
        targetBonus: tgtBonus,
        festivalBonus: festBonus,
        totalBonuses: bonuses,
        deductions,
        netSalary: netSal,
      });
    } else if (hasMonthAttOrOt) {
      const calc = calculateMonthSalary(userId, m, year, {
        profile,
        grade,
        attendance,
        overtime,
        leaves,
        holidayEvents,
        weeklyOffDay,
        manualTargetBonus: profile.target_bonus ?? 0,
      });
      const bonuses = round2(calc.attendanceBonus + calc.targetBonus + calc.festivalBonus);
      const allowancesWithHolidayDuty = round2(calc.allowances + (calc.holidayDutyBonus ?? 0));
      const otCombined = round2(calc.otAmount + allowancesWithHolidayDuty);

      activeMonthsCount += 1;
      totalEarned = round2(totalEarned + calc.netPay);
      totalOtHours = round2(totalOtHours + calc.otHours);
      totalBonuses = round2(totalBonuses + bonuses);
      totalBaseSalary = round2(totalBaseSalary + calc.baseSalary);
      totalOtAndAllowances = round2(totalOtAndAllowances + otCombined);

      months.push({
        month: m,
        year,
        monthYear,
        monthShort,
        monthFull,
        hasData: true,
        isLocked: false,
        presentDays: calc.presentDays,
        absentDays: calc.absentDays,
        otHours: calc.otHours,
        baseSalary: calc.baseSalary,
        otAmount: calc.otAmount,
        allowances: allowancesWithHolidayDuty,
        otAndAllowances: otCombined,
        attendanceBonus: calc.attendanceBonus,
        targetBonus: calc.targetBonus,
        festivalBonus: calc.festivalBonus,
        totalBonuses: bonuses,
        deductions: calc.deductions,
        netSalary: calc.netPay,
      });
    } else {
      months.push({
        month: m,
        year,
        monthYear,
        monthShort,
        monthFull,
        hasData: false,
        isLocked: false,
        presentDays: 0,
        absentDays: 0,
        otHours: 0,
        baseSalary: 0,
        otAmount: 0,
        allowances: 0,
        otAndAllowances: 0,
        attendanceBonus: 0,
        targetBonus: 0,
        festivalBonus: 0,
        totalBonuses: 0,
        deductions: 0,
        netSalary: 0,
      });
    }
  }

  const grossComposition = round2(totalBaseSalary + totalOtAndAllowances + totalBonuses);
  const pct = (part: number) =>
    grossComposition > 0 ? round2((part / grossComposition) * 100) : 0;

  const breakdown: IncomeBreakdownSlice[] = [
    {
      key: 'basic',
      name: labels.basic,
      value: totalBaseSalary,
      percentage: pct(totalBaseSalary),
      color: '#1E293B',
    },
    {
      key: 'overtime',
      name: labels.overtime,
      value: totalOtAndAllowances,
      percentage: pct(totalOtAndAllowances),
      color: '#00C853',
    },
    {
      key: 'bonuses',
      name: labels.bonuses,
      value: totalBonuses,
      percentage: pct(totalBonuses),
      color: '#F59E0B',
    },
  ];

  return {
    year,
    activeMonthsCount,
    hasAnyData: activeMonthsCount > 0,
    hasOtData: totalOtHours > 0,
    totalEarned,
    totalOtHours,
    totalBonuses,
    totalBaseSalary,
    totalOtAndAllowances,
    months,
    breakdown,
  };
}

function escapeCsvCell(value: string | number): string {
  const raw = String(value);
  const neutralized =
    typeof value === 'string' && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function generateYearlyReportCsv(
  report: YearlyReportSummary,
  meta: {
    workerName: string;
    workerId: string;
    companyName: string;
    branch: string;
  }
): string {
  const headerMeta = [
    ['Worker Name', meta.workerName],
    ['Worker ID', meta.workerId],
    ['Factory', meta.companyName],
    ['Branch / Unit', meta.branch],
    ['Report Year', String(report.year)],
    [],
  ];

  const columns = [
    'Month',
    'Status',
    'Present Days',
    'Absent Days',
    'OT Hours',
    'Base Salary (BDT)',
    'OT Pay (BDT)',
    'Allowances (BDT)',
    'Attendance Bonus (BDT)',
    'Target Bonus (BDT)',
    'Festival Bonus (BDT)',
    'Deductions (BDT)',
    'Net Salary (BDT)',
  ];

  const rows = report.months.map((row) => {
    const status = !row.hasData ? 'No Log' : row.isLocked ? 'Locked Pay Slip' : 'Estimated';
    return [
      `${EN_SHORT_MONTHS[row.month - 1]} ${row.year}`,
      status,
      row.presentDays,
      row.absentDays,
      row.otHours.toFixed(1),
      row.baseSalary.toFixed(2),
      row.otAmount.toFixed(2),
      row.allowances.toFixed(2),
      row.attendanceBonus.toFixed(2),
      row.targetBonus.toFixed(2),
      row.festivalBonus.toFixed(2),
      row.deductions.toFixed(2),
      row.netSalary.toFixed(2),
    ];
  });

  const totalsPresent = report.months.reduce((sum, r) => sum + r.presentDays, 0);
  const totalsAbsent = report.months.reduce((sum, r) => sum + r.absentDays, 0);
  const totalsOtPay = report.months.reduce((sum, r) => sum + r.otAmount, 0);
  const totalsAllow = report.months.reduce((sum, r) => sum + r.allowances, 0);
  const totalsAttB = report.months.reduce((sum, r) => sum + r.attendanceBonus, 0);
  const totalsTgtB = report.months.reduce((sum, r) => sum + r.targetBonus, 0);
  const totalsFestB = report.months.reduce((sum, r) => sum + r.festivalBonus, 0);
  const totalsDed = report.months.reduce((sum, r) => sum + r.deductions, 0);

  const summaryRow = [
    `TOTAL (${report.year})`,
    `${report.activeMonthsCount} active months`,
    totalsPresent,
    totalsAbsent,
    report.totalOtHours.toFixed(1),
    report.totalBaseSalary.toFixed(2),
    totalsOtPay.toFixed(2),
    totalsAllow.toFixed(2),
    totalsAttB.toFixed(2),
    totalsTgtB.toFixed(2),
    totalsFestB.toFixed(2),
    totalsDed.toFixed(2),
    report.totalEarned.toFixed(2),
  ];

  const allLines = [...headerMeta, columns, ...rows, [], summaryRow];
  return allLines.map((line) => line.map(escapeCsvCell).join(',')).join('\r\n');
}

export function formatYearLocalized(year: number, lang: LanguagePref): string {
  return lang === 'bn' ? toBengaliDigits(year) : String(year);
}
