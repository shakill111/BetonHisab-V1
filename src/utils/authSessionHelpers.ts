import {
  INITIAL_ADS,
  INITIAL_COMPANIES,
  OFFICIAL_HELPLINES,
  RMG_2026_GRADES,
  createInitialSeedData,
} from '../data/rmgReference';
import type {
  AdPlacement,
  AppNotification,
  AppUser,
  AttendanceRecord,
  Company,
  Gender,
  Helpline,
  HolidayEvent,
  LanguagePref,
  LeaveBalanceAdjustment,
  LeaveCategoryRule,
  LeavePolicySettings,
  LeaveRequest,
  NotificationPreferences,
  OvertimeRecord,
  PaySlip,
  UserRole,
  WageGrade,
  WorkerProfile,
} from '../types/rmg';
import { getCurrentMonthYear, getTodayIsoDate } from './dateHelpers';
import {
  createDefaultLeavePolicySettings,
  normalizeLoadedLeavePolicy,
} from './leaveHolidayEngine';
import type { ReminderTracker } from './notificationEngine';
import { createBlankProfile, isUuid } from './profileHydrationHelpers';

export const DEMO_WORKER_ID = 'worker-local-01';
export const DEMO_WORKER_EMAIL = 'rahima.worker@betonhisab.bd';
export const APP_STATE_STORAGE_KEY = 'betonhisab_rmg_state_v2';
export const LEGACY_STORAGE_KEY = 'shromikmate_rmg_state_v2';
export const DEMO_SESSION_STORAGE_KEY = 'betonhisab_demo_session_v1';

export type SessionKind = 'anonymous' | 'demo' | 'authenticated';

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

/**
 * Non-sensitive local account metadata only.
 * Plaintext passwords, password hashes, and auth tokens must NEVER be stored here.
 */
export interface LocalRegisteredAccount {
  email: string;
  role: UserRole;
  hasCompletedProfile: boolean;
  userId?: string;
  gender?: Gender | '';
}

export interface LegacyCredentialScrubResult {
  accounts: LocalRegisteredAccount[];
  removedPlaintextPasswords: boolean;
  removedSensitiveFields: boolean;
  affectedNonDemoEmails: string[];
}

export interface PersistedAppState {
  user: AppUser | null;
  hasCompletedProfile: boolean;
  registeredAccounts: LocalRegisteredAccount[];
  profile: WorkerProfile;
  attendance: AttendanceRecord[];
  overtime: OvertimeRecord[];
  leaves: LeaveRequest[];
  holidayEvents: HolidayEvent[];
  leaveRules: LeaveCategoryRule[];
  leaveAdjustments: LeaveBalanceAdjustment[];
  leavePolicy: LeavePolicySettings;
  paySlips: PaySlip[];
  companies: Company[];
  grades: WageGrade[];
  helplines: Helpline[];
  ads: AdPlacement[];
  notifications: AppNotification[];
  dismissedNotificationIds: string[];
  readGlobalNotificationIds: string[];
  notificationPrefs: NotificationPreferences;
  reminderTracker: ReminderTracker;
  holidayCompensationTarget: number;
}

const FORBIDDEN_CREDENTIAL_KEYS = [
  'password',
  'passwordHash',
  'password_hash',
  'accessToken',
  'access_token',
  'refreshToken',
  'refresh_token',
  'token',
] as const;

const FORBIDDEN_CREDENTIAL_KEY_SET: ReadonlySet<string> = new Set(FORBIDDEN_CREDENTIAL_KEYS);

/**
 * Recursively strips forbidden credential/token keys from plain objects and arrays
 * without copying, hashing, or trusting any secret values.
 */
export function stripCredentialKeysDeep<T>(value: T, seen: WeakSet<object> = new WeakSet()): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  const obj = value as unknown as object;
  if (seen.has(obj)) {
    return value;
  }
  seen.add(obj);

  if (Array.isArray(value)) {
    return value.map((item) => stripCredentialKeysDeep(item, seen)) as unknown as T;
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_CREDENTIAL_KEY_SET.has(k)) {
      continue;
    }
    out[k] = stripCredentialKeysDeep(v, seen);
  }
  return out as T;
}

function isDemoOwnedRecord(record: unknown): boolean {
  if (!record || typeof record !== 'object') return false;
  const uid = (record as Record<string, unknown>).user_id;
  if (uid === undefined || uid === null || uid === '') return true;
  return uid === DEMO_WORKER_ID;
}

function filterDemoOwnedRecords<T>(list: unknown): T[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((item) => isDemoOwnedRecord(item))
    .map((item) => stripCredentialKeysDeep(item)) as T[];
}

export function isDemoUserId(userId: string | null | undefined): boolean {
  return userId === DEMO_WORKER_ID;
}

export function getSessionKind(userId: string | null | undefined): SessionKind {
  if (!userId) return 'anonymous';
  if (isDemoUserId(userId)) return 'demo';
  return 'authenticated';
}

