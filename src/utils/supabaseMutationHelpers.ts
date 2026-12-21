import type { PaySlip } from '../types/rmg';

export type MutationErrorKind =
  | 'locked_payslip'
  | 'validation'
  | 'authorization'
  | 'constraint'
  | 'network'
  | 'unexpected';

export interface SupabaseErrorLike {
  message?: string | null;
  code?: string | null;
  details?: string | null;
  hint?: string | null;
  status?: number | null;
}

export interface ClassifiedMutationError {
  kind: MutationErrorKind;
  code: string;
  message: string;
  i18nKey: string;
  isSchemaCacheMissing: boolean;
  isLockedPayslip: boolean;
}

export class MutationError extends Error {
  readonly kind: MutationErrorKind;
  readonly code: string;
  readonly i18nKey: string;
  readonly isSchemaCacheMissing: boolean;
  readonly isLockedPayslip: boolean;

  constructor(classified: ClassifiedMutationError) {
    super(classified.message);
    this.name = 'MutationError';
    this.kind = classified.kind;
    this.code = classified.code;
    this.i18nKey = classified.i18nKey;
    this.isSchemaCacheMissing = classified.isSchemaCacheMissing;
    this.isLockedPayslip = classified.isLockedPayslip;
  }
}

const SCHEMA_CACHE_RE = /column .* does not exist|schema cache|pgrst204/i;
const LOCKED_PAYSLIP_RE = /LOCKED_PAYSLIP_IMMUTABLE|locked payslip/i;
const NETWORK_RE = /failed to fetch|networkerror|network request failed|load failed|timeout|econn|offline|socket/i;
const AUTH_RE = /permission denied|row-level security|jwt|not authorized|unauthorized|forbidden|invalid api key/i;
const CONSTRAINT_RE = /duplicate key|unique constraint|foreign key|violates check|already exists/i;
const VALIDATION_RE = /invalid input syntax|null value in column|value too long|out of range/i;

function sanitizeSafeMessage(raw: string, fallback: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  // Strip any accidental bearer tokens / long secrets from error strings
  const redacted = trimmed
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[redacted-token]');
  return redacted.slice(0, 240);
}

export function isSchemaColumnFallbackError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as SupabaseErrorLike;
  const code = typeof err.code === 'string' ? err.code : '';
  const msg = typeof err.message === 'string' ? err.message : '';
  return code === 'PGRST204' || code === '42703' || SCHEMA_CACHE_RE.test(msg);
}

const MISSING_RPC_RE = /could not find the function|function .* does not exist|pgrst202/i;

/**
 * Returns true ONLY when the server reports that the target RPC function has not
 * yet been deployed to the database schema cache. Real permission, constraint,
 * validation, or network errors MUST return false so callers never silently fall
 * back to non-atomic sequential requests.
 */
export function isMissingRpcFunctionError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as SupabaseErrorLike;
  const code = typeof err.code === 'string' ? err.code : '';
  const msg = typeof err.message === 'string' ? err.message : '';
  return code === 'PGRST202' || code === '42883' || MISSING_RPC_RE.test(msg);
}

