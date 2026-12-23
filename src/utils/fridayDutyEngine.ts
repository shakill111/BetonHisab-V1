import type {
  AlternativeHolidayStatus,
  AttendanceRecord,
  LeaveRequest,
  OvertimeRecord,
} from '../types/rmg';
import {
  countInclusiveDays,
  getTodayIsoDate,
  isFridayIsoDate,
  parseIsoDateParts,
} from './dateHelpers';

export const STANDARD_NORMAL_SHIFT_HOURS = 8;
export const DEFAULT_GENERAL_DUTY_BREAK_MINUTES = 60;

export interface TimeRangeResult {
  hours: number;
  rawMinutes: number;
  netMinutes: number;
  spansMidnight: boolean;
  isValid: boolean;
}

export interface GeneralDutyTimeRangeResult {
  totalSpanHours: number;
  breakHours: number;
  regularShiftHours: number;
  otHours: number;
  spansMidnight: boolean;
  endsAfter8Pm: boolean;
  endsAfterMidnight: boolean;
  isValid: boolean;
}

export interface AlternativeHolidayLink {
  workDate: string;
  holidayDate: string;
  status: AlternativeHolidayStatus;
  reason: string;
  sourceRecord: AttendanceRecord;
}

export type GeneralDutyValidationError =
  | 'missing_alternative_holiday'
  | 'invalid_alternative_holiday'
  | 'same_date_not_allowed';

export interface GeneralDutyValidationResult {
  valid: boolean;
  errors: GeneralDutyValidationError[];
  holidayConflictWith?: AttendanceRecord | null;
  existingWorkAttendance?: AttendanceRecord | null;
  existingWorkOvertime?: OvertimeRecord | null;
  requiresTypeSwitchConfirmation: boolean;
}

export function roundHours(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function isValidIsoDateString(value: string | null | undefined): value is string {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  return parseIsoDateParts(trimmed) !== null;
}

/**
 * Checks whether a date is a factory weekly off (Friday by default in Bangladesh RMG).
 */
export function isWeeklyOffDate(isoDate: string, weeklyOffWeekday: number = 5): boolean {
  if (weeklyOffWeekday === 5) return isFridayIsoDate(isoDate);
  const parts = parseIsoDateParts(isoDate);
  if (!parts) return false;
  const safeDay =
    Number.isInteger(weeklyOffWeekday) && weeklyOffWeekday >= 0 && weeklyOffWeekday <= 6
      ? weeklyOffWeekday
      : 5;
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay() === safeDay;
}

/**
 * Determines whether Step 1 should expand directly into the Friday duty classification
 * choices (General Duty / Overtime Duty) or show the Weekly Off entry card first.
 */
export function resolveInitialFridayMenuExpanded(params: {
  isoDate: string;
  entrySource?: 'calendar' | 'daily_log';
  existingAttendance?: AttendanceRecord | null;
  existingOvertime?: OvertimeRecord | null;
  weeklyOffWeekday?: number;
}): boolean {
  if (!isWeeklyOffDate(params.isoDate, params.weeklyOffWeekday ?? 5)) return false;
  if (params.entrySource === 'calendar') return true;
  if (isGeneralDutyRecord(params.existingAttendance)) return true;
  if (isOvertimeOnlyDutyRecord(params.existingOvertime, params.existingAttendance)) return true;
  if (params.existingAttendance?.status === 'friday_duty') return true;
  return false;
}

/**
 * True when an AttendanceRecord represents a Friday General Duty
 * (either explicitly marked duty_type === 'general_duty' OR has an alternative_holiday_date link).
 * Legacy `status: 'friday_duty'` records without `duty_type` / `alternative_holiday_date` return false
 * so historical calculations stay 100% preserved.
 */
export function isGeneralDutyRecord(att?: AttendanceRecord | null): boolean {
  if (!att) return false;
  if (att.status === 'absent') return false;
  if (att.duty_type === 'general_duty') return true;
  if (att.status === 'friday_duty' && isValidIsoDateString(att.alternative_holiday_date)) {
    return true;
  }
  return false;
}

/**
 * True when an AttendanceRecord is a legacy/unlinked Friday duty or Govt Holiday duty
 * (eligible for legacy extra Basic/30 day share when not marked as holiday adjustment).
 */
export function isExtraWageHolidayDutyRecord(att?: AttendanceRecord | null): boolean {
  if (!att) return false;
  if (att.is_holiday_adjustment) return false;
  if (isGeneralDutyRecord(att)) return false;
  return att.status === 'friday_duty' || att.status === 'holiday_duty';
}

/**
 * True when a day's OvertimeRecord represents Friday/Weekly-off Overtime-Only Duty
 * (no normal working-day attendance should be created or counted).
 */
export function isOvertimeOnlyDutyRecord(
  ot?: OvertimeRecord | null,
  att?: AttendanceRecord | null
): boolean {
  if (!ot) return false;
  // Any recorded attendance row (including absent) owns the day classification.
  if (att) return false;
  if (ot.duty_type === 'overtime_duty') return true;
  return ot.hours > 0;
}

export function parseHHMMToMinutes(timeStr: string | null | undefined): number | null {
  if (!timeStr || typeof timeStr !== 'string') return null;
  const match = /^(\d{2}):(\d{2})$/.exec(timeStr.trim());
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null;
  }
  return hh * 60 + mm;
}