/**
 * Centralized guard ensuring Demo Mode or non-UUID identities can never send
 * mutations to real user-owned Supabase tables.
 */
export function canMutateSupabaseForUser(
  userId: string | null | undefined,
  supabaseReady: boolean
): boolean {
  if (!supabaseReady) return false;
  if (!userId || isDemoUserId(userId)) return false;
  return isUuid(userId);
}

export function isFreshAuthEpoch(startedEpoch: number, currentEpoch: number): boolean {
  return startedEpoch === currentEpoch;
}

/**
 * Scrubs any legacy plaintext passwords or unexpected secret/token fields from
 * persisted account metadata without copying, hashing, or trusting credentials.
 */
export function scrubLegacyAccountCredentials(rawAccounts: unknown): LegacyCredentialScrubResult {
  if (!Array.isArray(rawAccounts)) {
    return {
      accounts: [],
      removedPlaintextPasswords: false,
      removedSensitiveFields: false,
      affectedNonDemoEmails: [],
    };
  }

  let removedPlaintextPasswords = false;
  let removedSensitiveFields = false;
  const affectedNonDemoEmails: string[] = [];
  const accounts: LocalRegisteredAccount[] = [];

  for (const item of rawAccounts) {
    if (!item || typeof item !== 'object') {
      removedSensitiveFields = true;
      continue;
    }
    const record = item as Record<string, unknown>;
    const email = typeof record.email === 'string' ? record.email.trim().toLowerCase() : '';
    const userId = typeof record.userId === 'string' && record.userId ? record.userId : undefined;
    const isDemo = isDemoUserId(userId) || email === DEMO_WORKER_EMAIL;

    const rawPassword = record.password;
    if (Object.prototype.hasOwnProperty.call(record, 'password')) {
      removedSensitiveFields = true;
      if (typeof rawPassword === 'string' && rawPassword.length > 0) {
        removedPlaintextPasswords = true;
        if (!isDemo && email) {
          affectedNonDemoEmails.push(email);
        }
      }
    }

    for (const key of FORBIDDEN_CREDENTIAL_KEYS) {
      if (key !== 'password' && Object.prototype.hasOwnProperty.call(record, key)) {
        removedSensitiveFields = true;
      }
    }

    if (!email || isDemo) {
      continue;
    }

    const gender: Gender | '' | undefined =
      record.gender === 'male' || record.gender === 'female' ? record.gender : undefined;

    accounts.push({
      email,
      role: 'worker',
      hasCompletedProfile: Boolean(record.hasCompletedProfile),
      ...(userId ? { userId } : {}),
      ...(gender ? { gender } : {}),
    });
  }

  return {
    accounts,
    removedPlaintextPasswords,
    removedSensitiveFields,
    affectedNonDemoEmails,
  };
}

/**
 * Defense-in-depth sanitizer before writing non-demo state to localStorage.
 * Ensures zero credential keys ever reach browser storage.
 */
export function stripSensitiveFieldsForStorage(state: PersistedAppState): PersistedAppState {
  const { accounts } = scrubLegacyAccountCredentials(state.registeredAccounts);
  const sanitized = stripCredentialKeysDeep({
    ...state,
    registeredAccounts: accounts,
  });
  return sanitized;
}

/**
 * Strict identity & structural check proving a snapshot genuinely belongs to
 * the Demo Worker and is not a real-user or tampered payload.
 */
export function isValidDemoSnapshot(raw: unknown): raw is PersistedAppState {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Record<string, unknown>;
  const user = candidate.user as Record<string, unknown> | null | undefined;
  const profile = candidate.profile as Record<string, unknown> | null | undefined;

  if (!user || typeof user !== 'object' || user.id !== DEMO_WORKER_ID) return false;
  if (
    typeof user.email === 'string' &&
    user.email.trim().length > 0 &&
    user.email.trim().toLowerCase() !== DEMO_WORKER_EMAIL
  ) {
    return false;
  }
  if (!profile || typeof profile !== 'object' || profile.id !== DEMO_WORKER_ID) return false;
  if (!Array.isArray(candidate.attendance)) return false;
  if (!Array.isArray(candidate.overtime)) return false;
  if (!Array.isArray(candidate.leaves)) return false;
  if (!Array.isArray(candidate.paySlips)) return false;
  return true;
}

/**
 * Sanitizes a verified Demo snapshot while preserving all valid Demo edits,
 * logs, payslips, leaves, profile changes, and preferences.
 * Any forbidden credential/token fields or non-demo records are stripped.
 */