export function classifySupabaseError(
  error: unknown,
  fallbackMessage = 'Operation failed',
  fallbackI18nKey = 'common.saveFailed'
): ClassifiedMutationError {
  if (error instanceof MutationError) {
    return {
      kind: error.kind,
      code: error.code,
      message: error.message,
      i18nKey: error.i18nKey,
      isSchemaCacheMissing: error.isSchemaCacheMissing,
      isLockedPayslip: error.isLockedPayslip,
    };
  }

  const rawObj = (error && typeof error === 'object' ? error : {}) as SupabaseErrorLike;
  const code = typeof rawObj.code === 'string' ? rawObj.code : '';
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof rawObj.message === 'string'
        ? rawObj.message
        : typeof error === 'string'
          ? error
          : fallbackMessage;
  const message = sanitizeSafeMessage(rawMessage, fallbackMessage);
  const status = typeof rawObj.status === 'number' ? rawObj.status : 0;
  const isSchemaCacheMissing = isSchemaColumnFallbackError(error);

  if (LOCKED_PAYSLIP_RE.test(rawMessage)) {
    return {
      kind: 'locked_payslip',
      code: code || 'LOCKED_PAYSLIP_IMMUTABLE',
      message,
      i18nKey: 'common.lockedPayslipError',
      isSchemaCacheMissing: false,
      isLockedPayslip: true,
    };
  }

  if (
    code === '42501' ||
    code === 'PGRST301' ||
    status === 401 ||
    status === 403 ||
    AUTH_RE.test(rawMessage)
  ) {
    return {
      kind: 'authorization',
      code: code || 'AUTH_DENIED',
      message,
      i18nKey: 'common.permissionDenied',
      isSchemaCacheMissing,
      isLockedPayslip: false,
    };
  }

  if (
    code === '23505' ||
    code === '23503' ||
    code === '23514' ||
    status === 409 ||
    CONSTRAINT_RE.test(rawMessage)
  ) {
    return {
      kind: 'constraint',
      code: code || 'CONSTRAINT_VIOLATION',
      message,
      i18nKey: 'common.duplicateOrConflict',
      isSchemaCacheMissing,
      isLockedPayslip: false,
    };
  }

  if (code === '22P02' || code === '23502' || code === '22001' || VALIDATION_RE.test(rawMessage)) {
    return {
      kind: 'validation',
      code: code || 'VALIDATION_ERROR',
      message,
      i18nKey: 'common.validationFailed',
      isSchemaCacheMissing,
      isLockedPayslip: false,
    };
  }

  if (NETWORK_RE.test(rawMessage) || status === 0 && /fetch|network/i.test(rawMessage)) {
    return {
      kind: 'network',
      code: code || 'NETWORK_ERROR',
      message,
      i18nKey: 'common.networkError',
      isSchemaCacheMissing: false,
      isLockedPayslip: false,
    };
  }

  return {
    kind: 'unexpected',
    code: code || 'UNEXPECTED_ERROR',
    message,
    i18nKey: fallbackI18nKey,
    isSchemaCacheMissing,
    isLockedPayslip: false,
  };
}

/**
 * Throws a classified MutationError whenever a resolved Supabase response
 * contains a non-null `error` property. Never treats `{ error }` as success.
 */
export function assertSupabaseSuccess<T>(
  result: { data?: T; error?: SupabaseErrorLike | null } | null | undefined,
  fallbackMessage: string,
  fallbackI18nKey = 'common.saveFailed'
): T | undefined {
  if (!result) {
    return undefined;
  }
  if (result.error) {
    throw new MutationError(classifySupabaseError(result.error, fallbackMessage, fallbackI18nKey));
  }
  return result.data;
}

export function getLocalizedMutationErrorKey(
  error: unknown,
  fallbackI18nKey = 'common.saveFailed'
): string {
  return classifySupabaseError(error, 'Operation failed', fallbackI18nKey).i18nKey;
}

/**
 * Client-side pre-check mirroring the database-level locked payslip immutability trigger.
 * Prevents accidental overwrites or re-locking attempts against already-locked months.
 */
export function canSavePaySlipForMonth(
  existingSlips: ReadonlyArray<Pick<PaySlip, 'month_year' | 'locked'>>,
  monthYear: string
): { allowed: boolean; reason?: 'already_locked' } {
  const existing = existingSlips.find((slip) => slip.month_year === monthYear);
  if (existing && existing.locked) {
    return { allowed: false, reason: 'already_locked' };
  }
  return { allowed: true };
}

export interface InFlightMutationGuard {
  isBusy: (key: string) => boolean;
  runExclusive: <T>(key: string, fn: () => Promise<T>) => Promise<{ skipped: boolean; value?: T }>;
}

/**
 * Synchronous in-flight guard preventing duplicate concurrent submissions for the
 * same logical mutation key (e.g., `payslip:2026-12`, `daylog:2026-12-15`).
 * Always releases the key inside `finally`.
 */