/**
 * Calculates elapsed work hours from Start Time to End Time minus optional break (minutes).
 * Supports overnight shifts where endTime is earlier on the clock than startTime (e.g. 22:00 -> 02:00 = 4h).
 */
export function calculateTimeRangeDuration(params: {
  startTime: string;
  endTime: string;
  breakMinutes?: number;
}): TimeRangeResult {
  const startMin = parseHHMMToMinutes(params.startTime);
  const endMinRaw = parseHHMMToMinutes(params.endTime);

  if (startMin === null || endMinRaw === null) {
    return {
      hours: 0,
      rawMinutes: 0,
      netMinutes: 0,
      spansMidnight: false,
      isValid: false,
    };
  }

  let endMin = endMinRaw;
  let spansMidnight = false;
  if (endMin < startMin) {
    endMin += 24 * 60;
    spansMidnight = true;
  }

  const rawMinutes = endMin - startMin;
  if (rawMinutes <= 0) {
    return {
      hours: 0,
      rawMinutes: 0,
      netMinutes: 0,
      spansMidnight: false,
      isValid: false,
    };
  }
  const safeBreak = Math.max(0, Math.min(rawMinutes, Math.round(Number(params.breakMinutes) || 0)));
  const netMinutes = Math.max(0, rawMinutes - safeBreak);
  const hours = Math.min(16, roundHours(netMinutes / 60));

  return {
    hours,
    rawMinutes,
    netMinutes,
    spansMidnight,
    isValid: true,
  };
}

/**
 * Calculates additional overtime hours on a General Duty shift from full-shift Start/End Time.
 * Example: 08:00 - 22:00 (14h span) with 60m break and 8h regular shift = 5.0h OT (matches 17:00 -> 22:00).
 * With 0m break = 6.0h OT.
 */
export function calculateGeneralDutyOtFromTimeRange(params: {
  startTime: string;
  endTime: string;
  breakMinutes?: number;
  regularShiftHours?: number;
}): GeneralDutyTimeRangeResult {
  const startMin = parseHHMMToMinutes(params.startTime);
  const endMinRaw = parseHHMMToMinutes(params.endTime);

  if (startMin === null || endMinRaw === null) {
    return {
      totalSpanHours: 0,
      breakHours: 0,
      regularShiftHours: STANDARD_NORMAL_SHIFT_HOURS,
      otHours: 0,
      spansMidnight: false,
      endsAfter8Pm: false,
      endsAfterMidnight: false,
      isValid: false,
    };
  }

  let endMin = endMinRaw;
  let spansMidnight = false;
  if (endMin < startMin) {
    endMin += 24 * 60;
    spansMidnight = true;
  }

  const rawMinutes = endMin - startMin;
  const safeBreakMin = Math.max(0, Math.min(rawMinutes, Math.round(Number(params.breakMinutes) || 0)));
  const regularHours =
    typeof params.regularShiftHours === 'number' &&
    Number.isFinite(params.regularShiftHours) &&
    params.regularShiftHours > 0
      ? params.regularShiftHours
      : STANDARD_NORMAL_SHIFT_HOURS;
  const regularMinutes = Math.round(regularHours * 60);

  const workedMinutes = Math.max(0, rawMinutes - safeBreakMin);
  const otMinutes = Math.max(0, workedMinutes - regularMinutes);
  const otHours = Math.min(16, roundHours(otMinutes / 60));

  const endsAfterMidnight = spansMidnight || endMin >= 24 * 60;
  const endsAfter8Pm = endMin >= 20 * 60 || otHours >= 3;

  return {
    totalSpanHours: roundHours(rawMinutes / 60),
    breakHours: roundHours(safeBreakMin / 60),
    regularShiftHours: regularHours,
    otHours,
    spansMidnight,
    endsAfter8Pm,
    endsAfterMidnight,
    isValid: true,
  };
}