export function sanitizeDemoSnapshot(
  parsed: PersistedAppState,
  fallbackBase: PersistedAppState,
  language: LanguagePref,
  monthYear: string = getCurrentMonthYear(),
  todayIso: string = getTodayIsoDate()
): PersistedAppState {
  const seedBase = buildDemoSessionState(fallbackBase, language, monthYear, todayIso);
  const parsedObj = stripCredentialKeysDeep(parsed) as Partial<PersistedAppState>;
  const parsedUser = parsedObj.user;
  const resolvedLang: LanguagePref =
    parsedUser?.language_pref === 'en' || parsedUser?.language_pref === 'bn'
      ? parsedUser.language_pref
      : language;

  const mergedProfile: WorkerProfile = {
    ...seedBase.profile,
    ...(parsedObj.profile ?? {}),
    id: DEMO_WORKER_ID,
  };

  return {
    ...seedBase,
    user: {
      id: DEMO_WORKER_ID,
      email: DEMO_WORKER_EMAIL,
      role: 'worker',
      language_pref: resolvedLang,
      public_user_id: null,
    },
    hasCompletedProfile:
      typeof parsedObj.hasCompletedProfile === 'boolean' ? parsedObj.hasCompletedProfile : true,
    registeredAccounts: [],
    profile: mergedProfile,
    attendance: filterDemoOwnedRecords<AttendanceRecord>(parsedObj.attendance),
    overtime: filterDemoOwnedRecords<OvertimeRecord>(parsedObj.overtime),
    leaves: filterDemoOwnedRecords<LeaveRequest>(parsedObj.leaves),
    holidayEvents: filterDemoOwnedRecords<HolidayEvent>(parsedObj.holidayEvents),
    leaveRules: filterDemoOwnedRecords<LeaveCategoryRule>(parsedObj.leaveRules),
    leaveAdjustments: filterDemoOwnedRecords<LeaveBalanceAdjustment>(parsedObj.leaveAdjustments),
    leavePolicy: parsedObj.leavePolicy
      ? normalizeLoadedLeavePolicy(parsedObj.leavePolicy as Partial<LeavePolicySettings>)
      : createDefaultLeavePolicySettings(),
    paySlips: filterDemoOwnedRecords<PaySlip>(parsedObj.paySlips),
    companies:
      Array.isArray(parsedObj.companies) && parsedObj.companies.length > 0
        ? parsedObj.companies
        : seedBase.companies,
    grades:
      Array.isArray(parsedObj.grades) && parsedObj.grades.length > 0
        ? parsedObj.grades
        : seedBase.grades,
    helplines:
      Array.isArray(parsedObj.helplines) && parsedObj.helplines.length > 0
        ? parsedObj.helplines
        : seedBase.helplines,
    ads:
      Array.isArray(parsedObj.ads) && parsedObj.ads.length > 0 ? parsedObj.ads : seedBase.ads,
    notifications: Array.isArray(parsedObj.notifications)
      ? filterDemoOwnedRecords<AppNotification>(parsedObj.notifications)
      : seedBase.notifications,
    dismissedNotificationIds: Array.isArray(parsedObj.dismissedNotificationIds)
      ? parsedObj.dismissedNotificationIds.filter((id): id is string => typeof id === 'string')
      : [],
    readGlobalNotificationIds: Array.isArray(parsedObj.readGlobalNotificationIds)
      ? parsedObj.readGlobalNotificationIds.filter((id): id is string => typeof id === 'string')
      : [],
    notificationPrefs: parsedObj.notificationPrefs
      ? { ...createDefaultNotificationPrefs(), ...parsedObj.notificationPrefs }
      : createDefaultNotificationPrefs(),
    reminderTracker: parsedObj.reminderTracker
      ? { ...seedBase.reminderTracker, ...parsedObj.reminderTracker }
      : seedBase.reminderTracker,
    holidayCompensationTarget:
      typeof parsedObj.holidayCompensationTarget === 'number' &&
      Number.isFinite(parsedObj.holidayCompensationTarget)
        ? Math.max(0, Math.round(parsedObj.holidayCompensationTarget))
        : seedBase.holidayCompensationTarget,
  };
}

export interface LegacyDemoMigrationResult {
  status:
    | 'not_applicable'
    | 'migrated_preserved'
    | 'recovered_fresh_seed'
    | 'migration_failed_source_kept';
  state: PersistedAppState | null;
  legacyPasswordRemoved: boolean;
  sourceCleared: boolean;
  legacyRemoved: boolean;
  appStateCleaned: boolean;
  usedFreshSeed: boolean;
  reusedExistingSession: boolean;
}

interface LegacyCleanupStatus {
  legacyRemoved: boolean;
  appStateCleaned: boolean;
  sourceCleared: boolean;
}

/**
 * Reads an already-migrated, valid Demo snapshot from sessionStorage without
 * mutating or clearing storage. Returns null when absent or invalid/corrupted.
 */
function readValidDemoSessionIfPresent(
  sessionStore: StorageLike | null | undefined,
  fallbackBase: PersistedAppState,
  language: LanguagePref,
  monthYear: string,
  todayIso: string
): PersistedAppState | null {
  if (!sessionStore) return null;
  let raw: string | null = null;
  try {
    raw = sessionStore.getItem(DEMO_SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isValidDemoSnapshot(parsed)) return null;
    return sanitizeDemoSnapshot(parsed, fallbackBase, language, monthYear, todayIso);
  } catch {
    return null;
  }
}

