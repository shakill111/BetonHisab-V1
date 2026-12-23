import type {
  AttendanceRecord,
  EstablishmentType,
  HolidayEvent,
  LanguagePref,
  LeaveBalanceAdjustment,
  LeavePolicySettings,
  LeaveRequest,
  OvertimeRecord,
  PaySlip,
  WageGrade,
  WorkerAgeCategory,
  WorkerProfile,
} from '../types/rmg';
import {
  DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS,
  belongsToOwner,
  calculateGrossFromGrade,
  calculateHourlyOtRate,
  resolveAllowanceRates,
  resolveOvertimeEntryPurePay,
  roundCurrency,
  sanitizeNonNegativeNumber,
} from './calculations';
import {
  calculateServiceTenure,
  compareIsoDates,
  countInclusiveDays,
  formatCurrencyBDT,
  formatDateLocalized,
  formatNumberLocalized,
  formatServiceTenure,
  getDaysInMonth,
  parseIsoDateParts,
  type ServiceTenure,
} from './dateHelpers';
import {
  dedupeAttendanceByDate,
  dedupeOvertimeRecords,
  groupOvertimeByDate,
  isExtraWageHolidayDutyRecord,
  isOvertimeOnlyDutyForDate,
} from './fridayDutyEngine';
import {
  ACTIVE_LEAVE_STATUSES,
  DEFAULT_WEEKLY_OFF_DAY,
  addLeaveDayOccupancy,
  calculateSegmentedEarnedLeaveAccrual,
  collectEligibleWorkedDatesForEarnedLeave,
  countIncrementalOccupancyWeight,
  createLeaveDayOccupancyMap,
  expandLeaveDates,
  getDefaultAccrualDivisorForEstablishment,
  getLeaveDayOccupancyWeight,
  getStatutoryEarnedLeaveCapOrNull,
  isConfiguredWeeklyOffDate,
  isStatutoryEarnedLeaveCapDefined,
  type SegmentedEarnedLeaveAccrual,
} from './leaveHolidayEngine';
import { maskCardValue, type HiddenSettlementFields } from './settlementCardExport';

export type SeparationReason = 'resignation' | 'retrenchment' | 'termination' | 'retirement';
export type GratuityPolicy = 'statutory' | 'gratuity_auto' | 'gratuity_30' | 'gratuity_45';
export type EarnedLeaveDivisor = 18 | 15 | 14;
export type EarnedLeaveMaxCap = 40 | 60 | 80;
export type WorkerCategory =
  | 'permanent_monthly'
  | 'permanent_other'
  | 'temporary_monthly'
  | 'temporary_other'
  | 'temporary';
export type SettlementWageBase = 'basic_da' | 'gross';
export type EarnedLeaveSourceMode = 'hybrid' | 'tenure' | 'logs';

export function isTemporaryWorkerCategory(category: WorkerCategory): boolean {
  return (
    category === 'temporary' ||
    category === 'temporary_monthly' ||
    category === 'temporary_other'
  );
}

export const FACTORY_EARNED_LEAVE_CAP_DAYS = 40; // BLA Sec. 117(5)(a) factory adult worker ceiling
export const EXTENDED_EARNED_LEAVE_CAP_DAYS = 60; // BLA Sec. 117(5)(b) tea / shop / commercial adult ceiling
/** @deprecated Kept for backward compatibility only; NEVER used as an adult factory default fallback. */
export const MAX_EARNED_LEAVE_ACCUMULATION_DAYS = EXTENDED_EARNED_LEAVE_CAP_DAYS;

export function getDefaultEarnedLeaveDivisor(
  ageCategory: WorkerAgeCategory = 'adult',
  referenceDateIso?: string,
  establishmentType: EstablishmentType = 'factory'
): EarnedLeaveDivisor {
  const raw = getDefaultAccrualDivisorForEstablishment(
    establishmentType,
    ageCategory,
    referenceDateIso
  );
  if (raw === 14 || raw === 15 || raw === 18) return raw;
  return 18;
}

/**
 * Returns the statutory ordinary Earned Leave cap under BLA Sec. 117(5)/(6) via
 * `getStatutoryEarnedLeaveCapOrNull()`, or `null` when no statutory cap is established
 * (adult newspaper/custom, adolescent road transport/newspaper/custom).
 * NEVER invents a 40-day fallback for undefined-cap combinations.
 */
export function getDefaultEarnedLeaveCap(
  establishmentType: EstablishmentType = 'factory',
  ageCategory: WorkerAgeCategory = 'adult'
): EarnedLeaveMaxCap | null {
  const cap = getStatutoryEarnedLeaveCapOrNull(establishmentType, ageCategory);
  if (cap === 80) return 80;
  if (cap === 60) return 60;
  if (cap === 40) return FACTORY_EARNED_LEAVE_CAP_DAYS;
  return null;
}

export type SettlementCapSource = 'statutory' | 'custom' | 'legacy' | 'undefined';

export interface ResolvedSettlementEarnedLeaveCap {
  capDays: number | null;
  source: SettlementCapSource;
  statutoryCap: number | null;
}

/**
 * Resolves the Final Settlement ordinary Earned Leave cap from `LeavePolicySettings`
 * using `getStatutoryEarnedLeaveCapOrNull()` as the sole authority for statutory caps,
 * while strictly preserving tri-state `earned_leave_max_cap_is_custom` (`true`, `false`,
 * `null`, `undefined`).
 */
export function resolveSettlementEarnedLeaveCapFromPolicy(
  policy?: Partial<
    Pick<
      LeavePolicySettings,
      'establishment_type' | 'worker_age_category' | 'earned_leave_max_cap' | 'earned_leave_max_cap_is_custom'
    >
  > | null
): ResolvedSettlementEarnedLeaveCap {
  const est: EstablishmentType = policy?.establishment_type ?? 'factory';
  const age: WorkerAgeCategory =
    policy?.worker_age_category === 'adolescent' ? 'adolescent' : 'adult';
  const statutoryCap = getStatutoryEarnedLeaveCapOrNull(est, age);
  const rawStored = policy?.earned_leave_max_cap;
  const hasValidStored =
    typeof rawStored === 'number' && Number.isFinite(rawStored) && rawStored > 0;
  const cleanStored = hasValidStored ? Math.round(rawStored) : null;
  const flag = policy?.earned_leave_max_cap_is_custom;

  if (flag === true && cleanStored !== null) {
    return { capDays: cleanStored, source: 'custom', statutoryCap };
  }
  if (flag === false) {
    return {
      capDays: statutoryCap,
      source: statutoryCap !== null ? 'statutory' : 'undefined',
      statutoryCap,
    };
  }
  // Legacy / unknown provenance (`null` or `undefined`): preserve stored value without overwriting
  if (cleanStored !== null) {
    return { capDays: cleanStored, source: 'legacy', statutoryCap };
  }
  return {
    capDays: statutoryCap,
    source: statutoryCap !== null ? 'statutory' : 'undefined',
    statutoryCap,
  };
}

export interface PersistedSettlementPrefs {
  workerCategory?: WorkerCategory;
  gratuityPolicy?: GratuityPolicy;
  noticePayWageBase?: SettlementWageBase;
  leaveEncashmentWageBase?: SettlementWageBase;
  leaveDivisor?: EarnedLeaveDivisor;
  /** Positive integer cap (40, 60, 80, or custom) or 'uncapped' (explicit null). */
  leaveMaxCap?: number | 'uncapped';
  /** True only when user explicitly selected a cap/uncapped option in Final Settlement UI. */
  leaveMaxCapIsExplicit?: boolean;
}

/**
 * Safely parses stored Final Settlement preferences while keeping backward compatibility
 * with older `{ leaveMaxCap: 40 | 60 | 80 }` records (without forcing an undefined-cap
 * policy back onto a legacy auto-saved 40-day fallback).
 */
