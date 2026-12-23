import { INITIAL_COMPANIES, RMG_2026_GRADES, getDefaultDesignationIdForGrade } from '../data/rmgReference';
import type { Gender, WageScheduleId, WorkerProfile } from '../types/rmg';
import { DEFAULT_NIGHT_BILL_BDT, DEFAULT_SNACK_BILL_BDT } from './calculations';
import { getTodayIsoDate, parseIsoDateParts } from './dateHelpers';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

export interface ProfileMetaSnapshot {
  completed: boolean;
  updated_at_ms?: number;
  db_synced?: boolean;
  full_name: string;
  company_id: string | null;
  custom_company_name?: string;
  branch: string;
  worker_id: string;
  join_date: string;
  wage_schedule_id: WageScheduleId;
  grade_id: string | null;
  designation?: string;
  gender?: Gender | '';
  blood_group?: WorkerProfile['blood_group'];
  height?: string;
  weight?: number | null;
  address?: string;
  base_salary: number;
  custom_ot_rate: number | null;
  dearness_allowance?: number;
  snack_bill_rate?: number;
  night_bill_rate?: number;
  attendance_bonus: number;
  target_bonus: number;
  festival_bonus: number;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
}

export function createBlankProfile(userId: string): WorkerProfile {
  const defaultGrade = RMG_2026_GRADES[3] ?? RMG_2026_GRADES[0];
  return {
    id: userId,
    full_name: '',
    company_id: INITIAL_COMPANIES[0]?.id ?? null,
    custom_company_name: '',
    branch: INITIAL_COMPANIES[0]?.branches[0] ?? '',
    worker_id: '',
    join_date: getTodayIsoDate(),
    wage_schedule_id: 'rmg-2026',
    grade_id: defaultGrade.id,
    designation: getDefaultDesignationIdForGrade(defaultGrade.id),
    gender: '',
    blood_group: '',
    height: '',
    weight: null,
    address: '',
    base_salary:
      defaultGrade.basic_wage +
      defaultGrade.house_rent +
      defaultGrade.medical +
      defaultGrade.conveyance +
      defaultGrade.food,
    custom_ot_rate: null,
    dearness_allowance: 0,
    snack_bill_rate: DEFAULT_SNACK_BILL_BDT,
    night_bill_rate: DEFAULT_NIGHT_BILL_BDT,
    attendance_bonus: 300,
    target_bonus: 0,
    festival_bonus: 0,
    emergency_contact_name: '',
    emergency_contact_phone: '',
  };
}

export function extractProfileMeta(
  prof: WorkerProfile,
  completed = true,
  options?: { updatedAtMs?: number; dbSynced?: boolean }
): ProfileMetaSnapshot {
  return {
    completed,
    updated_at_ms: options?.updatedAtMs ?? Date.now(),
    db_synced: options?.dbSynced ?? true,
    full_name: prof.full_name,
    company_id: prof.company_id,
    custom_company_name: prof.custom_company_name ?? '',
    branch: prof.branch,
    worker_id: prof.worker_id,
    join_date: prof.join_date,
    wage_schedule_id: prof.wage_schedule_id ?? 'rmg-2026',
    grade_id: prof.grade_id,
    designation: prof.designation,
    gender: prof.gender,
    blood_group: prof.blood_group,
    height: prof.height,
    weight: prof.weight,
    address: prof.address,
    base_salary: prof.base_salary,
    custom_ot_rate: prof.custom_ot_rate,
    dearness_allowance: prof.dearness_allowance,
    snack_bill_rate: prof.snack_bill_rate,
    night_bill_rate: prof.night_bill_rate,
    attendance_bonus: prof.attendance_bonus,
    target_bonus: prof.target_bonus,
    festival_bonus: prof.festival_bonus,
    emergency_contact_name: prof.emergency_contact_name,
    emergency_contact_phone: prof.emergency_contact_phone,
  };
}