/**
 * Cleans up legacy localStorage keys strictly AFTER sessionStorage holds the
 * authoritative Demo snapshot. If writing the clean signed-out state to
 * `appStateKey` fails (e.g., quota error), falls back to removing `appStateKey`
 * so stale Demo or legacy data cannot be accidentally restored on next startup.
 * Reports exact per-step cleanup success honestly.
 */
function cleanupLegacyLocalStorageAfterMigration(params: {
  localStore: StorageLike | null | undefined;
  appStateKey: string;
  legacyStorageKey: string;
  cleanSignedOut: PersistedAppState;
}): LegacyCleanupStatus {
  const { localStore, appStateKey, legacyStorageKey, cleanSignedOut } = params;
  if (!localStore) {
    return {
      legacyRemoved: false,
      appStateCleaned: false,
      sourceCleared: false,
    };
  }

  let legacyRemoved = false;
  try {
    localStore.removeItem(legacyStorageKey);
    legacyRemoved = true;
  } catch {
    legacyRemoved = false;
  }

  let appStateCleaned = false;
  try {
    localStore.setItem(appStateKey, JSON.stringify(stripSensitiveFieldsForStorage(cleanSignedOut)));
    appStateCleaned = true;
  } catch {
    try {
      localStore.removeItem(appStateKey);
      appStateCleaned = true;
    } catch {
      appStateCleaned = false;
    }
  }

  return {
    legacyRemoved,
    appStateCleaned,
    sourceCleared: legacyRemoved && appStateCleaned,
  };
}

/**
 * Safely migrates a legacy Demo Mode snapshot stored in localStorage into
 * sessionStorage (`DEMO_SESSION_STORAGE_KEY`).
 *
 * Guarantees:
 * - Preserves valid existing Demo attendance, OT, leaves, payslips, profile edits, and preferences.
 * - Rejects real-user or mismatched-identity payloads (never copies real data into Demo).
 * - Strips all password/token fields recursively before persisting.
 * - Clears legacy localStorage state ONLY after sessionStorage write succeeds.
 * - On retry after a prior cleanup failure, preserves the authoritative sessionStorage Demo snapshot
 *   instead of overwriting it with stale localStorage data.
 * - If writing the clean signed-out state fails, falls back to removing `appStateKey`.
 * - Never claims cleanup succeeded when storage removal/write failed.
 */
