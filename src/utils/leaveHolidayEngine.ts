import type {
  AttendanceRecord,
  EstablishmentType,
  Gender,
  HolidayEvent,
  HolidayEventType,
  LeaveAccrualMethod,
  LeaveBalanceAdjustment,
  LeaveBalanceSnapshot,
  LeaveCategoryRule,
  LeaveDayPortion,
  LeavePolicySettings,
  LeaveRequest,
  LeaveStatus,
  LeaveType,
  OvertimeRecord,
  WorkerAgeCategory,
} from '../types/rmg';
import {
  calculateServiceTenure,
  compareIsoDates,
  countInclusiveDays,
  getTodayIsoDate,
  parseIsoDateParts,
} from './dateHelpers';
import {
  belongsToOwner,
  dedupeAttendanceByDate,
  groupOvertimeByDate,
  isGeneralDutyRecord,
  isOvertimeOnlyDutyForDate,
  isValidIsoDateString,
} from './fridayDutyEngine';

export const ACTIVE_LEAVE_STATUSES: ReadonlySet<LeaveStatus> = new Set([
  'approved',
  'taken',
  'partially_taken',
]);

export const NON_DEDUCTING_LEAVE_STATUSES: ReadonlySet<LeaveStatus> = new Set([
  'draft',
  'rejected',
  'cancelled',
]);

export const UNPAID_LEAVE_TYPES: ReadonlySet<LeaveType> = new Set(['unpaid']);

export const DEFAULT_WEEKLY_OFF_DAY = 5; // Friday (0=Sun ... 5=Fri, 6=Sat)