export function buildSupabaseProfilePayload(prof: WorkerProfile) {
  return {
    id: prof.id,
    full_name: prof.full_name.trim() || 'Worker',
    company_id: isUuid(prof.company_id) ? prof.company_id : null,
    company_code: prof.company_id ?? '',
    branch: prof.branch ?? '',
    worker_id: prof.worker_id ?? '',
    join_date: prof.join_date || getTodayIsoDate(),
    wage_schedule_id: prof.wage_schedule_id ?? 'rmg-2026',
    grade_id: isUuid(prof.grade_id) ? prof.grade_id : null,
    grade_code: prof.grade_id ?? 'grade-4',
    designation: prof.designation ?? getDefaultDesignationIdForGrade(prof.grade_id),
    gender: prof.gender === 'male' || prof.gender === 'female' ? prof.gender : '',
    blood_group: prof.blood_group ?? '',
    height: prof.height ?? '',
    weight:
      typeof prof.weight === 'number' && Number.isFinite(prof.weight) && prof.weight > 0
        ? prof.weight
        : null,
    address: prof.address ?? '',
    base_salary: Number.isFinite(prof.base_salary) ? prof.base_salary : 0,
    custom_ot_rate:
      typeof prof.custom_ot_rate === 'number' && Number.isFinite(prof.custom_ot_rate)
        ? prof.custom_ot_rate
        : null,
    dearness_allowance:
      typeof prof.dearness_allowance === 'number' && Number.isFinite(prof.dearness_allowance)
        ? prof.dearness_allowance
        : 0,
    snack_bill_rate:
      typeof prof.snack_bill_rate === 'number' && Number.isFinite(prof.snack_bill_rate)
        ? prof.snack_bill_rate
        : DEFAULT_SNACK_BILL_BDT,
    night_bill_rate:
      typeof prof.night_bill_rate === 'number' && Number.isFinite(prof.night_bill_rate)
        ? prof.night_bill_rate
        : DEFAULT_NIGHT_BILL_BDT,
    attendance_bonus: Number.isFinite(prof.attendance_bonus) ? prof.attendance_bonus : 0,
    target_bonus: Number.isFinite(prof.target_bonus) ? prof.target_bonus : 0,
    festival_bonus: Number.isFinite(prof.festival_bonus) ? prof.festival_bonus : 0,
    emergency_contact_name: prof.emergency_contact_name ?? '',
    emergency_contact_phone: prof.emergency_contact_phone ?? '',
    photo_url: prof.photo_url ?? '',
  };
}

export function normalizeGender(val: unknown): Gender | '' {
  return val === 'male' || val === 'female' ? val : '';
}

export function parseProfileMeta(userMetadata: unknown): Partial<ProfileMetaSnapshot> | undefined {
  if (!userMetadata || typeof userMetadata !== 'object') return undefined;
  const metaRecord = userMetadata as Record<string, unknown>;
  const raw = metaRecord.sm_profile_meta;
  const topLevelGender = normalizeGender(metaRecord.gender);

  if (raw && typeof raw === 'object') {
    const parsed = raw as Partial<ProfileMetaSnapshot>;
    if (!normalizeGender(parsed.gender) && topLevelGender) {
      return { ...parsed, gender: topLevelGender };
    }
    return parsed;
  }

  if (topLevelGender) {
    return { gender: topLevelGender };
  }

  return undefined;
}

function isValidIsoDateString(val: unknown): val is string {
  return typeof val === 'string' && parseIsoDateParts(val) !== null;
}

/**
 * Merges blank defaults, local profile cache, auth metadata snapshot, and database profile row.
 * When `preferLocalOrMeta` is true (or `meta.db_synced === false`, meaning a profile DB upsert failed or
 * is still pending sync), local/metadata edits take priority over potentially stale `dbProfile` rows
 * so user changes like `join_date` never snap back to an older database default.
 */