export function migrateLegacyDemoFromLocalStorage(params: {
  rawJson: string | null;
  parsed?: unknown;
  localStore: StorageLike | null | undefined;
  sessionStore: StorageLike | null | undefined;
  appStateKey: string;
  legacyStorageKey: string;
  fallbackBase: PersistedAppState;
  language: LanguagePref;
  monthYear?: string;
  todayIso?: string;
}): LegacyDemoMigrationResult {
  const {
    rawJson,
    localStore,
    sessionStore,
    appStateKey,
    legacyStorageKey,
    fallbackBase,
    language,
    monthYear = getCurrentMonthYear(),
    todayIso = getTodayIsoDate(),
  } = params;

  if (rawJson === null && params.parsed === undefined) {
    return {
      status: 'not_applicable',
      state: null,
      legacyPasswordRemoved: false,
      sourceCleared: false,
      legacyRemoved: false,
      appStateCleaned: false,
      usedFreshSeed: false,
      reusedExistingSession: false,
    };
  }

  const recoverToFreshSeed = (
    legacyPasswordRemoved: boolean,
    preservedAccounts: LocalRegisteredAccount[]
  ): LegacyDemoMigrationResult => {
    const existingDemo = readValidDemoSessionIfPresent(
      sessionStore,
      fallbackBase,
      language,
      monthYear,
      todayIso
    );
    const targetDemo =
      existingDemo ?? buildDemoSessionState(fallbackBase, language, monthYear, todayIso);
    const saved = existingDemo ? true : saveDemoSessionState(sessionStore, targetDemo);
    const cleanSignedOut: PersistedAppState = {
      ...buildCleanSignedOutState(fallbackBase),
      registeredAccounts: preservedAccounts,
    };
    const cleanup: LegacyCleanupStatus = saved
      ? cleanupLegacyLocalStorageAfterMigration({
          localStore,
          appStateKey,
          legacyStorageKey,
          cleanSignedOut,
        })
      : { legacyRemoved: false, appStateCleaned: false, sourceCleared: false };

    return {
      status: existingDemo ? 'migrated_preserved' : 'recovered_fresh_seed',
      state: targetDemo,
      legacyPasswordRemoved,
      sourceCleared: cleanup.sourceCleared,
      legacyRemoved: cleanup.legacyRemoved,
      appStateCleaned: cleanup.appStateCleaned,
      usedFreshSeed: !existingDemo,
      reusedExistingSession: Boolean(existingDemo),
    };
  };

  let parsedValue: unknown = params.parsed;
  if (parsedValue === undefined) {
    try {
      parsedValue = JSON.parse(rawJson as string);
    } catch {
      return recoverToFreshSeed(false, []);
    }
  }

  if (!parsedValue || typeof parsedValue !== 'object') {
    return recoverToFreshSeed(false, []);
  }

  const candidate = parsedValue as Record<string, unknown>;
  const rawUser = candidate.user as Record<string, unknown> | null | undefined;
  const rawUserId = typeof rawUser?.id === 'string' ? rawUser.id : undefined;

  // Never migrate a real-user snapshot into Demo Mode.
  if (!isDemoUserId(rawUserId)) {
    return {
      status: 'not_applicable',
      state: null,
      legacyPasswordRemoved: false,
      sourceCleared: false,
      legacyRemoved: false,
      appStateCleaned: false,
      usedFreshSeed: false,
      reusedExistingSession: false,
    };
  }

  const scrubResult = scrubLegacyAccountCredentials(candidate.registeredAccounts);
  const legacyPasswordRemoved = scrubResult.affectedNonDemoEmails.length > 0;

  // Retry path: if sessionStorage already holds a valid authoritative Demo snapshot
  // (e.g., previous startup migrated successfully but localStorage cleanup failed),
  // keep the authoritative sessionStorage data and only retry localStorage cleanup.
  const existingSessionDemo = readValidDemoSessionIfPresent(
    sessionStore,
    fallbackBase,
    language,
    monthYear,
    todayIso
  );
  if (existingSessionDemo) {
    const cleanup = cleanupLegacyLocalStorageAfterMigration({
      localStore,
      appStateKey,
      legacyStorageKey,
      cleanSignedOut: {
        ...buildCleanSignedOutState(fallbackBase),
        registeredAccounts: scrubResult.accounts,
      },
    });
    return {
      status: 'migrated_preserved',
      state: existingSessionDemo,
      legacyPasswordRemoved,
      sourceCleared: cleanup.sourceCleared,
      legacyRemoved: cleanup.legacyRemoved,
      appStateCleaned: cleanup.appStateCleaned,
      usedFreshSeed: false,
      reusedExistingSession: true,
    };
  }

  // Identity claims Demo Mode, so validate profile identity & structure strictly before preserving.
  if (!isValidDemoSnapshot(parsedValue)) {
    return recoverToFreshSeed(legacyPasswordRemoved, scrubResult.accounts);
  }

  const preservedDemo = sanitizeDemoSnapshot(
    parsedValue,
    fallbackBase,
    language,
    monthYear,
    todayIso
  );
  const saved = saveDemoSessionState(sessionStore, preservedDemo);

  // If sessionStorage write failed, keep the untouched legacy copy in localStorage!
  if (!saved) {
    return {
      status: 'migration_failed_source_kept',
      state: preservedDemo,
      legacyPasswordRemoved,
      sourceCleared: false,
      legacyRemoved: false,
      appStateCleaned: false,
      usedFreshSeed: false,
      reusedExistingSession: false,
    };
  }

  const cleanup = cleanupLegacyLocalStorageAfterMigration({
    localStore,
    appStateKey,
    legacyStorageKey,
    cleanSignedOut: {
      ...buildCleanSignedOutState(fallbackBase),
      registeredAccounts: scrubResult.accounts,
    },
  });

  return {
    status: 'migrated_preserved',
    state: preservedDemo,
    legacyPasswordRemoved,
    sourceCleared: cleanup.sourceCleared,
    legacyRemoved: cleanup.legacyRemoved,
    appStateCleaned: cleanup.appStateCleaned,
    usedFreshSeed: false,
    reusedExistingSession: false,
  };
}

export function loadDemoSessionState(
  storage: StorageLike | null | undefined,
  fallbackBase: PersistedAppState,
  language: LanguagePref,
  monthYear: string = getCurrentMonthYear(),
  todayIso: string = getTodayIsoDate()
): { state: PersistedAppState | null; recoveredFromCorruption: boolean } {
  if (!storage) {
    return { state: null, recoveredFromCorruption: false };
  }
  let raw: string | null = null;
  try {
    raw = storage.getItem(DEMO_SESSION_STORAGE_KEY);
  } catch {
    return { state: null, recoveredFromCorruption: false };
  }
  if (!raw) {
    return { state: null, recoveredFromCorruption: false };
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isValidDemoSnapshot(parsed)) {
      storage.removeItem(DEMO_SESSION_STORAGE_KEY);
      return {
        state: buildDemoSessionState(fallbackBase, language, monthYear, todayIso),
        recoveredFromCorruption: true,
      };
    }
    return {
      state: sanitizeDemoSnapshot(parsed, fallbackBase, language, monthYear, todayIso),
      recoveredFromCorruption: false,
    };
  } catch {
    try {
      storage.removeItem(DEMO_SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage removal errors
    }
    return {
      state: buildDemoSessionState(fallbackBase, language, monthYear, todayIso),
      recoveredFromCorruption: true,
    };
  }
}