export function createDefaultLeavePolicySettings(): LeavePolicySettings {
  return {
    establishment_type: 'factory',
    worker_age_category: 'adult',
    weekly_off_day: DEFAULT_WEEKLY_OFF_DAY,
    earned_leave_divisor: 18,
    earned_leave_max_cap: 40,
    earned_leave_divisor_is_custom: false,
    earned_leave_max_cap_is_custom: false,
    maternity_entitlement_days: 120,
    festival_holiday_entitlement_days: 13,
    reserve_pending_balance: false,
    allow_intentional_overlap: false,
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

/**
 * Authoritative baseline statutory leave & holiday rules mapped against
 * Bangladesh Labour Act, 2006 and 2025/2026 Amendment updates.
 * Rules whose exact Gazette/DIFE text could not be fetched directly are explicitly
 * marked `secondary_verified_pending_gazette` or `unverified` and remain user-configurable.
 */
export const STATUTORY_LEAVE_RULE_DEFAULTS: LeaveCategoryRule[] = [
  {
    id: 'rule-casual-2006',
    leave_type: 'casual',
    label_en: 'Casual Leave (CL)',
    label_bn: 'নৈমিত্তিক ছুটি (CL)',
    source_type: 'statutory',
    is_paid: true,
    annual_entitlement: 10,
    accrual_method: 'fixed_annual',
    accrual_rate: 10,
    min_service_months: 0,
    carry_forward_allowed: false,
    max_accumulation: 10,
    encashment_eligible: false,
    requires_medical_doc: false,
    partial_day_allowed: true,
    effective_from: '2006-10-11',
    effective_to: null,
    is_active: true,
    establishment_types: ['factory', 'commercial_industrial', 'shop', 'road_transport', 'newspaper'],
    legal_source: 'Bangladesh Labour Act, 2006',
    legal_section: 'Sec. 115',
    verification_status: 'secondary_verified_pending_gazette',
    verification_note_en: '10 paid days per calendar year; does not carry forward. Tea plantation workers excluded under Sec. 115.',
    verification_note_bn: 'প্রতি পঞ্জিকা বর্ষে ১০ দিন সবেতন; পরবর্তী বছরে জমা হয় না। চা-বাগান শ্রমিকরা ধারা ১১৫ থেকে বাদ।',
  },
  {
    id: 'rule-sick-2006',
    leave_type: 'sick',
    label_en: 'Sick Leave (SL)',
    label_bn: 'অসুস্থতাজনিত ছুটি (SL)',
    source_type: 'statutory',
    is_paid: true,
    annual_entitlement: 14,
    accrual_method: 'fixed_annual',
    accrual_rate: 14,
    min_service_months: 0,
    carry_forward_allowed: false,
    max_accumulation: 14,
    encashment_eligible: false,
    requires_medical_doc: true,
    partial_day_allowed: true,
    effective_from: '2006-10-11',
    effective_to: null,
    is_active: true,
    establishment_types: ['factory', 'commercial_industrial', 'shop', 'road_transport', 'tea_plantation'],
    legal_source: 'Bangladesh Labour Act, 2006',
    legal_section: 'Sec. 116',
    verification_status: 'secondary_verified_pending_gazette',
    verification_note_en: '14 paid days per calendar year; medical certificate from a registered practitioner is generally required. Does not carry forward.',
    verification_note_bn: 'প্রতি পঞ্জিকা বর্ষে ১৪ দিন সবেতন; সাধারণত নিবন্ধিত চিকিৎসকের সনদ প্রয়োজন। পরবর্তী বছরে জমা হয় না।',
  },
  {
    id: 'rule-annual-2006',
    leave_type: 'annual',
    label_en: 'Earned / Annual Leave (EL)',
    label_bn: 'অর্জিত / বাৎসরিক ছুটি (EL)',
    source_type: 'statutory',
    is_paid: true,
    annual_entitlement: 0,
    accrual_method: 'per_workday',
    accrual_rate: 18,
    min_service_months: 12,
    carry_forward_allowed: true,
    max_accumulation: 40,
    encashment_eligible: true,
    requires_medical_doc: false,
    partial_day_allowed: true,
    effective_from: '2006-10-11',
    effective_to: null,
    is_active: true,
    establishment_types: ['factory', 'commercial_industrial', 'shop', 'road_transport', 'tea_plantation', 'newspaper'],
    legal_source: 'Bangladesh Labour Act, 2006 (Sec. 117(1) Adult / Sec. 117(2) Adolescent)',
    legal_section: 'Sec. 117 & Sec. 119',
    verification_status: 'secondary_verified_pending_gazette',
    verification_note_en: 'Adult workers (Sec. 117(1)): 1 day per 18 workdays (factory/commercial/shop/road transport), 1:22 (tea plantation), 1:11 (newspaper) after 1 year continuous service. Ordinary cap (Sec. 117(5)): 40d (factory/road transport), 60d (tea/shop/commercial/industrial); newspaper/custom configurable. Adolescent workers (Sec. 117(2)): select adolescent category in Policy Settings (1:14/1:15 factory, 1:14 commercial/shop, 1:18 tea; caps 60d/80d). Refused leave (Sec. 117(7)) is preserved beyond the ordinary cap.',
    verification_note_bn: 'প্রাপ্তবয়স্ক শ্রমিক (ধারা ১১৭(১)): ১ বছর চাকরির পর প্রতি ১৮ কর্মদিবসে ১ দিন (কারখানা/বাণিজ্যিক/দোকান/পরিবহন), চা-বাগান ১:২২, সংবাদপত্র ১:১১। সাধারণ সীমা (ধারা ১১৭(৫)): ৪০ দিন (কারখানা/পরিবহন), ৬০ দিন (চা-বাগান/দোকান/বাণিজ্যিক/শিল্প); সংবাদপত্র/কাস্টম পরিবর্তনযোগ্য। কিশোর শ্রমিক (ধারা ১১৭(২)): নীতি সেটিংস থেকে আলাদাভাবে নির্বাচনযোগ্য (কারখানা ১:১৪/১:১৫, দোকান/বাণিজ্যিক ১:১৪, চা-বাগান ১:১৮; সীমা ৬০/৮০ দিন)। না-মঞ্জুরকৃত ছুটি (ধারা ১১৭(৭)) সাধারণ সীমার বাইরে সংরক্ষিত থাকে।',
  },
  {
    id: 'rule-maternity-2026',
    leave_type: 'maternity',
    label_en: 'Maternity Leave (ML)',
    label_bn: 'মাতৃত্বকালীন ছুটি (ML)',
    source_type: 'statutory',
    is_paid: true,
    annual_entitlement: 120,
    accrual_method: 'fixed_annual',
    accrual_rate: 120,
    min_service_months: 6,
    carry_forward_allowed: false,
    max_accumulation: 120,
    encashment_eligible: false,
    requires_medical_doc: true,
    partial_day_allowed: false,
    effective_from: '2025-11-17',
    effective_to: null,
    is_active: true,
    establishment_types: ['factory', 'commercial_industrial', 'shop', 'road_transport', 'tea_plantation', 'newspaper'],
    legal_source: 'Bangladesh Labour (Amendment) Ordinance, 2025 / Act 2026',
    legal_section: 'Sec. 46',
    verification_status: 'secondary_verified_pending_gazette',
    verification_note_en: 'Extended from 112 days (16 weeks) to 120 days (60 pre-natal + 60 post-natal) for eligible female workers with 6+ months service. Legacy 112-day rule remains configurable for pre-amendment or transition policies.',
    verification_note_bn: '২০২৫/২০২৬ সংশোধনীতে যোগ্য নারী শ্রমিকদের (কমপক্ষে ৬ মাস চাকরি) মাতৃত্বকালীন ছুটি ১১২ দিন থেকে বাড়িয়ে ১২০ দিন (৬০+৬০) করা হয়েছে। পুরোনো ১১২ দিনের নিয়ম প্রয়োজনে পরিবর্তনযোগ্য।',
  },
  {
    id: 'rule-maternity-legacy',
    leave_type: 'maternity',
    label_en: 'Maternity Leave (ML)',
    label_bn: 'মাতৃত্বকালীন ছুটি (ML)',
    source_type: 'statutory',
    is_paid: true,
    annual_entitlement: 112,
    accrual_method: 'fixed_annual',
    accrual_rate: 112,
    min_service_months: 6,
    carry_forward_allowed: false,
    max_accumulation: 112,
    encashment_eligible: false,
    requires_medical_doc: true,
    partial_day_allowed: false,
    effective_from: '2006-10-11',
    effective_to: '2025-11-16',
    is_active: true,
    establishment_types: ['factory', 'commercial_industrial', 'shop', 'road_transport', 'tea_plantation', 'newspaper'],
    legal_source: 'Bangladesh Labour Act, 2006 (Pre-2025 Amendment)',
    legal_section: 'Sec. 46',
    verification_status: 'secondary_verified_pending_gazette',
    verification_note_en: 'Pre-amendment statutory rule: 16 weeks (112 days) — 8 weeks before and 8 weeks after delivery.',
    verification_note_bn: 'সংশোধন-পূর্ব নিয়ম: ১৬ সপ্তাহ (১১২ দিন) — প্রসবের আগে ৮ সপ্তাহ ও পরে ৮ সপ্তাহ।',
  },
  {
    id: 'rule-festival-2026',
    leave_type: 'festival_holiday',
    label_en: 'Festival Holiday (FH)',
    label_bn: 'উৎসব ছুটি (FH)',
    source_type: 'statutory',
    is_paid: true,
    annual_entitlement: 13,
    accrual_method: 'fixed_annual',
    accrual_rate: 13,
    min_service_months: 0,
    carry_forward_allowed: false,
    max_accumulation: 13,
    encashment_eligible: false,
    requires_medical_doc: false,
    partial_day_allowed: false,
    effective_from: '2025-11-17',
    effective_to: null,
    is_active: true,
    establishment_types: ['factory', 'commercial_industrial', 'shop', 'road_transport', 'tea_plantation', 'newspaper'],
    legal_source: 'Bangladesh Labour (Amendment) Ordinance, 2025 / Act 2026',
    legal_section: 'Sec. 118(1)',
    verification_status: 'secondary_verified_pending_gazette',
    verification_note_en: 'Increased from 11 to at least 13 paid festival holidays per calendar year. Working on a festival holiday triggers separate festival compensation.',
    verification_note_bn: 'সংশোধনী অনুযায়ী বছরে ন্যূনতম সবেতন উৎসব ছুটি ১১ দিন থেকে বাড়িয়ে ১৩ দিন করা হয়েছে। উৎসব ছুটিতে ডিউটি করলে আলাদা ক্ষতিপূরণ প্রযোজ্য।',
  },
  {
    id: 'rule-festival-legacy',
    leave_type: 'festival_holiday',
    label_en: 'Festival Holiday (FH)',
    label_bn: 'উৎসব ছুটি (FH)',
    source_type: 'statutory',
    is_paid: true,
    annual_entitlement: 11,
    accrual_method: 'fixed_annual',
    accrual_rate: 11,
    min_service_months: 0,
    carry_forward_allowed: false,
    max_accumulation: 11,
    encashment_eligible: false,
    requires_medical_doc: false,
    partial_day_allowed: false,
    effective_from: '2006-10-11',
    effective_to: '2025-11-16',
    is_active: true,
    establishment_types: ['factory', 'commercial_industrial', 'shop', 'road_transport', 'tea_plantation', 'newspaper'],
    legal_source: 'Bangladesh Labour Act, 2006 (Pre-2025 Amendment)',
    legal_section: 'Sec. 118(1)',
    verification_status: 'secondary_verified_pending_gazette',
    verification_note_en: 'Pre-amendment minimum 11 paid festival holidays per calendar year.',
    verification_note_bn: 'সংশোধন-পূর্ব বছরে ন্যূনতম ১১ দিন সবেতন উৎসব ছুটি।',
  },
  {
    id: 'rule-cwh-2006',
    leave_type: 'compensatory_weekly_holiday',
    label_en: 'Compensatory Weekly Holiday (CWH)',
    label_bn: 'ক্ষতিপূরণমূলক সাপ্তাহিক ছুটি (CWH)',
    source_type: 'statutory',
    is_paid: true,
    annual_entitlement: 0,
    accrual_method: 'manual',
    accrual_rate: 0,
    min_service_months: 0,
    carry_forward_allowed: false,
    max_accumulation: 30,
    encashment_eligible: false,
    requires_medical_doc: false,
    partial_day_allowed: false,
    effective_from: '2006-10-11',
    effective_to: null,
    is_active: true,
    establishment_types: ['factory', 'commercial_industrial', 'shop', 'road_transport'],
    legal_source: 'Bangladesh Labour Act, 2006',
    legal_section: 'Sec. 103 & Sec. 104',
    verification_status: 'secondary_verified_pending_gazette',
    verification_note_en: 'Compensatory holiday of equal duration when exempted from a weekly holiday. Distinct from Alternative Holiday linked to Friday General Duty.',
    verification_note_bn: 'সাপ্তাহিক ছুটি থেকে অব্যাহতি দেওয়া হলে সমসংখ্যক ক্ষতিপূরণমূলক ছুটি প্রাপ্য। এটি জেনারেল ডিউটির বিকল্প ছুটি থেকে আলাদা।',
  },
  {
    id: 'rule-unpaid-policy',
    leave_type: 'unpaid',
    label_en: 'Leave Without Pay (LWP)',
    label_bn: 'বিনা বেতনে ছুটি (LWP)',
    source_type: 'company_policy',
    is_paid: false,
    annual_entitlement: 0,
    accrual_method: 'company_defined',
    accrual_rate: 0,
    min_service_months: 0,
    carry_forward_allowed: false,
    max_accumulation: 365,
    encashment_eligible: false,
    requires_medical_doc: false,
    partial_day_allowed: true,
    effective_from: '2006-10-11',
    effective_to: null,
    is_active: true,
    establishment_types: ['factory', 'commercial_industrial', 'shop', 'road_transport', 'tea_plantation', 'newspaper', 'custom'],
    legal_source: 'Company Policy',
    legal_section: 'N/A',
    verification_status: 'company_policy',
    verification_note_en: 'Unpaid leave approved by the employer. Deducted once from payroll and excluded from earned-leave worked days.',
    verification_note_bn: 'কর্তৃপক্ষ কর্তৃক অনুমোদিত বিনা বেতনে ছুটি। বেতন থেকে একবার কর্তন হয় এবং অর্জিত ছুটির কর্মদিবসে গণ্য হয় না।',
  },
];

/**
 * Effective date for Bangladesh Labour (Amendment) Act, 2026 (Act No. 43 of 2026)
 * adolescent factory Earned Leave divisor change (1:15 pre-amendment -> 1:14 on/after).
 */
export const ADOLESCENT_FACTORY_EL_AMENDMENT_DATE = '2026-04-10';

/**
 * Authoritative statutory Earned Leave accrual divisor under BLA Sec. 117(1) (adult)
 * and Sec. 117(2) (adolescent). Defaults strictly to 'adult' so adult workers are never
 * silently given the adolescent rate.
 *
 * Date-aware rule for adolescent factory workers:
 * - Strictly before 2026-04-10 (when valid referenceDateIso is supplied): 1:15 (BLA 2006 Sec. 117(2))
 * - On or after 2026-04-10 (or current-rule default): 1:14 (2026 amendment reference, editable)
 */
export function getDefaultAccrualDivisorForEstablishment(
  establishmentType: EstablishmentType,
  ageCategory: WorkerAgeCategory = 'adult',
  referenceDateIso?: string
): number {
  if (ageCategory === 'adolescent') {
    switch (establishmentType) {
      case 'factory': {
        if (
          referenceDateIso &&
          isValidIsoDateString(referenceDateIso) &&
          compareIsoDates(referenceDateIso, ADOLESCENT_FACTORY_EL_AMENDMENT_DATE) < 0
        ) {
          return 15; // Pre-2026-04-10 BLA 2006 Sec. 117(2) adolescent factory divisor
        }
        return 14; // On/after 2026-04-10 Act No. 43 of 2026 reference (editable)
      }
      case 'commercial_industrial':
      case 'shop':
        return 14; // Sec. 117(2)(b)
      case 'tea_plantation':
        return 18; // Sec. 117(2)(c)
      case 'newspaper':
        return 11;
      case 'road_transport':
      case 'custom':
      default:
        return 18;
    }
  }

  switch (establishmentType) {
    case 'tea_plantation':
      return 22; // Sec. 117(1)(b)
    case 'newspaper':
      return 11; // Sec. 117(1)(c)
    case 'factory':
    case 'commercial_industrial':
    case 'shop':
    case 'road_transport':
    case 'custom':
    default:
      return 18; // Sec. 117(1)(a)
  }
}

/**
 * Returns the statutory ordinary Earned Leave cap under BLA Sec. 117(5)/(6), or `null` when
 * the Act does not prescribe a fixed statutory cap for that establishment/age combination
 * (e.g., newspaper, custom, or adolescent road transport).
 */
export function getStatutoryEarnedLeaveCapOrNull(
  establishmentType: EstablishmentType,
  ageCategory: WorkerAgeCategory = 'adult'
): number | null {
  if (ageCategory === 'adolescent') {
    switch (establishmentType) {
      case 'factory':
      case 'tea_plantation':
        return 60; // Sec. 117(6)(a)
      case 'commercial_industrial':
      case 'shop':
        return 80; // Sec. 117(6)(b)
      case 'road_transport':
      case 'newspaper':
      case 'custom':
      default:
        return null;
    }
  }

  switch (establishmentType) {
    case 'factory':
    case 'road_transport':
      return 40; // Sec. 117(5)(a)
    case 'tea_plantation':
    case 'shop':
    case 'commercial_industrial':
      return 60; // Sec. 117(5)(b)
    case 'newspaper':
    case 'custom':
    default:
      return null;
  }
}

/**
 * Returns true when BLA Sec. 117(5)/(6) explicitly prescribes a statutory ordinary EL cap.
 * Newspaper, custom, and adolescent road transport require user/policy confirmation rather than a guessed cap.
 */
export function isStatutoryEarnedLeaveCapDefined(
  establishmentType: EstablishmentType,
  ageCategory: WorkerAgeCategory = 'adult'
): boolean {
  return getStatutoryEarnedLeaveCapOrNull(establishmentType, ageCategory) !== null;
}

/**
 * Legacy numeric fallback helper for established statutory caps under BLA Sec. 117(5) (adult)
 * and Sec. 117(6) (adolescent).
 * IMPORTANT: This helper is NOT authoritative for whether a statutory cap exists because it
 * returns 40 as a legacy numeric fallback for undefined-cap combinations.
 * Callers MUST use `getStatutoryEarnedLeaveCapOrNull()` (or `resolveEarnedLeaveCapDraftForPolicy()`)
 * to determine statutory cap existence and avoid fabricating a 40-day statutory default.
 */
export function getDefaultEarnedLeaveCapForEstablishment(
  establishmentType: EstablishmentType,
  ageCategory: WorkerAgeCategory = 'adult'
): number {
  if (ageCategory === 'adolescent') {
    switch (establishmentType) {
      case 'factory':
      case 'tea_plantation':
        return 60; // Sec. 117(6)(a)
      case 'commercial_industrial':
      case 'shop':
        return 80; // Sec. 117(6)(b)
      case 'road_transport':
      case 'newspaper':
      case 'custom':
      default:
        return 40;
    }
  }

  switch (establishmentType) {
    case 'factory':
    case 'road_transport':
      return 40; // Sec. 117(5)(a)
    case 'tea_plantation':
    case 'shop':
    case 'commercial_industrial':
      return 60; // Sec. 117(5)(b)
    case 'newspaper':
    case 'custom':
    default:
      return 40; // Legacy fallback only; getStatutoryEarnedLeaveCapOrNull() returns null
  }
}

/**
 * Safe, idempotent policy normalizer when loading persisted or legacy LeavePolicySettings.
 * - Never overwrites an explicit user-configured custom divisor/cap (`*_is_custom === true`).
 * - Syncs system-default policies (`*_is_custom === false`) to the authoritative statutory rule.
 * - Preserves legacy rows (`*_is_custom === undefined`) untouched so a user's past choice is never
 *   silently replaced; exposes `needsElDefaultReview` if a legacy adult factory row holds 14.
 */
export function normalizeLoadedLeavePolicy(
  raw?: Partial<LeavePolicySettings> | null,
  referenceDateIso?: string
): LeavePolicySettings {
  const defaults = createDefaultLeavePolicySettings();
  if (!raw) return defaults;

  const normalizeTriState = (v: unknown): boolean | null | undefined =>
    v === true ? true : v === false ? false : v === null ? null : undefined;

  const merged: LeavePolicySettings = {
    ...defaults,
    ...raw,
    worker_age_category: raw.worker_age_category === 'adolescent' ? 'adolescent' : 'adult',
    earned_leave_divisor_is_custom: normalizeTriState(raw.earned_leave_divisor_is_custom),
    earned_leave_max_cap_is_custom: normalizeTriState(raw.earned_leave_max_cap_is_custom),
  };

  const ageCategory = merged.worker_age_category ?? 'adult';
  const est = merged.establishment_type ?? 'factory';

  if (merged.earned_leave_divisor_is_custom === false) {
    merged.earned_leave_divisor = getDefaultAccrualDivisorForEstablishment(
      est,
      ageCategory,
      referenceDateIso
    );
  }
  if (merged.earned_leave_max_cap_is_custom === false) {
    const statutoryCap = getStatutoryEarnedLeaveCapOrNull(est, ageCategory);
    if (statutoryCap !== null) {
      merged.earned_leave_max_cap = statutoryCap;
    }
  }

  return merged;
}

export interface ResolvedEarnedLeaveCapDraft {
  /** UI input string: '' when statutory cap is null and no custom/legacy cap is active. */
  capInput: string;
  /** Tri-state provenance for `earned_leave_max_cap_is_custom`. */
  capIsCustom: boolean | null | undefined;
  /** Authoritative statutory cap from `getStatutoryEarnedLeaveCapOrNull()`, or `null` when undefined. */
  statutoryCap: number | null;
}

/**
 * Authoritative helper for hydrating or transitioning the Earned Leave ordinary-cap draft state.
 * Uses `getStatutoryEarnedLeaveCapOrNull()` as the sole authority for statutory caps.
 * Never assigns 40 as a statutory default for undefined-cap combinations and always preserves
 * explicit custom caps (`true`) and legacy/unknown values (`null` / `undefined`).
 */
export function resolveEarnedLeaveCapDraftForPolicy(params: {
  establishmentType: EstablishmentType;
  ageCategory: WorkerAgeCategory;
  currentCapInput: string | number | null | undefined;
  currentCapIsCustom: boolean | null | undefined;
  mode: 'hydrate' | 'transition';
}): ResolvedEarnedLeaveCapDraft {
  const { establishmentType, ageCategory, currentCapInput, currentCapIsCustom, mode } = params;
  const statutoryCap = getStatutoryEarnedLeaveCapOrNull(establishmentType, ageCategory);
  const rawText =
    currentCapInput === null || currentCapInput === undefined ? '' : String(currentCapInput).trim();
  const parsed = rawText === '' ? NaN : Number(rawText);
  const hasValidPositive = Number.isFinite(parsed) && parsed > 0;
  const cleanPositiveText = hasValidPositive ? String(Math.round(parsed)) : '';

  if (mode === 'hydrate') {
    if (currentCapIsCustom === true && hasValidPositive) {
      return { capInput: cleanPositiveText, capIsCustom: true, statutoryCap };
    }
    if (currentCapIsCustom === false) {
      return {
        capInput: statutoryCap !== null ? String(statutoryCap) : '',
        capIsCustom: false,
        statutoryCap,
      };
    }
    // Legacy/unknown provenance (`null` or `undefined`): preserve existing positive value untouched
    return {
      capInput: hasValidPositive ? cleanPositiveText : statutoryCap !== null ? String(statutoryCap) : '',
      capIsCustom: currentCapIsCustom,
      statutoryCap,
    };
  }

  // mode === 'transition' (establishment or worker_age_category changed)
  if (currentCapIsCustom === true && hasValidPositive) {
    return {
      capInput: cleanPositiveText,
      capIsCustom: true,
      statutoryCap,
    };
  }

  if (statutoryCap !== null) {
    return {
      capInput: String(statutoryCap),
      capIsCustom: false,
      statutoryCap,
    };
  }

  // Statutory cap is undefined (`null`):
  // Preserve legacy/unknown positive values without overwriting; otherwise clear input to ''
  // with `capIsCustom = false` so no invented 40-day cap is ever presented as statutory.
  if ((currentCapIsCustom === null || currentCapIsCustom === undefined) && hasValidPositive) {
    return {
      capInput: cleanPositiveText,
      capIsCustom: currentCapIsCustom,
      statutoryCap: null,
    };
  }

  return {
    capInput: '',
    capIsCustom: false,
    statutoryCap: null,
  };
}

export interface ResolvedEarnedLeaveCapSave {
  /** Integer safe for Postgres `earned_leave_max_cap integer not null check (1..366)`. */
  dbMaxCap: number;
  /** Tri-state provenance for `earned_leave_max_cap_is_custom`. */
  capIsCustom: boolean | null | undefined;
  /** Effective ordinary cap used in domain calculations (`null` means uncapped / no statutory cap). */
  effectiveCapOrNull: number | null;
}

/**
 * Authoritative save-time resolver ensuring:
 * - Explicit custom caps (`true` + valid positive integer) persist verbatim as custom.
 * - Legacy/unknown values (`null`/`undefined` + valid positive integer) are preserved safely.
 * - Statutory-default policies (`false`) use `getStatutoryEarnedLeaveCapOrNull()`.
 * - Undefined statutory caps (`null` + `false`) never claim 40 is statutory in domain calculations
 *   (`effectiveCapOrNull: null`); `dbMaxCap` preserves the prior positive DB column value solely to
 *   satisfy the existing Postgres `NOT NULL CHECK (1..366)` constraint.
 */
export function resolveEarnedLeaveCapForSave(params: {
  establishmentType: EstablishmentType;
  ageCategory: WorkerAgeCategory;
  capInput: string | number | null | undefined;
  capIsCustom: boolean | null | undefined;
  existingStoredCap?: number | null;
}): ResolvedEarnedLeaveCapSave {
  const { establishmentType, ageCategory, capInput, capIsCustom, existingStoredCap } = params;
  const statutoryCap = getStatutoryEarnedLeaveCapOrNull(establishmentType, ageCategory);
  const rawText = capInput === null || capInput === undefined ? '' : String(capInput).trim();
  const parsed = rawText === '' ? NaN : Number(rawText);
  const hasValidPositive = Number.isFinite(parsed) && parsed > 0;
  const clampedInput = hasValidPositive ? Math.min(366, Math.max(1, Math.round(parsed))) : null;

  if (capIsCustom === true && clampedInput !== null) {
    return {
      dbMaxCap: clampedInput,
      capIsCustom: true,
      effectiveCapOrNull: clampedInput,
    };
  }

  if ((capIsCustom === null || capIsCustom === undefined) && clampedInput !== null) {
    return {
      dbMaxCap: clampedInput,
      capIsCustom,
      effectiveCapOrNull: clampedInput,
    };
  }

  if (statutoryCap !== null) {
    return {
      dbMaxCap: statutoryCap,
      capIsCustom: false,
      effectiveCapOrNull: statutoryCap,
    };
  }

  // No statutory cap and no custom/legacy input: keep effectiveCapOrNull = null (uncapped)
  const existingValid =
    typeof existingStoredCap === 'number' &&
    Number.isFinite(existingStoredCap) &&
    existingStoredCap > 0
      ? Math.min(366, Math.max(1, Math.round(existingStoredCap)))
      : null;

  return {
    dbMaxCap: existingValid ?? 40,
    capIsCustom: false,
    effectiveCapOrNull: null,
  };
}

/**
 * Detects legacy persisted policies (with no explicit custom flag) where an adult factory worker
 * may have inherited the old incorrect 1:14 default. Does not mutate the policy.
 */
export function hasLegacyAdultFactoryElDivisorMismatch(
  policy: Partial<LeavePolicySettings> | null | undefined
): boolean {
  if (!policy) return false;
  return (
    policy.establishment_type === 'factory' &&
    (policy.worker_age_category ?? 'adult') === 'adult' &&
    policy.earned_leave_divisor === 14 &&
    policy.earned_leave_divisor_is_custom !== true
  );
}

export function getWeeklyHolidayEntitlementDays(establishmentType: EstablishmentType): number {
  return establishmentType === 'commercial_industrial' || establishmentType === 'shop' ? 1.5 : 1;
}

/**
 * Checks whether a date falls on the employee's configured weekly-off weekday.
 * Default weekday is 5 (Friday) to match Bangladesh RMG norms.
 */
export function isConfiguredWeeklyOffDate(
  isoDate: string,
  weeklyOffDay: number = DEFAULT_WEEKLY_OFF_DAY
): boolean {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) return false;
  const safeDay = Number.isInteger(weeklyOffDay) && weeklyOffDay >= 0 && weeklyOffDay <= 6
    ? weeklyOffDay
    : DEFAULT_WEEKLY_OFF_DAY;
  const dt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  return dt.getUTCDay() === safeDay;
}

/**
 * Returns the effective day count of a leave record, honoring half-day / partial-day selections.
 */
export function getLeaveRecordDayCount(lv: Pick<LeaveRequest, 'start_date' | 'end_date' | 'day_portion' | 'total_days'>): number {
  const inclusive = countInclusiveDays(lv.start_date, lv.end_date);
  if (inclusive <= 0) return 0;
  const isHalf =
    inclusive === 1 &&
    (lv.day_portion === 'first_half' || lv.day_portion === 'second_half');
  if (isHalf) {
    return 0.5;
  }
  if (typeof lv.total_days === 'number' && Number.isFinite(lv.total_days) && lv.total_days > 0) {
    if (lv.total_days <= inclusive) {
      return Math.round(lv.total_days * 100) / 100;
    }
  }
  return inclusive;
}

/**
 * Per-date half-day occupancy tracker so duplicate identical half-days (e.g., two `first_half`
 * entries on the same date) never sum to 1.0, while complementary `first_half` + `second_half`
 * properly occupy 1.0 day.
 */
export interface LeaveDayOccupancy {
  full: boolean;
  firstHalf: boolean;
  secondHalf: boolean;
}

export function createLeaveDayOccupancyMap(): Map<string, LeaveDayOccupancy> {
  return new Map<string, LeaveDayOccupancy>();
}

export function getLeaveDayOccupancyWeight(occ?: LeaveDayOccupancy | null): number {
  if (!occ) return 0;
  if (occ.full || (occ.firstHalf && occ.secondHalf)) return 1;
  if (occ.firstHalf || occ.secondHalf) return 0.5;
  return 0;
}

export function addLeaveDayOccupancy(
  map: Map<string, LeaveDayOccupancy>,
  isoDate: string,
  portion: LeaveDayPortion | undefined,
  isSingleDayLeave: boolean
): void {
  const existing = map.get(isoDate) ?? { full: false, firstHalf: false, secondHalf: false };
  const isHalf = isSingleDayLeave && (portion === 'first_half' || portion === 'second_half');
  if (isHalf) {
    if (portion === 'first_half') {
      existing.firstHalf = true;
    } else {
      existing.secondHalf = true;
    }
    if (existing.firstHalf && existing.secondHalf) {
      existing.full = true;
    }
  } else {
    existing.full = true;
    existing.firstHalf = true;
    existing.secondHalf = true;
  }
  map.set(isoDate, existing);
}

export function sumLeaveDayOccupancy(map: ReadonlyMap<string, LeaveDayOccupancy>): number {
  let total = 0;
  for (const occ of map.values()) {
    total += getLeaveDayOccupancyWeight(occ);
  }
  return round2(total);
}

/**
 * Returns the incremental day weight occupied by `candidateMap` that is NOT already occupied
 * by `baseMap` on the same calendar dates/portions.
 */
export function countIncrementalOccupancyWeight(
  candidateMap: ReadonlyMap<string, LeaveDayOccupancy>,
  baseMap: ReadonlyMap<string, LeaveDayOccupancy>
): number {
  let incremental = 0;
  for (const [isoDate, cand] of candidateMap.entries()) {
    const base = baseMap.get(isoDate);
    if (!base) {
      incremental += getLeaveDayOccupancyWeight(cand);
      continue;
    }
    const merged: LeaveDayOccupancy = {
      full: base.full || cand.full || (base.firstHalf && cand.secondHalf) || (base.secondHalf && cand.firstHalf),
      firstHalf: base.firstHalf || cand.firstHalf,
      secondHalf: base.secondHalf || cand.secondHalf,
    };
    const delta = getLeaveDayOccupancyWeight(merged) - getLeaveDayOccupancyWeight(base);
    if (delta > 0) {
      incremental += delta;
    }
  }
  return round2(incremental);
}

/**
 * Enumerates all ISO dates covered by a leave record.
 */
export function expandLeaveDates(lv: Pick<LeaveRequest, 'start_date' | 'end_date'>): string[] {
  const count = countInclusiveDays(lv.start_date, lv.end_date);
  if (count <= 0 || count > 366) return [];
  const start = parseIsoDateParts(lv.start_date);
  if (!start) return [];
  const dates: string[] = [];
  for (let i = 0; i < count; i++) {
    const dt = new Date(Date.UTC(start.year, start.month - 1, start.day + i));
    dates.push(
      `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
        dt.getUTCDate()
      ).padStart(2, '0')}`
    );
  }
  return dates;
}

export function getLeaveRecordYear(lv: Pick<LeaveRequest, 'start_date' | 'leave_year'>): number {
  if (typeof lv.leave_year === 'number' && Number.isInteger(lv.leave_year) && lv.leave_year >= 2000) {
    return lv.leave_year;
  }
  const parts = parseIsoDateParts(lv.start_date);
  return parts?.year ?? new Date().getFullYear();
}

/**
 * Returns all calendar years spanned by a leave record's actual [start_date .. end_date] dates.
 * Falls back to `getLeaveRecordYear(lv)` only when dates cannot be parsed.
 */
export function getLeaveRecordYears(
  lv: Pick<LeaveRequest, 'start_date' | 'end_date' | 'leave_year'>
): number[] {
  const start = parseIsoDateParts(lv.start_date);
  const end = parseIsoDateParts(lv.end_date);
  if (start && end && compareIsoDates(lv.end_date, lv.start_date) >= 0) {
    const years: number[] = [];
    for (let y = start.year; y <= end.year; y += 1) {
      years.push(y);
    }
    return years;
  }
  return [getLeaveRecordYear(lv)];
}

export function doesLeaveOverlapYear(
  lv: Pick<LeaveRequest, 'start_date' | 'end_date' | 'leave_year'>,
  year: number
): boolean {
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  if (isValidIsoDateString(lv.start_date) && isValidIsoDateString(lv.end_date) && compareIsoDates(lv.end_date, lv.start_date) >= 0) {
    return compareIsoDates(lv.start_date, yearEnd) <= 0 && compareIsoDates(lv.end_date, yearStart) >= 0;
  }
  return getLeaveRecordYear(lv) === year;
}

export function countLeaveDaysInYear(lv: LeaveRequest, year: number): number {
  return countLeaveDaysInRange(lv, `${year}-01-01`, `${year}-12-31`);
}

export function isRuleEffectiveForDate(rule: LeaveCategoryRule, referenceDateIso: string): boolean {
  if (!rule.is_active) return false;
  if (rule.effective_from && compareIsoDates(referenceDateIso, rule.effective_from) < 0) {
    return false;
  }
  if (rule.effective_to && compareIsoDates(referenceDateIso, rule.effective_to) > 0) {
    return false;
  }
  return true;
}

/**
 * Resolves active leave rules for a given calendar year and policy configuration.
 * Historical years keep rules effective on that year's reference date so policy updates
 * never retroactively distort past leave records.
 */
export function resolveEffectiveLeaveRules(params: {
  year: number;
  policy: LeavePolicySettings;
  customRules?: LeaveCategoryRule[];
  referenceDateIso?: string;
}): LeaveCategoryRule[] {
  const { year, policy, customRules = [] } = params;
  const refDate = params.referenceDateIso ?? `${year}-12-31`;

  // Start with statutory defaults effective on refDate, latest effective_from wins per leave_type
  const selectedByKey = new Map<string, LeaveCategoryRule>();
  const sortedDefaults = [...STATUTORY_LEAVE_RULE_DEFAULTS].sort((a, b) =>
    a.effective_from.localeCompare(b.effective_from)
  );

  for (const base of sortedDefaults) {
    if (!isRuleEffectiveForDate(base, refDate)) continue;
    const rule: LeaveCategoryRule = { ...base };

    // Apply policy overrides cleanly while keeping adult vs adolescent rules explicit
    if (rule.leave_type === 'annual') {
      const ageCategory: WorkerAgeCategory = policy.worker_age_category ?? 'adult';
      const statutoryDivisor = getDefaultAccrualDivisorForEstablishment(
        policy.establishment_type,
        ageCategory,
        refDate
      );
      const statutoryCapOrNull = getStatutoryEarnedLeaveCapOrNull(
        policy.establishment_type,
        ageCategory
      );
      if (policy.earned_leave_divisor_is_custom === true && policy.earned_leave_divisor > 0) {
        rule.accrual_rate = policy.earned_leave_divisor;
      } else if (policy.earned_leave_divisor_is_custom === false) {
        rule.accrual_rate = statutoryDivisor;
      } else {
        // Legacy/unknown provenance (null or undefined): preserve stored value rather than silently overwriting
        rule.accrual_rate =
          policy.earned_leave_divisor > 0 ? policy.earned_leave_divisor : statutoryDivisor;
      }
      if (policy.earned_leave_max_cap_is_custom === true && policy.earned_leave_max_cap > 0) {
        rule.max_accumulation = policy.earned_leave_max_cap;
      } else if (policy.earned_leave_max_cap_is_custom === false) {
        // 0 means no statutory ordinary cap (uncapped/configurable) for newspaper/custom/adolescent road transport
        rule.max_accumulation = statutoryCapOrNull ?? 0;
      } else {
        rule.max_accumulation =
          policy.earned_leave_max_cap > 0 ? policy.earned_leave_max_cap : (statutoryCapOrNull ?? 0);
      }
    } else if (rule.leave_type === 'maternity' && compareIsoDates(refDate, '2025-11-17') >= 0) {
      if (policy.maternity_entitlement_days > 0) {
        rule.annual_entitlement = policy.maternity_entitlement_days;
        rule.accrual_rate = policy.maternity_entitlement_days;
        rule.max_accumulation = policy.maternity_entitlement_days;
      }
    } else if (rule.leave_type === 'festival_holiday' && compareIsoDates(refDate, '2025-11-17') >= 0) {
      if (policy.festival_holiday_entitlement_days > 0) {
        rule.annual_entitlement = policy.festival_holiday_entitlement_days;
        rule.accrual_rate = policy.festival_holiday_entitlement_days;
        rule.max_accumulation = policy.festival_holiday_entitlement_days;
      }
    }

    selectedByKey.set(rule.leave_type, rule);
  }

  // Merge user/company overrides and custom leave categories
  const sortedCustom = [...customRules].sort((a, b) =>
    a.effective_from.localeCompare(b.effective_from)
  );
  for (const cr of sortedCustom) {
    if (!isRuleEffectiveForDate(cr, refDate)) continue;
    const key = cr.leave_type === 'custom' ? cr.id : cr.leave_type;
    selectedByKey.set(key, { ...cr });
  }

  return Array.from(selectedByKey.values());
}

/**
 * Checks whether a leave rule is marked as paid using its configured rule (fallback for LWP).
 */
export function isLeaveTypePaid(
  leaveType: LeaveType,
  customCategoryId: string | null | undefined,
  rules: LeaveCategoryRule[]
): boolean {
  if (UNPAID_LEAVE_TYPES.has(leaveType)) return false;
  const matched =
    leaveType === 'custom' && customCategoryId
      ? rules.find((r) => r.id === customCategoryId)
      : rules.find((r) => r.leave_type === leaveType);
  return matched ? matched.is_paid : true;
}

/**
 * Returns a fractional day count for a specific leave record strictly inside a given YYYY-MM month
 * or YYYY year or [rangeStart .. rangeEnd] date window.
 */
export function countLeaveDaysInRange(
  lv: LeaveRequest,
  rangeStart: string,
  rangeEnd: string
): number {
  const dates = expandLeaveDates(lv);
  if (dates.length === 0) return 0;
  const isHalfDay =
    dates.length === 1 &&
    (lv.day_portion === 'first_half' || lv.day_portion === 'second_half');
  let total = 0;
  for (const d of dates) {
    if (compareIsoDates(d, rangeStart) >= 0 && compareIsoDates(d, rangeEnd) <= 0) {
      total += isHalfDay ? 0.5 : 1;
    }
  }
  return Math.round(total * 100) / 100;
}

/**
 * Counts strictly eligible worked days from attendance records for Earned Leave accrual.
 * Explicitly excludes:
 * - Absent days
 * - Compensatory / holiday adjustment off-days (`is_holiday_adjustment`)
 * - Weekly-off days without General Duty
 * - Ordinary holiday dates unless actually worked
 * - OT-only duty (not present in `attendance`)
 * - Approved unpaid leave dates
 */
/**
 * Collects unique, strictly eligible worked ISO dates from attendance records for Earned Leave accrual.
 * Shared single source of truth used by both `countEligibleWorkedDaysForEarnedLeave` and
 * `calculateSegmentedEarnedLeaveAccrual` so historical periods never double-count or diverge.
 */
export function collectEligibleWorkedDatesForEarnedLeave(params: {
  attendance: AttendanceRecord[];
  overtime?: OvertimeRecord[];
  leaves?: LeaveRequest[];
  holidayEvents?: HolidayEvent[];
  joinDate?: string;
  asOfDate: string;
  weeklyOffDay?: number;
  ownerUserId?: string | null;
}): string[] {
  const {
    attendance,
    overtime = [],
    leaves = [],
    holidayEvents = [],
    joinDate,
    asOfDate,
    weeklyOffDay = DEFAULT_WEEKLY_OFF_DAY,
    ownerUserId,
  } = params;

  const otEntriesByDate = groupOvertimeByDate(overtime, { ownerUserId });

  const nonWorkingHolidayDates = new Set<string>();
  for (const h of holidayEvents) {
    if (!belongsToOwner(h.user_id, ownerUserId)) continue;
    if (h.status === 'cancelled') continue;
    if (
      h.event_type === 'government_holiday' ||
      h.event_type === 'factory_declared_holiday' ||
      h.event_type === 'festival_holiday' ||
      h.event_type === 'weekly_off_override' ||
      h.event_type === 'compensatory_weekly_holiday' ||
      h.event_type === 'alternative_holiday'
    ) {
      nonWorkingHolidayDates.add(h.date);
    }
  }

  const unpaidLeaveDates = new Set<string>();
  for (const lv of leaves) {
    if (!belongsToOwner(lv.user_id, ownerUserId)) continue;
    if (lv.leave_type !== 'unpaid') continue;
    if (!ACTIVE_LEAVE_STATUSES.has(lv.status)) continue;
    for (const d of expandLeaveDates(lv)) {
      unpaidLeaveDates.add(d);
    }
  }

  const eligibleDates = new Set<string>();
  const uniqueAttendance = dedupeAttendanceByDate(attendance, {
    ownerUserId: ownerUserId || undefined,
  });
  for (const att of uniqueAttendance) {
    if (!isValidIsoDateString(att.date)) continue;
    if (joinDate && isValidIsoDateString(joinDate) && compareIsoDates(att.date, joinDate) < 0) {
      continue;
    }
    if (isValidIsoDateString(asOfDate) && compareIsoDates(att.date, asOfDate) > 0) {
      continue;
    }
    if (att.status === 'absent') continue;
    if (att.is_holiday_adjustment) continue;
    if (unpaidLeaveDates.has(att.date)) continue;
    // Check deduplicated multi-entry OT records without overwriting split-shift entries
    if (isOvertimeOnlyDutyForDate(otEntriesByDate.get(att.date), att)) continue;

    // General Duty counts as a normal eligible worked day
    if (isGeneralDutyRecord(att)) {
      eligibleDates.add(att.date);
      continue;
    }

    // Legacy unlinked friday_duty / holiday_duty actually worked count as worked days
    if (att.status === 'friday_duty' || att.status === 'holiday_duty') {
      eligibleDates.add(att.date);
      continue;
    }

    // Regular present day — exclude if it falls on a weekly off or non-working holiday placeholder
    // (actual work on weekly off / holiday is handled above via General Duty or legacy friday_duty / holiday_duty).
    if (att.status === 'present') {
      if (!isConfiguredWeeklyOffDate(att.date, weeklyOffDay) && !nonWorkingHolidayDates.has(att.date)) {
        eligibleDates.add(att.date);
      }
    }
  }

  return Array.from(eligibleDates).sort();
}

export function countEligibleWorkedDaysForEarnedLeave(params: {
  attendance: AttendanceRecord[];
  overtime?: OvertimeRecord[];
  leaves?: LeaveRequest[];
  holidayEvents?: HolidayEvent[];
  joinDate?: string;
  asOfDate: string;
  weeklyOffDay?: number;
  ownerUserId?: string | null;
}): number {
  return collectEligibleWorkedDatesForEarnedLeave(params).length;
}

export interface SegmentedEarnedLeaveAccrual {
  totalEligibleWorkedDays: number;
  preAmendmentWorkedDays: number;
  postAmendmentWorkedDays: number;
  preAmendmentDivisor: number;
  postAmendmentDivisor: number;
  preAmendmentAccruedExact: number;
  postAmendmentAccruedExact: number;
  totalAccruedExact: number;
  grossAccruedDays: number;
  isSegmented: boolean;
  amendmentDate: string;
  usedCustomDivisor: boolean;
}

/**
 * Date-aware segmented Earned Leave accrual across the 2026-04-10 adolescent factory amendment boundary.
 * - Pre-amendment dates (< 2026-04-10) use the pre-amendment statutory divisor (e.g., 1:15 for adolescent factory).
 * - On/after amendment dates (>= 2026-04-10) use the post-amendment statutory divisor (e.g., 1:14 for adolescent factory).
 * - Adult workers and other establishments naturally resolve identical divisors across both periods.
 * - Explicit custom divisor overrides apply uniformly to both segments without being overwritten.
 * - Fractional days from both periods are combined BEFORE flooring (`floor(pre + post + 1e-9)`)
 *   so worked days are never lost at the legal transition boundary.
 */
export function calculateSegmentedEarnedLeaveAccrual(params: {
  eligibleWorkedDates: string[];
  establishmentType: EstablishmentType;
  ageCategory?: WorkerAgeCategory;
  customDivisor?: number | null;
  amendmentDate?: string;
}): SegmentedEarnedLeaveAccrual {
  const {
    eligibleWorkedDates,
    establishmentType,
    ageCategory = 'adult',
    customDivisor = null,
    amendmentDate = ADOLESCENT_FACTORY_EL_AMENDMENT_DATE,
  } = params;

  const uniqueValidDates = new Set<string>();
  for (const d of eligibleWorkedDates) {
    if (isValidIsoDateString(d)) uniqueValidDates.add(d);
  }

  let preDays = 0;
  let postDays = 0;
  for (const d of uniqueValidDates) {
    if (compareIsoDates(d, amendmentDate) < 0) {
      preDays += 1;
    } else {
      postDays += 1;
    }
  }

  const usedCustomDivisor =
    typeof customDivisor === 'number' && Number.isFinite(customDivisor) && customDivisor > 0;

  const preDivisor = usedCustomDivisor
    ? Math.floor(customDivisor as number)
    : getDefaultAccrualDivisorForEstablishment(establishmentType, ageCategory, '2026-04-09');
  const postDivisor = usedCustomDivisor
    ? Math.floor(customDivisor as number)
    : getDefaultAccrualDivisorForEstablishment(establishmentType, ageCategory, amendmentDate);

  const preExact = preDays / Math.max(1, preDivisor);
  const postExact = postDays / Math.max(1, postDivisor);
  const totalExact = preExact + postExact;
  const grossAccruedDays = Math.floor(totalExact + 1e-9);
  const isSegmented = preDays > 0 && postDays > 0 && preDivisor !== postDivisor;

  return {
    totalEligibleWorkedDays: uniqueValidDates.size,
    preAmendmentWorkedDays: preDays,
    postAmendmentWorkedDays: postDays,
    preAmendmentDivisor: preDivisor,
    postAmendmentDivisor: postDivisor,
    preAmendmentAccruedExact: Math.round(preExact * 10000) / 10000,
    postAmendmentAccruedExact: Math.round(postExact * 10000) / 10000,
    totalAccruedExact: Math.round(totalExact * 10000) / 10000,
    grossAccruedDays,
    isSegmented,
    amendmentDate,
    usedCustomDivisor,
  };
}

export interface AuthoritativeEarnedLeaveResult {
  eligibleServiceCompleted: boolean;
  serviceMonths: number;
  eligibleWorkedDays: number;
  divisor: number;
  grossAccruedDays: number;
  openingBalance: number;
  carryForwardDays: number;
  manualAdjustments: number;
  refusedLeaveAdjustments: number;
  usedDays: number;
  encashedDays: number;
  uncappedBalance: number;
  maxAccumulationCap: number | null;
  refusedLeaveProtectedDays?: number;
  effectiveCapWithRefused?: number | null;
  cappedAtLimit: boolean;
  remainingDays: number;
  encashableDays: number;
  segmentedAccrual?: SegmentedEarnedLeaveAccrual | null;
}

/**
 * Single authoritative Earned Leave (EL) calculation engine shared across
 * LeavesPage, FinalSettlementPage, and Balance Ledger.
 * When `maxAccumulationCap` is `null`, no artificial statutory cap is applied.
 */
export function calculateAuthoritativeEarnedLeave(params: {
  joinDate?: string;
  asOfDate: string;
  eligibleWorkedDays: number;
  divisor: number;
  maxAccumulationCap: number | null;
  minServiceMonths?: number;
  openingBalance?: number;
  carryForwardDays?: number;
  manualAdjustments?: number;
  refusedLeaveAdjustments?: number;
  usedDays?: number;
  encashedDays?: number;
  encashmentEligible?: boolean;
  grossAccruedDaysOverride?: number;
  segmentedAccrual?: SegmentedEarnedLeaveAccrual | null;
}): AuthoritativeEarnedLeaveResult {
  const safeWorked = Math.max(0, Math.floor(Number.isFinite(params.eligibleWorkedDays) ? params.eligibleWorkedDays : 0));
  const safeDivisor = Math.max(1, Math.floor(Number.isFinite(params.divisor) ? params.divisor : 18));
  const safeCap =
    params.maxAccumulationCap === null
      ? null
      : typeof params.maxAccumulationCap === 'number' &&
          Number.isFinite(params.maxAccumulationCap) &&
          params.maxAccumulationCap > 0
        ? params.maxAccumulationCap
        : null;
  const minServiceMonths = Math.max(0, params.minServiceMonths ?? 12);

  let serviceMonths = 0;
  if (params.joinDate && isValidIsoDateString(params.joinDate) && isValidIsoDateString(params.asOfDate)) {
    const tenure = calculateServiceTenure(params.joinDate, params.asOfDate);
    serviceMonths = tenure.isValid ? tenure.years * 12 + tenure.months : 0;
  }

  const eligibleServiceCompleted = serviceMonths >= minServiceMonths;
  const computedGross =
    typeof params.grossAccruedDaysOverride === 'number' &&
    Number.isFinite(params.grossAccruedDaysOverride)
      ? Math.max(0, Math.floor(params.grossAccruedDaysOverride))
      : Math.floor(safeWorked / safeDivisor);
  const grossAccruedDays = eligibleServiceCompleted ? computedGross : 0;

  const openingBalance = Number(params.openingBalance ?? 0) || 0;
  const carryForwardDays = Math.max(0, Number(params.carryForwardDays ?? 0) || 0);
  const manualAdjustments = Number(params.manualAdjustments ?? 0) || 0;
  const refusedLeaveAdjustments = Math.max(0, Number(params.refusedLeaveAdjustments ?? 0) || 0);
  const usedDays = Math.max(0, Number(params.usedDays ?? 0) || 0);
  const encashedDays = Math.max(0, Number(params.encashedDays ?? 0) || 0);

  // Sec. 117(5)/(6) caps ONLY the ordinary accumulated balance (excluding refused leave)
  // and ONLY when a statutory or explicit policy cap is defined.
  // Sec. 117(7) preserves duly refused leave separately BEYOND the ordinary cap instead of
  // discarding it or artificially raising the ordinary cap to 60 days for every establishment.
  const ordinaryRaw =
    openingBalance +
    grossAccruedDays +
    carryForwardDays +
    manualAdjustments -
    usedDays -
    encashedDays;
  const uncappedBalance = Math.max(0, Math.round((ordinaryRaw + refusedLeaveAdjustments) * 100) / 100);
  const ordinaryPositive = Math.max(0, Math.round(ordinaryRaw * 100) / 100);
  const cappedOrdinary = safeCap !== null ? Math.min(safeCap, ordinaryPositive) : ordinaryPositive;
  const cappedAtLimit = safeCap !== null && ordinaryRaw >= 0 && ordinaryPositive > safeCap;
  const remainingDays =
    ordinaryRaw >= 0
      ? Math.round((cappedOrdinary + refusedLeaveAdjustments) * 100) / 100
      : Math.max(0, Math.round((ordinaryRaw + refusedLeaveAdjustments) * 100) / 100);
  const effectiveCapWithRefused =
    safeCap !== null ? Math.round((safeCap + refusedLeaveAdjustments) * 100) / 100 : null;
  const encashableDays = params.encashmentEligible === false ? 0 : remainingDays;

  return {
    eligibleServiceCompleted,
    serviceMonths,
    eligibleWorkedDays: safeWorked,
    divisor: safeDivisor,
    grossAccruedDays,
    openingBalance,
    carryForwardDays,
    manualAdjustments,
    refusedLeaveAdjustments,
    usedDays,
    encashedDays,
    uncappedBalance,
    maxAccumulationCap: safeCap,
    refusedLeaveProtectedDays: refusedLeaveAdjustments,
    effectiveCapWithRefused,
    cappedAtLimit,
    remainingDays,
    encashableDays,
    ...(params.segmentedAccrual !== undefined ? { segmentedAccrual: params.segmentedAccrual } : {}),
  };
}

/**
 * Checks Maternity Leave eligibility under Bangladesh Labour Act Sec. 46.
 */
export function evaluateMaternityEligibility(params: {
  joinDate?: string;
  referenceDate: string;
  gender?: Gender | '';
  minServiceMonths?: number;
}): {
  serviceEligible: boolean;
  serviceMonths: number;
  genderNote: 'eligible' | 'female_only_notice' | 'unspecified';
} {
  const minMonths = Math.max(0, params.minServiceMonths ?? 6);
  let serviceMonths = 0;
  if (params.joinDate && isValidIsoDateString(params.joinDate) && isValidIsoDateString(params.referenceDate)) {
    const tenure = calculateServiceTenure(params.joinDate, params.referenceDate);
    serviceMonths = tenure.isValid ? tenure.years * 12 + tenure.months : 0;
  }
  const genderNote =
    params.gender === 'female'
      ? 'eligible'
      : params.gender === 'male'
        ? 'female_only_notice'
        : 'unspecified';

  return {
    serviceEligible: serviceMonths >= minMonths,
    serviceMonths,
    genderNote,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Computes a complete, consistent leave balance snapshot for one rule/category in a given year.
 * Formula:
 *   Remaining = Opening + Eligible Accrued + Carry Forward + Approved Adjustments - Used - Encashment
 *   (Pending reduces Remaining ONLY when `reservePendingBalance` is true.)
 * Rejected, cancelled, and draft applications NEVER deduct leave.
 */
export function computeLeaveBalanceForRule(params: {
  rule: LeaveCategoryRule;
  year: number;
  leaves: LeaveRequest[];
  adjustments: LeaveBalanceAdjustment[];
  reservePendingBalance?: boolean;
  eligibleWorkedDaysForYear?: number;
  segmentedAccrual?: SegmentedEarnedLeaveAccrual | null;
  maxAccumulationCapOverride?: number | null;
  joinDate?: string;
  asOfDate?: string;
  ownerUserId?: string | null;
}): LeaveBalanceSnapshot {
  const {
    rule,
    year,
    leaves,
    adjustments,
    reservePendingBalance = false,
    eligibleWorkedDaysForYear = 0,
    segmentedAccrual = null,
    maxAccumulationCapOverride,
    joinDate,
    asOfDate = `${year}-12-31`,
    ownerUserId,
  } = params;

  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;

  const matchesRule = (lv: LeaveRequest) =>
    rule.leave_type === 'custom'
      ? lv.leave_type === 'custom' && lv.custom_category_id === rule.id
      : lv.leave_type === rule.leave_type;

  let usedDays = 0;
  let pendingDays = 0;
  let approvedDays = 0;
  let rejectedDays = 0;
  let cancelledDays = 0;
  const activeOccupancyByDate = createLeaveDayOccupancyMap();
  const pendingOccupancyByDate = createLeaveDayOccupancyMap();

  for (const lv of leaves) {
    if (!belongsToOwner(lv.user_id, ownerUserId)) continue;
    if (!matchesRule(lv)) continue;
    const daysInYear = countLeaveDaysInRange(lv, yearStart, yearEnd);
    if (daysInYear <= 0) continue;

    switch (lv.status) {
      case 'approved':
      case 'taken':
      case 'partially_taken': {
        const dates = expandLeaveDates(lv);
        const isSingleDay = dates.length === 1;
        for (const d of dates) {
          if (compareIsoDates(d, yearStart) < 0 || compareIsoDates(d, yearEnd) > 0) continue;
          addLeaveDayOccupancy(activeOccupancyByDate, d, lv.day_portion, isSingleDay);
        }
        break;
      }
      case 'pending': {
        const dates = expandLeaveDates(lv);
        const isSingleDay = dates.length === 1;
        for (const d of dates) {
          if (compareIsoDates(d, yearStart) < 0 || compareIsoDates(d, yearEnd) > 0) continue;
          addLeaveDayOccupancy(pendingOccupancyByDate, d, lv.day_portion, isSingleDay);
        }
        break;
      }
      case 'rejected':
        rejectedDays += daysInYear;
        break;
      case 'cancelled':
        cancelledDays += daysInYear;
        break;
      case 'draft':
      default:
        break;
    }
  }

  approvedDays = sumLeaveDayOccupancy(activeOccupancyByDate);
  usedDays = approvedDays;
  pendingDays = sumLeaveDayOccupancy(pendingOccupancyByDate);
  const reservedPendingDays = reservePendingBalance
    ? countIncrementalOccupancyWeight(pendingOccupancyByDate, activeOccupancyByDate)
    : 0;
  rejectedDays = round2(rejectedDays);
  cancelledDays = round2(cancelledDays);

  let openingBalance = 0;
  let carryForward = 0;
  let manualAdjustment = 0;
  let refusedAdjustment = 0;
  let encashment = 0;

  for (const adj of adjustments) {
    if (!belongsToOwner(adj.user_id, ownerUserId)) continue;
    if (adj.leave_year !== year) continue;
    const adjMatch =
      rule.leave_type === 'custom'
        ? adj.leave_type === 'custom' && adj.custom_category_id === rule.id
        : adj.leave_type === rule.leave_type;
    if (!adjMatch) continue;

    switch (adj.adjustment_type) {
      case 'opening_balance':
        openingBalance += adj.days;
        break;
      case 'carry_forward':
        carryForward += adj.days;
        break;
      case 'manual_adjustment':
        manualAdjustment += adj.days;
        break;
      case 'refused_leave_adjustment':
        refusedAdjustment += Math.max(0, adj.days);
        break;
      case 'encashment':
        encashment += Math.max(0, adj.days);
        break;
    }
  }

  // Enforce carry-forward eligibility
  if (!rule.carry_forward_allowed) {
    carryForward = 0;
  }

  let accruedLeave = 0;
  let annualEntitlement = rule.annual_entitlement;
  let cappedAtLimit = false;
  let remainingBalance = 0;
  let ordinaryRemainingBalance = 0;
  let ordinaryCap: number | null = rule.max_accumulation > 0 ? rule.max_accumulation : null;
  let effectiveCapWithRefused: number | null =
    ordinaryCap !== null ? round2(ordinaryCap + refusedAdjustment) : null;

  if (rule.accrual_method === 'per_workday') {
    const resolvedCap =
      maxAccumulationCapOverride !== undefined
        ? maxAccumulationCapOverride
        : rule.max_accumulation > 0
          ? rule.max_accumulation
          : null;
    const el = calculateAuthoritativeEarnedLeave({
      joinDate,
      asOfDate,
      eligibleWorkedDays: eligibleWorkedDaysForYear,
      divisor: rule.accrual_rate > 0 ? rule.accrual_rate : 18,
      maxAccumulationCap: resolvedCap,
      minServiceMonths: rule.min_service_months,
      openingBalance,
      carryForwardDays: carryForward,
      manualAdjustments: manualAdjustment,
      refusedLeaveAdjustments: refusedAdjustment,
      usedDays: usedDays + reservedPendingDays,
      encashedDays: encashment,
      encashmentEligible: rule.encashment_eligible,
      ...(segmentedAccrual
        ? {
            grossAccruedDaysOverride: segmentedAccrual.grossAccruedDays,
            segmentedAccrual,
          }
        : {}),
    });
    accruedLeave = el.grossAccruedDays;
    annualEntitlement = el.grossAccruedDays;
    cappedAtLimit = el.cappedAtLimit;
    remainingBalance = el.remainingDays;
    ordinaryCap = el.maxAccumulationCap;
    effectiveCapWithRefused = el.effectiveCapWithRefused ?? (ordinaryCap !== null ? round2(ordinaryCap + refusedAdjustment) : null);
    ordinaryRemainingBalance = round2(Math.max(0, el.remainingDays - refusedAdjustment));
  } else if (rule.accrual_method === 'per_service_period') {
    let completedMonths = 0;
    if (joinDate && isValidIsoDateString(joinDate) && isValidIsoDateString(asOfDate)) {
      const tenure = calculateServiceTenure(joinDate, asOfDate);
      if (tenure.isValid) {
        completedMonths = Math.min(12, tenure.years * 12 + tenure.months);
      }
    }
    accruedLeave = round2(completedMonths * Math.max(0, rule.accrual_rate));
    const ordinaryRaw =
      openingBalance +
      accruedLeave +
      carryForward +
      manualAdjustment -
      usedDays -
      encashment -
      reservedPendingDays;
    const ordinaryPositive = Math.max(0, round2(ordinaryRaw));
    const cappedOrdinary =
      ordinaryCap !== null ? Math.min(ordinaryCap, ordinaryPositive) : ordinaryPositive;
    cappedAtLimit = ordinaryCap !== null && ordinaryRaw >= 0 && ordinaryPositive > ordinaryCap;
    ordinaryRemainingBalance = round2(cappedOrdinary);
    remainingBalance =
      ordinaryRaw >= 0
        ? round2(cappedOrdinary + refusedAdjustment)
        : round2(Math.max(0, ordinaryRaw + refusedAdjustment));
  } else {
    // Fixed annual, manual, or company_defined
    const rawEntitlement =
      rule.accrual_method === 'fixed_annual' ? Math.max(0, rule.annual_entitlement) : 0;
    const ordinaryRaw =
      openingBalance +
      rawEntitlement +
      carryForward +
      manualAdjustment -
      usedDays -
      encashment -
      reservedPendingDays;
    ordinaryCap = null;
    effectiveCapWithRefused = null;
    ordinaryRemainingBalance =
      rule.leave_type === 'unpaid' ? 0 : round2(Math.max(0, ordinaryRaw));
    remainingBalance =
      rule.leave_type === 'unpaid' ? 0 : round2(Math.max(0, ordinaryRaw + refusedAdjustment));
  }

  return {
    leave_type: rule.leave_type,
    custom_category_id: rule.leave_type === 'custom' ? rule.id : null,
    rule_id: rule.id,
    year,
    opening_balance: round2(openingBalance),
    annual_entitlement: round2(annualEntitlement),
    accrued_leave: round2(accruedLeave),
    carry_forward: round2(carryForward),
    used_leave: round2(usedDays),
    pending_leave: round2(pendingDays),
    approved_leave: round2(approvedDays),
    rejected_leave: round2(rejectedDays),
    cancelled_leave: round2(cancelledDays),
    manual_adjustment: round2(manualAdjustment + refusedAdjustment),
    refused_leave_protected: round2(refusedAdjustment),
    raw_manual_adjustment: round2(manualAdjustment),
    encashment: round2(encashment),
    reserved_pending_leave: round2(reservedPendingDays),
    ordinary_remaining_balance: round2(ordinaryRemainingBalance),
    ordinary_cap: ordinaryCap,
    effective_cap_with_refused: effectiveCapWithRefused,
    remaining_balance: round2(remainingBalance),
    capped_at_limit: cappedAtLimit,
  };
}

/**
 * Computes eligible carry-forward balance rolling over from `fromYear` into `fromYear + 1`.
 * Preserves BLA Sec. 117(7) protected refused leave separately beyond the ordinary cap.
 */
export function computeCarryForwardToNextYear(params: {
  rule: LeaveCategoryRule;
  fromYearSnapshot: LeaveBalanceSnapshot;
  maxAccumulationCapOverride?: number | null;
}): number {
  const { rule, fromYearSnapshot, maxAccumulationCapOverride } = params;
  if (!rule.carry_forward_allowed) return 0;

  const refusedProtected = Math.max(0, fromYearSnapshot.refused_leave_protected ?? 0);
  const ordinaryRemaining =
    typeof fromYearSnapshot.ordinary_remaining_balance === 'number'
      ? Math.max(0, fromYearSnapshot.ordinary_remaining_balance)
      : Math.max(0, fromYearSnapshot.remaining_balance - refusedProtected);

  const resolvedCap =
    maxAccumulationCapOverride !== undefined
      ? maxAccumulationCapOverride
      : fromYearSnapshot.ordinary_cap !== undefined
        ? fromYearSnapshot.ordinary_cap
        : rule.max_accumulation > 0
          ? rule.max_accumulation
          : null;

  const cappedOrdinary =
    resolvedCap !== null && resolvedCap > 0
      ? Math.min(resolvedCap, ordinaryRemaining)
      : ordinaryRemaining;

  return round2(Math.max(0, cappedOrdinary + refusedProtected));
}

export interface CarryForwardPlan {
  eligible: boolean;
  fromYear: number;
  toYear: number;
  leaveType: LeaveType;
  customCategoryId: string | null;
  ordinaryCarryForward: number;
  refusedLeaveProtected: number;
  totalCarryForward: number;
  existingCarryForwardInTargetYear: number;
  existingRefusedInTargetYear: number;
  deltaCarryForward: number;
  deltaRefusedLeave: number;
  alreadyCarriedForward: boolean;
}

/**
 * Computes an idempotent, duplicate-safe carry-forward plan from `fromYear` to `fromYear + 1`.
 * Separates ordinary carried balance (subject to ordinary cap) from Sec. 117(7) refused leave
 * protection so re-running never double-credits and refused leave is never lost under the cap.
 */
export function computeCarryForwardPlan(params: {
  rule: LeaveCategoryRule;
  fromYearSnapshot: LeaveBalanceSnapshot;
  existingAdjustments: LeaveBalanceAdjustment[];
  ownerUserId?: string | null;
  maxAccumulationCapOverride?: number | null;
}): CarryForwardPlan {
  const { rule, fromYearSnapshot, existingAdjustments, ownerUserId, maxAccumulationCapOverride } = params;
  const fromYear = fromYearSnapshot.year;
  const toYear = fromYear + 1;
  const customCategoryId = rule.leave_type === 'custom' ? rule.id : null;

  let existingCarryForwardInTargetYear = 0;
  let existingRefusedInTargetYear = 0;

  for (const adj of existingAdjustments) {
    if (!belongsToOwner(adj.user_id, ownerUserId)) continue;
    if (adj.leave_year !== toYear) continue;
    const adjMatch =
      rule.leave_type === 'custom'
        ? adj.leave_type === 'custom' && adj.custom_category_id === rule.id
        : adj.leave_type === rule.leave_type;
    if (!adjMatch) continue;
    if (adj.adjustment_type === 'carry_forward') {
      existingCarryForwardInTargetYear += Math.max(0, adj.days);
    } else if (adj.adjustment_type === 'refused_leave_adjustment') {
      existingRefusedInTargetYear += Math.max(0, adj.days);
    }
  }

  existingCarryForwardInTargetYear = round2(existingCarryForwardInTargetYear);
  existingRefusedInTargetYear = round2(existingRefusedInTargetYear);

  if (!rule.carry_forward_allowed) {
    return {
      eligible: false,
      fromYear,
      toYear,
      leaveType: rule.leave_type,
      customCategoryId,
      ordinaryCarryForward: 0,
      refusedLeaveProtected: 0,
      totalCarryForward: 0,
      existingCarryForwardInTargetYear,
      existingRefusedInTargetYear,
      deltaCarryForward: 0,
      deltaRefusedLeave: 0,
      alreadyCarriedForward: false,
    };
  }

  const refusedLeaveProtected = round2(Math.max(0, fromYearSnapshot.refused_leave_protected ?? 0));
  const ordinaryRemaining =
    typeof fromYearSnapshot.ordinary_remaining_balance === 'number'
      ? Math.max(0, fromYearSnapshot.ordinary_remaining_balance)
      : Math.max(0, fromYearSnapshot.remaining_balance - refusedLeaveProtected);

  const resolvedCap =
    maxAccumulationCapOverride !== undefined
      ? maxAccumulationCapOverride
      : fromYearSnapshot.ordinary_cap !== undefined
        ? fromYearSnapshot.ordinary_cap
        : rule.max_accumulation > 0
          ? rule.max_accumulation
          : null;

  const ordinaryCarryForward = round2(
    resolvedCap !== null && resolvedCap > 0
      ? Math.min(resolvedCap, ordinaryRemaining)
      : ordinaryRemaining
  );
  const totalCarryForward = round2(ordinaryCarryForward + refusedLeaveProtected);
  const deltaCarryForward = round2(Math.max(0, ordinaryCarryForward - existingCarryForwardInTargetYear));
  const deltaRefusedLeave = round2(Math.max(0, refusedLeaveProtected - existingRefusedInTargetYear));
  const alreadyCarriedForward =
    totalCarryForward > 0 && deltaCarryForward === 0 && deltaRefusedLeave === 0;

  return {
    eligible: true,
    fromYear,
    toYear,
    leaveType: rule.leave_type,
    customCategoryId,
    ordinaryCarryForward,
    refusedLeaveProtected,
    totalCarryForward,
    existingCarryForwardInTargetYear,
    existingRefusedInTargetYear,
    deltaCarryForward,
    deltaRefusedLeave,
    alreadyCarriedForward,
  };
}

export function computeAllLeaveBalances(params: {
  rules: LeaveCategoryRule[];
  year: number;
  leaves: LeaveRequest[];
  adjustments: LeaveBalanceAdjustment[];
  attendance: AttendanceRecord[];
  overtime?: OvertimeRecord[];
  holidayEvents?: HolidayEvent[];
  policy: LeavePolicySettings;
  joinDate?: string;
  asOfDate?: string;
  ownerUserId?: string | null;
}): LeaveBalanceSnapshot[] {
  const {
    rules,
    year,
    leaves,
    adjustments,
    attendance,
    overtime = [],
    holidayEvents = [],
    policy,
    joinDate,
    asOfDate = `${year}-12-31`,
    ownerUserId,
  } = params;

  const eligibleWorkedDates = collectEligibleWorkedDatesForEarnedLeave({
    attendance,
    overtime,
    leaves,
    holidayEvents,
    joinDate,
    asOfDate,
    weeklyOffDay: policy.weekly_off_day,
    ownerUserId,
  });

  const ageCategory: WorkerAgeCategory = policy.worker_age_category ?? 'adult';
  const customDivisor =
    policy.earned_leave_divisor_is_custom !== false && policy.earned_leave_divisor > 0
      ? policy.earned_leave_divisor
      : null;

  const segmentedAccrual = calculateSegmentedEarnedLeaveAccrual({
    eligibleWorkedDates,
    establishmentType: policy.establishment_type,
    ageCategory,
    customDivisor,
  });

  const statutoryCapOrNull = getStatutoryEarnedLeaveCapOrNull(
    policy.establishment_type,
    ageCategory
  );
  const annualMaxCapOverride: number | null | undefined =
    policy.earned_leave_max_cap_is_custom === true && policy.earned_leave_max_cap > 0
      ? policy.earned_leave_max_cap
      : policy.earned_leave_max_cap_is_custom === false
        ? statutoryCapOrNull
        : policy.earned_leave_max_cap > 0
          ? policy.earned_leave_max_cap
          : statutoryCapOrNull;

  return rules.map((rule) =>
    computeLeaveBalanceForRule({
      rule,
      year,
      leaves,
      adjustments,
      reservePendingBalance: policy.reserve_pending_balance,
      eligibleWorkedDaysForYear: eligibleWorkedDates.length,
      ...(rule.leave_type === 'annual' &&
      rule.accrual_method === 'per_workday' &&
      rule.source_type === 'statutory'
        ? {
            segmentedAccrual,
            maxAccumulationCapOverride: annualMaxCapOverride,
          }
        : {}),
      joinDate,
      asOfDate,
      ownerUserId,
    })
  );
}

export type LeaveValidationErrorCode =
  | 'invalid_date_range'
  | 'reason_required'
  | 'invalid_category'
  | 'invalid_partial_day_range'
  | 'overlapping_leave'
  | 'attendance_conflict'
  | 'insufficient_balance';

export interface LeaveValidationResult {
  valid: boolean;
  errors: LeaveValidationErrorCode[];
  warnings: LeaveValidationErrorCode[];
  requestedDays: number;
  availableBalance: number | null;
  conflictingLeave?: LeaveRequest | null;
  conflictingAttendance?: AttendanceRecord | null;
}

/**
 * Validates a leave request before insert/update:
 * - Invalid date ranges
 * - Invalid/inactive category
 * - Half-day selected across multi-day span
 * - Overlapping applications (unless intentional overlap is allowed or complementary halves)
 * - Conflict with normal Present attendance
 * - Balance sufficiency (blocks or warns consistently; unpaid leave has no quota block)
 */
export function validateLeaveApplication(params: {
  editingId?: string | null;
  leaveType: LeaveType;
  customCategoryId?: string | null;
  startDate: string;
  endDate: string;
  dayPortion: LeaveDayPortion;
  status: LeaveStatus;
  reason: string;
  rules: LeaveCategoryRule[];
  balances: LeaveBalanceSnapshot[];
  existingLeaves: LeaveRequest[];
  attendance: AttendanceRecord[];
  allowIntentionalOverlap?: boolean;
  reservePendingBalance?: boolean;
  ownerUserId?: string | null;
}): LeaveValidationResult {
  const {
    editingId = null,
    leaveType,
    customCategoryId = null,
    startDate,
    endDate,
    dayPortion,
    status,
    reason,
    rules,
    balances,
    existingLeaves,
    attendance,
    allowIntentionalOverlap = false,
    reservePendingBalance = false,
    ownerUserId,
  } = params;

  const scopedExistingLeaves = existingLeaves.filter((lv) =>
    belongsToOwner(lv.user_id, ownerUserId)
  );
  const scopedAttendance = attendance.filter((a) => belongsToOwner(a.user_id, ownerUserId));

  const errors: LeaveValidationErrorCode[] = [];
  const warnings: LeaveValidationErrorCode[] = [];

  if (!isValidIsoDateString(startDate) || !isValidIsoDateString(endDate)) {
    errors.push('invalid_date_range');
  } else if (compareIsoDates(endDate, startDate) < 0) {
    errors.push('invalid_date_range');
  }

  const inclusive = isValidIsoDateString(startDate) && isValidIsoDateString(endDate)
    ? countInclusiveDays(startDate, endDate)
    : 0;

  if (!reason.trim()) {
    errors.push('reason_required');
  }

  const matchedRule =
    leaveType === 'custom'
      ? rules.find((r) => r.id === customCategoryId && r.is_active)
      : rules.find((r) => r.leave_type === leaveType && r.is_active);
  if (!matchedRule) {
    errors.push('invalid_category');
  }

  if (dayPortion !== 'full_day') {
    if (inclusive > 1 || (matchedRule && !matchedRule.partial_day_allowed)) {
      errors.push('invalid_partial_day_range');
    }
  }

  const requestedDays =
    inclusive <= 0 ? 0 : inclusive === 1 && dayPortion !== 'full_day' ? 0.5 : inclusive;

  // Overlap check against active/pending leaves (ignore rejected, cancelled, draft, and self when editing)
  let conflictingLeave: LeaveRequest | null = null;
  if (!NON_DEDUCTING_LEAVE_STATUSES.has(status) && inclusive > 0) {
    for (const lv of scopedExistingLeaves) {
      if (editingId && lv.id === editingId) continue;
      if (NON_DEDUCTING_LEAVE_STATUSES.has(lv.status)) continue;
      const overlaps =
        compareIsoDates(startDate, lv.end_date) <= 0 &&
        compareIsoDates(endDate, lv.start_date) >= 0;
      if (!overlaps) continue;

      // Permit complementary half-days on the exact same single date (first_half + second_half)
      const sameSingleDay =
        inclusive === 1 &&
        lv.start_date === startDate &&
        lv.end_date === endDate &&
        dayPortion !== 'full_day' &&
        lv.day_portion &&
        lv.day_portion !== 'full_day' &&
        lv.day_portion !== dayPortion;
      if (sameSingleDay) continue;

      conflictingLeave = lv;
      if (allowIntentionalOverlap) {
        warnings.push('overlapping_leave');
      } else {
        errors.push('overlapping_leave');
      }
      break;
    }
  }

  // Attendance conflict check: full-day approved/taken leave must not collide with normal Present attendance
  let conflictingAttendance: AttendanceRecord | null = null;
  if (
    ACTIVE_LEAVE_STATUSES.has(status) &&
    dayPortion === 'full_day' &&
    inclusive > 0
  ) {
    const requestedDates = new Set(expandLeaveDates({ start_date: startDate, end_date: endDate }));
    const hit = scopedAttendance.find(
      (a) =>
        requestedDates.has(a.date) &&
        a.status !== 'absent' &&
        !a.is_holiday_adjustment
    );
    if (hit) {
      conflictingAttendance = hit;
      errors.push('attendance_conflict');
    }
  }

  // Balance sufficiency check (skip for unpaid/manual unlimited categories or non-deducting statuses)
  let availableBalance: number | null = null;
  const consumesBalance =
    ACTIVE_LEAVE_STATUSES.has(status) || (reservePendingBalance && status === 'pending');
  if (
    matchedRule &&
    matchedRule.leave_type !== 'unpaid' &&
    matchedRule.accrual_method !== 'manual' &&
    matchedRule.accrual_method !== 'company_defined' &&
    consumesBalance &&
    requestedDays > 0
  ) {
    const bal = balances.find((b) =>
      leaveType === 'custom'
        ? b.custom_category_id === customCategoryId
        : b.leave_type === leaveType
    );
    if (bal) {
      // When editing an existing leave in the same category and snapshot year, restore its prior days
      let priorCredit = 0;
      if (editingId) {
        const prev = scopedExistingLeaves.find((l) => l.id === editingId);
        const sameCategory =
          prev &&
          (leaveType === 'custom'
            ? prev.leave_type === 'custom' && prev.custom_category_id === customCategoryId
            : prev.leave_type === leaveType);
        const prevConsumes =
          prev &&
          (ACTIVE_LEAVE_STATUSES.has(prev.status) ||
            (reservePendingBalance && prev.status === 'pending'));
        if (prev && sameCategory && prevConsumes) {
          priorCredit = countLeaveDaysInYear(prev, bal.year);
        }
      }
      const requestedDaysInBalYear = countLeaveDaysInRange(
        {
          id: editingId ?? 'draft-validation',
          user_id: ownerUserId ?? '',
          leave_type: leaveType,
          start_date: startDate,
          end_date: endDate,
          day_portion: dayPortion,
          status,
          reason,
        },
        `${bal.year}-01-01`,
        `${bal.year}-12-31`
      );
      availableBalance = round2(bal.remaining_balance + priorCredit);
      if (requestedDaysInBalYear > availableBalance) {
        warnings.push('insufficient_balance');
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    requestedDays,
    availableBalance,
    conflictingLeave,
    conflictingAttendance,
  };
}

/**
 * Transitions a leave record cleanly to a new status, recording timestamped status history
 * without creating duplicate history entries for idempotent updates.
 */
export function applyLeaveStatusTransition(params: {
  record: LeaveRequest;
  nextStatus: LeaveStatus;
  note?: string;
  nowIso?: string;
}): LeaveRequest {
  const { record, nextStatus, note, nowIso = new Date().toISOString() } = params;
  const existingHistory = Array.isArray(record.status_history) ? record.status_history : [];
  if (record.status === nextStatus) {
    return record;
  }
  const nextHistory = [
    ...existingHistory,
    { status: nextStatus, changed_at: nowIso, ...(note ? { note: note.trim() } : {}) },
  ];
  return {
    ...record,
    status: nextStatus,
    status_history: nextHistory,
    updated_at: nowIso,
    cancelled_at: nextStatus === 'cancelled' ? nowIso : null,
    cancelled_reason: nextStatus === 'cancelled' ? (note?.trim() ?? record.cancelled_reason ?? '') : '',
  };
}

/**
 * Validates a HolidayEvent before saving, preventing duplicate compensatory weekly holiday
 * links for the same missed weekly off date.
 */
export function validateHolidayEvent(params: {
  editingId?: string | null;
  event: Omit<HolidayEvent, 'id' | 'user_id'>;
  existingEvents: HolidayEvent[];
  ownerUserId?: string | null;
}): { valid: boolean; error: 'invalid_date' | 'name_required' | 'duplicate_cwh_link' | 'same_linked_date' | null } {
  const { editingId = null, event, existingEvents, ownerUserId } = params;
  const scopedEvents = existingEvents.filter((h) => belongsToOwner(h.user_id, ownerUserId));
  if (!isValidIsoDateString(event.date)) {
    return { valid: false, error: 'invalid_date' };
  }
  if (!event.name_en.trim() && !event.name_bn.trim()) {
    return { valid: false, error: 'name_required' };
  }
  if (event.event_type === 'compensatory_weekly_holiday' && event.linked_duty_date) {
    if (event.linked_duty_date === event.date) {
      return { valid: false, error: 'same_linked_date' };
    }
    const duplicate = scopedEvents.find(
      (h) =>
        h.id !== editingId &&
        h.status !== 'cancelled' &&
        h.event_type === 'compensatory_weekly_holiday' &&
        h.linked_duty_date === event.linked_duty_date
    );
    if (duplicate) {
      return { valid: false, error: 'duplicate_cwh_link' };
    }
  }
  return { valid: true, error: null };
}

export type CalendarDayClassification =
  | 'present'
  | 'absent'
  | 'weekly_off'
  | 'government_holiday'
  | 'factory_declared_holiday'
  | 'festival_holiday'
  | 'general_duty'
  | 'overtime_only_duty'
  | 'friday_duty_legacy'
  | 'holiday_duty_legacy'
  | 'alternative_holiday'
  | 'compensatory_weekly_holiday'
  | 'casual_leave'
  | 'sick_leave'
  | 'earned_leave'
  | 'maternity_leave'
  | 'unpaid_leave'
  | 'custom_leave'
  | 'none';

/**
 * Structured-data classifier for a calendar date across attendance, OT, Friday General Duty links,
 * approved/taken leaves, and independent holiday events.
 * Salary/attendance engines MUST rely on underlying structured records, never UI colors.
 */
export function classifyCalendarDay(params: {
  isoDate: string;
  att?: AttendanceRecord | null;
  ot?: OvertimeRecord | null;
  otEntries?: OvertimeRecord[] | null;
  hasLinkedAltHoliday?: boolean;
  leavesForDate?: LeaveRequest[];
  holidayEventsForDate?: HolidayEvent[];
  weeklyOffDay?: number;
}): CalendarDayClassification {
  const {
    isoDate,
    att,
    ot,
    otEntries,
    hasLinkedAltHoliday = false,
    leavesForDate = [],
    holidayEventsForDate = [],
    weeklyOffDay = DEFAULT_WEEKLY_OFF_DAY,
  } = params;

  const activeHolidays = holidayEventsForDate.filter((h) => h.status !== 'cancelled');
  const activeLeaves = leavesForDate.filter((l) => ACTIVE_LEAVE_STATUSES.has(l.status));
  const effectiveOtEntries =
    otEntries && otEntries.length > 0 ? otEntries : ot ? [ot] : [];

  if (att && isGeneralDutyRecord(att)) return 'general_duty';
  if (att?.status === 'absent') return 'absent';
  if (isOvertimeOnlyDutyForDate(effectiveOtEntries, att)) return 'overtime_only_duty';
  if (att?.status === 'present') return 'present';
  if (att?.status === 'friday_duty') return 'friday_duty_legacy';
  if (att?.status === 'holiday_duty') return 'holiday_duty_legacy';

  if (hasLinkedAltHoliday) return 'alternative_holiday';

  const compHoliday = activeHolidays.find((h) => h.event_type === 'compensatory_weekly_holiday');
  if (compHoliday) return 'compensatory_weekly_holiday';

  const altHolidayEvent = activeHolidays.find((h) => h.event_type === 'alternative_holiday');
  if (altHolidayEvent) return 'alternative_holiday';

  const festivalHoliday = activeHolidays.find((h) => h.event_type === 'festival_holiday');
  if (festivalHoliday) return 'festival_holiday';

  const govtHoliday = activeHolidays.find((h) => h.event_type === 'government_holiday');
  if (govtHoliday) return 'government_holiday';

  const factoryHoliday = activeHolidays.find((h) => h.event_type === 'factory_declared_holiday');
  if (factoryHoliday) return 'factory_declared_holiday';

  if (activeLeaves.length > 0) {
    const lv = activeLeaves[0];
    switch (lv.leave_type) {
      case 'casual':
        return 'casual_leave';
      case 'sick':
        return 'sick_leave';
      case 'annual':
        return 'earned_leave';
      case 'maternity':
        return 'maternity_leave';
      case 'unpaid':
        return 'unpaid_leave';
      case 'festival_holiday':
        return 'festival_holiday';
      case 'compensatory_weekly_holiday':
        return 'compensatory_weekly_holiday';
      case 'custom':
      default:
        return 'custom_leave';
    }
  }

  const weeklyOffOverride = activeHolidays.find((h) => h.event_type === 'weekly_off_override');
  if (weeklyOffOverride) return 'weekly_off';

  if (isConfiguredWeeklyOffDate(isoDate, weeklyOffDay)) return 'weekly_off';

  return 'none';
}

export function getHolidayEventsByDateMap(holidayEvents: HolidayEvent[]): Map<string, HolidayEvent[]> {
  const map = new Map<string, HolidayEvent[]>();
  for (const h of holidayEvents) {
    if (!h.date || h.status === 'cancelled') continue;
    const arr = map.get(h.date) ?? [];
    arr.push(h);
    map.set(h.date, arr);
  }
  return map;
}

export function getLeavesByDateMap(
  leaves: LeaveRequest[],
  options?: { includePending?: boolean }
): Map<string, LeaveRequest[]> {
  const map = new Map<string, LeaveRequest[]>();
  for (const lv of leaves) {
    if (ACTIVE_LEAVE_STATUSES.has(lv.status) || (options?.includePending && lv.status === 'pending')) {
      for (const d of expandLeaveDates(lv)) {
        const arr = map.get(d) ?? [];
        arr.push(lv);
        map.set(d, arr);
      }
    }
  }
  return map;
}

export function getHolidayEventTypeBadgeColor(eventType: HolidayEventType): string {
  switch (eventType) {
    case 'government_holiday':
      return '#090D0A';
    case 'festival_holiday':
      return '#D97706';
    case 'factory_declared_holiday':
      return '#4F46E5';
    case 'compensatory_weekly_holiday':
      return '#0891B2';
    case 'alternative_holiday':
      return '#9333EA';
    case 'weekly_off_override':
    default:
      return '#64748B';
  }
}

export function countFestivalHolidayDutiesInMonth(
  attendance: AttendanceRecord[],
  holidayEvents: HolidayEvent[],
  monthYear: string,
  overtime: OvertimeRecord[] = [],
  ownerUserId?: string | null
): number {
  const festivalDates = new Set(
    holidayEvents
      .filter(
        (h) =>
          belongsToOwner(h.user_id, ownerUserId) &&
          h.status !== 'cancelled' &&
          h.event_type === 'festival_holiday' &&
          h.date.startsWith(monthYear)
      )
      .map((h) => h.date)
  );
  if (festivalDates.size === 0) return 0;

  const otEntriesByDate = groupOvertimeByDate(
    overtime.filter((o) => o?.date && o.date.startsWith(monthYear)),
    { ownerUserId }
  );

  const uniqueAtt = dedupeAttendanceByDate(
    attendance.filter((a) => a.date.startsWith(monthYear)),
    { ownerUserId: ownerUserId || undefined }
  );
  return uniqueAtt.filter(
    (a) =>
      a.status !== 'absent' &&
      !a.is_holiday_adjustment &&
      festivalDates.has(a.date) &&
      !isOvertimeOnlyDutyForDate(otEntriesByDate.get(a.date), a)
  ).length;
}

export function getTodayYearSafe(): number {
  return Number(getTodayIsoDate().slice(0, 4)) || new Date().getFullYear();
}