/**
 * Determines whether a linked alternative holiday date is already taken or upcoming/scheduled.
 */
export function resolveAlternativeHolidayStatus(
  alternativeHolidayDate: string,
  todayIso: string = getTodayIsoDate()
): AlternativeHolidayStatus {
  if (!isValidIsoDateString(alternativeHolidayDate)) return 'scheduled';
  return alternativeHolidayDate > todayIso ? 'scheduled' : 'taken';
}

/**
 * Builds bidirectional lookup maps between General Duty work dates and their linked Alternative Holiday dates.
 * Enforces owner isolation and deterministic attendance deduplication when `ownerUserId` is supplied,
 * and surfaces duplicate alternative-holiday collisions in `conflicts` instead of silently hiding them.
 */
export function buildAlternativeHolidayLinks(
  attendance: AttendanceRecord[],
  todayIso: string = getTodayIsoDate(),
  ownerUserId?: string | null
): {
  links: AlternativeHolidayLink[];
  byHolidayDate: Map<string, AlternativeHolidayLink>;
  byWorkDate: Map<string, AlternativeHolidayLink>;
  conflicts: Array<{ holidayDate: string; existingWorkDate: string; conflictingWorkDate: string }>;
  scheduledCount: number;
  takenCount: number;
} {
  const links: AlternativeHolidayLink[] = [];
  const byHolidayDate = new Map<string, AlternativeHolidayLink>();
  const byWorkDate = new Map<string, AlternativeHolidayLink>();
  const conflicts: Array<{ holidayDate: string; existingWorkDate: string; conflictingWorkDate: string }> = [];
  let scheduledCount = 0;
  let takenCount = 0;

  const uniqueAtt = dedupeAttendanceByDate(attendance, {
    ownerUserId: ownerUserId || undefined,
  });

  for (const att of uniqueAtt) {
    if (!isGeneralDutyRecord(att)) continue;
    const holidayDate = att.alternative_holiday_date;
    if (!isValidIsoDateString(holidayDate)) continue;

    const status = resolveAlternativeHolidayStatus(holidayDate, todayIso);
    const link: AlternativeHolidayLink = {
      workDate: att.date,
      holidayDate,
      status,
      reason: att.holiday_reason?.trim() || att.note?.trim() || '',
      sourceRecord: att,
    };

    const existingForHoliday = byHolidayDate.get(holidayDate);
    if (existingForHoliday && existingForHoliday.workDate !== att.date) {
      conflicts.push({
        holidayDate,
        existingWorkDate: existingForHoliday.workDate,
        conflictingWorkDate: att.date,
      });
    } else {
      byHolidayDate.set(holidayDate, link);
    }

    links.push(link);
    byWorkDate.set(att.date, link);

    if (status === 'scheduled') {
      scheduledCount += 1;
    } else {
      takenCount += 1;
    }
  }

  return {
    links,
    byHolidayDate,
    byWorkDate,
    conflicts,
    scheduledCount,
    takenCount,
  };
}

/**
 * Validates General Duty entry & detects duplicate work-date or alternative-holiday conflicts.
 */
export function validateGeneralDutyInput(params: {
  workDate: string;
  alternativeHolidayDate: string;
  attendance: AttendanceRecord[];
  overtime: OvertimeRecord[];
  ownerUserId?: string | null;
}): GeneralDutyValidationResult {
  const { workDate, alternativeHolidayDate, attendance, overtime, ownerUserId } = params;
  const scopedAttendance = dedupeAttendanceByDate(attendance, {
    ownerUserId: ownerUserId || undefined,
  });
  const scopedOvertime = dedupeOvertimeRecords(overtime, { ownerUserId });
  const errors: GeneralDutyValidationError[] = [];

  const trimmedAlt = (alternativeHolidayDate ?? '').trim();
  if (!trimmedAlt) {
    errors.push('missing_alternative_holiday');
  } else if (!isValidIsoDateString(trimmedAlt)) {
    errors.push('invalid_alternative_holiday');
  } else if (trimmedAlt === workDate) {
    errors.push('same_date_not_allowed');
  }

  const holidayConflictWith = trimmedAlt
    ? scopedAttendance.find(
        (a) =>
          a.date !== workDate &&
          isGeneralDutyRecord(a) &&
          a.alternative_holiday_date === trimmedAlt
      ) ?? null
    : null;

  const existingWorkAttendance = scopedAttendance.find((a) => a.date === workDate) ?? null;
  const existingWorkOvertime = scopedOvertime.find((o) => o.date === workDate) ?? null;

  const requiresTypeSwitchConfirmation = Boolean(
    existingWorkOvertime?.duty_type === 'overtime_duty' ||
      (!existingWorkAttendance && existingWorkOvertime && existingWorkOvertime.hours > 0)
  );

  return {
    valid: errors.length === 0,
    errors,
    holidayConflictWith,
    existingWorkAttendance,
    existingWorkOvertime,
    requiresTypeSwitchConfirmation,
  };
}