export function parsePersistedSettlementPrefs(raw: unknown): PersistedSettlementPrefs {
  if (!raw || typeof raw !== 'object') return {};
  const parsed = raw as Record<string, unknown>;
  const prefs: PersistedSettlementPrefs = {};

  if (
    parsed.workerCategory === 'permanent_monthly' ||
    parsed.workerCategory === 'permanent_other' ||
    parsed.workerCategory === 'temporary_monthly' ||
    parsed.workerCategory === 'temporary_other'
  ) {
    prefs.workerCategory = parsed.workerCategory;
  } else if (parsed.workerCategory === 'temporary') {
    prefs.workerCategory = 'temporary_monthly';
  }

  if (
    parsed.gratuityPolicy === 'statutory' ||
    parsed.gratuityPolicy === 'gratuity_auto' ||
    parsed.gratuityPolicy === 'gratuity_30' ||
    parsed.gratuityPolicy === 'gratuity_45'
  ) {
    prefs.gratuityPolicy = parsed.gratuityPolicy;
  }

  if (parsed.noticePayWageBase === 'basic_da' || parsed.noticePayWageBase === 'gross') {
    prefs.noticePayWageBase = parsed.noticePayWageBase;
  }

  if (
    parsed.leaveEncashmentWageBase === 'basic_da' ||
    parsed.leaveEncashmentWageBase === 'gross'
  ) {
    prefs.leaveEncashmentWageBase = parsed.leaveEncashmentWageBase;
  }

  if (parsed.leaveDivisor === 14 || parsed.leaveDivisor === 15 || parsed.leaveDivisor === 18) {
    prefs.leaveDivisor = parsed.leaveDivisor;
  }

  if (parsed.leaveMaxCap === 'uncapped' || parsed.leaveMaxCap === null) {
    prefs.leaveMaxCap = 'uncapped';
    prefs.leaveMaxCapIsExplicit = parsed.leaveMaxCapIsExplicit !== false;
  } else if (
    typeof parsed.leaveMaxCap === 'number' &&
    Number.isFinite(parsed.leaveMaxCap) &&
    parsed.leaveMaxCap > 0 &&
    parsed.leaveMaxCap <= 366
  ) {
    prefs.leaveMaxCap = Math.round(parsed.leaveMaxCap);
    if (typeof parsed.leaveMaxCapIsExplicit === 'boolean') {
      prefs.leaveMaxCapIsExplicit = parsed.leaveMaxCapIsExplicit;
    }
  }

  return prefs;
}

/**
 * Resolves the effective Final Settlement cap combining persisted UI preference
 * and authoritative `LeavePolicySettings`:
 * - Explicit user selection in Final Settlement (`leaveMaxCapIsExplicit === true`) wins.
 * - Legacy stored `40` without `leaveMaxCapIsExplicit` is NOT treated as an override when
 *   the policy's statutory cap is undefined (prevents old auto-written `40` fallback from persisting).
 * - Otherwise defers to `resolveSettlementEarnedLeaveCapFromPolicy(policy)`.
 */
export function resolveInitialSettlementLeaveCap(
  prefs: PersistedSettlementPrefs,
  policy?: Partial<
    Pick<
      LeavePolicySettings,
      'establishment_type' | 'worker_age_category' | 'earned_leave_max_cap' | 'earned_leave_max_cap_is_custom'
    >
  > | null
): ResolvedSettlementEarnedLeaveCap & { isExplicitUiOverride: boolean } {
  const fromPolicy = resolveSettlementEarnedLeaveCapFromPolicy(policy);

  if (prefs.leaveMaxCap !== undefined) {
    if (prefs.leaveMaxCap === 'uncapped') {
      if (prefs.leaveMaxCapIsExplicit === true) {
        return {
          capDays: null,
          source: fromPolicy.statutoryCap === null ? 'undefined' : 'custom',
          statutoryCap: fromPolicy.statutoryCap,
          isExplicitUiOverride: true,
        };
      }
      return {
        ...fromPolicy,
        isExplicitUiOverride: false,
      };
    }

    if (prefs.leaveMaxCapIsExplicit === true) {
      return {
        capDays: prefs.leaveMaxCap,
        source: prefs.leaveMaxCap === fromPolicy.statutoryCap ? 'statutory' : 'custom',
        statutoryCap: fromPolicy.statutoryCap,
        isExplicitUiOverride: true,
      };
    }

    // Legacy preference record without `leaveMaxCapIsExplicit`:
    // Do NOT allow an old auto-saved 40-day fallback to override an undefined-cap policy.
    if (prefs.leaveMaxCapIsExplicit === undefined) {
      if (fromPolicy.statutoryCap === null && prefs.leaveMaxCap === FACTORY_EARNED_LEAVE_CAP_DAYS) {
        return {
          ...fromPolicy,
          isExplicitUiOverride: false,
        };
      }
      if (fromPolicy.source === 'custom' || fromPolicy.source === 'legacy') {
        return {
          ...fromPolicy,
          isExplicitUiOverride: false,
        };
      }
      if (prefs.leaveMaxCap !== fromPolicy.statutoryCap) {
        return {
          capDays: prefs.leaveMaxCap,
          source: 'custom',
          statutoryCap: fromPolicy.statutoryCap,
          isExplicitUiOverride: true,
        };
      }
    }
  }

  return {
    ...fromPolicy,
    isExplicitUiOverride: false,
  };
}

export interface EarnedLeaveCalcParams {
  presentDays: number;
  takenAnnualLeaveDays?: number;
  divisor?: number;
  maxCapDays?: number | null;
  establishmentType?: EstablishmentType;
  ageCategory?: WorkerAgeCategory;
  referenceDateIso?: string;
  refusedLeaveDays?: number;
  grossEarnedDaysOverride?: number;
  segmentedAccrual?: SegmentedEarnedLeaveAccrual | null;
}

export interface EarnedLeaveCalcResult {
  presentDays: number;
  divisor: number;
  grossEarnedDays: number;
  takenDays: number;
  uncappedRemainingDays: number;
  remainingDays: number;
  cappedAtLimit: boolean;
  maxCapDays: number | null;
  statutoryCapDefined: boolean;
  refusedLeaveProtectedDays: number;
  effectiveCapWithRefused: number | null;
  segmentedAccrual?: SegmentedEarnedLeaveAccrual | null;
}

/**
 * Calculates Earned (Annual) Leave days from present workdays under Bangladesh Labour Act Sec. 117:
 * - Adult factory / commercial / shop / road transport rule (Sec. 117(1)): 1 day per 18 days worked (DEFAULT)
 * - Adolescent factory worker rule (Sec. 117(2)): 1:15 before 2026-04-10, 1:14 on/after 2026-04-10
 * - Ordinary accumulation cap under Sec. 117(5)/(6) resolved from establishmentType + ageCategory
 *   (adult factory/road transport = 40; tea/shop/commercial = 60; adolescent factory/tea = 60; shop/commercial = 80).
 *   NEVER falls back to a generic 60-day cap for adult factory workers.
 * - Formally refused leave under Sec. 117(7) is preserved separately beyond the ordinary cap.
 */
export function calculateEarnedLeaveFromAttendance(
  params: EarnedLeaveCalcParams
): EarnedLeaveCalcResult {
  const safePresent = Math.max(
    0,
    Math.floor(Number.isFinite(params.presentDays) ? params.presentDays : 0)
  );
  const safeTaken = Math.max(
    0,
    Number.isFinite(params.takenAnnualLeaveDays ?? 0) ? (params.takenAnnualLeaveDays ?? 0) : 0
  );
  const safeRefused = Math.max(
    0,
    Number.isFinite(params.refusedLeaveDays ?? 0) ? (params.refusedLeaveDays ?? 0) : 0
  );
  const est: EstablishmentType = params.establishmentType ?? 'factory';
  const ageCategory: WorkerAgeCategory = params.ageCategory ?? 'adult';

  const divisor =
    typeof params.divisor === 'number' && Number.isFinite(params.divisor) && params.divisor > 0
      ? Math.floor(params.divisor)
      : getDefaultAccrualDivisorForEstablishment(est, ageCategory, params.referenceDateIso);

  const statutoryCapDefined = isStatutoryEarnedLeaveCapDefined(est, ageCategory);
  const statutoryCapOrNull = getStatutoryEarnedLeaveCapOrNull(est, ageCategory);
  const maxCapDays: number | null =
    typeof params.maxCapDays === 'number' &&
    Number.isFinite(params.maxCapDays) &&
    params.maxCapDays > 0
      ? params.maxCapDays
      : params.maxCapDays === null
        ? null
        : statutoryCapOrNull;

  const grossEarnedDays =
    typeof params.grossEarnedDaysOverride === 'number' &&
    Number.isFinite(params.grossEarnedDaysOverride)
      ? Math.max(0, Math.floor(params.grossEarnedDaysOverride))
      : Math.floor(safePresent / divisor);
  const ordinaryRaw = roundCurrency(grossEarnedDays - safeTaken);
  const ordinaryPositive = Math.max(0, ordinaryRaw);
  const uncappedRemainingDays = Math.max(0, roundCurrency(ordinaryRaw + safeRefused));
  const cappedAtLimit = maxCapDays !== null && ordinaryRaw >= 0 && ordinaryPositive > maxCapDays;
  const cappedOrdinary = maxCapDays !== null ? Math.min(maxCapDays, ordinaryPositive) : ordinaryPositive;
  const remainingDays =
    ordinaryRaw >= 0
      ? roundCurrency(cappedOrdinary + safeRefused)
      : Math.max(0, roundCurrency(ordinaryRaw + safeRefused));
  const effectiveCapWithRefused =
    maxCapDays !== null ? roundCurrency(maxCapDays + safeRefused) : null;

  return {
    presentDays: safePresent,
    divisor,
    grossEarnedDays,
    takenDays: safeTaken,
    uncappedRemainingDays,
    remainingDays,
    cappedAtLimit,
    maxCapDays,
    statutoryCapDefined,
    refusedLeaveProtectedDays: safeRefused,
    effectiveCapWithRefused,
    segmentedAccrual: params.segmentedAccrual ?? null,
  };
}