export function createInFlightMutationGuard(): InFlightMutationGuard {
  const active = new Set<string>();
  return {
    isBusy: (key) => active.has(key),
    runExclusive: async <T>(key: string, fn: () => Promise<T>) => {
      if (active.has(key)) {
        return { skipped: true };
      }
      active.add(key);
      try {
        const value = await fn();
        return { skipped: false, value };
      } finally {
        active.delete(key);
      }
    },
  };
}

/**
 * Coordinates an optimistic mutation with auth-epoch stale-response protection
 * and automatic rollback when the remote database write fails or throws.
 */
export async function executeOptimisticWithRollback(params: {
  getEpoch: () => number;
  applyOptimistic: () => void;
  rollback: () => void;
  remoteWrite: () => Promise<{ error?: SupabaseErrorLike | null } | void>;
  onError?: (err: MutationError) => void;
  fallbackMessage?: string;
  fallbackI18nKey?: string;
}): Promise<{ ok: boolean; stale?: boolean; error?: MutationError }> {
  const startEpoch = params.getEpoch();
  params.applyOptimistic();

  try {
    const result = await params.remoteWrite();
    if (result && result.error) {
      throw new MutationError(
        classifySupabaseError(
          result.error,
          params.fallbackMessage ?? 'Operation failed',
          params.fallbackI18nKey ?? 'common.saveFailed'
        )
      );
    }
    if (params.getEpoch() !== startEpoch) {
      return { ok: false, stale: true };
    }
    return { ok: true };
  } catch (rawErr) {
    const classified =
      rawErr instanceof MutationError
        ? rawErr
        : new MutationError(
            classifySupabaseError(
              rawErr,
              params.fallbackMessage ?? 'Operation failed',
              params.fallbackI18nKey ?? 'common.saveFailed'
            )
          );
    if (params.getEpoch() !== startEpoch) {
      return { ok: false, stale: true, error: classified };
    }
    params.rollback();
    params.onError?.(classified);
    return { ok: false, error: classified };
  }
}

export interface AtomicRpcResult<T = unknown> {
  mode: 'rpc' | 'legacy_fallback';
  data?: T | null;
}

/**
 * Executes a multi-step database mutation via an atomic PostgreSQL RPC when deployed.
 * - If the RPC succeeds, returns `{ mode: 'rpc', data }`.
 * - If the RPC fails for ANY real error (RLS, constraint, validation, network,
 *   or transaction failure), throws immediately — NEVER falls back to non-atomic
 *   sequential writes.
 * - ONLY when the server reports the RPC function is not yet deployed (`PGRST202` /
 *   `42883`), runs the caller-supplied `legacyFallback` with explicit reconciliation
 *   if a later step fails after an earlier write already succeeded in the database.
 */
export async function executeAtomicRpcOrFallback<T = unknown>(params: {
  rpcName: string;
  runRpc: () => Promise<{ data?: T | null; error?: SupabaseErrorLike | null }>;
  legacyFallback: () => Promise<T | undefined>;
  fallbackMessage: string;
  fallbackI18nKey?: string;
  onLegacyFallback?: (rpcName: string) => void;
}): Promise<AtomicRpcResult<T>> {
  const rpcRes = await params.runRpc();
  if (!rpcRes.error) {
    return { mode: 'rpc', data: rpcRes.data };
  }
  if (!isMissingRpcFunctionError(rpcRes.error)) {
    throw new MutationError(
      classifySupabaseError(
        rpcRes.error,
        params.fallbackMessage,
        params.fallbackI18nKey ?? 'common.saveFailed'
      )
    );
  }
  params.onLegacyFallback?.(params.rpcName);
  const data = await params.legacyFallback();
  return { mode: 'legacy_fallback', data };
}

export type DeleteStepStatus = 'deleted' | 'failed' | 'uncertain';

export interface DeleteStepOutcome {
  status: DeleteStepStatus;
  error?: MutationError;
}