/**
 * Checks whether switching to Friday Overtime Duty requires confirmation because
 * an existing attendance/general-duty record exists on that date.
 */
export function checkOvertimeDutyConflict(params: {
  workDate: string;
  attendance: AttendanceRecord[];
  overtime: OvertimeRecord[];
  ownerUserId?: string | null;
}): {
  existingAttendance: AttendanceRecord | null;
  existingOvertime: OvertimeRecord | null;
  hasExistingGeneralOrAttendance: boolean;
} {
  const scopedAttendance = dedupeAttendanceByDate(params.attendance, {
    ownerUserId: params.ownerUserId || undefined,
  });
  const scopedOvertime = dedupeOvertimeRecords(params.overtime, {
    ownerUserId: params.ownerUserId,
  });
  const existingAttendance = scopedAttendance.find((a) => a.date === params.workDate) ?? null;
  const existingOvertime = scopedOvertime.find((o) => o.date === params.workDate) ?? null;
  return {
    existingAttendance,
    existingOvertime,
    hasExistingGeneralOrAttendance: Boolean(existingAttendance),
  };
}

/**
 * Computes active (approved/taken/partially_taken) leave dates within a specific YYYY-MM month
 * for calendar display/neutral separation. Excludes draft, pending, rejected, and cancelled.
 */