export function estimateWorkedDaysFromTenure(joinDate: string, separationDate: string): number {
  const tenure = calculateServiceTenure(joinDate, separationDate);
  if (!tenure.isValid) return 0;
  // Standard RMG 26 working days/month (312/year) excluding weekly Fridays
  const fromYearsAndMonths = tenure.years * 312 + tenure.months * 26;
  const fromRemainderDays = Math.min(26, Math.round((tenure.days * 26) / 30));
  return Math.max(0, fromYearsAndMonths + fromRemainderDays);
}

export interface FinalSettlementInput {
  joinDate: string;
  separationDate: string;
  basicWage: number;
  dearnessAllowance?: number;
  grossSalary: number;
  hourlyOtRate: number;
  separationReason: SeparationReason;
  workerCategory?: WorkerCategory;
  noticeServedOrGiven: boolean;
  noticeServedDays?: number;
  noticePayWageBase?: SettlementWageBase;
  leaveEncashmentWageBase?: SettlementWageBase;
  gratuityPolicy: GratuityPolicy;
  unavailedEarnedLeaveDays: number;
  pendingWorkedDays: number;
  pendingOtHours: number;
  /** Optional historical OT pure pay override (preserving Phase 4 rate snapshots). */
  pendingOtAmountOverride?: number | null;
  pendingAllowances?: number;
  festivalBonusDue?: number;
  providentFundDue?: number;
  advanceDeduction?: number;
  otherDeduction?: number;
}

export interface FinalSettlementResult {
  isValidRange: boolean;
  tenure: ServiceTenure;
  statutoryCompletedYears: number;
  roundedUpBySixMonthRule: boolean;
  workerCategory: WorkerCategory;
  serviceBenefitEligible: boolean;
  serviceBenefitDaysPerYear: number;
  serviceBenefitAmount: number;
  dearnessAllowance: number;
  statutoryBasicBase: number;
  requiredNoticeDays: number;
  noticeServedDays: number;
  noticeShortfallDays: number;
  noticePayWageBase: SettlementWageBase;
  noticePayDays: number;
  noticePayAmount: number;
  resignationNoticeDeductionDays: number;
  resignationNoticeDeduction: number;
  leaveEncashmentWageBase: SettlementWageBase;
  leaveEncashmentDays: number;
  leaveEncashmentAmount: number;
  pendingWorkedDays: number;
  pendingWagesAmount: number;
  pendingOtHours: number;
  pendingOtAmount: number;
  pendingAllowances: number;
  festivalBonusDue: number;
  providentFundDue: number;
  advanceDeduction: number;
  otherDeduction: number;
  totalEarnings: number;
  totalDeductions: number;
  rawNetSettlement: number;
  deductionsExceedEarnings: boolean;
  netSettlement: number;
  paymentDeadlineWorkingDays: number;
  wagesPaymentDeadlineWorkingDays: number;
  legalSectionRef: string;
}

const LEGAL_SECTIONS: Record<SeparationReason, string> = {
  resignation: 'BLA (2026) Sec. 27(4), 30, 117 & 123(2)',
  retrenchment: 'BLA Sec. 20, 30, 117 & 123(2)',
  termination: 'BLA Sec. 26, 30, 117 & 123(2)',
  retirement: 'BLA Sec. 28, 30, 117 & 123(2)',
};

export function resolveRequiredNoticeDays(
  reason: SeparationReason,
  workerCategory: WorkerCategory = 'permanent_monthly'
): number {
  if (reason === 'retirement') return 0;
  if (reason === 'resignation') {
    if (workerCategory === 'temporary_other') return 14;
    if (workerCategory === 'temporary_monthly' || workerCategory === 'temporary') return 30;
    return 60;
  }
  if (reason === 'retrenchment') {
    return isTemporaryWorkerCategory(workerCategory) ? 0 : 30;
  }
  // Employer termination (Sec. 26)
  if (workerCategory === 'temporary_other') return 14;
  if (workerCategory === 'temporary_monthly' || workerCategory === 'temporary') return 30;
  if (workerCategory === 'permanent_other') return 60;
  return 120;
}

/**
 * Computes separation compensation / gratuity days per completed year:
 * - Statutory 2025/2026 Amended Sec. 27(4) (Resignation, min 1 year):
 *   1–3 yrs = 7 days/yr; >3–9 yrs = 15 days/yr; 10+ yrs = 30 days/yr
 * - Statutory Sec. 20 / 26 / 28 (Retrenchment, Termination, Retirement, min 1 year):
 *   30 days/yr
 * - Gratuity Auto (Sec. 2(10), min 1 year):
 *   <10 yrs = 30 days/yr; 10+ yrs = 45 days/yr (whichever is higher than statutory)
 */
function resolveDaysPerYear(params: {
  reason: SeparationReason;
  policy: GratuityPolicy;
  completedYears: number;
}): number {
  const { reason, policy, completedYears } = params;

  const statutoryDays =
    reason === 'resignation'
      ? completedYears >= 10
        ? 30
        : completedYears > 3
          ? 15
          : 7
      : 30;

  if (policy === 'gratuity_auto') {
    const gratuityDays = completedYears >= 10 ? 45 : 30;
    return Math.max(statutoryDays, gratuityDays);
  }
  if (policy === 'gratuity_45') {
    return Math.max(statutoryDays, 45);
  }
  if (policy === 'gratuity_30') {
    return Math.max(statutoryDays, 30);
  }
  return statutoryDays;
}