export interface DayLogDeleteReconciliationResult {
  allDeleted: boolean;
  attendanceDeleted: boolean;
  overtimeDeleted: boolean;
  shouldReconcileLocal: boolean;
  attendanceExists?: boolean;
  overtimeExists?: boolean;
  primaryError?: MutationError;
  hasUncertainOutcome: boolean;
  stale?: boolean;
}

async function runIndependentDeleteStep(
  fn: () => Promise<{ error?: SupabaseErrorLike | null } | null | undefined>,
  fallbackMessage: string
): Promise<DeleteStepOutcome> {
  try {
    const res = await fn();
    if (res && res.error) {
      return {
        status: 'failed',
        error: new MutationError(classifySupabaseError(res.error, fallbackMessage, 'common.deleteFailed')),
      };
    }
    return { status: 'deleted' };
  } catch (thrown) {
    return {
      status: 'uncertain',
      error: new MutationError(classifySupabaseError(thrown, fallbackMessage, 'common.deleteFailed')),
    };
  }
}

async function safeRefetchRowExists(
  fn?: () => Promise<{ exists: boolean | null; error?: SupabaseErrorLike | null }>
): Promise<boolean | null> {
  if (!fn) return null;
  try {
    const res = await fn();
    if (!res || res.error || typeof res.exists !== 'boolean') return null;
    return res.exists;
  } catch {
    return null;
  }
}

/**
 * Runs attendance and overtime DELETE requests independently using Promise.allSettled
 * so a thrown transport exception on one request never masks the outcome of the other.
 * When a transport failure leaves commit state uncertain, performs an optional
 * authenticated, user-scoped re-fetch and reconciles local state from the server's
 * authoritative result without guessing.
 */