export function saveDemoSessionState(
  storage: StorageLike | null | undefined,
  state: PersistedAppState
): boolean {
  if (!storage || !isDemoUserId(state.user?.id)) return false;
  try {
    const sanitized = stripSensitiveFieldsForStorage(state);
    storage.setItem(DEMO_SESSION_STORAGE_KEY, JSON.stringify(sanitized));
    return true;
  } catch {
    return false;
  }
}

export function clearDemoSessionState(storage: StorageLike | null | undefined): void {
  if (!storage) return;
  try {
    storage.removeItem(DEMO_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors
  }
}

export interface DemoTransitionController {
  isIntentionalDemoSignOut: () => boolean;
  shouldHandleSupabaseSignedOut: (
    currentUserId: string | null | undefined,
    currentEpoch?: number
  ) => boolean;
  beginDemoEntry: (epoch: number, sourceUserId?: string | null) => number;
  markSignOutStarted: (transitionId: number) => void;
  completeDemoEntry: (transitionId: number) => void;
  abortDemoEntry: (transitionId?: number) => void;
  hasPendingDelayedSignOut: () => boolean;
  getActiveTransitionEpoch: () => number | null;
}

/**
 * Coordinates intentional authenticated -> Demo Mode transitions across both
 * synchronous and delayed Supabase SIGNED_OUT delivery:
 *
 * - While a Demo transition is active and `markSignOutStarted()` has been called,
 *   the single expected SIGNED_OUT event is consumed and suppressed so it cannot
 *   increment the auth epoch or cancel Demo entry.
 * - If the transition completes before Supabase delivers that single SIGNED_OUT
 *   event (for example, while React state propagation to `stateRef.current` is
 *   still pending), a single-use, epoch- and identity-scoped pending token
 *   (`pendingDelayedSignOut`) absorbs exactly that one delayed event.
 * - The pending token is immediately cleared when: (a) that single event arrives,
 *   (b) Demo identity becomes visible in `stateRef`, (c) a different user ID or
 *   newer auth epoch is observed, or (d) any superseding auth flow calls
 *   `abortDemoEntry()`.
 * - Unrelated external SIGNED_OUT events are never suppressed indefinitely, and
 *   no arbitrary timeouts are used.
 */
export function createDemoTransitionController(): DemoTransitionController {
  let nextId = 0;
  let activeTransition: {
    id: number;
    epoch: number;
    sourceUserId: string | null;
    signOutIssued: boolean;
    signOutEventConsumed: boolean;
  } | null = null;
  let pendingDelayedSignOut: {
    transitionId: number;
    epoch: number;
    sourceUserId: string | null;
  } | null = null;

  return {
    isIntentionalDemoSignOut: () => activeTransition !== null,
    hasPendingDelayedSignOut: () => pendingDelayedSignOut !== null,
    shouldHandleSupabaseSignedOut: (currentUserId, currentEpoch) => {
      // 1. Active in-flight Demo transition
      if (activeTransition !== null) {
        if (currentEpoch !== undefined && currentEpoch !== activeTransition.epoch) {
          // Superseded by a newer auth epoch — never suppress the external event.
          activeTransition = null;
          pendingDelayedSignOut = null;
          return shouldClearOnSupabaseSignedOut(currentUserId);
        }
        if (activeTransition.signOutIssued) {
          if (!activeTransition.signOutEventConsumed) {
            activeTransition.signOutEventConsumed = true;
            return false;
          }
          // A second SIGNED_OUT during the same transition is unexpected.
          return shouldClearOnSupabaseSignedOut(currentUserId);
        }
        // signOut() has not been called yet: ignore anonymous/Demo noise,
        // but honor an unexpected external SIGNED_OUT for a real user.
        if (!currentUserId || isDemoUserId(currentUserId)) {
          return false;
        }
        return true;
      }

      // 2. Post-completion single-use token awaiting delayed intentional SIGNED_OUT
      if (pendingDelayedSignOut !== null) {
        if (currentEpoch !== undefined && currentEpoch !== pendingDelayedSignOut.epoch) {
          pendingDelayedSignOut = null;
          return shouldClearOnSupabaseSignedOut(currentUserId);
        }
        if (isDemoUserId(currentUserId)) {
          pendingDelayedSignOut = null;
          return false;
        }
        const expectedSource = pendingDelayedSignOut.sourceUserId;
        const matchesExpectedSource =
          expectedSource !== null ? currentUserId === expectedSource : !currentUserId;

        pendingDelayedSignOut = null;
        if (matchesExpectedSource) {
          return false;
        }
        return shouldClearOnSupabaseSignedOut(currentUserId);
      }

      // 3. Normal operation
      return shouldClearOnSupabaseSignedOut(currentUserId);
    },
    beginDemoEntry: (epoch, sourceUserId = null) => {
      const id = ++nextId;
      pendingDelayedSignOut = null;
      activeTransition = {
        id,
        epoch,
        sourceUserId,
        signOutIssued: false,
        signOutEventConsumed: false,
      };
      return id;
    },
    markSignOutStarted: (transitionId) => {
      if (activeTransition && activeTransition.id === transitionId) {
        activeTransition.signOutIssued = true;
      }
    },
    completeDemoEntry: (transitionId) => {
      if (activeTransition && activeTransition.id === transitionId) {
        if (activeTransition.signOutIssued && !activeTransition.signOutEventConsumed) {
          pendingDelayedSignOut = {
            transitionId: activeTransition.id,
            epoch: activeTransition.epoch,
            sourceUserId: activeTransition.sourceUserId,
          };
        } else {
          pendingDelayedSignOut = null;
        }
        activeTransition = null;
      }
    },
    abortDemoEntry: (transitionId) => {
      if (transitionId === undefined) {
        activeTransition = null;
        pendingDelayedSignOut = null;
        return;
      }
      if (activeTransition && activeTransition.id === transitionId) {
        activeTransition = null;
      }
      if (pendingDelayedSignOut && pendingDelayedSignOut.transitionId === transitionId) {
        pendingDelayedSignOut = null;
      }
    },
    getActiveTransitionEpoch: () => (activeTransition ? activeTransition.epoch : null),
  };
}

/**
 * Race-safe orchestrator for transitioning from anonymous or authenticated state
 * into isolated Demo Mode.
 */
export async function executeEnterDemoTransition(params: {
  getEpoch: () => number;
  incrementEpoch: () => number;
  controller: DemoTransitionController;
  sourceUserId?: string | null;
  supabaseReady: boolean;
  hasActiveSession: () => Promise<boolean>;
  signOutSupabase: () => Promise<{ error: { message: string } | null }>;
  onResetRefs: () => void;
  onCommitDemoState: (transitionEpoch: number) => void;
  onClearPrivateStateOnFailure: (transitionEpoch: number) => void;
}): Promise<{ ok: boolean; error?: string; aborted?: boolean }> {
  const startEpoch = params.incrementEpoch();
  const transitionId = params.controller.beginDemoEntry(startEpoch, params.sourceUserId ?? null);
  params.onResetRefs();

  try {
    if (params.supabaseReady) {
      let sessionActive = false;
      try {
        sessionActive = await params.hasActiveSession();
      } catch (err) {
        params.controller.abortDemoEntry(transitionId);
        if (isFreshAuthEpoch(startEpoch, params.getEpoch())) {
          params.onClearPrivateStateOnFailure(startEpoch);
        }
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'SESSION_CHECK_FAILED',
        };
      }

      if (!isFreshAuthEpoch(startEpoch, params.getEpoch())) {
        params.controller.abortDemoEntry(transitionId);
        return { ok: false, aborted: true };
      }

      if (sessionActive) {
        params.controller.markSignOutStarted(transitionId);
        try {
          const { error } = await params.signOutSupabase();
          if (error) {
            params.controller.abortDemoEntry(transitionId);
            if (isFreshAuthEpoch(startEpoch, params.getEpoch())) {
              params.onClearPrivateStateOnFailure(startEpoch);
            }
            return { ok: false, error: error.message || 'SIGNOUT_FAILED' };
          }
        } catch (err) {
          params.controller.abortDemoEntry(transitionId);
          if (isFreshAuthEpoch(startEpoch, params.getEpoch())) {
            params.onClearPrivateStateOnFailure(startEpoch);
          }
          return {
            ok: false,
            error: err instanceof Error ? err.message : 'SIGNOUT_FAILED',
          };
        }
      }
    }

    if (!isFreshAuthEpoch(startEpoch, params.getEpoch())) {
      params.controller.abortDemoEntry(transitionId);
      return { ok: false, aborted: true };
    }

    params.onCommitDemoState(startEpoch);
    params.controller.completeDemoEntry(transitionId);
    return { ok: true };
  } catch (err) {
    params.controller.abortDemoEntry(transitionId);
    if (isFreshAuthEpoch(startEpoch, params.getEpoch())) {
      params.onClearPrivateStateOnFailure(startEpoch);
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'DEMO_ENTRY_FAILED',
    };
  }
}