export function calculateFinalSettlement(input: FinalSettlementInput): FinalSettlementResult {
  const safeBasic = Math.max(0, Number.isFinite(input.basicWage) ? input.basicWage : 0);
  const safeDearness = Math.max(
    0,
    Number.isFinite(input.dearnessAllowance ?? 0) ? (input.dearnessAllowance ?? 0) : 0
  );
  const statutoryBasicBase = roundCurrency(safeBasic + safeDearness);

  const safeGross = Math.max(0, Number.isFinite(input.grossSalary) ? input.grossSalary : 0);
  const safeOtRate = Math.max(0, Number.isFinite(input.hourlyOtRate) ? input.hourlyOtRate : 0);
  const safeLeaveDays = Math.max(
    0,
    Number.isFinite(input.unavailedEarnedLeaveDays) ? input.unavailedEarnedLeaveDays : 0
  );
  const safeWorkedDays = Math.max(
    0,
    Math.min(365, Number.isFinite(input.pendingWorkedDays) ? input.pendingWorkedDays : 0)
  );
  const safeOtHours = Math.max(0, Number.isFinite(input.pendingOtHours) ? input.pendingOtHours : 0);
  const safeAllowances = Math.max(
    0,
    Number.isFinite(input.pendingAllowances ?? 0) ? (input.pendingAllowances ?? 0) : 0
  );
  const safeFestivalDue = Math.max(
    0,
    Number.isFinite(input.festivalBonusDue ?? 0) ? (input.festivalBonusDue ?? 0) : 0
  );
  const safeProvidentFund = Math.max(
    0,
    Number.isFinite(input.providentFundDue ?? 0) ? (input.providentFundDue ?? 0) : 0
  );
  const safeAdvance = Math.max(
    0,
    Number.isFinite(input.advanceDeduction ?? 0) ? (input.advanceDeduction ?? 0) : 0
  );
  const safeOtherDeduction = Math.max(
    0,
    Number.isFinite(input.otherDeduction ?? 0) ? (input.otherDeduction ?? 0) : 0
  );

  const workerCategory: WorkerCategory = input.workerCategory ?? 'permanent_monthly';
  const noticePayWageBase: SettlementWageBase =
    input.noticePayWageBase === 'gross' ? 'gross' : 'basic_da';
  const leaveEncashmentWageBase: SettlementWageBase =
    input.leaveEncashmentWageBase === 'basic_da' ? 'basic_da' : 'gross';

  const tenure = calculateServiceTenure(input.joinDate, input.separationDate);
  const isValidRange = tenure.isValid;

  // Under Bangladesh Labour Act (including 2025/2026 Amendments), 1+ year of permanent continuous service
  // triggers statutory exit benefit / gratuity.
  const serviceBenefitEligible =
    isValidRange && !isTemporaryWorkerCategory(workerCategory) && tenure.years >= 1;

  // Under BLA Sec. 2(65), once eligible, 6+ months in the final partial year counts as 1 full completed year.
  const roundedUpBySixMonthRule = serviceBenefitEligible && tenure.months >= 6;
  const statutoryCompletedYears = serviceBenefitEligible
    ? tenure.years + (roundedUpBySixMonthRule ? 1 : 0)
    : 0;

  const serviceBenefitDaysPerYear = serviceBenefitEligible
    ? resolveDaysPerYear({
        reason: input.separationReason,
        policy: input.gratuityPolicy,
        completedYears: statutoryCompletedYears,
      })
    : 0;

  const dailyBasic = statutoryBasicBase / 30;
  const dailyGross = safeGross / 30;

  const serviceBenefitAmount = serviceBenefitEligible
    ? roundCurrency(dailyBasic * serviceBenefitDaysPerYear * statutoryCompletedYears)
    : 0;

  const requiredNoticeDays = resolveRequiredNoticeDays(input.separationReason, workerCategory);
  const noticeServedDays = input.noticeServedOrGiven
    ? requiredNoticeDays
    : Math.max(
        0,
        Math.min(
          requiredNoticeDays,
          Math.round(Number.isFinite(input.noticeServedDays ?? 0) ? (input.noticeServedDays ?? 0) : 0)
        )
      );
  const noticeShortfallDays = Math.max(0, requiredNoticeDays - noticeServedDays);

  let noticePayDays = 0;
  let noticePayAmount = 0;
  let resignationNoticeDeductionDays = 0;
  let resignationNoticeDeduction = 0;

  if (isValidRange && noticeShortfallDays > 0) {
    if (input.separationReason === 'retrenchment' || input.separationReason === 'termination') {
      noticePayDays = noticeShortfallDays;
      const noticeRate = noticePayWageBase === 'gross' ? dailyGross : dailyBasic;
      noticePayAmount =
        noticePayDays === 30 && noticePayWageBase === 'gross'
          ? roundCurrency(safeGross)
          : roundCurrency(noticeRate * noticePayDays);
    } else if (input.separationReason === 'resignation') {
      resignationNoticeDeductionDays = noticeShortfallDays;
      // Under BLA Sec. 27, worker notice shortfall deduction is calculated on Basic + Dearness Allowance.
      resignationNoticeDeduction = roundCurrency(dailyBasic * resignationNoticeDeductionDays);
    }
  }

  // BLA Sec. 119 mandates full-time wages (excluding OT & bonus) for Earned Leave encashment;
  // factories paying Basic+DA only can toggle leaveEncashmentWageBase to 'basic_da'.
  const leaveDailyRate = leaveEncashmentWageBase === 'basic_da' ? dailyBasic : dailyGross;
  const leaveEncashmentAmount = roundCurrency(leaveDailyRate * safeLeaveDays);
  const pendingWagesAmount = roundCurrency(dailyGross * safeWorkedDays);
  const pendingOtAmount =
    typeof input.pendingOtAmountOverride === 'number' &&
    Number.isFinite(input.pendingOtAmountOverride) &&
    input.pendingOtAmountOverride >= 0
      ? roundCurrency(input.pendingOtAmountOverride)
      : roundCurrency(safeOtHours * safeOtRate);

  const totalEarnings = roundCurrency(
    serviceBenefitAmount +
      noticePayAmount +
      leaveEncashmentAmount +
      pendingWagesAmount +
      pendingOtAmount +
      safeAllowances +
      safeFestivalDue +
      safeProvidentFund
  );

  const totalDeductions = roundCurrency(
    safeAdvance + safeOtherDeduction + resignationNoticeDeduction
  );
  const rawNetSettlement = roundCurrency(totalEarnings - totalDeductions);
  const deductionsExceedEarnings = rawNetSettlement < 0;
  const netSettlement = roundCurrency(Math.max(0, rawNetSettlement));

  return {
    isValidRange,
    tenure,
    statutoryCompletedYears,
    roundedUpBySixMonthRule,
    workerCategory,
    serviceBenefitEligible,
    serviceBenefitDaysPerYear,
    serviceBenefitAmount,
    dearnessAllowance: roundCurrency(safeDearness),
    statutoryBasicBase,
    requiredNoticeDays,
    noticeServedDays,
    noticeShortfallDays,
    noticePayWageBase,
    noticePayDays,
    noticePayAmount,
    resignationNoticeDeductionDays,
    resignationNoticeDeduction,
    leaveEncashmentWageBase,
    leaveEncashmentDays: safeLeaveDays,
    leaveEncashmentAmount,
    pendingWorkedDays: safeWorkedDays,
    pendingWagesAmount,
    pendingOtHours: safeOtHours,
    pendingOtAmount,
    pendingAllowances: roundCurrency(safeAllowances),
    festivalBonusDue: roundCurrency(safeFestivalDue),
    providentFundDue: roundCurrency(safeProvidentFund),
    advanceDeduction: roundCurrency(safeAdvance),
    otherDeduction: roundCurrency(safeOtherDeduction),
    totalEarnings,
    totalDeductions,
    rawNetSettlement,
    deductionsExceedEarnings,
    netSettlement,
    paymentDeadlineWorkingDays: 30, // BLA Sec. 30 & Sec. 123(2) final F&F settlement & exit wages ceiling
    wagesPaymentDeadlineWorkingDays: 30, // BLA Sec. 123(2) post-termination unpaid wages ceiling (Sec. 123(1) is 7d for regular cycles)
    legalSectionRef: LEGAL_SECTIONS[input.separationReason],
  };
}

export interface UnpaidMonthReconciliation {
  monthYear: string;
  spanStart: string;
  spanEnd: string;
  spanCalendarDays: number;
  loggedWorkingDays: number;
  paidApprovedLeaveDays: number;
  paidWeeklyFridays: number;
  absentDays: number;
  payableDays: number;
  otHours: number;
  pureOtPay: number;
  snackNightPay: number;
  holidayDutyBonus: number;
  attendanceBonus: number;
  targetBonus: number;
  festivalBonus: number;
  advanceDeduction: number;
  otherDeduction: number;
  deductions: number;
}

export interface AppSettlementReconciliation {
  isValidRange: boolean;
  basicWage: number;
  dearnessAllowance: number;
  grossSalary: number;
  hourlyOtRate: number;
  lifetimeStats: {
    presentDays: number;
    totalOtHours: number;
    nightCount: number;
    snackCount: number;
    totalOtAndBillPay: number;
  };
  earnedLeave: {
    tenureEstimatedWorkedDays: number;
    appLoggedWorkedDays: number;
    hybridWorkedDays: number;
    approvedAnnualLeaveTakenDays: number;
    pendingAnnualLeaveDays: number;
    refusedLeaveDays: number;
    firstLoggedDate: string | null;
    segmentedAccrual: SegmentedEarnedLeaveAccrual | null;
  };
  unpaid: {
    unpaidMonths: UnpaidMonthReconciliation[];
    unpaidMonthCount: number;
    paidMonthsExcludedCount: number;
    separationMonthLocked: boolean;
    pendingWorkedDays: number;
    pendingPaidFridaysIncluded: number;
    pendingOtHours: number;
    pendingOtPurePay: number;
    hasHistoricalOtSnapshot: boolean;
    pendingAllowances: number;
    pendingFestivalBonus: number;
    pendingAdvanceDeduction: number;
    pendingOtherDeduction: number;
    pendingDeductions: number;
    attendanceBonusIncluded: number;
    holidayDutyBonusIncluded: number;
  };
}