export async function executeIndependentDayLogDeleteFallback(params: {
  deleteAttendance: () => Promise<{ error?: SupabaseErrorLike | null } | null | undefined>;
  deleteOvertime: () => Promise<{ error?: SupabaseErrorLike | null } | null | undefined>;
  refetchAttendanceExists?: () => Promise<{ exists: boolean | null; error?: SupabaseErrorLike | null }>;
  refetchOvertimeExists?: () => Promise<{ exists: boolean | null; error?: SupabaseErrorLike | null }>;
  getEpoch?: () => number;
}): Promise<DayLogDeleteReconciliationResult> {
  const startEpoch = params.getEpoch?.();

  const [attSettled, otSettled] = await Promise.allSettled([
    runIndependentDeleteStep(params.deleteAttendance, 'Failed to delete attendance record'),
    runIndependentDeleteStep(params.deleteOvertime, 'Failed to delete overtime record'),
  ]);

  if (params.getEpoch && startEpoch !== undefined && params.getEpoch() !== startEpoch) {
    return {
      allDeleted: false,
      attendanceDeleted: false,
      overtimeDeleted: false,
      shouldReconcileLocal: false,
      hasUncertainOutcome: false,
      stale: true,
    };
  }

  const attOutcome: DeleteStepOutcome =
    attSettled.status === 'fulfilled'
      ? attSettled.value
      : {
          status: 'uncertain',
          error: new MutationError(
            classifySupabaseError(attSettled.reason, 'Failed to delete attendance record', 'common.deleteFailed')
          ),
        };
  const otOutcome: DeleteStepOutcome =
    otSettled.status === 'fulfilled'
      ? otSettled.value
      : {
          status: 'uncertain',
          error: new MutationError(
            classifySupabaseError(otSettled.reason, 'Failed to delete overtime record', 'common.deleteFailed')
          ),
        };

  let attendanceDeleted = attOutcome.status === 'deleted';
  let overtimeDeleted = otOutcome.status === 'deleted';
  let attendanceExists: boolean | undefined =
    attOutcome.status === 'deleted' ? false : attOutcome.status === 'failed' ? true : undefined;
  let overtimeExists: boolean | undefined =
    otOutcome.status === 'deleted' ? false : otOutcome.status === 'failed' ? true : undefined;

  const needAttRefetch = attOutcome.status === 'uncertain' && Boolean(params.refetchAttendanceExists);
  const needOtRefetch = otOutcome.status === 'uncertain' && Boolean(params.refetchOvertimeExists);

  if (needAttRefetch || needOtRefetch) {
    const [attRefetchRes, otRefetchRes] = await Promise.all([
      needAttRefetch ? safeRefetchRowExists(params.refetchAttendanceExists) : Promise.resolve(null),
      needOtRefetch ? safeRefetchRowExists(params.refetchOvertimeExists) : Promise.resolve(null),
    ]);

    if (params.getEpoch && startEpoch !== undefined && params.getEpoch() !== startEpoch) {
      return {
        allDeleted: false,
        attendanceDeleted: false,
        overtimeDeleted: false,
        shouldReconcileLocal: false,
        hasUncertainOutcome: false,
        stale: true,
      };
    }

    if (needAttRefetch && attRefetchRes !== null) {
      attendanceExists = attRefetchRes;
      attendanceDeleted = attRefetchRes === false;
    }
    if (needOtRefetch && otRefetchRes !== null) {
      overtimeExists = otRefetchRes;
      overtimeDeleted = otRefetchRes === false;
    }
  }

  const hasUncertainOutcome =
    (attOutcome.status === 'uncertain' && attendanceExists === undefined) ||
    (otOutcome.status === 'uncertain' && overtimeExists === undefined);

  const allDeleted = attendanceDeleted && overtimeDeleted;
  const shouldReconcileLocal = attendanceDeleted || overtimeDeleted;

  let primaryError: MutationError | undefined;
  if (!allDeleted) {
    if (!attendanceDeleted && attOutcome.error) {
      primaryError = attOutcome.error;
    } else if (!overtimeDeleted && otOutcome.error) {
      primaryError = otOutcome.error;
    } else {
      primaryError = new MutationError(
        classifySupabaseError(
          new Error('Day log deletion could not be fully confirmed'),
          'Failed to delete day log',
          'common.deleteFailed'
        )
      );
    }
  }

  return {
    allDeleted,
    attendanceDeleted,
    overtimeDeleted,
    shouldReconcileLocal,
    attendanceExists,
    overtimeExists,
    primaryError,
    hasUncertainOutcome,
  };
}

export interface HolidayConflictClearFilter {
  user_id: string;
  date: string;
  duty_type: 'general_duty';
  alternative_holiday_date: string;
}

/**
 * Builds the strict target-row filter for clearing a conflicting general-duty
 * alternative holiday assignment. Matches the PostgreSQL RPC condition in
 * migration 011 so unrelated, normal-duty, self-date, or stale rows can never
 * be cleared.
 */
export function buildHolidayConflictClearFilter(params: {
  userId: string;
  workDate: string;
  dutyType: string;
  alternativeHolidayDate: string | null | undefined;
  replaceHolidayConflictWorkDate: string | null | undefined;
}): HolidayConflictClearFilter | null {
  const conflictDate = (params.replaceHolidayConflictWorkDate ?? '').trim();
  const altHoliday = (params.alternativeHolidayDate ?? '').trim();
  if (
    !params.userId ||
    params.dutyType !== 'general_duty' ||
    !altHoliday ||
    !conflictDate ||
    conflictDate === params.workDate ||
    altHoliday === params.workDate
  ) {
    return null;
  }
  return {
    user_id: params.userId,
    date: conflictDate,
    duty_type: 'general_duty',
    alternative_holiday_date: altHoliday,
  };
}

export function doesRowMatchHolidayConflictFilter(
  row: {
    user_id?: string | null;
    date: string;
    duty_type?: string | null;
    alternative_holiday_date?: string | null;
  },
  filter: HolidayConflictClearFilter
): boolean {
  return (
    row.user_id === filter.user_id &&
    row.date === filter.date &&
    row.duty_type === filter.duty_type &&
    row.alternative_holiday_date === filter.alternative_holiday_date
  );
}