export function createInitialNotifications(nowIso: string = new Date().toISOString()): AppNotification[] {
  return [
    {
      id: 'notif-ot-rule',
      user_id: null,
      title: '2026 Wage Board & 208-Hr OT Active',
      title_bn: '২০২৬ মজুরি ও ২০৮-ঘণ্টা ওটি নিয়ম সক্রিয়',
      message:
        'Overtime is calculated at 2× ordinary rate ((Basic + dearness if any) ÷ 208) per Sec. 108 & Rule 102.',
      message_bn:
        'শ্রম আইন ধারা ১০৮ ও বিধি ১০২ অনুযায়ী আপনার ওভারটাইম ২ × (মূল মজুরি ÷ ২০৮) হারে হিসাব হচ্ছে।',
      type: 'ot',
      is_read: false,
      is_global: false,
      created_at: nowIso,
    },
    {
      id: 'notif-att-bonus',
      user_id: null,
      title: 'Attendance Bonus Reminder',
      title_bn: 'হাজিরা বোনাস সতর্কতা',
      message: 'Keep 0 unapproved absences this month to protect your attendance bonus.',
      message_bn: 'এই মাসে অনুপস্থিতি শূন্য রাখলে আপনার হাজিরা বোনাস সুরক্ষিত থাকবে।',
      type: 'attendance',
      is_read: false,
      is_global: false,
      created_at: nowIso,
    },
    {
      id: 'notif-salary-breakdown',
      user_id: null,
      title: 'Monthly Pay Slip Ready',
      title_bn: 'মাসিক বেতন স্লিপ প্রস্তুত',
      message: 'Review your verified basic wage, allowances, and OT totals anytime from the Salary tab.',
      message_bn: 'বেতন ট্যাব থেকে যেকোনো সময় আপনার মূল মজুরি, ভাতা ও ওটি হিসাব যাচাই করুন।',
      type: 'salary',
      is_read: true,
      is_global: false,
      created_at: nowIso,
    },
  ];
}