function isoMonthListBetween(startIso: string, endIso: string): string[] {
  const start = parseIsoDateParts(startIso);
  const end = parseIsoDateParts(endIso);
  if (!start || !end) return [];
  if (compareIsoDates(endIso, startIso) < 0) return [];

  const result: string[] = [];
  let y = start.year;
  let m = start.month;
  while (y < end.year || (y === end.year && m <= end.month)) {
    result.push(`${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    if (result.length > 600) break;
  }
  return result;
}

function shiftIsoDateByDays(isoDate: string, deltaDays: number): string | null {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) return null;
  const dt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

function buildLeaveOccupancyInRange(
  leaves: LeaveRequest[],
  matchesOwner: (recordUserId: string | null | undefined) => boolean,
  rangeStart: string,
  rangeEnd: string,
  options?: {
    filterType?: LeaveRequest['leave_type'];
    excludeUnpaid?: boolean;
    statusMode?: 'active' | 'pending';
  }
) {
  const occupancy = createLeaveDayOccupancyMap();
  const statusMode = options?.statusMode ?? 'active';
  for (const lv of leaves) {
    if (!matchesOwner(lv.user_id)) continue;
    if (statusMode === 'pending') {
      if (lv.status !== 'pending') continue;
    } else if (!ACTIVE_LEAVE_STATUSES.has(lv.status)) {
      continue;
    }
    if (options?.filterType && lv.leave_type !== options.filterType) continue;
    if (options?.excludeUnpaid && lv.leave_type === 'unpaid') continue;
    const dates = expandLeaveDates(lv);
    if (dates.length === 0 || dates.length > 366) continue;
    const isSingleDay = dates.length === 1;
    for (const iso of dates) {
      if (compareIsoDates(iso, rangeStart) >= 0 && compareIsoDates(iso, rangeEnd) <= 0) {
        addLeaveDayOccupancy(occupancy, iso, lv.day_portion, isSingleDay);
      }
    }
  }
  return occupancy;
}

function enumerateActiveLeaveWeightsInRange(
  leaves: LeaveRequest[],
  matchesOwner: (recordUserId: string | null | undefined) => boolean,
  rangeStart: string,
  rangeEnd: string,
  options?: { filterType?: LeaveRequest['leave_type']; excludeUnpaid?: boolean }
): Map<string, number> {
  const occupancy = buildLeaveOccupancyInRange(leaves, matchesOwner, rangeStart, rangeEnd, {
    ...options,
    statusMode: 'active',
  });
  const weights = new Map<string, number>();
  for (const [iso, occ] of occupancy.entries()) {
    const w = getLeaveDayOccupancyWeight(occ);
    if (w > 0) weights.set(iso, w);
  }
  return weights;
}

/**
 * Reconciles ALL BetonHisab app data (profile, wage grade, attendance, Friday duties,
 * overtime & snack/night bills, approved/taken leaves, holiday events, and locked/unlocked paySlips)
 * strictly within [joinDate .. separationDate] for Final Settlement calculation.
 *
 * Key guarantees:
 * - Excludes `is_holiday_adjustment` compensatory off-days and OT-only duties from present day counts
 * - Excludes unpaid leaves (LWP) from paid leave days in unpaid-month reconciliation
 * - Excludes already-locked (paid) `paySlips` from unpaid arrears so paid salaries are never double-counted
 * - Supports multi-month unpaid arrears if prior months have logs without a locked PaySlip
 * - Includes earned Weekly Paid Off-days (configurable, default Friday) when active work is logged
 * - Computes hybrid pre-app tenure + exact app log worked days for Sec. 117 Earned Leave
 */
export function reconcileAppDataForSettlement(params: {
  userId?: string;
  joinDate: string;
  separationDate: string;
  profile: WorkerProfile;
  grade: Pick<WageGrade, 'basic_wage' | 'house_rent' | 'medical' | 'conveyance' | 'food'>;
  attendance: AttendanceRecord[];
  overtime: OvertimeRecord[];
  leaves: LeaveRequest[];
  paySlips: PaySlip[];
  holidayEvents?: HolidayEvent[];
  leaveAdjustments?: LeaveBalanceAdjustment[];
  establishmentType?: EstablishmentType;
  ageCategory?: WorkerAgeCategory;
  customElDivisor?: number | null;
  weeklyOffDay?: number;
}): AppSettlementReconciliation {
  const {
    userId = '',
    joinDate,
    separationDate,
    profile,
    grade,
    attendance,
    overtime,
    leaves,
    paySlips,
    holidayEvents = [],
    leaveAdjustments = [],
    establishmentType = 'factory',
    ageCategory = 'adult',
    customElDivisor = null,
    weeklyOffDay = DEFAULT_WEEKLY_OFF_DAY,
  } = params;

  const tenure = calculateServiceTenure(joinDate, separationDate);
  const isValidRange = tenure.isValid;

  const basicWage = Math.max(0, roundCurrency(grade.basic_wage));
  const { snackRate, nightRate, dearnessAllowance } = resolveAllowanceRates(profile);
  const gradeGross = calculateGrossFromGrade(grade);
  const grossSalary =
    typeof profile.base_salary === 'number' && profile.base_salary > 0
      ? roundCurrency(profile.base_salary)
      : gradeGross;
  const hourlyOtRate = calculateHourlyOtRate(basicWage, profile.custom_ot_rate, dearnessAllowance);

  const inRange = (isoDate: string): boolean => {
    if (!isValidRange || !parseIsoDateParts(isoDate)) return false;
    return compareIsoDates(isoDate, joinDate) >= 0 && compareIsoDates(isoDate, separationDate) <= 0;
  };

  const hasValidOwnerId = typeof userId === 'string' && userId.trim().length > 0;
  const ownerUserId = hasValidOwnerId ? userId.trim() : undefined;
  const matchesOwner = (recordUserId: string | null | undefined): boolean => {
    if (params.userId !== undefined && !hasValidOwnerId) return false;
    return belongsToOwner(recordUserId, ownerUserId);
  };

  const userAtt = dedupeAttendanceByDate(
    attendance.filter((a) => matchesOwner(a.user_id) && inRange(a.date)),
    { ownerUserId }
  );
  const userOt = dedupeOvertimeRecords(
    overtime.filter((o) => matchesOwner(o.user_id) && inRange(o.date)),
    { ownerUserId }
  );
  const userSlips = paySlips.filter((s) => matchesOwner(s.user_id));

  const attByMonth = new Map<string, AttendanceRecord[]>();
  const attDatesByMonth = new Set<string>();
  for (const a of userAtt) {
    const ym = a.date.slice(0, 7);
    const arr = attByMonth.get(ym) ?? [];
    arr.push(a);
    attByMonth.set(ym, arr);
    attDatesByMonth.add(ym);
  }

  const otByMonth = new Map<string, OvertimeRecord[]>();
  const otMonthsSet = new Set<string>();
  for (const o of userOt) {
    const ym = o.date.slice(0, 7);
    const arr = otByMonth.get(ym) ?? [];
    arr.push(o);
    otByMonth.set(ym, arr);
    otMonthsSet.add(ym);
  }

  const slipByMonth = new Map<string, PaySlip>();
  const lockedMonths = new Set<string>();
  const joinYm = joinDate.slice(0, 7);
  const sepYm = separationDate.slice(0, 7);

  for (const s of userSlips) {
    if (!isValidRange || s.month_year < joinYm || s.month_year > sepYm) continue;
    const isLocked = s.locked !== false;
    if (isLocked) {
      lockedMonths.add(s.month_year);
      slipByMonth.set(s.month_year, s);
    } else if (!lockedMonths.has(s.month_year)) {
      slipByMonth.set(s.month_year, s);
    }
  }

  // 1. Lifetime stats strictly inside tenure [joinDate .. separationDate]
  const otEntriesByDateAll = groupOvertimeByDate(userOt, { ownerUserId });
  const workingDateSet = new Set<string>();
  for (const a of userAtt) {
    if (
      a.status !== 'absent' &&
      !a.is_holiday_adjustment &&
      !isOvertimeOnlyDutyForDate(otEntriesByDateAll.get(a.date), a)
    ) {
      workingDateSet.add(a.date);
    }
  }
  let extraSlipPresentDays = 0;
  let extraSlipOtHours = 0;
  let extraSlipOtPay = 0;
  for (const s of slipByMonth.values()) {
    if (!attDatesByMonth.has(s.month_year) && typeof s.present_days === 'number') {
      extraSlipPresentDays += Math.max(0, s.present_days);
    }
    if (!otMonthsSet.has(s.month_year) && (s.ot_hours ?? 0) > 0) {
      extraSlipOtHours += Math.max(0, s.ot_hours ?? 0);
      extraSlipOtPay += Math.max(0, (s.ot_amount ?? 0) + (s.allowances ?? 0));
    }
  }

  const attByDateAll = new Map<string, AttendanceRecord>();
  for (const a of userAtt) {
    if (a.date) attByDateAll.set(a.date, a);
  }

  let otHoursTotal = 0;
  let otCombinedPay = 0;
  let snackCount = 0;
  let nightCount = 0;
  const lifetimeUsedPayableByDate = new Map<string, number>();
  for (const o of userOt) {
    const attForDate = attByDateAll.get(o.date);
    if (attForDate?.status === 'absent') continue;

    const rawHours = sanitizeNonNegativeNumber(o.hours, 0);
    const usedSoFar = lifetimeUsedPayableByDate.get(o.date) ?? 0;
    const remaining = Math.max(0, DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS - usedSoFar);
    const cappedHours = Math.min(remaining, rawHours);
    lifetimeUsedPayableByDate.set(o.date, usedSoFar + cappedHours);

    const resolved = resolveOvertimeEntryPurePay({
      hours: cappedHours,
      recordedHours: rawHours,
      hourlyOtRate,
      snackBill: o.snack_bill,
      nightBill: o.night_bill,
      storedCalculatedAmount: o.calculated_amount,
      snapshotHourlyOtRate: o.hourly_ot_rate,
      snapshotAllowancePay: o.allowance_pay,
      calculatedAmountIncludesAllowances: o.calculated_amount_includes_allowances,
      snackRate,
      nightRate,
    });
    otHoursTotal += rawHours;
    if (o.snack_bill) snackCount += 1;
    if (o.night_bill) nightCount += 1;
    otCombinedPay += resolved.combinedPay;
  }

  const lifetimeStats = {
    presentDays: workingDateSet.size + extraSlipPresentDays,
    totalOtHours: roundCurrency(otHoursTotal + extraSlipOtHours),
    nightCount,
    snackCount,
    totalOtAndBillPay: roundCurrency(otCombinedPay + extraSlipOtPay),
  };

  // 2. Earned Leave Reconciliation (within tenure)
  const tenureEstimatedWorkedDays = isValidRange
    ? estimateWorkedDaysFromTenure(joinDate, separationDate)
    : 0;
  const appLoggedWorkedDays = workingDateSet.size + extraSlipPresentDays;

  const annualActiveOcc = isValidRange
    ? buildLeaveOccupancyInRange(leaves, matchesOwner, joinDate, separationDate, {
        filterType: 'annual',
        statusMode: 'active',
      })
    : createLeaveDayOccupancyMap();
  const annualPendingOcc = isValidRange
    ? buildLeaveOccupancyInRange(leaves, matchesOwner, joinDate, separationDate, {
        filterType: 'annual',
        statusMode: 'pending',
      })
    : createLeaveDayOccupancyMap();

  let approvedAnnualLeaveTakenDays = 0;
  for (const occ of annualActiveOcc.values()) {
    approvedAnnualLeaveTakenDays += getLeaveDayOccupancyWeight(occ);
  }
  approvedAnnualLeaveTakenDays = roundCurrency(approvedAnnualLeaveTakenDays);
  const pendingAnnualLeaveDays = roundCurrency(
    countIncrementalOccupancyWeight(annualPendingOcc, annualActiveOcc)
  );

  const candidateFirstDates: string[] = [];
  for (const a of userAtt) candidateFirstDates.push(a.date);
  for (const o of userOt) candidateFirstDates.push(o.date);
  for (const s of slipByMonth.values()) candidateFirstDates.push(`${s.month_year}-01`);
  candidateFirstDates.sort(compareIsoDates);
  const firstLoggedDate = candidateFirstDates[0] ?? null;

  const joinParts = parseIsoDateParts(joinDate);
  const sepParts = parseIsoDateParts(separationDate);
  let refusedLeaveDays = 0;
  if (isValidRange && joinParts && sepParts) {
    for (const adj of leaveAdjustments) {
      if (!matchesOwner(adj.user_id)) continue;
      if (adj.leave_type !== 'annual' || adj.adjustment_type !== 'refused_leave_adjustment') continue;
      if (adj.leave_year < joinParts.year || adj.leave_year > sepParts.year) continue;
      if (adj.days > 0) refusedLeaveDays += adj.days;
    }
  }
  refusedLeaveDays = roundCurrency(refusedLeaveDays);

  const eligibleWorkedDates =
    isValidRange && (params.userId === undefined || hasValidOwnerId)
      ? collectEligibleWorkedDatesForEarnedLeave({
          attendance: userAtt,
          overtime: userOt,
          leaves,
          holidayEvents,
          joinDate,
          asOfDate: separationDate,
          weeklyOffDay,
          ownerUserId,
        })
      : [];
  const segmentedAccrual =
    eligibleWorkedDates.length > 0
      ? calculateSegmentedEarnedLeaveAccrual({
          eligibleWorkedDates,
          establishmentType,
          ageCategory,
          customDivisor: customElDivisor,
        })
      : null;

  let hybridWorkedDays = tenureEstimatedWorkedDays;
  if (isValidRange && appLoggedWorkedDays > 0 && firstLoggedDate) {
    const firstLogMonthStart = `${firstLoggedDate.slice(0, 7)}-01`;
    if (compareIsoDates(firstLogMonthStart, joinDate) <= 0) {
      hybridWorkedDays = appLoggedWorkedDays;
    } else {
      const dayBeforeFirstMonth = shiftIsoDateByDays(firstLogMonthStart, -1);
      const preAppEstimated =
        dayBeforeFirstMonth && compareIsoDates(dayBeforeFirstMonth, joinDate) >= 0
          ? estimateWorkedDaysFromTenure(joinDate, dayBeforeFirstMonth)
          : 0;
      hybridWorkedDays = preAppEstimated + appLoggedWorkedDays;
    }
  }

  // 3. Reconcile unpaid months inside [joinDate .. separationDate] (skipping locked PaySlips)
  // Exclude Unpaid Leave (LWP) from paidApprovedLeaveDays!
  const paidActiveLeaveWeights = isValidRange
    ? enumerateActiveLeaveWeightsInRange(leaves, matchesOwner, joinDate, separationDate, {
        excludeUnpaid: true,
      })
    : new Map<string, number>();
  const allActiveLeaveWeights = isValidRange
    ? enumerateActiveLeaveWeightsInRange(leaves, matchesOwner, joinDate, separationDate)
    : new Map<string, number>();

  const monthsInTenure = isValidRange ? isoMonthListBetween(joinDate, separationDate) : [];
  const unpaidMonths: UnpaidMonthReconciliation[] = [];
  let paidMonthsExcludedCount = 0;
  const separationMonthLocked = isValidRange ? lockedMonths.has(sepYm) : false;

  for (const ym of monthsInTenure) {
    const slip = slipByMonth.get(ym);
    if (lockedMonths.has(ym)) {
      paidMonthsExcludedCount += 1;
      continue;
    }

    const mAtt = dedupeAttendanceByDate(attByMonth.get(ym) ?? [], { ownerUserId });
    const mOt = otByMonth.get(ym) ?? [];
    const hasActivityOrUnlockedSlip =
      mAtt.length > 0 || mOt.length > 0 || (slip && slip.locked === false);
    if (!hasActivityOrUnlockedSlip) continue;

    const [yrNum, moNum] = ym.split('-').map(Number);
    const monthStart = `${ym}-01`;
    const monthEnd = `${ym}-${String(getDaysInMonth(yrNum, moNum)).padStart(2, '0')}`;
    const spanStart = compareIsoDates(joinDate, monthStart) > 0 ? joinDate : monthStart;
    const spanEnd = compareIsoDates(separationDate, monthEnd) < 0 ? separationDate : monthEnd;
    const isFullMonthSpan = spanStart === monthStart && spanEnd === monthEnd;
    const spanCalendarDays = isFullMonthSpan ? 30 : Math.min(30, countInclusiveDays(spanStart, spanEnd));

    const attByDate = new Map<string, AttendanceRecord>();
    for (const a of mAtt) {
      attByDate.set(a.date, a);
    }

    const absentDays = mAtt.filter((a) => a.status === 'absent').length;
    const otEntriesByDateMonth = groupOvertimeByDate(mOt, { ownerUserId });
    const loggedWorkingDays = mAtt.filter(
      (a) =>
        a.status !== 'absent' &&
        !a.is_holiday_adjustment &&
        !isOvertimeOnlyDutyForDate(otEntriesByDateMonth.get(a.date), a)
    ).length;

    let paidApprovedLeaveDays = 0;
    for (const [lvDate, weight] of paidActiveLeaveWeights.entries()) {
      if (
        lvDate.startsWith(ym) &&
        compareIsoDates(lvDate, spanStart) >= 0 &&
        compareIsoDates(lvDate, spanEnd) <= 0 &&
        !attByDate.has(lvDate)
      ) {
        paidApprovedLeaveDays += weight;
      }
    }
    paidApprovedLeaveDays = roundCurrency(paidApprovedLeaveDays);

    // Paid weekly off-days (default Friday) inside active work span [spanStart .. spanEnd]
    let paidWeeklyFridays = 0;
    const totalRawDays = countInclusiveDays(spanStart, spanEnd);
    const hasWorkDaysOrLeave = loggedWorkingDays + paidApprovedLeaveDays > 0;
    if (hasWorkDaysOrLeave) {
      for (let i = 0; i < totalRawDays; i++) {
        const dIso = shiftIsoDateByDays(spanStart, i);
        if (!dIso) continue;
        if (!isConfiguredWeeklyOffDate(dIso, weeklyOffDay)) continue;
        if (attByDate.has(dIso) || allActiveLeaveWeights.has(dIso)) continue;
        paidWeeklyFridays += 1;
      }
    }

    let payableDays = 0;
    if (loggedWorkingDays + paidApprovedLeaveDays > 0) {
      const maxAllowableInSpan = Math.max(0, spanCalendarDays - absentDays);
      payableDays = roundCurrency(
        Math.min(maxAllowableInSpan, loggedWorkingDays + paidApprovedLeaveDays + paidWeeklyFridays)
      );
      paidWeeklyFridays = roundCurrency(
        Math.max(0, payableDays - loggedWorkingDays - paidApprovedLeaveDays)
      );
    } else if (slip && slip.locked === false && (slip.present_days ?? 0) > 0) {
      payableDays = Math.min(30, Math.max(0, slip.present_days ?? 0));
    }

    // Overtime hours + historical pure OT pay + snack/night bills
    // (suppress absent days & enforce cumulative daily payable cap)
    let mOtHours = 0;
    let mPureOtPay = 0;
    let mSnackNightPay = 0;
    if (mOt.length > 0) {
      const monthUsedPayableByDate = new Map<string, number>();
      for (const o of mOt) {
        if (attByDate.get(o.date)?.status === 'absent') continue;

        const rawHours = sanitizeNonNegativeNumber(o.hours, 0);
        const usedSoFar = monthUsedPayableByDate.get(o.date) ?? 0;
        const remaining = Math.max(0, DEFAULT_MAX_PAYABLE_DAILY_OT_HOURS - usedSoFar);
        const cappedHours = Math.min(remaining, rawHours);
        monthUsedPayableByDate.set(o.date, usedSoFar + cappedHours);

        const resolvedOt = resolveOvertimeEntryPurePay({
          hours: cappedHours,
          recordedHours: rawHours,
          hourlyOtRate,
          snackBill: o.snack_bill,
          nightBill: o.night_bill,
          storedCalculatedAmount: o.calculated_amount,
          snapshotHourlyOtRate: o.hourly_ot_rate,
          snapshotAllowancePay: o.allowance_pay,
          calculatedAmountIncludesAllowances: o.calculated_amount_includes_allowances,
          snackRate,
          nightRate,
        });
        mOtHours += resolvedOt.hours;
        mPureOtPay += resolvedOt.pureOtPay;
        mSnackNightPay += resolvedOt.rowAllowances;
      }
    } else if (slip && slip.locked === false) {
      mOtHours = Math.max(0, slip.ot_hours ?? 0);
      mPureOtPay = Math.max(0, slip.ot_amount ?? 0);
      mSnackNightPay = Math.max(0, slip.allowances ?? 0);
    }

    const unadjustedHolidayDays = mAtt.filter((a) => isExtraWageHolidayDutyRecord(a)).length;
    const holidayDutyBonus = roundCurrency(((basicWage + dearnessAllowance) / 30) * unadjustedHolidayDays);

    const presentForBonus =
      mAtt.filter((a) => a.status === 'present' || a.status === 'friday_duty' || a.status === 'holiday_duty')
        .length || (slip && slip.locked === false ? (slip.present_days ?? 0) : 0);
    const attendanceBonusCount = Math.max(presentForBonus, loggedWorkingDays);

    const attendanceBonus =
      slip && slip.locked === false && typeof slip.attendance_bonus === 'number'
        ? Math.max(0, slip.attendance_bonus)
        : absentDays === 0 && attendanceBonusCount >= 26
          ? Math.max(0, profile.attendance_bonus)
          : 0;

    const targetBonus =
      slip && slip.locked === false
        ? Math.max(0, slip.target_bonus ?? 0)
        : absentDays === 0 && attendanceBonusCount >= 26
          ? Math.max(0, profile.target_bonus ?? 0)
          : 0;

    const festivalBonus =
      slip && slip.locked === false ? Math.max(0, slip.festival_bonus ?? 0) : 0;

    let advanceDeduction = 0;
    let otherDeduction = 0;
    if (slip && slip.locked === false) {
      const hasSplit =
        typeof slip.advance_deduction === 'number' || typeof slip.other_deduction === 'number';
      if (hasSplit) {
        advanceDeduction = Math.max(0, slip.advance_deduction ?? 0);
        otherDeduction = Math.max(0, slip.other_deduction ?? 0);
        const remainder = Math.max(0, (slip.deductions ?? 0) - (advanceDeduction + otherDeduction));
        otherDeduction = roundCurrency(otherDeduction + remainder);
      } else {
        otherDeduction = Math.max(0, slip.deductions ?? 0);
      }
    }
    const deductions = roundCurrency(advanceDeduction + otherDeduction);

    unpaidMonths.push({
      monthYear: ym,
      spanStart,
      spanEnd,
      spanCalendarDays,
      loggedWorkingDays,
      paidApprovedLeaveDays,
      paidWeeklyFridays,
      absentDays,
      payableDays: roundCurrency(payableDays),
      otHours: roundCurrency(mOtHours),
      pureOtPay: roundCurrency(mPureOtPay),
      snackNightPay: roundCurrency(mSnackNightPay),
      holidayDutyBonus,
      attendanceBonus: roundCurrency(attendanceBonus),
      targetBonus: roundCurrency(targetBonus),
      festivalBonus: roundCurrency(festivalBonus),
      advanceDeduction: roundCurrency(advanceDeduction),
      otherDeduction: roundCurrency(otherDeduction),
      deductions,
    });
  }

  const pendingWorkedDays = roundCurrency(
    unpaidMonths.reduce((sum, u) => sum + u.payableDays, 0)
  );
  const pendingPaidFridaysIncluded = unpaidMonths.reduce((sum, u) => sum + u.paidWeeklyFridays, 0);
  const pendingOtHours = roundCurrency(unpaidMonths.reduce((sum, u) => sum + u.otHours, 0));
  const pendingOtPurePay = roundCurrency(unpaidMonths.reduce((sum, u) => sum + u.pureOtPay, 0));
  const hasHistoricalOtSnapshot = unpaidMonths.some((u) => {
    const mOt = otByMonth.get(u.monthYear) ?? [];
    if (mOt.length > 0) {
      return mOt.some(
        (o) =>
          (typeof o.hourly_ot_rate === 'number' && o.hourly_ot_rate > 0) ||
          (typeof o.calculated_amount === 'number' && o.calculated_amount > 0)
      );
    }
    const slip = slipByMonth.get(u.monthYear);
    return Boolean(slip && slip.locked === false && (slip.ot_amount ?? 0) > 0);
  });
  const attendanceBonusIncluded = roundCurrency(
    unpaidMonths.reduce((sum, u) => sum + u.attendanceBonus, 0)
  );
  const holidayDutyBonusIncluded = roundCurrency(
    unpaidMonths.reduce((sum, u) => sum + u.holidayDutyBonus, 0)
  );
  const pendingAllowances = roundCurrency(
    unpaidMonths.reduce(
      (sum, u) => sum + u.snackNightPay + u.holidayDutyBonus + u.attendanceBonus + u.targetBonus,
      0
    )
  );
  const pendingFestivalBonus = roundCurrency(
    unpaidMonths.reduce((sum, u) => sum + u.festivalBonus, 0)
  );
  const pendingAdvanceDeduction = roundCurrency(
    unpaidMonths.reduce((sum, u) => sum + u.advanceDeduction, 0)
  );
  const pendingOtherDeduction = roundCurrency(
    unpaidMonths.reduce((sum, u) => sum + u.otherDeduction, 0)
  );
  const pendingDeductions = roundCurrency(pendingAdvanceDeduction + pendingOtherDeduction);

  return {
    isValidRange,
    basicWage,
    dearnessAllowance,
    grossSalary,
    hourlyOtRate,
    lifetimeStats,
    earnedLeave: {
      tenureEstimatedWorkedDays,
      appLoggedWorkedDays,
      hybridWorkedDays,
      approvedAnnualLeaveTakenDays,
      pendingAnnualLeaveDays,
      refusedLeaveDays,
      firstLoggedDate,
      segmentedAccrual,
    },
    unpaid: {
      unpaidMonths,
      unpaidMonthCount: unpaidMonths.length,
      paidMonthsExcludedCount,
      separationMonthLocked,
      pendingWorkedDays,
      pendingPaidFridaysIncluded,
      pendingOtHours,
      pendingOtPurePay,
      hasHistoricalOtSnapshot,
      pendingAllowances,
      pendingFestivalBonus,
      pendingAdvanceDeduction,
      pendingOtherDeduction,
      pendingDeductions,
      attendanceBonusIncluded,
      holidayDutyBonusIncluded,
    },
  };
}

export function formatSettlementShareText(params: {
  workerName: string;
  workerId: string;
  companyName: string;
  roleLabel?: string;
  genderLabel?: string;
  bloodGroup?: string;
  joinDate: string;
  separationDate: string;
  reasonLabel: string;
  result: FinalSettlementResult;
  language: LanguagePref;
  hiddenFields?: HiddenSettlementFields;
  lifetimeStats?: {
    presentDays: number;
    totalOtHours: number;
    nightCount: number;
    totalOtAndBillPay: number;
  };
}): string {
  const {
    workerName,
    workerId,
    companyName,
    roleLabel,
    genderLabel,
    bloodGroup,
    joinDate,
    separationDate,
    reasonLabel,
    result,
    language,
    hiddenFields = {},
    lifetimeStats,
  } = params;
  const tenureText =
    formatServiceTenure(joinDate, language, separationDate) ||
    (language === 'bn' ? '০ দিন' : '0 days');

  const safeName = maskCardValue(workerName, hiddenFields.name);
  const safeId = maskCardValue(workerId, hiddenFields.workerId);
  const safeFactory = maskCardValue(companyName, hiddenFields.factory);
  const safeJoin = maskCardValue(formatDateLocalized(joinDate, language), hiddenFields.joinDate);
  const safeExit = maskCardValue(
    formatDateLocalized(separationDate, language),
    hiddenFields.separationDate
  );
  const safeRole = roleLabel ? maskCardValue(roleLabel, hiddenFields.role) : null;
  const safeGender = genderLabel ? maskCardValue(genderLabel, hiddenFields.gender) : null;
  const safeBlood = bloodGroup ? maskCardValue(bloodGroup, hiddenFields.bloodGroup) : null;
  const maskBreak = (val: string) => maskCardValue(val, hiddenFields.breakdown);
  const safeNet = maskCardValue(
    formatCurrencyBDT(result.netSettlement, language, 0),
    hiddenFields.netSettlement
  );

  if (language === 'bn') {
    const lines = [
      `BetonHisab (বেতন হিসাব) — চূড়ান্ত পাওনা হিসাব (সংশোধিত শ্রম আইন ২০২৬)`,
      `নাম: ${safeName} (আইডি: ${safeId})`,
      `কারখানা: ${safeFactory}`,
      ...(safeRole ? [`পদবি / রোল: ${safeRole}`] : []),
      ...(safeGender || safeBlood
        ? [
            [
              safeGender ? `লিঙ্গ: ${safeGender}` : '',
              safeBlood ? `রক্তের গ্রুপ: ${safeBlood}` : '',
            ]
              .filter(Boolean)
              .join(' | '),
          ]
        : []),
      `যোগদান: ${safeJoin} | বিদায়: ${safeExit}`,
      `মোট চাকরিকাল: ${tenureText} (গণ্য বছর: ${formatNumberLocalized(result.statutoryCompletedYears, 'bn')} বছর)`,
      `ধরন: ${reasonLabel}`,
      ...(lifetimeStats
        ? [
            `লাইফটাইম রেকর্ড: উপস্থিতি ${maskCardValue(`${formatNumberLocalized(lifetimeStats.presentDays, 'bn')} দিন`, hiddenFields.lifetimePresent)} | ওটি ${maskCardValue(`${formatNumberLocalized(lifetimeStats.totalOtHours, 'bn', 1)} ঘণ্টা`, hiddenFields.lifetimeOtHours)} | নাইট ${maskCardValue(`${formatNumberLocalized(lifetimeStats.nightCount, 'bn')} টি`, hiddenFields.lifetimeNights)} | ওটি ও বিল আয় ${maskCardValue(formatCurrencyBDT(lifetimeStats.totalOtAndBillPay, 'bn', 0), hiddenFields.lifetimeOtPay)}`,
          ]
        : []),
      `----------------------------`,
      `সার্ভিস বেনিফিট / গ্র্যাচুইটি (${formatNumberLocalized(result.serviceBenefitDaysPerYear, 'bn')} দিন/বছর): ${maskBreak(formatCurrencyBDT(result.serviceBenefitAmount, 'bn', 0))}`,
      ...(result.noticePayAmount > 0
        ? [
            `নোটিশ পে (${formatNumberLocalized(result.noticePayDays, 'bn')} দিন): ${maskBreak(formatCurrencyBDT(result.noticePayAmount, 'bn', 0))}`,
          ]
        : []),
      `অব্যবহৃত ছুটি নগদায়ন (${formatNumberLocalized(result.leaveEncashmentDays, 'bn', 1)} দিন): ${maskBreak(formatCurrencyBDT(result.leaveEncashmentAmount, 'bn', 0))}`,
      `বকেয়া মজুরি (${formatNumberLocalized(result.pendingWorkedDays, 'bn')} দিন): ${maskBreak(formatCurrencyBDT(result.pendingWagesAmount, 'bn', 0))}`,
      `বকেয়া ওভারটাইম (${formatNumberLocalized(result.pendingOtHours, 'bn', 1)} ঘণ্টা): ${maskBreak(formatCurrencyBDT(result.pendingOtAmount, 'bn', 0))}`,
      ...(result.pendingAllowances > 0
        ? [
            `বকেয়া টিফিন/নাইট ও বোনাস: ${maskBreak(formatCurrencyBDT(result.pendingAllowances, 'bn', 0))}`,
          ]
        : []),
      ...(result.festivalBonusDue > 0
        ? [`বকেয়া উৎসব বোনাস: ${maskBreak(formatCurrencyBDT(result.festivalBonusDue, 'bn', 0))}`]
        : []),
      ...(result.providentFundDue > 0
        ? [
            `প্রভিডেন্ট ফান্ড (নিজ + মালিক): ${maskBreak(formatCurrencyBDT(result.providentFundDue, 'bn', 0))}`,
          ]
        : []),
      ...(result.totalDeductions > 0
        ? [`মোট কর্তন: ${maskBreak(`-${formatCurrencyBDT(result.totalDeductions, 'bn', 0)}`)}`]
        : []),
      `----------------------------`,
      `সর্বমোট প্রাপ্য (নিট): ${safeNet}`,
      ...(result.deductionsExceedEarnings
        ? [
            `সতর্কতা: মোট কর্তন মোট পাওনার চেয়ে বেশি (অসমন্বিত নিট হিসাব: ${maskBreak(formatCurrencyBDT(result.rawNetSettlement, 'bn', 0))})।`,
          ]
        : []),
      `আইনগত সময়সীমা: চাকরি অবসানে বকেয়া মজুরি ও সকল চূড়ান্ত পাওনা ৩০ কর্মদিবসের মধ্যে পরিশোধ বাধ্যতামূলক (ধারা ৩০ ও ধারা ১২৩(২); নিয়মিত মাসিক মজুরি ৭ কর্মদিবস — ধারা ১২৩(১))।`,
    ];
    return lines.join('\n');
  }

  const lines = [
    `BetonHisab — Final Settlement Estimate (Bangladesh Labour Act, Amended 2026)`,
    `Worker: ${safeName} (ID: ${safeId})`,
    `Factory: ${safeFactory}`,
    ...(safeRole ? [`Role: ${safeRole}`] : []),
    ...(safeGender || safeBlood
      ? [
          [safeGender ? `Gender: ${safeGender}` : '', safeBlood ? `Blood Group: ${safeBlood}` : '']
            .filter(Boolean)
            .join(' | '),
        ]
      : []),
    `Joined: ${safeJoin} | Separation: ${safeExit}`,
    `Tenure: ${tenureText} (Counted Years: ${result.statutoryCompletedYears} yrs)`,
    `Reason: ${reasonLabel}`,
    ...(lifetimeStats
      ? [
          `Lifetime Summary: Present ${maskCardValue(`${lifetimeStats.presentDays}d`, hiddenFields.lifetimePresent)} | OT ${maskCardValue(`${lifetimeStats.totalOtHours}h`, hiddenFields.lifetimeOtHours)} | Nights ${maskCardValue(`${lifetimeStats.nightCount}`, hiddenFields.lifetimeNights)} | OT & Bills ${maskCardValue(formatCurrencyBDT(lifetimeStats.totalOtAndBillPay, 'en', 0), hiddenFields.lifetimeOtPay)}`,
        ]
      : []),
    `----------------------------`,
    `Service Benefit / Gratuity (${result.serviceBenefitDaysPerYear}d/yr): ${maskBreak(formatCurrencyBDT(result.serviceBenefitAmount, 'en', 0))}`,
    ...(result.noticePayAmount > 0
      ? [
          `Notice Pay (${result.noticePayDays} days): ${maskBreak(formatCurrencyBDT(result.noticePayAmount, 'en', 0))}`,
        ]
      : []),
    `Earned Leave Encashment (${result.leaveEncashmentDays} days): ${maskBreak(formatCurrencyBDT(result.leaveEncashmentAmount, 'en', 0))}`,
    `Pending Salary (${result.pendingWorkedDays} days): ${maskBreak(formatCurrencyBDT(result.pendingWagesAmount, 'en', 0))}`,
    `Pending Overtime (${result.pendingOtHours} hrs): ${maskBreak(formatCurrencyBDT(result.pendingOtAmount, 'en', 0))}`,
    ...(result.pendingAllowances > 0
      ? [
          `Unpaid Snack/Night & Bonus: ${maskBreak(formatCurrencyBDT(result.pendingAllowances, 'en', 0))}`,
        ]
      : []),
    ...(result.festivalBonusDue > 0
      ? [`Due Festival Bonus: ${maskBreak(formatCurrencyBDT(result.festivalBonusDue, 'en', 0))}`]
      : []),
    ...(result.providentFundDue > 0
      ? [
          `Provident Fund (Own + Employer): ${maskBreak(formatCurrencyBDT(result.providentFundDue, 'en', 0))}`,
        ]
      : []),
    ...(result.totalDeductions > 0
      ? [`Total Deductions: ${maskBreak(`-${formatCurrencyBDT(result.totalDeductions, 'en', 0)}`)}`]
      : []),
    `----------------------------`,
    `Net Payable Settlement: ${safeNet}`,
    ...(result.deductionsExceedEarnings
      ? [
          `Note: Deductions exceed earnings (raw net balance: ${maskBreak(formatCurrencyBDT(result.rawNetSettlement, 'en', 0))}).`,
        ]
      : []),
    `Legal Deadline: All post-separation wages & final settlement dues are payable within 30 working days (Sec. 30 & Sec. 123(2); regular monthly wage cycle is 7 working days under Sec. 123(1)).`,
  ];
  return lines.join('\n');
}
