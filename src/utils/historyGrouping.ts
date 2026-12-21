import type { AttendanceRecord, OvertimeRecord, WageGrade } from '../types/rmg';
import {
  calculateDailyEarningBreakdown,
  type DailyEarningBreakdown,
} from './calculations';
import { isGeneralDutyRecord, isOvertimeOnlyDutyRecord } from './fridayDutyEngine';

export interface UnifiedDayLog {
  date: string;
  att?: AttendanceRecord;
  ot?: OvertimeRecord;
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
}): MonthLogGroup[] {
  const { attendance, overtime, grade } = params;

  const attMap = new Map<string, AttendanceRecord>();
  for (const a of attendance) {
    if (a.date) attMap.set(a.date, a);
  }

  const otMap = new Map<string, OvertimeRecord>();
  for (const o of overtime) {
    if (o.date) otMap.set(o.date, o);
  }

  const allDates = Array.from(new Set([...attMap.keys(), ...otMap.keys()])).sort((a, b) =>
    b.localeCompare(a)
  );

  const groupMap = new Map<string, MonthLogGroup>();

  for (const date of allDates) {
    const monthYear = date.slice(0, 7);
    const att = attMap.get(date);
    const ot = otMap.get(date);
    const breakdown = calculateDailyEarningBreakdown({
      status: att?.status,
      isHolidayAdjustment: att?.is_holiday_adjustment ?? false,
      dutyType: att?.duty_type,
      alternativeHolidayDate: att?.alternative_holiday_date,
      overtimeDutyType: ot?.duty_type,
      grade,
      otEarned: ot?.calculated_amount ?? 0,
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

    group.logs.push({ date, att, ot, breakdown });
    group.totalOtHours = Number((group.totalOtHours + (ot?.hours ?? 0)).toFixed(1));
    group.totalEarned = Number((group.totalEarned + breakdown.total).toFixed(2));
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
    if (isOvertimeOnlyDutyRecord(ot, att)) {
      group.fridayOvertimeOnlyCount += 1;
    }
  }

  return Array.from(groupMap.values()).sort((a, b) => b.monthYear.localeCompare(a.monthYear));
}