export function createDefaultNotificationPrefs(): NotificationPreferences {
  return {
    pushEnabled: false,
    dailyLogReminder: true,
    paydayAlert: true,
    holidayCompAlert: true,
  };
}

export function createDefaultPersistedState(): PersistedAppState {
  return {
    user: null,
    hasCompletedProfile: false,
    registeredAccounts: [],
    profile: createBlankProfile(''),
    attendance: [],
    overtime: [],
    leaves: [],
    holidayEvents: [],
    leaveRules: [],
    leaveAdjustments: [],
    leavePolicy: createDefaultLeavePolicySettings(),
    paySlips: [],
    companies: INITIAL_COMPANIES,
    grades: RMG_2026_GRADES,
    helplines: OFFICIAL_HELPLINES,
    ads: INITIAL_ADS,
    notifications: [],
    dismissedNotificationIds: [],
    readGlobalNotificationIds: [],
    notificationPrefs: createDefaultNotificationPrefs(),
    reminderTracker: {
      lastDailyReminderDate: null,
      lastSalaryReminderMonth: null,
    },
    holidayCompensationTarget: 2,
  };
}

/**
 * Clears all authenticated user records, profile PII, notifications, and custom companies
 * on sign-out so no previous user's data can leak into Demo mode or the next account.
 */
export function buildCleanSignedOutState(prev: PersistedAppState): PersistedAppState {
  return {
    ...prev,
    user: null,
    hasCompletedProfile: false,
    registeredAccounts: scrubLegacyAccountCredentials(prev.registeredAccounts).accounts,
    profile: createBlankProfile(''),
    attendance: [],
    overtime: [],
    leaves: [],
    holidayEvents: [],
    leaveRules: [],
    leaveAdjustments: [],
    leavePolicy: createDefaultLeavePolicySettings(),
    paySlips: [],
    companies: INITIAL_COMPANIES,
    grades: RMG_2026_GRADES,
    helplines: OFFICIAL_HELPLINES,
    ads: INITIAL_ADS,
    notifications: [],
    dismissedNotificationIds: [],
    readGlobalNotificationIds: [],
    notificationPrefs: createDefaultNotificationPrefs(),
    reminderTracker: {
      lastDailyReminderDate: null,
      lastSalaryReminderMonth: null,
    },
    holidayCompensationTarget: 2,
  };
}

/**
 * Always constructs a clean, isolated Demo Worker Account (Rahima Akter, 2026 Grade 4)
 * from fresh seed data, completely discarding any prior authenticated user's state.
 */
export function buildDemoSessionState(
  prev: PersistedAppState,
  language: LanguagePref,
  monthYear: string = getCurrentMonthYear(),
  todayIso: string = getTodayIsoDate()
): PersistedAppState {
  const seed = createInitialSeedData(monthYear, todayIso);
  return {
    ...prev,
    user: {
      id: seed.profile.id,
      email: DEMO_WORKER_EMAIL,
      role: 'worker',
      language_pref: language,
      public_user_id: null,
    },
    hasCompletedProfile: true,
    registeredAccounts: [],
    profile: seed.profile,
    attendance: seed.attendance,
    overtime: seed.overtime,
    leaves: seed.leaves,
    holidayEvents: [],
    leaveRules: [],
    leaveAdjustments: [],
    leavePolicy: createDefaultLeavePolicySettings(),
    paySlips: seed.paySlips,
    companies: INITIAL_COMPANIES,
    grades: RMG_2026_GRADES,
    helplines: OFFICIAL_HELPLINES,
    ads: INITIAL_ADS,
    notifications: createInitialNotifications(),
    dismissedNotificationIds: [],
    readGlobalNotificationIds: [],
    notificationPrefs: createDefaultNotificationPrefs(),
    reminderTracker: {
      lastDailyReminderDate: null,
      lastSalaryReminderMonth: null,
    },
    holidayCompensationTarget: 2,
  };
}

export function shouldClearOnSupabaseSignedOut(userId: string | null | undefined): boolean {
  if (!userId) return true;
  if (isDemoUserId(userId)) return false;
  return isUuid(userId);
}
