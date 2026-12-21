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
import { createDefaultLeavePolicySettings } from './leaveHolidayEngine';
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
  return {
    ...state,
    registeredAccounts: accounts,
  };
}

export function isValidDemoSnapshot(raw: unknown): raw is PersistedAppState {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Partial<PersistedAppState>;
  if (!candidate.user || candidate.user.id !== DEMO_WORKER_ID) return false;
  if (!candidate.profile || candidate.profile.id !== DEMO_WORKER_ID) return false;
  if (!Array.isArray(candidate.attendance)) return false;
  if (!Array.isArray(candidate.overtime)) return false;
  if (!Array.isArray(candidate.leaves)) return false;
  if (!Array.isArray(candidate.paySlips)) return false;
  return true;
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
  const raw = storage.getItem(DEMO_SESSION_STORAGE_KEY);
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
    const parsedUser = parsed.user;
    if (!parsedUser) {
      storage.removeItem(DEMO_SESSION_STORAGE_KEY);
      return {
        state: buildDemoSessionState(fallbackBase, language, monthYear, todayIso),
        recoveredFromCorruption: true,
      };
    }
    const cleanAccounts = scrubLegacyAccountCredentials(parsed.registeredAccounts).accounts;
    return {
      state: {
        ...buildDemoSessionState(fallbackBase, language, monthYear, todayIso),
        ...parsed,
        user: {
          ...parsedUser,
          id: DEMO_WORKER_ID,
          email: DEMO_WORKER_EMAIL,
          role: 'worker',
          language_pref: parsedUser.language_pref ?? language,
        },
        registeredAccounts: cleanAccounts,
        profile: {
          ...parsed.profile,
          id: DEMO_WORKER_ID,
        },
        holidayEvents: Array.isArray(parsed.holidayEvents) ? parsed.holidayEvents : [],
        leaveRules: Array.isArray(parsed.leaveRules) ? parsed.leaveRules : [],
        leaveAdjustments: Array.isArray(parsed.leaveAdjustments) ? parsed.leaveAdjustments : [],
        leavePolicy: parsed.leavePolicy
          ? { ...createDefaultLeavePolicySettings(), ...parsed.leavePolicy }
          : createDefaultLeavePolicySettings(),
        dismissedNotificationIds: Array.isArray(parsed.dismissedNotificationIds)
          ? parsed.dismissedNotificationIds
          : [],
        readGlobalNotificationIds: Array.isArray(parsed.readGlobalNotificationIds)
          ? parsed.readGlobalNotificationIds
          : [],
      },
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