export function mergeHydratedProfile(params: {
  uid: string;
  dbProfile: Record<string, unknown> | null;
  meta: Partial<ProfileMetaSnapshot> | undefined;
  localProfile: WorkerProfile | null;
  preferLocalOrMeta?: boolean;
}): WorkerProfile {
  const blank = createBlankProfile(params.uid);
  const local = params.localProfile;
  const meta = params.meta;
  const db = params.dbProfile as (Partial<WorkerProfile> & {
    company_code?: string;
    grade_code?: string;
  }) | null;

  const dbIsStaleOrUnsynced = Boolean(params.preferLocalOrMeta || meta?.db_synced === false);

  const orderedLayers: Array<Partial<WorkerProfile> | null | undefined> = dbIsStaleOrUnsynced
    ? [blank, db, meta, local]
    : [blank, local, meta, db];

  const merged: WorkerProfile = { ...blank };
  for (const layer of orderedLayers) {
    if (!layer) continue;
    for (const [k, v] of Object.entries(layer)) {
      if (v !== undefined) {
        (merged as unknown as Record<string, unknown>)[k] = v;
      }
    }
  }

  const resolvedGradeId = dbIsStaleOrUnsynced
    ? (typeof local?.grade_id === 'string' && local.grade_id) ||
      (typeof meta?.grade_id === 'string' && meta.grade_id) ||
      (typeof db?.grade_code === 'string' && db.grade_code) ||
      (typeof db?.grade_id === 'string' && db.grade_id) ||
      blank.grade_id
    : (typeof db?.grade_code === 'string' && db.grade_code) ||
      (typeof meta?.grade_id === 'string' && meta.grade_id) ||
      (typeof local?.grade_id === 'string' && local.grade_id) ||
      (typeof db?.grade_id === 'string' && db.grade_id) ||
      blank.grade_id;

  const dbCompanyId =
    (typeof db?.company_id === 'string' && db.company_id) ||
    (typeof db?.company_code === 'string' && db.company_code) ||
    undefined;
  const metaCompanyId = meta && 'company_id' in meta ? meta.company_id : undefined;
  const localCompanyId = local && 'company_id' in local ? local.company_id : undefined;

  const resolvedCompanyId = dbIsStaleOrUnsynced
    ? localCompanyId !== undefined
      ? localCompanyId
      : metaCompanyId !== undefined
        ? metaCompanyId
        : dbCompanyId !== undefined
          ? dbCompanyId
          : blank.company_id
    : dbCompanyId !== undefined
      ? dbCompanyId
      : metaCompanyId !== undefined
        ? metaCompanyId
        : localCompanyId !== undefined
          ? localCompanyId
          : blank.company_id;

  const resolvedJoinDate = dbIsStaleOrUnsynced
    ? (isValidIsoDateString(local?.join_date) && local.join_date) ||
      (isValidIsoDateString(meta?.join_date) && meta.join_date) ||
      (isValidIsoDateString(db?.join_date) && db.join_date) ||
      blank.join_date
    : (isValidIsoDateString(db?.join_date) && db.join_date) ||
      (isValidIsoDateString(meta?.join_date) && meta.join_date) ||
      (isValidIsoDateString(local?.join_date) && local.join_date) ||
      blank.join_date;

  const resolvedDesignation = dbIsStaleOrUnsynced
    ? local?.designation ||
      meta?.designation ||
      (typeof db?.designation === 'string' && db.designation) ||
      getDefaultDesignationIdForGrade(resolvedGradeId ?? undefined)
    : (typeof db?.designation === 'string' && db.designation) ||
      meta?.designation ||
      local?.designation ||
      getDefaultDesignationIdForGrade(resolvedGradeId ?? undefined);

  const resolvedGender: Gender | '' = dbIsStaleOrUnsynced
    ? normalizeGender(local?.gender) ||
      normalizeGender(meta?.gender) ||
      normalizeGender(db?.gender) ||
      ''
    : normalizeGender(db?.gender) ||
      normalizeGender(meta?.gender) ||
      normalizeGender(local?.gender) ||
      '';

  const resolvedCustomCompanyName = dbIsStaleOrUnsynced
    ? (typeof local?.custom_company_name === 'string' && local.custom_company_name) ||
      (typeof meta?.custom_company_name === 'string' && meta.custom_company_name) ||
      ''
    : (typeof meta?.custom_company_name === 'string' && meta.custom_company_name) ||
      (typeof local?.custom_company_name === 'string' && local.custom_company_name) ||
      '';

  const normalizeSchedule = (v: unknown): WageScheduleId | undefined =>
    v === 'rmg-2023' || v === 'rmg-2026' ? v : undefined;

  const resolvedWageScheduleId: WageScheduleId = dbIsStaleOrUnsynced
    ? normalizeSchedule(local?.wage_schedule_id) ??
      normalizeSchedule(meta?.wage_schedule_id) ??
      normalizeSchedule(db?.wage_schedule_id) ??
      'rmg-2026'
    : normalizeSchedule(db?.wage_schedule_id) ??
      normalizeSchedule(meta?.wage_schedule_id) ??
      normalizeSchedule(local?.wage_schedule_id) ??
      'rmg-2026';

  return {
    ...merged,
    id: params.uid,
    company_id: resolvedCompanyId ?? null,
    custom_company_name: resolvedCustomCompanyName,
    grade_id: resolvedGradeId ?? null,
    join_date: resolvedJoinDate,
    wage_schedule_id: resolvedWageScheduleId,
    designation: resolvedDesignation,
    gender: resolvedGender,
  };
}
