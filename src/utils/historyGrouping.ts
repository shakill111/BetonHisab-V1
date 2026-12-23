import type { AttendanceRecord, OvertimeRecord, WageGrade, WorkerProfile } from '../types/rmg';
import {
  DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS,
  calculateDailyEarningBreakdown,
  calculateHourlyOtRate,
  resolveAllowanceRates,
  resolveOvertimeEntryPurePay,
  roundCurrency,
  sanitizeNonNegativeNumber,
  type DailyEarningBreakdown,
} from './calculations';
import {
  dedupeAttendanceByDate,
  groupOvertimeByDate,
  isGeneralDutyRecord,
  isOvertimeOnlyDutyForDate,
} from './fridayDutyEngine';

export interface UnifiedDayLog {
  date: string;
  att?: AttendanceRecord;
  ot?: OvertimeRecord;
  otEntries?: OvertimeRecord[];
  recordedOtHours?: number;
  payableOtHours?: number;
  breakdown: DailyEarningBreakdown;
}

export interface MonthLogGroup {
  monthYear: string;
  logs: UnifiedDayLog[];
  totalOtHours: number;
  totalEarned: number;
  presentCount: number;
  generalDutyCount: number;
  fridayOvertimeOnlyCount: number;
}

export function buildMonthlyGroupedHistory(params: {
  attendance: AttendanceRecord[];
  overtime: OvertimeRecord[];
  grade: WageGrade;
  ownerUserId?: string | null;
  profile?: Pick<
    WorkerProfile,
    'custom_ot_rate' | 'snack_bill_rate' | 'night_bill_rate' | 'dearness_allowance'
  > | null;
  maxPayableDailyOtHours?: number | null;
}): MonthLogGroup[] {
  const {
    attendance,
    overtime,
    grade,
    ownerUserId,
    profile,
    maxPayableDailyOtHours = DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS,
  } = params;

  const uniqueAttendance = dedupeAttendanceByDate(attendance, {
    ownerUserId: ownerUserId || undefined,
  });
  const attMap = new Map<string, AttendanceRecord>();
  for (const a of uniqueAttendance) {
    if (a.date) attMap.set(a.date, a);
  }

  const otGrouped = groupOvertimeByDate(overtime, { ownerUserId });
  const { snackRate, nightRate, dearnessAllowance } = resolveAllowanceRates(profile);
  const hourlyOtRate = calculateHourlyOtRate(
    grade.basic_wage,
    profile?.custom_ot_rate,
    dearnessAllowance
  );

  const allDates = Array.from(new Set([...attMap.keys(), ...otGrouped.keys()])).sort((a, b) =>
    b.localeCompare(a)
  );

  const groupMap = new Map<string, MonthLogGroup>();

  for (const date of allDates) {
    const monthYear = date.slice(0, 7);
    const att = attMap.get(date);
    const otEntries = otGrouped.get(date) ?? [];
    const isAbsentDay = att?.status === 'absent';

    let recordedOtHours = 0;
    let payableOtHours = 0;
    let totalOtEarned = 0;
    let anySnack = false;
    let anyNight = false;
    let usedPayableHours = 0;

    if (!isAbsentDay) {
      for (const entry of otEntries) {
        const rawHours = sanitizeNonNegativeNumber(entry.hours, 0);
        let cappedHours = rawHours;
        if (typeof maxPayableDailyOtHours === 'number' && Number.isFinite(maxPayableDailyOtHours)) {
          const dailyLimit = Math.max(0, maxPayableDailyOtHours);
          const remaining = Math.max(0, dailyLimit - usedPayableHours);
          cappedHours = Math.min(remaining, rawHours);
          usedPayableHours += cappedHours;
        }
        recordedOtHours += rawHours;
        payableOtHours += cappedHours;
        if (entry.snack_bill) anySnack = true;
        if (entry.night_bill) anyNight = true;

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
        totalOtEarned += resolved.combinedPay;
      }
    }

    recordedOtHours = roundCurrency(recordedOtHours);
    payableOtHours = roundCurrency(payableOtHours);
    totalOtEarned = roundCurrency(totalOtEarned);

    const primaryOt: OvertimeRecord | undefined =
      otEntries.length === 0
        ? undefined
        : otEntries.length === 1
          ? otEntries[0]
          : {
              ...otEntries[0],
              hours: recordedOtHours,
              snack_bill: anySnack,
              night_bill: anyNight,
              calculated_amount: totalOtEarned,
            };

    const breakdown = calculateDailyEarningBreakdown({
      status: att?.status,
      isHolidayAdjustment: att?.is_holiday_adjustment ?? false,
      dutyType: att?.duty_type,
      alternativeHolidayDate: att?.alternative_holiday_date,
      overtimeDutyType: primaryOt?.duty_type,
      grade,
      dearnessAllowance,
      otEarned: isAbsentDay ? 0 : totalOtEarned,
    });

    let group = groupMap.get(monthYear);
    if (!group) {
      group = {
        monthYear,
        logs: [],
        totalOtHours: 0,
        totalEarned: 0,
        presentCount: 0,
        generalDutyCount: 0,
        fridayOvertimeOnlyCount: 0,
      };
      groupMap.set(monthYear, group);
    }

    group.logs.push({
      date,
      att,
      ot: primaryOt,
      otEntries,
      recordedOtHours,
      payableOtHours,
      breakdown,
    });
    group.totalOtHours = roundCurrency(group.totalOtHours + recordedOtHours);
    group.totalEarned = roundCurrency(group.totalEarned + breakdown.total);
    if (
      att &&
      (att.status === 'present' ||
        att.status === 'friday_duty' ||
        att.status === 'holiday_duty')
    ) {
      group.presentCount += 1;
    }
    if (isGeneralDutyRecord(att)) {
      group.generalDutyCount += 1;
    }
    if (isOvertimeOnlyDutyForDate(otEntries, att)) {
      group.fridayOvertimeOnlyCount += 1;
    }
  }

  return Array.from(groupMap.values()).sort((a, b) => b.monthYear.localeCompare(a.monthYear));
}