export function buildApprovedLeaveDateSet(
  leaves: LeaveRequest[],
  monthYear?: string,
  options?: { paidOnly?: boolean; unpaidOnly?: boolean }
): Set<string> {
  const result = new Set<string>();
  for (const lv of leaves) {
    if (lv.status !== 'approved' && lv.status !== 'taken' && lv.status !== 'partially_taken') {
      continue;
    }
    if (options?.paidOnly && lv.leave_type === 'unpaid') continue;
    if (options?.unpaidOnly && lv.leave_type !== 'unpaid') continue;
    const count = countInclusiveDays(lv.start_date, lv.end_date);
    if (count <= 0 || count > 366) continue;
    const startParts = parseIsoDateParts(lv.start_date);
    if (!startParts) continue;
    for (let i = 0; i < count; i++) {
      const dt = new Date(Date.UTC(startParts.year, startParts.month - 1, startParts.day + i));
      const iso = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
        dt.getUTCDate()
      ).padStart(2, '0')}`;
      if (!monthYear || iso.startsWith(monthYear)) {
        result.add(iso);
      }
    }
  }
  return result;
}

function parseRecordTimestamp(ts?: string | null): number {
  if (!ts || typeof ts !== 'string') return Number.NaN;
  const ms = Date.parse(ts);
  return Number.isFinite(ms) ? ms : Number.NaN;
}

function getAttendanceSpecificityScore(row: AttendanceRecord): number {
  let score = 0;
  if (row.is_holiday_adjustment) score += 4;
  if (row.alternative_holiday_date) score += 3;
  if (row.duty_type === 'general_duty' || row.duty_type === 'holiday_duty') score += 2;
  if (row.status === 'friday_duty' || row.status === 'holiday_duty') score += 1;
  return score;
}

function pickPreferredAttendance(a: AttendanceRecord, b: AttendanceRecord): AttendanceRecord {
  const tsA = parseRecordTimestamp(a.updated_at ?? a.created_at);
  const tsB = parseRecordTimestamp(b.updated_at ?? b.created_at);
  const hasTsA = Number.isFinite(tsA);
  const hasTsB = Number.isFinite(tsB);
  if (hasTsA && hasTsB && tsA !== tsB) {
    return tsB > tsA ? b : a;
  }
  if (hasTsA !== hasTsB) {
    return hasTsB ? b : a;
  }
  const specA = getAttendanceSpecificityScore(a);
  const specB = getAttendanceSpecificityScore(b);
  if (specA !== specB) {
    return specB > specA ? b : a;
  }
  // Final deterministic tie-breaker independent of input array order
  const idA = a.id ?? '';
  const idB = b.id ?? '';
  return idB.localeCompare(idA) > 0 ? b : a;
}

/**
 * Deterministically deduplicates attendance records by ISO date without mutating input arrays.
 * Conflict resolution order: latest valid timestamp -> record specificity -> deterministic ID.
 * When `ownerUserId` is provided, strictly includes only records matching `row.user_id === ownerUserId`
 * (excludes foreign AND missing user_id records).
 */
export function dedupeAttendanceByDate(
  records: AttendanceRecord[],
  options?: { ownerUserId?: string }
): AttendanceRecord[] {
  const ownerUserId = options?.ownerUserId;
  const byDate = new Map<string, AttendanceRecord>();
  for (const row of records) {
    if (!row?.date) continue;
    if (!belongsToOwner(row.user_id, ownerUserId)) continue;
    const prev = byDate.get(row.date);
    byDate.set(row.date, prev ? pickPreferredAttendance(prev, row) : row);
  }
  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Strict record ownership check shared across payroll, leave, holiday, payslip, and settlement engines.
 * When `expectedUserId` is non-empty, excludes BOTH foreign AND missing/empty `user_id` records.
 * When `expectedUserId` is empty/undefined (standalone unscoped fixture call), allows rows.
 */
export function belongsToOwner(
  recordUserId: string | null | undefined,
  expectedUserId?: string | null
): boolean {
  if (!expectedUserId) return true;
  if (typeof recordUserId !== 'string' || recordUserId.trim().length === 0) return false;
  return recordUserId === expectedUserId;
}

/**
 * Deterministically deduplicates overtime records without discarding legitimate multiple entries on the same date.
 * - Drops foreign/missing user_id records when `ownerUserId` is provided.
 * - Sorts deterministically before deduplicating so surviving records never depend on input array order.
 * - Deduplicates exact duplicate IDs.
 * - Deduplicates exact identical payload duplicates on the same date/shift signature (even with different IDs).
 * - Preserves separate legitimate split-shift OT entries on the same date with distinct signatures.
 */
export function dedupeOvertimeRecords(
  records: OvertimeRecord[],
  options?: { ownerUserId?: string | null }
): OvertimeRecord[] {
  const ownerUserId = options?.ownerUserId;
  const seenIds = new Set<string>();
  const seenSignatures = new Set<string>();
  const result: OvertimeRecord[] = [];

  const filtered = records
    .filter((row) => {
      if (!row?.date) return false;
      if (!belongsToOwner(row.user_id, ownerUserId)) return false;
      return true;
    })
    .sort((a, b) => {
      const dateCmp = a.date.localeCompare(b.date);
      if (dateCmp !== 0) return dateCmp;
      const startCmp = (a.overtime_start_time ?? '').localeCompare(b.overtime_start_time ?? '');
      if (startCmp !== 0) return startCmp;
      const endCmp = (a.overtime_end_time ?? '').localeCompare(b.overtime_end_time ?? '');
      if (endCmp !== 0) return endCmp;
      return (a.id ?? '').localeCompare(b.id ?? '');
    });

  for (const row of filtered) {
    if (row.id) {
      if (seenIds.has(row.id)) continue;
      seenIds.add(row.id);
    }
    const sig = [
      row.user_id ?? '',
      row.date,
      String(Number.isFinite(row.hours) ? row.hours : 'NaN'),
      row.duty_type ?? '',
      row.snack_bill ? '1' : '0',
      row.night_bill ? '1' : '0',
      row.overtime_start_time ?? '',
      row.overtime_end_time ?? '',
    ].join('|');
    if (seenSignatures.has(sig)) continue;
    seenSignatures.add(sig);
    result.push(row);
  }

  return result;
}

/**
 * Deduplicates overtime records and groups all valid entries by ISO date so multi-entry
 * / split-shift days never overwrite each other during eligibility or accrual checks.
 */
export function groupOvertimeByDate(
  records: OvertimeRecord[],
  options?: { ownerUserId?: string | null }
): Map<string, OvertimeRecord[]> {
  const deduped = dedupeOvertimeRecords(records, options);
  const grouped = new Map<string, OvertimeRecord[]>();
  for (const row of deduped) {
    const existing = grouped.get(row.date);
    if (existing) {
      existing.push(row);
    } else {
      grouped.set(row.date, [row]);
    }
  }
  return grouped;
}

/**
 * Checks whether a date's deduplicated overtime entries represent pure OT-only duty
 * (without discarding legitimate multi-entry / split-shift records).
 */
export function isOvertimeOnlyDutyForDate(
  otEntries: OvertimeRecord[] | undefined,
  att?: AttendanceRecord | null
): boolean {
  if (!otEntries || otEntries.length === 0) return false;
  if (att) return false;
  return otEntries.some((entry) => isOvertimeOnlyDutyRecord(entry, att));
}


