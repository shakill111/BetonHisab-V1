import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import {
  INITIAL_COMPANIES,
  OFFICIAL_HELPLINES,
  RMG_2026_GRADES,
  getDefaultDesignationIdForGrade,
  getGradesForSchedule,
  resolveGradeFromSchedule,
} from '../data/rmgReference';
import i18nConfig from '../i18n';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type {
  AdPlacement,
  AppNotification,
  AppUser,
  AttendanceDutyType,
  AttendanceRecord,
  AttendanceStatus,
  Company,
  Gender,
  Helpline,
  HolidayEvent,
  LanguagePref,
  LeaveBalanceAdjustment,
  LeaveCategoryRule,
  LeaveDayPortion,
  LeavePolicySettings,
  LeaveRequest,
  LeaveStatus,
  LeaveType,
  NotificationPreferences,
  NotificationType,
  OvertimeDutyType,
  OvertimeEntryMethod,
  OvertimeRecord,
  PaySlip,
  UserRole,
  WageGrade,
  WageScheduleId,
  WorkerProfile,
} from '../types/rmg';
import { resolveAlternativeHolidayStatus } from '../utils/fridayDutyEngine';
import {
  applyLeaveStatusTransition,
  createDefaultLeavePolicySettings,
  getLeaveRecordDayCount,
  getLeaveRecordYear,
} from '../utils/leaveHolidayEngine';
import {
  DEFAULT_NIGHT_BILL_BDT,
  DEFAULT_SNACK_BILL_BDT,
  calculateDailyOtAmount,
  calculateHourlyOtRate,
  countCompletedHolidayAdjustments,
} from '../utils/calculations';
import { getCurrentMonthYear, getTodayIsoDate } from '../utils/dateHelpers';
import {
  dispatchBrowserPushNotification,
  evaluateAutomatedReminders,
  getNotificationLocalizedText,
  type ReminderTracker,
} from '../utils/notificationEngine';

import {
  buildSupabaseProfilePayload,
  createBlankProfile,
  extractProfileMeta,
  isUuid,
  mergeHydratedProfile,
  normalizeGender,
  parseProfileMeta,
} from '../utils/profileHydrationHelpers';
import {
  type DemoTransitionController,
  type PersistedAppState,
  APP_STATE_STORAGE_KEY,
  DEMO_WORKER_ID,
  LEGACY_STORAGE_KEY,
  buildCleanSignedOutState,
  buildDemoSessionState,
  canMutateSupabaseForUser,
  clearDemoSessionState,
  createDefaultNotificationPrefs,
  createDefaultPersistedState,
  createDemoTransitionController,
  executeEnterDemoTransition,
  isDemoUserId,
  isFreshAuthEpoch,
  loadDemoSessionState,
  migrateLegacyDemoFromLocalStorage,
  saveDemoSessionState,
  scrubLegacyAccountCredentials,
  stripSensitiveFieldsForStorage,
} from '../utils/authSessionHelpers';
import {
  doesLocalAccountHavePassword,
} from '../utils/accountSecurityHelpers';
import { isValidEmailAddress } from '../utils/passwordStrength';

const STORAGE_KEY = APP_STATE_STORAGE_KEY;
type PersistedState = PersistedAppState;

const VALID_NOTIFICATION_TYPES: ReadonlySet<NotificationType> = new Set([
  'general',
  'ot',
  'salary',
  'attendance',
  'holiday',
]);

function normalizeNotification(raw: unknown): AppNotification | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const id = typeof row.id === 'string' && row.id ? row.id : '';
  if (!id) return null;
  const title = typeof row.title === 'string' ? row.title : '';
  const message =
    typeof row.message === 'string'
      ? row.message
      : typeof row.body === 'string'
        ? row.body
        : '';
  const rawType = typeof row.type === 'string' ? (row.type as NotificationType) : 'general';
  const type: NotificationType = VALID_NOTIFICATION_TYPES.has(rawType) ? rawType : 'general';
  const createdAt =
    typeof row.created_at === 'string' && row.created_at
      ? row.created_at
      : typeof row.date === 'string' && row.date
        ? row.date
        : getTodayIsoDate();

  return {
    id,
    user_id: typeof row.user_id === 'string' ? row.user_id : null,
    title,
    title_bn: typeof row.title_bn === 'string' && row.title_bn ? row.title_bn : title,
    message,
    message_bn: typeof row.message_bn === 'string' && row.message_bn ? row.message_bn : message,
    type,
    is_read:
      typeof row.is_read === 'boolean'
        ? row.is_read
        : typeof row.read === 'boolean'
          ? row.read
          : false,
    is_global: Boolean(row.is_global),
    created_at: createdAt,
  };
}

interface InitialLoadResult {
  state: PersistedState;
  legacyPasswordRemoved: boolean;
}

function getSafeSessionStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function getSafeLocalStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function clearDemoSettlementPrefs(): void {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(`bh_settlement_prefs_v1_${DEMO_WORKER_ID}`);
      window.localStorage.removeItem(`bh_settlement_prefs_v1_${DEMO_WORKER_ID}`);
    }
  } catch {
    // Ignore storage removal errors
  }
}

function loadInitialState(): InitialLoadResult {
  const defaultState = createDefaultPersistedState();
  const sessionStore = getSafeSessionStorage();
  let legacyPasswordRemoved = false;

  try {
    const localStore = getSafeLocalStorage();
    const rawCurrent = localStore?.getItem(STORAGE_KEY) ?? null;
    const rawLegacy = localStore?.getItem(LEGACY_STORAGE_KEY) ?? null;
    const raw = rawCurrent ?? rawLegacy;

    if (!raw) {
      const demoLoaded = loadDemoSessionState(
        sessionStore,
        defaultState,
        'bn',
        getCurrentMonthYear(),
        getTodayIsoDate()
      );
      return {
        state: demoLoaded.state ?? defaultState,
        legacyPasswordRemoved: false,
      };
    }

    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    const scrubResult = scrubLegacyAccountCredentials(parsed.registeredAccounts);
    if (scrubResult.affectedNonDemoEmails.length > 0) {
      legacyPasswordRemoved = true;
    }

    const dismissedSet = new Set(
      Array.isArray(parsed.dismissedNotificationIds) ? parsed.dismissedNotificationIds : []
    );
    const readGlobalSet = new Set(
      Array.isArray(parsed.readGlobalNotificationIds) ? parsed.readGlobalNotificationIds : []
    );
    const normalizedNotifications = Array.isArray(parsed.notifications)
      ? parsed.notifications
          .map(normalizeNotification)
          .filter((n): n is AppNotification => n !== null)
          .filter((n) => !dismissedSet.has(n.id))
          .map((n) => (n.is_global && readGlobalSet.has(n.id) ? { ...n, is_read: true } : n))
      : defaultState.notifications;

    const sanitizedUser: AppUser | null = parsed.user
      ? {
          ...parsed.user,
          role: 'worker',
        }
      : null;

    const parsedProfile = parsed.profile;
    const inferredScheduleId: WageScheduleId = 'rmg-2026';

    const hydratedProfile: WorkerProfile = {
      ...defaultState.profile,
      ...(parsedProfile ?? {}),
      wage_schedule_id: inferredScheduleId,
      designation:
        parsedProfile?.designation ?? getDefaultDesignationIdForGrade(parsedProfile?.grade_id ?? defaultState.profile.grade_id),
      gender: normalizeGender(parsedProfile?.gender),
      height: typeof parsedProfile?.height === 'string' ? parsedProfile.height : '',
      weight:
        typeof parsedProfile?.weight === 'number' && Number.isFinite(parsedProfile.weight)
          ? parsedProfile.weight
          : null,
      address: typeof parsedProfile?.address === 'string' ? parsedProfile.address : '',
      snack_bill_rate:
        typeof parsedProfile?.snack_bill_rate === 'number' ? parsedProfile.snack_bill_rate : DEFAULT_SNACK_BILL_BDT,
      night_bill_rate:
        typeof parsedProfile?.night_bill_rate === 'number' ? parsedProfile.night_bill_rate : DEFAULT_NIGHT_BILL_BDT,
      dearness_allowance:
        typeof parsedProfile?.dearness_allowance === 'number' ? parsedProfile.dearness_allowance : 0,
    };

    const scheduleGrades = getGradesForSchedule(inferredScheduleId);

    const hydrated: PersistedState = {
      ...defaultState,
      ...parsed,
      user: sanitizedUser,
      registeredAccounts: scrubResult.accounts,
      profile: hydratedProfile,
      companies: parsed.companies?.length ? parsed.companies : defaultState.companies,
      grades: scheduleGrades,
      helplines:
        parsed.helplines && parsed.helplines.length >= OFFICIAL_HELPLINES.length
          ? parsed.helplines
          : defaultState.helplines,
      ads: parsed.ads?.length ? parsed.ads : defaultState.ads,
      notifications: normalizedNotifications,
      dismissedNotificationIds: Array.from(dismissedSet),
      readGlobalNotificationIds: Array.from(readGlobalSet),
      notificationPrefs: parsed.notificationPrefs
        ? { ...defaultState.notificationPrefs, ...parsed.notificationPrefs }
        : defaultState.notificationPrefs,
      reminderTracker: parsed.reminderTracker
        ? { ...defaultState.reminderTracker, ...parsed.reminderTracker }
        : defaultState.reminderTracker,
      leaves: Array.isArray(parsed.leaves) ? parsed.leaves : [],
      holidayEvents: Array.isArray(parsed.holidayEvents) ? parsed.holidayEvents : [],
      leaveRules: Array.isArray(parsed.leaveRules) ? parsed.leaveRules : [],
      leaveAdjustments: Array.isArray(parsed.leaveAdjustments) ? parsed.leaveAdjustments : [],
      leavePolicy: parsed.leavePolicy
        ? { ...createDefaultLeavePolicySettings(), ...parsed.leavePolicy }
        : createDefaultLeavePolicySettings(),
      holidayCompensationTarget:
        typeof parsed.holidayCompensationTarget === 'number' &&
        Number.isFinite(parsed.holidayCompensationTarget)
          ? Math.max(0, Math.round(parsed.holidayCompensationTarget))
          : defaultState.holidayCompensationTarget,
    };

    // If an older build stored Demo Worker inside localStorage, migrate it into isolated sessionStorage
    // while preserving all valid Demo edits, logs, payslips, leaves, and preferences.
    // The original localStorage copy is cleared ONLY if sessionStorage migration succeeds.
    if (isDemoUserId(sanitizedUser?.id)) {
      const migration = migrateLegacyDemoFromLocalStorage({
        rawJson: raw,
        parsed: {
          ...parsed,
          notifications: normalizedNotifications,
          profile: hydratedProfile,
        },
        localStore,
        sessionStore,
        appStateKey: STORAGE_KEY,
        legacyStorageKey: LEGACY_STORAGE_KEY,
        fallbackBase: defaultState,
        language: sanitizedUser?.language_pref === 'en' ? 'en' : 'bn',
        monthYear: getCurrentMonthYear(),
        todayIso: getTodayIsoDate(),
      });

      if (migration.status === 'migration_failed_source_kept') {
        console.warn('Demo session migration to sessionStorage failed; legacy localStorage copy preserved.');
      } else if (migration.status === 'migrated_preserved' && !migration.sourceCleared) {
        console.warn(
          'Demo session migrated to sessionStorage, but legacy localStorage cleanup did not complete; sessionStorage remains authoritative.'
        );
      }

      return {
        state: migration.state ?? buildDemoSessionState(defaultState, 'bn', getCurrentMonthYear(), getTodayIsoDate()),
        legacyPasswordRemoved: legacyPasswordRemoved || migration.legacyPasswordRemoved,
      };
    }

    // If legacy non-Supabase local password account was present, never auto-trust it after scrubbing.
    if (
      sanitizedUser &&
      !isUuid(sanitizedUser.id) &&
      (scrubResult.removedPlaintextPasswords || !isSupabaseConfigured)
    ) {
      const clean = buildCleanSignedOutState(hydrated);
      localStore?.setItem(STORAGE_KEY, JSON.stringify(stripSensitiveFieldsForStorage(clean)));
      if (rawLegacy !== null) {
        localStore?.removeItem(LEGACY_STORAGE_KEY);
      }
      return {
        state: clean,
        legacyPasswordRemoved: legacyPasswordRemoved || scrubResult.removedPlaintextPasswords,
      };
    }

    if (scrubResult.removedSensitiveFields) {
      const scrubbedState = sanitizedUser
        ? stripSensitiveFieldsForStorage(hydrated)
        : buildCleanSignedOutState(hydrated);
      localStore?.setItem(STORAGE_KEY, JSON.stringify(scrubbedState));
    }

    // Delete legacy key only after non-demo state has been safely handled/scrubbed.
    if (rawLegacy !== null && localStore) {
      try {
        if (!rawCurrent) {
          localStore.setItem(
            STORAGE_KEY,
            JSON.stringify(
              sanitizedUser ? stripSensitiveFieldsForStorage(hydrated) : buildCleanSignedOutState(hydrated)
            )
          );
        }
        localStore.removeItem(LEGACY_STORAGE_KEY);
      } catch {
        if (rawCurrent) {
          try {
            localStore.removeItem(LEGACY_STORAGE_KEY);
          } catch {
            // Storage unavailable/read-only
          }
        }
      }
    }

    // Never keep leftover real-user profile/records cached while signed out
    if (!sanitizedUser) {
      const demoLoaded = loadDemoSessionState(
        sessionStore,
        hydrated,
        'bn',
        getCurrentMonthYear(),
        getTodayIsoDate()
      );
      return {
        state: demoLoaded.state ?? buildCleanSignedOutState(hydrated),
        legacyPasswordRemoved,
      };
    }

    return {
      state: hydrated,
      legacyPasswordRemoved,
    };
  } catch {
    return {
      state: defaultState,
      legacyPasswordRemoved: false,
    };
  }
}

interface AppContextValue {
  user: AppUser | null;
  isDemoAccount: boolean;
  authLoading: boolean;
  hasCompletedProfile: boolean;
  name: string;
  custom_ot_rate: number | null;
  base_salary: number;
  role: UserRole | null;
  language: LanguagePref;
  profile: WorkerProfile;
  activeGrade: WageGrade;
  grades: WageGrade[];
  companies: Company[];
  helplines: Helpline[];
  ads: AdPlacement[];
  notifications: AppNotification[];
  unreadCount: number;
  attendance: AttendanceRecord[];
  overtime: OvertimeRecord[];
  leaves: LeaveRequest[];
  holidayEvents: HolidayEvent[];
  leaveRules: LeaveCategoryRule[];
  leaveAdjustments: LeaveBalanceAdjustment[];
  leavePolicy: LeavePolicySettings;
  paySlips: PaySlip[];
  notificationPrefs: NotificationPreferences;
  holidayCompensationTarget: number;
  completedHolidayAdjustments: number;
  setHolidayCompensationTarget: (target: number) => void;
  setNotificationPrefs: (patch: Partial<NotificationPreferences>) => void;
  hasAccountPassword: boolean;
  changeEmail: (params: {
    currentPassword?: string;
    newEmail: string;
  }) => Promise<{
    needsEmailConfirmation: boolean;
    updatedEmail: string;
    pendingEmail: string | null;
  }>;
  changePassword: (params: { currentPassword: string; newPassword: string }) => Promise<void>;
  isSupabaseReady: boolean;
  legacyPasswordNotice: boolean;
  dismissLegacyPasswordNotice: () => void;
  enterDemoMode: () => Promise<void>;
  resetDemoData: () => void;
  signIn: (params: {
    email: string;
    password?: string;
    isQuickDemo?: boolean;
  }) => Promise<{ hasProfile: boolean; role: UserRole }>;
  signUp: (params: {
    email: string;
    password: string;
    gender?: Gender | '';
  }) => Promise<{ needsEmailConfirmation: boolean }>;
  signInWithGoogle: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  setLanguage: (lang: LanguagePref) => void;
  addCustomCompany: (params: {
    name: string;
    branch: string;
    minWageGrade?: string;
  }) => Promise<Company>;
  addCompanyBranch: (companyId: string, branchName: string) => Promise<void>;
  completeOnboarding: (patch: Partial<WorkerProfile>) => Promise<void>;
  updateProfile: (patch: Partial<WorkerProfile>) => Promise<void>;
  upsertAttendanceAndOt: (params: {
    date: string;
    status: AttendanceStatus;
    note: string;
    isHolidayAdjustment: boolean;
    otHours: number;
    snackBill: boolean;
    nightBill: boolean;
    dutyType?: AttendanceDutyType;
    alternativeHolidayDate?: string | null;
    holidayReason?: string;
    overtimeDutyType?: OvertimeDutyType;
    overtimeEntryMethod?: OvertimeEntryMethod;
    overtimeStartTime?: string | null;
    overtimeEndTime?: string | null;
    overtimeBreakDuration?: number;
    replaceHolidayConflictWorkDate?: string | null;
  }) => Promise<void>;
  markQuickAttendance: (params: {
    date: string;
    status: AttendanceStatus;
    isHolidayAdjustment?: boolean;
  }) => Promise<void>;
  upsertOvertimeOnly: (params: {
    date: string;
    hours: number;
    snackBill: boolean;
    nightBill: boolean;
    dutyType?: OvertimeDutyType;
    overtimeEntryMethod?: OvertimeEntryMethod;
    overtimeStartTime?: string | null;
    overtimeEndTime?: string | null;
    overtimeBreakDuration?: number;
    removeExistingAttendance?: boolean;
  }) => Promise<void>;
  deleteDayLog: (date: string) => Promise<void>;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  dismissNotification: (id: string) => Promise<void>;
  requestPushPermission: () => Promise<{
    granted: boolean;
    status: NotificationPermission | 'unsupported';
  }>;
  submitLeaveRequest: (params: {
    leaveType: LeaveType;
    startDate: string;
    endDate: string;
    reason: string;
    status?: LeaveStatus;
    dayPortion?: LeaveDayPortion;
    customCategoryId?: string | null;
    supportingDocRef?: string;
    leaveYear?: number;
  }) => Promise<LeaveRequest>;
  updateLeaveRecord: (
    leaveId: string,
    patch: {
      leaveType?: LeaveType;
      startDate?: string;
      endDate?: string;
      reason?: string;
      status?: LeaveStatus;
      dayPortion?: LeaveDayPortion;
      customCategoryId?: string | null;
      supportingDocRef?: string;
      note?: string;
    }
  ) => Promise<void>;
  cancelLeaveRequest: (leaveId: string, reason?: string) => Promise<void>;
  deleteLeaveRecord: (leaveId: string) => Promise<void>;
  updateLeaveStatus: (leaveId: string, status: LeaveStatus, note?: string) => Promise<void>;
  upsertHolidayEvent: (
    event: Omit<HolidayEvent, 'id' | 'user_id'> & { id?: string }
  ) => Promise<HolidayEvent>;
  deleteHolidayEvent: (eventId: string) => Promise<void>;
  saveLeaveRule: (rule: LeaveCategoryRule) => Promise<LeaveCategoryRule>;
  deleteLeaveRule: (ruleId: string) => Promise<void>;
  addLeaveAdjustment: (
    adjustment: Omit<LeaveBalanceAdjustment, 'id' | 'user_id'>
  ) => Promise<LeaveBalanceAdjustment>;
  deleteLeaveAdjustment: (adjustmentId: string) => Promise<void>;
  updateLeavePolicy: (patch: Partial<LeavePolicySettings>) => Promise<void>;
  savePaySlip: (slip: Omit<PaySlip, 'id' | 'user_id'>) => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t, i18n } = useTranslation();
  const [authLoading, setAuthLoading] = useState<boolean>(
    Boolean(isSupabaseConfigured && supabase)
  );
  const initialLoadRef = useRef<InitialLoadResult | null>(null);
  if (!initialLoadRef.current) {
    initialLoadRef.current = loadInitialState();
  }

  const [legacyPasswordNotice, setLegacyPasswordNotice] = useState<boolean>(
    initialLoadRef.current.legacyPasswordRemoved
  );
  const dismissLegacyPasswordNotice = useCallback(() => {
    setLegacyPasswordNotice(false);
  }, []);

  const [state, setState] = useState<PersistedState>(() => {
    const loaded = initialLoadRef.current!.state;
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const autostart = params.get('autostart');
      if (autostart === '1' && !loaded.user) {
        const demoState = buildDemoSessionState(
          loaded,
          'bn',
          getCurrentMonthYear(),
          getTodayIsoDate()
        );
        saveDemoSessionState(getSafeSessionStorage(), demoState);
        return demoState;
      }
    }
    return loaded;
  });

  const stateRef = useRef<PersistedState>(state);
  stateRef.current = state;
  const authEpochRef = useRef<number>(0);
  const demoTransitionRef = useRef<DemoTransitionController | null>(null);
  if (!demoTransitionRef.current) {
    demoTransitionRef.current = createDemoTransitionController();
  }
  const completedProfileUidRef = useRef<string | null>(null);
  const profileMutationSeqRef = useRef<number>(0);
  const pendingProfileSyncUidRef = useRef<string | null>(null);

  const notifyNetworkFailure = useCallback(() => {
    toast.error(i18nConfig.t('common.networkError'), { id: 'network-error-toast' });
  }, []);

  const language: LanguagePref = state.user?.language_pref ?? (i18n.language === 'en' ? 'en' : 'bn');

  useEffect(() => {
    i18n.changeLanguage(language);
    document.documentElement.lang = language;
  }, [language, i18n]);

  useEffect(() => {
    try {
      if (isDemoUserId(state.user?.id)) {
        // Strictly isolate Demo Mode edits inside sessionStorage; never pollute real-user localStorage.
        saveDemoSessionState(getSafeSessionStorage(), state);
        return;
      }
      if (!state.user) {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify(stripSensitiveFieldsForStorage(buildCleanSignedOutState(state)))
        );
        return;
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stripSensitiveFieldsForStorage(state)));
    } catch {
      // Ignore storage quota issues
    }
  }, [state]);

  // Single-load Supabase session + profile + worker data hydration upon app mount
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setAuthLoading(false);
      return;
    }
    const sb = supabase;
    let active = true;
    const safetyTimer = window.setTimeout(() => {
      if (active) {
        setAuthLoading(false);
      }
    }, 8000);

    const hydrateFromSession = async (
      uid: string,
      email: string,
      userMetadata?: unknown,
      expectedEpoch?: number
    ) => {
      const hydrateEpoch = expectedEpoch ?? authEpochRef.current;
      const startSeq = profileMutationSeqRef.current;
      try {
        const [
          { data: existingProfile },
          { data: userRow },
          { data: compData },
          { data: gradeData },
          { data: helplineData },
        ] = await Promise.all([
          sb.from('profiles').select('*').eq('id', uid).maybeSingle(),
          sb.from('users').select('role, is_banned, language_pref').eq('id', uid).maybeSingle(),
          sb.from('companies').select('*'),
          sb.from('grades').select('*'),
          sb.from('helplines').select('*'),
        ]);

        if (!active || !isFreshAuthEpoch(hydrateEpoch, authEpochRef.current)) return;
        if (userRow?.is_banned) {
          authEpochRef.current += 1;
          demoTransitionRef.current!.abortDemoEntry();
          clearDemoSessionState(getSafeSessionStorage());
          await sb.auth.signOut();
          setState((prev) => buildCleanSignedOutState(prev));
          return;
        }

        const resolvedRole: UserRole = 'worker';

        const [
          { data: adData },
          { data: attData },
          { data: otData },
          { data: leaveData },
          { data: slipData },
          { data: notifData },
          { data: prefRow },
          holidayRes,
          rulesRes,
          adjustmentsRes,
          policyRes,
        ] = await Promise.all([
          sb.from('ads').select('*').eq('is_active', true),
          sb.from('attendance').select('*').eq('user_id', uid),
          sb.from('overtime').select('*').eq('user_id', uid),
          sb.from('leaves').select('*').eq('user_id', uid),
          sb.from('pay_slips').select('*').eq('user_id', uid),
          sb
            .from('notifications')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(40),
          sb.from('worker_preferences').select('*').eq('user_id', uid).maybeSingle(),
          sb.from('holiday_events').select('*').eq('user_id', uid).order('date', { ascending: true }),
          sb.from('leave_category_rules').select('*').eq('user_id', uid),
          sb.from('leave_balance_adjustments').select('*').eq('user_id', uid).order('effective_date', { ascending: false }),
          sb.from('leave_policy_settings').select('*').eq('user_id', uid).maybeSingle(),
        ]);

        if (!active || !isFreshAuthEpoch(hydrateEpoch, authEpochRef.current)) return;
        const meta = parseProfileMeta(userMetadata);

        setState((prev) => {
          const dbPrefs = prefRow as {
            push_enabled?: boolean;
            daily_log_reminder?: boolean;
            payday_alert?: boolean;
            holiday_comp_alert?: boolean;
            holiday_compensation_target?: number;
            dismissed_notification_ids?: string[] | null;
            read_global_notification_ids?: string[] | null;
          } | null;

          const isSameUser = prev.user?.id === uid || prev.profile?.id === uid;

          const dismissedSet = new Set([
            ...(isSameUser ? prev.dismissedNotificationIds : []),
            ...(Array.isArray(dbPrefs?.dismissed_notification_ids)
              ? dbPrefs.dismissed_notification_ids
              : []),
          ]);
          const readGlobalSet = new Set([
            ...(isSameUser ? prev.readGlobalNotificationIds : []),
            ...(Array.isArray(dbPrefs?.read_global_notification_ids)
              ? dbPrefs.read_global_notification_ids
              : []),
          ]);
          const hydratedNotifs = Array.isArray(notifData)
            ? notifData
                .map(normalizeNotification)
                .filter((n): n is AppNotification => n !== null)
                .filter((n) => !dismissedSet.has(n.id))
                .map((n) => (n.is_global && readGlobalSet.has(n.id) ? { ...n, is_read: true } : n))
            : null;

          const mutatedDuringFetch = profileMutationSeqRef.current !== startSeq;
          const preferLocalOrMeta =
            pendingProfileSyncUidRef.current === uid || meta?.db_synced === false;
          const localMarkedCompleted =
            completedProfileUidRef.current === uid ||
            (isSameUser && prev.hasCompletedProfile);

          const hasProfile =
            mutatedDuringFetch && isSameUser
              ? prev.hasCompletedProfile
              : Boolean(existingProfile || meta?.completed || localMarkedCompleted);

          const nextProfile =
            mutatedDuringFetch && isSameUser
              ? prev.profile
              : mergeHydratedProfile({
                  uid,
                  dbProfile: (existingProfile as Record<string, unknown> | null) ?? null,
                  meta,
                  localProfile: isSameUser ? prev.profile : null,
                  preferLocalOrMeta,
                });

          const baseCompanies = compData?.length
            ? [
                ...(compData as Company[]),
                ...(isSameUser
                  ? prev.companies.filter(
                      (c) =>
                        c.id.startsWith('comp-') &&
                        !INITIAL_COMPANIES.some((ic) => ic.id === c.id) &&
                        !(compData as Company[]).some((dc) => dc.id === c.id)
                    )
                  : []),
              ]
            : isSameUser
              ? prev.companies
              : INITIAL_COMPANIES;

          const mergedCompanies =
            nextProfile.company_id &&
            nextProfile.custom_company_name &&
            !baseCompanies.some((c) => c.id === nextProfile.company_id)
              ? [
                  ...baseCompanies,
                  {
                    id: nextProfile.company_id,
                    name: nextProfile.custom_company_name,
                    branches: nextProfile.branch ? [nextProfile.branch] : [],
                    min_wage_grade: 'Grade 4',
                  },
                ]
              : baseCompanies;

          const defaultPrefs = createDefaultNotificationPrefs();

          return {
            ...prev,
            user: {
              id: uid,
              email,
              role: resolvedRole,
              language_pref:
                (userRow?.language_pref as LanguagePref) ?? prev.user?.language_pref ?? language,
            },
            hasCompletedProfile: hasProfile,
            profile: nextProfile,
            companies: mergedCompanies,
            grades: gradeData?.length ? (gradeData as WageGrade[]) : prev.grades,
            helplines: helplineData?.length ? (helplineData as Helpline[]) : prev.helplines,
            ads: adData?.length ? (adData as AdPlacement[]) : prev.ads,
            attendance: Array.isArray(attData)
              ? (attData as AttendanceRecord[])
              : isSameUser
                ? prev.attendance
                : [],
            overtime: Array.isArray(otData)
              ? (otData as OvertimeRecord[])
              : isSameUser
                ? prev.overtime
                : [],
            leaves: Array.isArray(leaveData)
              ? (leaveData as LeaveRequest[])
              : isSameUser
                ? prev.leaves
                : [],
            holidayEvents:
              !holidayRes.error && Array.isArray(holidayRes.data)
                ? (holidayRes.data as HolidayEvent[])
                : isSameUser
                  ? prev.holidayEvents
                  : [],
            leaveRules:
              !rulesRes.error && Array.isArray(rulesRes.data)
                ? (rulesRes.data as LeaveCategoryRule[])
                : isSameUser
                  ? prev.leaveRules
                  : [],
            leaveAdjustments:
              !adjustmentsRes.error && Array.isArray(adjustmentsRes.data)
                ? (adjustmentsRes.data as LeaveBalanceAdjustment[])
                : isSameUser
                  ? prev.leaveAdjustments
                  : [],
            leavePolicy:
              !policyRes.error && policyRes.data
                ? { ...createDefaultLeavePolicySettings(), ...(policyRes.data as Partial<LeavePolicySettings>) }
                : isSameUser
                  ? prev.leavePolicy
                  : createDefaultLeavePolicySettings(),
            paySlips: Array.isArray(slipData)
              ? (slipData as PaySlip[])
              : isSameUser
                ? prev.paySlips
                : [],
            notificationPrefs: dbPrefs
              ? {
                  pushEnabled: dbPrefs.push_enabled ?? defaultPrefs.pushEnabled,
                  dailyLogReminder: dbPrefs.daily_log_reminder ?? defaultPrefs.dailyLogReminder,
                  paydayAlert: dbPrefs.payday_alert ?? defaultPrefs.paydayAlert,
                  holidayCompAlert: dbPrefs.holiday_comp_alert ?? defaultPrefs.holidayCompAlert,
                }
              : isSameUser
                ? prev.notificationPrefs
                : defaultPrefs,
            holidayCompensationTarget:
              typeof dbPrefs?.holiday_compensation_target === 'number'
                ? dbPrefs.holiday_compensation_target
                : isSameUser
                  ? prev.holidayCompensationTarget
                  : 2,
            dismissedNotificationIds: Array.from(dismissedSet),
            readGlobalNotificationIds: Array.from(readGlobalSet),
            notifications:
              hydratedNotifs !== null
                ? hydratedNotifs
                : isSameUser
                  ? prev.notifications
                  : [],
            reminderTracker: isSameUser
              ? prev.reminderTracker
              : {
                  lastDailyReminderDate: null,
                  lastSalaryReminderMonth: null,
                },
          };
        });
      } catch {
        notifyNetworkFailure();
      }
    };

    const bootstrapSession = async () => {
      const startEpoch = authEpochRef.current;
      try {
        const { data, error } = await sb.auth.getSession();
        if (!active || !isFreshAuthEpoch(startEpoch, authEpochRef.current)) return;
        if (error) {
          notifyNetworkFailure();
          return;
        }
        const sessionUser = data.session?.user;
        if (sessionUser) {
          clearDemoSessionState(getSafeSessionStorage());
          await hydrateFromSession(
            sessionUser.id,
            sessionUser.email ?? '',
            sessionUser.user_metadata,
            startEpoch
          );
        } else if (isUuid(stateRef.current.user?.id)) {
          authEpochRef.current += 1;
          setState((prev) => buildCleanSignedOutState(prev));
        }
      } catch {
        notifyNetworkFailure();
      } finally {
        window.clearTimeout(safetyTimer);
        if (active) {
          setAuthLoading(false);
        }
      }
    };

    bootstrapSession();

    const { data: authSub } = sb.auth.onAuthStateChange(async (event, session) => {
      if (!active) return;
      if (event === 'SIGNED_OUT') {
        if (
          !demoTransitionRef.current!.shouldHandleSupabaseSignedOut(
            stateRef.current.user?.id,
            authEpochRef.current
          )
        ) {
          return;
        }
        authEpochRef.current += 1;
        completedProfileUidRef.current = null;
        pendingProfileSyncUidRef.current = null;
        clearDemoSessionState(getSafeSessionStorage());
        setState((prev) => buildCleanSignedOutState(prev));
        return;
      }
      if (session?.user) {
        const prevUserId = stateRef.current.user?.id;
        // Ignore background token refresh/initial session for a user actively leaving for Demo Mode,
        // so it cannot share the Demo epoch and hydrate over the newly committed Demo state.
        if (
          demoTransitionRef.current!.isIntentionalDemoSignOut() &&
          prevUserId === session.user.id &&
          event !== 'SIGNED_IN'
        ) {
          return;
        }
        // Switching from Demo/another account or a fresh SIGNED_IN starts a new epoch
        // and aborts any in-flight or pending Demo transition.
        if (
          prevUserId !== session.user.id ||
          (demoTransitionRef.current!.isIntentionalDemoSignOut() && event === 'SIGNED_IN')
        ) {
          authEpochRef.current += 1;
          demoTransitionRef.current!.abortDemoEntry();
          if (isDemoUserId(prevUserId)) {
            clearDemoSessionState(getSafeSessionStorage());
            clearDemoSettlementPrefs();
          }
        }
        const eventEpoch = authEpochRef.current;
        await hydrateFromSession(
          session.user.id,
          session.user.email ?? '',
          session.user.user_metadata,
          eventEpoch
        );
      }
    });

    return () => {
      active = false;
      window.clearTimeout(safetyTimer);
      authSub.subscription.unsubscribe();
    };
  }, [notifyNetworkFailure]);

  const resolvedGrades = useMemo(
    () => getGradesForSchedule(state.profile.wage_schedule_id ?? 'rmg-2026'),
    [state.profile.wage_schedule_id]
  );

  const activeGrade = useMemo(
    () =>
      resolveGradeFromSchedule(
        state.profile.grade_id,
        state.profile.base_salary,
        state.profile.wage_schedule_id,
        state.profile.custom_ot_rate
      ),
    [
      state.profile.base_salary,
      state.profile.custom_ot_rate,
      state.profile.grade_id,
      state.profile.wage_schedule_id,
    ]
  );

  const enterDemoMode = useCallback(async () => {
    const controller = demoTransitionRef.current!;
    const result = await executeEnterDemoTransition({
      getEpoch: () => authEpochRef.current,
      incrementEpoch: () => ++authEpochRef.current,
      controller,
      sourceUserId: stateRef.current.user?.id ?? null,
      supabaseReady: Boolean(isSupabaseConfigured && supabase),
      hasActiveSession: async () => {
        if (!supabase) return false;
        const { data, error } = await supabase.auth.getSession();
        if (error) {
          throw new Error(error.message);
        }
        return Boolean(data.session);
      },
      signOutSupabase: async () => {
        if (!supabase) return { error: null };
        const { error } = await supabase.auth.signOut();
        return { error: error ? { message: error.message } : null };
      },
      onResetRefs: () => {
        completedProfileUidRef.current = null;
        pendingProfileSyncUidRef.current = null;
        profileMutationSeqRef.current += 1;
      },
      onCommitDemoState: (transitionEpoch) => {
        clearDemoSettlementPrefs();
        setState((prev) => {
          if (!isFreshAuthEpoch(transitionEpoch, authEpochRef.current)) {
            return prev;
          }
          const cleanBase = buildCleanSignedOutState(prev);
          const nextState = buildDemoSessionState(
            cleanBase,
            language,
            getCurrentMonthYear(),
            getTodayIsoDate()
          );
          stateRef.current = nextState;
          saveDemoSessionState(getSafeSessionStorage(), nextState);
          try {
            localStorage.setItem(
              STORAGE_KEY,
              JSON.stringify(stripSensitiveFieldsForStorage(cleanBase))
            );
          } catch {
            // Ignore storage quota issues
          }
          return nextState;
        });
      },
      onClearPrivateStateOnFailure: (transitionEpoch) => {
        clearDemoSessionState(getSafeSessionStorage());
        clearDemoSettlementPrefs();
        setState((prev) => {
          if (!isFreshAuthEpoch(transitionEpoch, authEpochRef.current)) {
            return prev;
          }
          const clean = buildCleanSignedOutState(prev);
          stateRef.current = clean;
          try {
            localStorage.setItem(
              STORAGE_KEY,
              JSON.stringify(stripSensitiveFieldsForStorage(clean))
            );
          } catch {
            // Ignore storage quota issues
          }
          return clean;
        });
      },
    });

    if (result.aborted) {
      return;
    }
    if (!result.ok) {
      throw new Error(result.error || 'DEMO_ENTRY_FAILED');
    }
  }, [language]);

  const resetDemoData = useCallback(() => {
    if (!isDemoUserId(stateRef.current.user?.id)) return;
    authEpochRef.current += 1;
    demoTransitionRef.current!.abortDemoEntry();
    completedProfileUidRef.current = null;
    pendingProfileSyncUidRef.current = null;
    profileMutationSeqRef.current += 1;
    clearDemoSettlementPrefs();
    clearDemoSessionState(getSafeSessionStorage());
    setState((prev) => {
      const nextState = buildDemoSessionState(
        buildCleanSignedOutState(prev),
        prev.user?.language_pref ?? language,
        getCurrentMonthYear(),
        getTodayIsoDate()
      );
      stateRef.current = nextState;
      saveDemoSessionState(getSafeSessionStorage(), nextState);
      return nextState;
    });
  }, [language]);

  const signIn = useCallback(
    async ({
      email,
      password,
      isQuickDemo = false,
    }: {
      email: string;
      password?: string;
      isQuickDemo?: boolean;
    }): Promise<{ hasProfile: boolean; role: UserRole }> => {
      if (isQuickDemo) {
        await enterDemoMode();
        return { hasProfile: true, role: 'worker' };
      }

      const cleanEmail = email.trim().toLowerCase();

      if (!isSupabaseConfigured || !supabase) {
        throw new Error('AUTH_PROVIDER_REQUIRED');
      }

      if (!password) {
        throw new Error('INVALID_CREDENTIALS');
      }

      const startEpoch = ++authEpochRef.current;
      demoTransitionRef.current!.abortDemoEntry();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (error || !data.user) {
        throw new Error(error?.message || 'INVALID_CREDENTIALS');
      }
      if (!isFreshAuthEpoch(startEpoch, authEpochRef.current)) {
        return { hasProfile: false, role: 'worker' };
      }

      // Leaving any Demo sandbox into a real account never merges sample records.
      clearDemoSessionState(getSafeSessionStorage());
      clearDemoSettlementPrefs();

      const uid = data.user.id;
      const meta = parseProfileMeta(data.user.user_metadata);
      const { data: prof } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', uid)
        .maybeSingle();

      if (!isFreshAuthEpoch(startEpoch, authEpochRef.current)) {
        return { hasProfile: false, role: 'worker' };
      }

      const hasProfile = Boolean(prof || meta?.completed);
      if (hasProfile) {
        completedProfileUidRef.current = uid;
      }
      profileMutationSeqRef.current += 1;

      setState((prev) => {
        const isSameUser = prev.user?.id === uid || prev.profile?.id === uid;
        const baseState = isSameUser && !isDemoUserId(prev.user?.id) ? prev : buildCleanSignedOutState(prev);
        const nextProfile = mergeHydratedProfile({
          uid,
          dbProfile: (prof as Record<string, unknown> | null) ?? null,
          meta,
          localProfile: isSameUser && !isDemoUserId(prev.user?.id) ? prev.profile : null,
          preferLocalOrMeta:
            pendingProfileSyncUidRef.current === uid || meta?.db_synced === false,
        });
        return {
          ...baseState,
          user: { id: uid, email: cleanEmail, role: 'worker', language_pref: language },
          hasCompletedProfile: hasProfile,
          profile: nextProfile,
        };
      });
      return { hasProfile, role: 'worker' };
    },
    [enterDemoMode, language]
  );

  const signUp = useCallback(
    async ({
      email,
      password,
      gender,
    }: {
      email: string;
      password: string;
      gender?: Gender | '';
    }): Promise<{ needsEmailConfirmation: boolean }> => {
      const cleanEmail = email.trim().toLowerCase();
      const normalizedGender = normalizeGender(gender);

      if (!isSupabaseConfigured || !supabase) {
        throw new Error('AUTH_PROVIDER_REQUIRED');
      }

      const startEpoch = ++authEpochRef.current;
      demoTransitionRef.current!.abortDemoEntry();
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: normalizedGender ? { data: { gender: normalizedGender } } : undefined,
      });
      if (error) {
        throw new Error(error.message);
      }
      if (!data.session || !data.user) {
        return { needsEmailConfirmation: true };
      }
      if (!isFreshAuthEpoch(startEpoch, authEpochRef.current)) {
        return { needsEmailConfirmation: false };
      }

      clearDemoSessionState(getSafeSessionStorage());
      clearDemoSettlementPrefs();

      const uid = data.user.id;
      completedProfileUidRef.current = null;
      profileMutationSeqRef.current += 1;

      try {
        const { error: userRowError } = await supabase.from('users').upsert(
          {
            id: uid,
            email: cleanEmail,
            role: 'worker',
            language_pref: language,
          },
          { onConflict: 'id' }
        );
        if (userRowError) {
          console.warn('public.users upsert warning during signup:', userRowError.message);
        }
      } catch {
        // Allow onboarding to proceed even if public.users upsert fails momentarily
      }

      if (!isFreshAuthEpoch(startEpoch, authEpochRef.current)) {
        return { needsEmailConfirmation: false };
      }

      setState((prev) => ({
        ...buildCleanSignedOutState(prev),
        user: { id: uid, email: cleanEmail, role: 'worker', language_pref: language },
        hasCompletedProfile: false,
        profile: {
          ...createBlankProfile(uid),
          gender: normalizedGender,
        },
      }));
      return { needsEmailConfirmation: false };
    },
    [language]
  );

  const signInWithGoogle = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('AUTH_PROVIDER_REQUIRED');
    }

    clearDemoSessionState(getSafeSessionStorage());
    clearDemoSettlementPrefs();
    authEpochRef.current += 1;
    demoTransitionRef.current!.abortDemoEntry();

    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin,
      },
    });
    if (error) {
      throw new Error(error.message);
    }
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    const cleanEmail = email.trim().toLowerCase();
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('AUTH_PROVIDER_REQUIRED');
    }
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: window.location.origin,
    });
    if (error) {
      throw new Error(error.message);
    }
  }, []);

  const signOut = useCallback(async () => {
    authEpochRef.current += 1;
    demoTransitionRef.current!.abortDemoEntry();
    completedProfileUidRef.current = null;
    pendingProfileSyncUidRef.current = null;
    profileMutationSeqRef.current += 1;
    const wasDemo = isDemoUserId(stateRef.current.user?.id);

    if (isSupabaseConfigured && supabase && !wasDemo) {
      try {
        const { error } = await supabase.auth.signOut();
        if (error) {
          console.warn('Supabase signOut warning:', error.message);
        }
      } catch {
        // Ignore network errors on sign out so private local state is always cleared
      }
    }

    clearDemoSessionState(getSafeSessionStorage());
    if (wasDemo) {
      clearDemoSettlementPrefs();
    }

    setState((prev) => {
      const nextState = buildCleanSignedOutState(prev);
      stateRef.current = nextState;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(stripSensitiveFieldsForStorage(nextState)));
      } catch {
        // Ignore storage quota issues
      }
      return nextState;
    });
  }, []);

  const setLanguage = useCallback(
    (lang: LanguagePref) => {
      i18n.changeLanguage(lang);
      document.documentElement.lang = lang;
      const uid = state.user?.id;
      if (supabase && canMutateSupabaseForUser(uid, isSupabaseConfigured)) {
        supabase
          .from('users')
          .update({ language_pref: lang })
          .eq('id', uid!)
          .then(({ error }) => {
            if (error) {
              console.warn('language_pref update failed:', error.message);
            }
          });
      }
      setState((prev) => ({
        ...prev,
        user: prev.user ? { ...prev.user, language_pref: lang } : prev.user,
      }));
    },
    [i18n, state.user?.id]
  );

  const addCustomCompany = useCallback(
    async (params: { name: string; branch: string; minWageGrade?: string }): Promise<Company> => {
      const cleanName = params.name.trim();
      const cleanBranch = params.branch.trim();
      const existingMatch = stateRef.current.companies.find(
        (c) => c.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      if (existingMatch) {
        if (
          cleanBranch &&
          !existingMatch.branches.some((b) => b.trim().toLowerCase() === cleanBranch.toLowerCase())
        ) {
          const updated: Company = {
            ...existingMatch,
            branches: [...existingMatch.branches, cleanBranch],
          };
          setState((prev) => ({
            ...prev,
            companies: prev.companies.map((c) => (c.id === existingMatch.id ? updated : c)),
          }));
          return updated;
        }
        return existingMatch;
      }

      const newCompany: Company = {
        id: `comp-${Date.now()}`,
        name: cleanName,
        branches: cleanBranch ? [cleanBranch] : [],
        min_wage_grade: params.minWageGrade ?? 'Grade 4',
      };

      if (isSupabaseConfigured && supabase && isUuid(state.user?.id)) {
        try {
          const { data } = await supabase
            .from('companies')
            .insert({
              name: newCompany.name,
              branches: newCompany.branches,
              min_wage_grade: newCompany.min_wage_grade,
            })
            .select('*')
            .single();
          if (data) {
            const inserted = data as Company;
            setState((prev) => ({
              ...prev,
              companies: [...prev.companies, inserted],
            }));
            return inserted;
          }
        } catch {
          notifyNetworkFailure();
        }
      }

      setState((prev) => ({
        ...prev,
        companies: [...prev.companies, newCompany],
      }));
      return newCompany;
    },
    [notifyNetworkFailure, state.user?.id]
  );

  const addCompanyBranch = useCallback(
    async (companyId: string, branchName: string) => {
      const cleanBranch = branchName.trim();
      if (!companyId || !cleanBranch) return;
      const target = stateRef.current.companies.find((c) => c.id === companyId);
      if (!target) return;
      if (target.branches.some((b) => b.trim().toLowerCase() === cleanBranch.toLowerCase())) {
        return;
      }
      const nextBranches = [...target.branches, cleanBranch];
      setState((prev) => ({
        ...prev,
        companies: prev.companies.map((c) =>
          c.id === companyId ? { ...c, branches: nextBranches } : c
        ),
      }));
      if (isSupabaseConfigured && supabase && isUuid(state.user?.id) && isUuid(companyId)) {
        try {
          await supabase
            .from('companies')
            .update({ branches: nextBranches })
            .eq('id', companyId);
        } catch {
          // Local state remains updated
        }
      }
    },
    [state.user?.id]
  );

  const completeOnboarding = useCallback(
    async (patch: Partial<WorkerProfile>) => {
      const curState = stateRef.current;
      const userId = curState.user?.id ?? curState.profile.id;
      const scheduleId = patch.wage_schedule_id ?? curState.profile.wage_schedule_id ?? 'rmg-2026';
      const scheduleGrades = getGradesForSchedule(scheduleId);
      const nextCompanyId =
        patch.company_id !== undefined ? patch.company_id : curState.profile.company_id;
      const matchedCompany = curState.companies.find((c) => c.id === nextCompanyId);
      const isStarterCompany = INITIAL_COMPANIES.some((ic) => ic.id === nextCompanyId);
      const resolvedCustomCompanyName =
        patch.custom_company_name !== undefined
          ? patch.custom_company_name
          : matchedCompany && !isStarterCompany
            ? matchedCompany.name
            : isStarterCompany
              ? ''
              : curState.profile.custom_company_name ?? '';
      const selectedGrade =
        scheduleGrades.find((g) => g.id === patch.grade_id) ??
        scheduleGrades.find((g) => g.id === curState.profile.grade_id) ??
        scheduleGrades[scheduleGrades.length - 1];

      const nextProfile: WorkerProfile = {
        ...curState.profile,
        ...patch,
        id: userId,
        custom_company_name: resolvedCustomCompanyName,
        wage_schedule_id: scheduleId,
        designation: patch.designation ?? getDefaultDesignationIdForGrade(selectedGrade.id),
        snack_bill_rate:
          patch.snack_bill_rate ?? curState.profile.snack_bill_rate ?? DEFAULT_SNACK_BILL_BDT,
        night_bill_rate:
          patch.night_bill_rate ?? curState.profile.night_bill_rate ?? DEFAULT_NIGHT_BILL_BDT,
        base_salary:
          patch.base_salary ??
          selectedGrade.basic_wage +
            selectedGrade.house_rent +
            selectedGrade.medical +
            selectedGrade.conveyance +
            selectedGrade.food,
      };

      completedProfileUidRef.current = userId;
      pendingProfileSyncUidRef.current = userId;
      profileMutationSeqRef.current += 1;

      setState((prev) => {
        const nextState: PersistedState = {
          ...prev,
          hasCompletedProfile: true,
          grades: scheduleGrades,
          profile: nextProfile,
          registeredAccounts: prev.registeredAccounts.map((acc) =>
            acc.email === prev.user?.email
              ? {
                  ...acc,
                  hasCompletedProfile: true,
                  gender: normalizeGender(nextProfile.gender),
                }
              : acc
          ),
        };
        stateRef.current = nextState;
        return nextState;
      });

      const opEpoch = authEpochRef.current;
      if (supabase && canMutateSupabaseForUser(userId, isSupabaseConfigured)) {
        try {
          const { data: sessionRes } = await supabase.auth.getSession();
          if (!isFreshAuthEpoch(opEpoch, authEpochRef.current)) return;
          const activeSessionUser = sessionRes.session?.user;
          if (activeSessionUser?.id === userId) {
            const { error: userUpsertErr } = await supabase.from('users').upsert(
              {
                id: userId,
                email: activeSessionUser.email ?? curState.user?.email ?? '',
                role: 'worker',
                language_pref: curState.user?.language_pref ?? language,
              },
              { onConflict: 'id' }
            );
            if (userUpsertErr) {
              console.warn('public.users upsert failed during onboarding:', userUpsertErr.message);
            }
            const profilePayload = buildSupabaseProfilePayload(nextProfile);
            let { error: profileError } = await supabase
              .from('profiles')
              .upsert(profilePayload, { onConflict: 'id' });
            if (profileError && /column|schema cache/i.test(profileError.message)) {
              const { gender: _ignoredGender, ...fallbackPayload } = profilePayload;
              ({ error: profileError } = await supabase
                .from('profiles')
                .upsert(fallbackPayload, { onConflict: 'id' }));
            }
            if (!isFreshAuthEpoch(opEpoch, authEpochRef.current)) return;
            const dbSynced = !profileError;
            if (profileError) {
              notifyNetworkFailure();
            } else if (pendingProfileSyncUidRef.current === userId) {
              pendingProfileSyncUidRef.current = null;
            }
            profileMutationSeqRef.current += 1;
            const { error: metaErr } = await supabase.auth.updateUser({
              data: {
                gender: normalizeGender(nextProfile.gender),
                sm_profile_meta: extractProfileMeta(nextProfile, true, { dbSynced }),
              },
            });
            if (metaErr) {
              notifyNetworkFailure();
            }
          }
        } catch {
          notifyNetworkFailure();
        }
      }
    },
    [language, notifyNetworkFailure]
  );

  const updateProfile = useCallback(
    async (patch: Partial<WorkerProfile>) => {
      const curState = stateRef.current;
      const prevProfile = curState.profile;
      const nextScheduleId = patch.wage_schedule_id ?? prevProfile.wage_schedule_id ?? 'rmg-2026';
      const nextGrades = getGradesForSchedule(nextScheduleId);
      const nextGradeId = patch.grade_id ?? prevProfile.grade_id;
      const gradeOrScheduleChanged =
        (patch.wage_schedule_id !== undefined &&
          patch.wage_schedule_id !== prevProfile.wage_schedule_id) ||
        (patch.grade_id !== undefined && patch.grade_id !== prevProfile.grade_id);
      const nextGrade = nextGradeId ? nextGrades.find((g) => g.id === nextGradeId) : undefined;
      const computedBase =
        gradeOrScheduleChanged && nextGrade
          ? nextGrade.basic_wage +
            nextGrade.house_rent +
            nextGrade.medical +
            nextGrade.conveyance +
            nextGrade.food
          : prevProfile.base_salary;

      const resolvedUid = curState.user?.id ?? prevProfile.id;
      const nextCompanyId =
        patch.company_id !== undefined ? patch.company_id : prevProfile.company_id;
      const matchedCompany = curState.companies.find((c) => c.id === nextCompanyId);
      const isStarterCompany = INITIAL_COMPANIES.some((ic) => ic.id === nextCompanyId);
      const resolvedCustomCompanyName =
        patch.custom_company_name !== undefined
          ? patch.custom_company_name
          : patch.company_id !== undefined
            ? matchedCompany && !isStarterCompany
              ? matchedCompany.name
              : ''
            : prevProfile.custom_company_name ?? '';

      const nextProfileSnapshot: WorkerProfile = {
        ...prevProfile,
        ...patch,
        id: resolvedUid,
        custom_company_name: resolvedCustomCompanyName,
        wage_schedule_id: nextScheduleId,
        base_salary: patch.base_salary ?? computedBase,
      };

      profileMutationSeqRef.current += 1;
      pendingProfileSyncUidRef.current = resolvedUid;

      setState((prev) => {
        const nextState: PersistedState = {
          ...prev,
          grades: nextGrades,
          profile: nextProfileSnapshot,
          registeredAccounts: prev.registeredAccounts.map((acc) =>
            acc.email === prev.user?.email
              ? { ...acc, gender: normalizeGender(nextProfileSnapshot.gender) }
              : acc
          ),
        };
        stateRef.current = nextState;
        return nextState;
      });

      const opEpoch = authEpochRef.current;
      if (supabase && canMutateSupabaseForUser(nextProfileSnapshot.id, isSupabaseConfigured)) {
        try {
          const { data: sessionRes } = await supabase.auth.getSession();
          if (!isFreshAuthEpoch(opEpoch, authEpochRef.current)) return;
          const activeSessionUser = sessionRes.session?.user;
          if (activeSessionUser?.id === nextProfileSnapshot.id) {
            const { error: userUpsertErr } = await supabase.from('users').upsert(
              {
                id: nextProfileSnapshot.id,
                email: activeSessionUser.email ?? curState.user?.email ?? '',
                role: 'worker',
                language_pref: curState.user?.language_pref ?? language,
              },
              { onConflict: 'id' }
            );
            if (userUpsertErr) {
              console.warn('public.users upsert failed during profile update:', userUpsertErr.message);
            }
            const profilePayload = buildSupabaseProfilePayload(nextProfileSnapshot);
            let { error: profileError } = await supabase
              .from('profiles')
              .upsert(profilePayload, { onConflict: 'id' });
            if (profileError && /column|schema cache/i.test(profileError.message)) {
              const { gender: _ignoredGender, ...fallbackPayload } = profilePayload;
              ({ error: profileError } = await supabase
                .from('profiles')
                .upsert(fallbackPayload, { onConflict: 'id' }));
            }
            if (!isFreshAuthEpoch(opEpoch, authEpochRef.current)) return;
            const dbSynced = !profileError;
            if (profileError) {
              notifyNetworkFailure();
            } else if (pendingProfileSyncUidRef.current === nextProfileSnapshot.id) {
              pendingProfileSyncUidRef.current = null;
            }
            profileMutationSeqRef.current += 1;
            const { error: metaErr } = await supabase.auth.updateUser({
              data: {
                gender: normalizeGender(nextProfileSnapshot.gender),
                sm_profile_meta: extractProfileMeta(nextProfileSnapshot, true, { dbSynced }),
              },
            });
            if (metaErr) {
              notifyNetworkFailure();
            }
          }
        } catch {
          notifyNetworkFailure();
        }
      }
    },
    [language, notifyNetworkFailure]
  );

  const markQuickAttendance = useCallback(
    async (params: {
      date: string;
      status: AttendanceStatus;
      isHolidayAdjustment?: boolean;
    }) => {
      const curState = stateRef.current;
      const userId = curState.user?.id ?? curState.profile.id;
      const existingAtt = curState.attendance.find((a) => a.date === params.date);
      const preservedNote = existingAtt?.note ?? '';
      const isHolidayAdj = Boolean(params.isHolidayAdjustment);
      const resolvedDutyType: AttendanceDutyType =
        params.status === 'holiday_duty' ? 'holiday_duty' : 'normal';

      if (isSupabaseConfigured && supabase && isUuid(userId)) {
        try {
          const { error: attErr } = await supabase.from('attendance').upsert(
            {
              user_id: userId,
              date: params.date,
              status: params.status,
              note: preservedNote,
              is_holiday_adjustment: isHolidayAdj,
              duty_type: resolvedDutyType,
              alternative_holiday_date: null,
              holiday_reason: '',
            },
            { onConflict: 'user_id,date' }
          );
          const attOp =
            attErr && /column|schema cache/i.test(attErr.message)
              ? supabase.from('attendance').upsert(
                  {
                    user_id: userId,
                    date: params.date,
                    status: params.status,
                    note: preservedNote,
                    is_holiday_adjustment: isHolidayAdj,
                  },
                  { onConflict: 'user_id,date' }
                )
              : Promise.resolve();
          if (params.status === 'absent') {
            await Promise.all([
              attOp,
              supabase.from('overtime').delete().eq('user_id', userId).eq('date', params.date),
            ]);
          } else {
            await attOp;
          }
        } catch {
          notifyNetworkFailure();
        }
      }

      setState((prev) => {
        const existingIdx = prev.attendance.findIndex((a) => a.date === params.date);
        const existingNote = existingIdx >= 0 ? prev.attendance[existingIdx].note : preservedNote;
        const attRecord: AttendanceRecord = {
          id: existingIdx >= 0 ? prev.attendance[existingIdx].id : `att-${Date.now()}`,
          user_id: userId,
          date: params.date,
          status: params.status,
          note: existingNote,
          is_holiday_adjustment: isHolidayAdj,
          duty_type: resolvedDutyType,
          alternative_holiday_date: null,
          holiday_reason: '',
          alternative_holiday_status: null,
        };
        const nextAttendance =
          existingIdx >= 0
            ? prev.attendance.map((a, idx) => (idx === existingIdx ? attRecord : a))
            : [attRecord, ...prev.attendance];

        const nextOvertime =
          params.status === 'absent'
            ? prev.overtime.filter((o) => o.date !== params.date)
            : prev.overtime;

        return {
          ...prev,
          attendance: nextAttendance,
          overtime: nextOvertime,
        };
      });
    },
    [notifyNetworkFailure]
  );

  const upsertOvertimeOnly = useCallback(
    async (params: {
      date: string;
      hours: number;
      snackBill: boolean;
      nightBill: boolean;
      dutyType?: OvertimeDutyType;
      overtimeEntryMethod?: OvertimeEntryMethod;
      overtimeStartTime?: string | null;
      overtimeEndTime?: string | null;
      overtimeBreakDuration?: number;
      removeExistingAttendance?: boolean;
    }) => {
      const userId = state.user?.id ?? state.profile.id;
      const hourlyRate = calculateHourlyOtRate(
        activeGrade.basic_wage,
        state.profile.custom_ot_rate,
        state.profile.dearness_allowance ?? 0
      );
      const effectiveHours = Math.min(
        16,
        Math.max(0, Number.isFinite(params.hours) ? params.hours : 0)
      );
      const clampedBreakDuration = Math.min(
        360,
        Math.max(0, Math.round(params.overtimeBreakDuration ?? 0))
      );
      const otCalc = calculateDailyOtAmount({
        hours: effectiveHours,
        hourlyOtRate: hourlyRate,
        snackBill: params.snackBill,
        nightBill: params.nightBill,
        snackAmount: state.profile.snack_bill_rate ?? DEFAULT_SNACK_BILL_BDT,
        nightAmount: state.profile.night_bill_rate ?? DEFAULT_NIGHT_BILL_BDT,
      });

      const resolvedDutyType: OvertimeDutyType = params.dutyType ?? 'overtime_duty';
      const isStrictOvertimeOnly = resolvedDutyType === 'overtime_duty';
      const shouldRemoveAttendance = Boolean(params.removeExistingAttendance);
      const needsAttendanceFallback =
        !isStrictOvertimeOnly &&
        !shouldRemoveAttendance &&
        !stateRef.current.attendance.some((a) => a.date === params.date) &&
        (effectiveHours > 0 || params.snackBill || params.nightBill);

      if (isSupabaseConfigured && supabase && isUuid(userId)) {
        try {
          if (shouldRemoveAttendance) {
            await supabase
              .from('attendance')
              .delete()
              .eq('user_id', userId)
              .eq('date', params.date);
          }

          if (effectiveHours > 0 || params.snackBill || params.nightBill) {
            const fullOtPayload = {
              user_id: userId,
              date: params.date,
              hours: effectiveHours,
              snack_bill: params.snackBill,
              night_bill: params.nightBill,
              calculated_amount: otCalc.total,
              duty_type: resolvedDutyType,
              overtime_entry_method: params.overtimeEntryMethod ?? 'hours',
              overtime_start_time: params.overtimeStartTime ?? null,
              overtime_end_time: params.overtimeEndTime ?? null,
              overtime_break_duration: clampedBreakDuration,
            };
            const { error: otErr } = await supabase
              .from('overtime')
              .upsert(fullOtPayload, { onConflict: 'user_id,date' });
            if (otErr && /column|schema cache/i.test(otErr.message)) {
              await supabase.from('overtime').upsert(
                {
                  user_id: userId,
                  date: params.date,
                  hours: effectiveHours,
                  snack_bill: params.snackBill,
                  night_bill: params.nightBill,
                  calculated_amount: otCalc.total,
                },
                { onConflict: 'user_id,date' }
              );
            }
          } else {
            await supabase
              .from('overtime')
              .delete()
              .eq('user_id', userId)
              .eq('date', params.date);
          }

          if (needsAttendanceFallback) {
            await supabase.from('attendance').upsert(
              {
                user_id: userId,
                date: params.date,
                status: 'present',
                note: '',
                is_holiday_adjustment: false,
              },
              { onConflict: 'user_id,date' }
            );
          }
        } catch {
          notifyNetworkFailure();
        }
      }

      setState((prev) => {
        const existingOtIdx = prev.overtime.findIndex((o) => o.date === params.date);
        let nextOvertime = prev.overtime;
        if (effectiveHours > 0 || params.snackBill || params.nightBill) {
          const otRecord: OvertimeRecord = {
            id: existingOtIdx >= 0 ? prev.overtime[existingOtIdx].id : `ot-${Date.now()}`,
            user_id: userId,
            date: params.date,
            hours: effectiveHours,
            snack_bill: params.snackBill,
            night_bill: params.nightBill,
            calculated_amount: otCalc.total,
            duty_type: resolvedDutyType,
            overtime_entry_method: params.overtimeEntryMethod ?? 'hours',
            overtime_start_time: params.overtimeStartTime ?? null,
            overtime_end_time: params.overtimeEndTime ?? null,
            overtime_break_duration: clampedBreakDuration,
          };
          nextOvertime =
            existingOtIdx >= 0
              ? prev.overtime.map((o, idx) => (idx === existingOtIdx ? otRecord : o))
              : [otRecord, ...prev.overtime];
        } else if (existingOtIdx >= 0) {
          nextOvertime = prev.overtime.filter((_, idx) => idx !== existingOtIdx);
        }

        let nextAttendance = prev.attendance;
        if (shouldRemoveAttendance) {
          nextAttendance = prev.attendance.filter((a) => a.date !== params.date);
        } else if (needsAttendanceFallback) {
          nextAttendance = [
            {
              id: `att-${Date.now()}`,
              user_id: userId,
              date: params.date,
              status: 'present' as AttendanceStatus,
              note: '',
              is_holiday_adjustment: false,
              duty_type: 'normal',
            },
            ...prev.attendance,
          ];
        }

        return {
          ...prev,
          attendance: nextAttendance,
          overtime: nextOvertime,
        };
      });
    },
    [
      activeGrade.basic_wage,
      notifyNetworkFailure,
      state.profile.custom_ot_rate,
      state.profile.dearness_allowance,
      state.profile.id,
      state.profile.night_bill_rate,
      state.profile.snack_bill_rate,
      state.user?.id,
    ]
  );

  const deleteDayLog = useCallback(
    async (date: string) => {
      const userId = state.user?.id ?? state.profile.id;
      if (isSupabaseConfigured && supabase && isUuid(userId)) {
        try {
          await Promise.all([
            supabase.from('attendance').delete().eq('user_id', userId).eq('date', date),
            supabase.from('overtime').delete().eq('user_id', userId).eq('date', date),
          ]);
        } catch {
          notifyNetworkFailure();
        }
      }
      setState((prev) => ({
        ...prev,
        attendance: prev.attendance.filter((a) => a.date !== date),
        overtime: prev.overtime.filter((o) => o.date !== date),
      }));
    },
    [notifyNetworkFailure, state.profile.id, state.user?.id]
  );

  const markNotificationRead = useCallback((id: string) => {
    const cur = stateRef.current;
    const target = cur.notifications.find((n) => n.id === id);
    const uid = cur.user?.id;
    const shouldMarkGlobal = Boolean(target?.is_global && !cur.readGlobalNotificationIds.includes(id));
    const nextReadGlobals = shouldMarkGlobal
      ? [...cur.readGlobalNotificationIds, id]
      : cur.readGlobalNotificationIds;

    setState((prev) => {
      const prevTarget = prev.notifications.find((n) => n.id === id);
      const updatedGlobals =
        prevTarget?.is_global && !prev.readGlobalNotificationIds.includes(id)
          ? [...prev.readGlobalNotificationIds, id]
          : prev.readGlobalNotificationIds;
      return {
        ...prev,
        readGlobalNotificationIds: updatedGlobals,
        notifications: prev.notifications.map((n) =>
          n.id === id ? { ...n, is_read: true } : n
        ),
      };
    });

    if (isSupabaseConfigured && supabase && isUuid(uid)) {
      if (target && !target.is_global && isUuid(id)) {
        supabase
          .from('notifications')
          .update({ is_read: true })
          .eq('id', id)
          .eq('user_id', uid)
          .then(() => undefined);
      }
      if (shouldMarkGlobal) {
        supabase
          .from('worker_preferences')
          .upsert(
            { user_id: uid, read_global_notification_ids: nextReadGlobals },
            { onConflict: 'user_id' }
          )
          .then(() => undefined);
      }
    }
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    const cur = stateRef.current;
    const uid = cur.user?.id;
    const globalIds = cur.notifications.filter((n) => n.is_global).map((n) => n.id);
    const mergedGlobals = Array.from(
      new Set([...cur.readGlobalNotificationIds, ...globalIds])
    );

    setState((prev) => {
      const prevGlobalIds = prev.notifications.filter((n) => n.is_global).map((n) => n.id);
      const nextMergedGlobals = Array.from(
        new Set([...prev.readGlobalNotificationIds, ...prevGlobalIds])
      );
      return {
        ...prev,
        readGlobalNotificationIds: nextMergedGlobals,
        notifications: prev.notifications.map((n) => ({ ...n, is_read: true })),
      };
    });

    if (isSupabaseConfigured && supabase && isUuid(uid)) {
      supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', uid)
        .eq('is_read', false)
        .then(() => undefined);

      if (mergedGlobals.length > cur.readGlobalNotificationIds.length) {
        supabase
          .from('worker_preferences')
          .upsert(
            { user_id: uid, read_global_notification_ids: mergedGlobals },
            { onConflict: 'user_id' }
          )
          .then(() => undefined);
      }
    }
  }, []);

  const dismissNotification = useCallback(async (id: string) => {
    const cur = stateRef.current;
    const target = cur.notifications.find((n) => n.id === id);
    const uid = cur.user?.id;
    const shouldPersistDismiss = !cur.dismissedNotificationIds.includes(id);
    const nextDismissed = shouldPersistDismiss
      ? [...cur.dismissedNotificationIds, id]
      : cur.dismissedNotificationIds;

    setState((prev) => ({
      ...prev,
      dismissedNotificationIds: prev.dismissedNotificationIds.includes(id)
        ? prev.dismissedNotificationIds
        : [...prev.dismissedNotificationIds, id],
      notifications: prev.notifications.filter((n) => n.id !== id),
    }));

    if (isSupabaseConfigured && supabase && isUuid(uid)) {
      if (!target?.is_global && isUuid(id)) {
        try {
          await supabase
            .from('notifications')
            .delete()
            .eq('id', id)
            .eq('user_id', uid);
        } catch {
          notifyNetworkFailure();
        }
      }
      if (shouldPersistDismiss) {
        supabase
          .from('worker_preferences')
          .upsert(
            { user_id: uid, dismissed_notification_ids: nextDismissed },
            { onConflict: 'user_id' }
          )
          .then(() => undefined);
      }
    }
  }, [notifyNetworkFailure]);

  const requestPushPermission = useCallback(async (): Promise<{
    granted: boolean;
    status: NotificationPermission | 'unsupported';
  }> => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setState((prev) => ({
        ...prev,
        notificationPrefs: { ...prev.notificationPrefs, pushEnabled: false },
      }));
      return { granted: false, status: 'unsupported' };
    }

    let permission = window.Notification.permission;
    if (permission === 'default') {
      try {
        permission = await window.Notification.requestPermission();
      } catch {
        permission = 'denied';
      }
    }

    const granted = permission === 'granted';
    setState((prev) => ({
      ...prev,
      notificationPrefs: {
        ...prev.notificationPrefs,
        pushEnabled: granted,
      },
    }));

    if (granted) {
      await dispatchBrowserPushNotification({
        title: language === 'bn' ? 'BetonHisab রিমাইন্ডার চালু হয়েছে' : 'BetonHisab Reminders Enabled',
        body:
          language === 'bn'
            ? 'বিকেল ৬টায় হাজিরা ও মাসের ১ তারিখে বেতন রিমাইন্ডার পাঠানো হবে।'
            : 'You will receive 6:00 PM attendance reminders and 1st-of-month salary alerts.',
        tag: 'betonhisab-push-welcome',
      });
    }

    return { granted, status: permission };
  }, [language]);

  const unreadCount = useMemo(
    () => state.notifications.filter((n) => !n.is_read).length,
    [state.notifications]
  );

  // Automated Local & PWA Push Reminder Scheduler (checks on mount + every 60s)
  useEffect(() => {
    if (!state.user || !state.hasCompletedProfile) return;

    const runScheduler = () => {
      const todayIso = getTodayIsoDate();
      const currentHour = new Date().getHours();
      const userId = state.user?.id ?? state.profile.id;

      const { reminders, nextTracker } = evaluateAutomatedReminders({
        userId,
        todayIso,
        currentHour,
        attendance: state.attendance,
        notificationPrefs: state.notificationPrefs,
        tracker: state.reminderTracker,
      });

      if (reminders.length === 0) return;

      const createdAt = new Date().toISOString();
      const newRecords: AppNotification[] = reminders.map((r) => ({
        id: r.id,
        user_id: userId,
        title: r.title,
        title_bn: r.title_bn,
        message: r.message,
        message_bn: r.message_bn,
        type: r.type,
        is_read: false,
        is_global: false,
        created_at: createdAt,
      }));

      setState((prev) => {
        const existingIds = new Set(prev.notifications.map((n) => n.id));
        const uniqueAdditions = newRecords.filter((n) => !existingIds.has(n.id));
        if (uniqueAdditions.length === 0) {
          return { ...prev, reminderTracker: nextTracker };
        }
        return {
          ...prev,
          reminderTracker: nextTracker,
          notifications: [...uniqueAdditions, ...prev.notifications],
        };
      });

      for (const item of newRecords) {
        const localized = getNotificationLocalizedText(item, language);
        toast(localized.message, {
          id: item.id,
          icon: item.type === 'salary' ? '💰' : '⏰',
          duration: 5000,
        });

        if (state.notificationPrefs.pushEnabled) {
          void dispatchBrowserPushNotification({
            title: localized.title,
            body: localized.message,
            tag: item.id,
          });
        }

        if (isSupabaseConfigured && supabase && isUuid(state.user?.id)) {
          supabase
            .from('notifications')
            .insert({
              user_id: state.user.id,
              title: item.title,
              title_bn: item.title_bn,
              message: item.message,
              message_bn: item.message_bn,
              type: item.type,
              is_read: false,
              is_global: false,
            })
            .then(() => undefined);
        }
      }
    };

    runScheduler();
    const interval = window.setInterval(runScheduler, 60_000);
    return () => window.clearInterval(interval);
  }, [
    language,
    state.attendance,
    state.hasCompletedProfile,
    state.notificationPrefs,
    state.profile.id,
    state.reminderTracker,
    state.user,
  ]);

  const upsertAttendanceAndOt = useCallback(
    async (params: {
      date: string;
      status: AttendanceStatus;
      note: string;
      isHolidayAdjustment: boolean;
      otHours: number;
      snackBill: boolean;
      nightBill: boolean;
      dutyType?: AttendanceDutyType;
      alternativeHolidayDate?: string | null;
      holidayReason?: string;
      overtimeDutyType?: OvertimeDutyType;
      overtimeEntryMethod?: OvertimeEntryMethod;
      overtimeStartTime?: string | null;
      overtimeEndTime?: string | null;
      overtimeBreakDuration?: number;
      replaceHolidayConflictWorkDate?: string | null;
    }) => {
      const userId = state.user?.id ?? state.profile.id;
      const hourlyRate = calculateHourlyOtRate(
        activeGrade.basic_wage,
        state.profile.custom_ot_rate,
        state.profile.dearness_allowance ?? 0
      );
      const effectiveHours =
        params.status === 'absent'
          ? 0
          : Math.min(16, Math.max(0, Number.isFinite(params.otHours) ? params.otHours : 0));
      const clampedBreakDuration = Math.min(
        360,
        Math.max(0, Math.round(params.overtimeBreakDuration ?? 0))
      );
      const effectiveSnack = params.status === 'absent' ? false : params.snackBill;
      const effectiveNight = params.status === 'absent' ? false : params.nightBill;
      const otCalc = calculateDailyOtAmount({
        hours: effectiveHours,
        hourlyOtRate: hourlyRate,
        snackBill: effectiveSnack,
        nightBill: effectiveNight,
        snackAmount: state.profile.snack_bill_rate ?? DEFAULT_SNACK_BILL_BDT,
        nightAmount: state.profile.night_bill_rate ?? DEFAULT_NIGHT_BILL_BDT,
      });

      const resolvedDutyType: AttendanceDutyType =
        params.dutyType ?? (params.status === 'holiday_duty' ? 'holiday_duty' : 'normal');
      const cleanAltHoliday =
        resolvedDutyType === 'general_duty' && params.alternativeHolidayDate
          ? params.alternativeHolidayDate.trim()
          : null;
      const cleanHolidayReason =
        resolvedDutyType === 'general_duty' ? (params.holidayReason ?? '').trim() : '';
      const resolvedNote = params.note.trim();
      const resolvedAltStatus = cleanAltHoliday
        ? resolveAlternativeHolidayStatus(cleanAltHoliday, getTodayIsoDate())
        : null;
      const resolvedOtDutyType: OvertimeDutyType =
        params.overtimeDutyType ??
        (resolvedDutyType === 'general_duty' ? 'general_duty_ot' : 'regular_ot');

      if (isSupabaseConfigured && supabase && isUuid(userId)) {
        try {
          if (params.replaceHolidayConflictWorkDate) {
            await supabase
              .from('attendance')
              .update({
                alternative_holiday_date: null,
                duty_type: 'normal',
                holiday_reason: '',
              })
              .eq('user_id', userId)
              .eq('date', params.replaceHolidayConflictWorkDate);
          }

          const fullAttPayload = {
            user_id: userId,
            date: params.date,
            status: params.status,
            note: resolvedNote,
            is_holiday_adjustment: params.isHolidayAdjustment,
            duty_type: resolvedDutyType,
            alternative_holiday_date: cleanAltHoliday,
            holiday_reason: cleanHolidayReason,
          };

          const { error: attErr } = await supabase
            .from('attendance')
            .upsert(fullAttPayload, { onConflict: 'user_id,date' });
          if (attErr && /column|schema cache/i.test(attErr.message)) {
            await supabase.from('attendance').upsert(
              {
                user_id: userId,
                date: params.date,
                status: params.status,
                note: resolvedNote,
                is_holiday_adjustment: params.isHolidayAdjustment,
              },
              { onConflict: 'user_id,date' }
            );
          }

          if (effectiveHours > 0 || effectiveSnack || effectiveNight) {
            const fullOtPayload = {
              user_id: userId,
              date: params.date,
              hours: effectiveHours,
              snack_bill: effectiveSnack,
              night_bill: effectiveNight,
              calculated_amount: otCalc.total,
              duty_type: resolvedOtDutyType,
              overtime_entry_method: params.overtimeEntryMethod ?? 'hours',
              overtime_start_time: params.overtimeStartTime ?? null,
              overtime_end_time: params.overtimeEndTime ?? null,
              overtime_break_duration: clampedBreakDuration,
            };
            const { error: otErr } = await supabase
              .from('overtime')
              .upsert(fullOtPayload, { onConflict: 'user_id,date' });
            if (otErr && /column|schema cache/i.test(otErr.message)) {
              await supabase.from('overtime').upsert(
                {
                  user_id: userId,
                  date: params.date,
                  hours: effectiveHours,
                  snack_bill: effectiveSnack,
                  night_bill: effectiveNight,
                  calculated_amount: otCalc.total,
                },
                { onConflict: 'user_id,date' }
              );
            }
          } else {
            await supabase.from('overtime').delete().eq('user_id', userId).eq('date', params.date);
          }
        } catch {
          notifyNetworkFailure();
        }
      }

      setState((prev) => {
        const cleanedAttendance = params.replaceHolidayConflictWorkDate
          ? prev.attendance.map((a) =>
              a.date === params.replaceHolidayConflictWorkDate
                ? {
                    ...a,
                    duty_type: 'normal' as AttendanceDutyType,
                    alternative_holiday_date: null,
                    holiday_reason: '',
                    alternative_holiday_status: null,
                  }
                : a
            )
          : prev.attendance;

        const existingAttIdx = cleanedAttendance.findIndex((a) => a.date === params.date);
        const attRecord: AttendanceRecord = {
          id: existingAttIdx >= 0 ? cleanedAttendance[existingAttIdx].id : `att-${Date.now()}`,
          user_id: userId,
          date: params.date,
          status: params.status,
          note: resolvedNote,
          is_holiday_adjustment: params.isHolidayAdjustment,
          duty_type: resolvedDutyType,
          alternative_holiday_date: cleanAltHoliday,
          holiday_reason: cleanHolidayReason,
          alternative_holiday_status: resolvedAltStatus,
        };
        const nextAttendance =
          existingAttIdx >= 0
            ? cleanedAttendance.map((a, idx) => (idx === existingAttIdx ? attRecord : a))
            : [attRecord, ...cleanedAttendance];

        const existingOtIdx = prev.overtime.findIndex((o) => o.date === params.date);
        let nextOvertime = prev.overtime;
        if (effectiveHours > 0 || effectiveSnack || effectiveNight) {
          const otRecord: OvertimeRecord = {
            id: existingOtIdx >= 0 ? prev.overtime[existingOtIdx].id : `ot-${Date.now()}`,
            user_id: userId,
            date: params.date,
            hours: effectiveHours,
            snack_bill: effectiveSnack,
            night_bill: effectiveNight,
            calculated_amount: otCalc.total,
            duty_type: resolvedOtDutyType,
            overtime_entry_method: params.overtimeEntryMethod ?? 'hours',
            overtime_start_time: params.overtimeStartTime ?? null,
            overtime_end_time: params.overtimeEndTime ?? null,
            overtime_break_duration: clampedBreakDuration,
          };
          nextOvertime =
            existingOtIdx >= 0
              ? prev.overtime.map((o, idx) => (idx === existingOtIdx ? otRecord : o))
              : [otRecord, ...prev.overtime];
        } else if (existingOtIdx >= 0) {
          nextOvertime = prev.overtime.filter((_, idx) => idx !== existingOtIdx);
        }

        return {
          ...prev,
          attendance: nextAttendance,
          overtime: nextOvertime,
        };
      });
    },
    [
      activeGrade.basic_wage,
      notifyNetworkFailure,
      state.profile.custom_ot_rate,
      state.profile.dearness_allowance,
      state.profile.id,
      state.profile.night_bill_rate,
      state.profile.snack_bill_rate,
      state.user?.id,
    ]
  );

  const completedHolidayAdjustments = useMemo(
    () => countCompletedHolidayAdjustments(state.attendance),
    [state.attendance]
  );

  const setHolidayCompensationTarget = useCallback(
    (target: number) => {
      const safeTarget = Math.max(0, Math.min(30, Math.round(Number(target) || 0)));
      const userId = state.user?.id ?? state.profile.id;
      setState((prev) => ({
        ...prev,
        holidayCompensationTarget: safeTarget,
      }));
      if (isSupabaseConfigured && supabase && isUuid(userId)) {
        supabase
          .from('worker_preferences')
          .upsert(
            {
              user_id: userId,
              holiday_compensation_target: safeTarget,
            },
            { onConflict: 'user_id' }
          )
          .then(() => undefined);
      }
    },
    [state.profile.id, state.user?.id]
  );

  const submitLeaveRequest = useCallback(
    async (params: {
      leaveType: LeaveType;
      startDate: string;
      endDate: string;
      reason: string;
      status?: LeaveStatus;
      dayPortion?: LeaveDayPortion;
      customCategoryId?: string | null;
      supportingDocRef?: string;
      leaveYear?: number;
    }): Promise<LeaveRequest> => {
      const userId = stateRef.current.user?.id ?? stateRef.current.profile.id;
      const nowIso = new Date().toISOString();
      const targetStatus: LeaveStatus = params.status ?? 'pending';
      const dayPortion: LeaveDayPortion = params.dayPortion ?? 'full_day';
      const totalDays = getLeaveRecordDayCount({
        start_date: params.startDate,
        end_date: params.endDate,
        day_portion: dayPortion,
      });
      const leaveYear = params.leaveYear ?? getLeaveRecordYear({ start_date: params.startDate });
      const cleanReason = params.reason.trim();
      const cleanDocRef = params.supportingDocRef?.trim() ?? '';
      const initialHistory = [{ status: targetStatus, changed_at: nowIso }];
      let resolvedId = `lv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      if (isSupabaseConfigured && supabase && isUuid(userId)) {
        const payload = {
          user_id: userId,
          leave_type: params.leaveType,
          start_date: params.startDate,
          end_date: params.endDate,
          status: targetStatus,
          reason: cleanReason,
          leave_year: leaveYear,
          day_portion: dayPortion,
          total_days: totalDays,
          custom_category_id: params.customCategoryId ?? null,
          supporting_doc_ref: cleanDocRef,
          status_history: initialHistory,
        };
        const { data, error } = await supabase
          .from('leaves')
          .insert(payload)
          .select('id')
          .single();

        if (error) {
          throw new Error(error.message || 'Failed to save leave record');
        }
        if (data && typeof data.id === 'string') {
          resolvedId = data.id;
        }
      }

      const newLeave: LeaveRequest = {
        id: resolvedId,
        user_id: userId,
        leave_type: params.leaveType,
        start_date: params.startDate,
        end_date: params.endDate,
        status: targetStatus,
        reason: cleanReason,
        leave_year: leaveYear,
        day_portion: dayPortion,
        total_days: totalDays,
        custom_category_id: params.customCategoryId ?? null,
        supporting_doc_ref: cleanDocRef,
        status_history: initialHistory,
        created_at: nowIso,
        updated_at: nowIso,
      };
      setState((prev) => ({
        ...prev,
        leaves: [newLeave, ...prev.leaves],
      }));
      return newLeave;
    },
    []
  );

  const updateLeaveRecord = useCallback(
    async (
      leaveId: string,
      patch: {
        leaveType?: LeaveType;
        startDate?: string;
        endDate?: string;
        reason?: string;
        status?: LeaveStatus;
        dayPortion?: LeaveDayPortion;
        customCategoryId?: string | null;
        supportingDocRef?: string;
        note?: string;
      }
    ): Promise<void> => {
      const userId = stateRef.current.user?.id ?? stateRef.current.profile.id;
      const existing = stateRef.current.leaves.find((l) => l.id === leaveId);
      if (!existing) throw new Error('Leave record not found');

      const nowIso = new Date().toISOString();
      const nextStart = patch.startDate ?? existing.start_date;
      const nextEnd = patch.endDate ?? existing.end_date;
      const nextPortion = patch.dayPortion ?? existing.day_portion ?? 'full_day';
      const nextTotalDays = getLeaveRecordDayCount({
        start_date: nextStart,
        end_date: nextEnd,
        day_portion: nextPortion,
      });
      const nextLeaveYear = getLeaveRecordYear({ start_date: nextStart });
      const baseNext: LeaveRequest = {
        ...existing,
        leave_type: patch.leaveType ?? existing.leave_type,
        start_date: nextStart,
        end_date: nextEnd,
        reason: patch.reason !== undefined ? patch.reason.trim() : existing.reason,
        day_portion: nextPortion,
        total_days: nextTotalDays,
        leave_year: nextLeaveYear,
        custom_category_id:
          patch.customCategoryId !== undefined ? patch.customCategoryId : existing.custom_category_id ?? null,
        supporting_doc_ref:
          patch.supportingDocRef !== undefined
            ? patch.supportingDocRef.trim()
            : existing.supporting_doc_ref ?? '',
        updated_at: nowIso,
      };
      const updated =
        patch.status && patch.status !== existing.status
          ? applyLeaveStatusTransition({
              record: baseNext,
              nextStatus: patch.status,
              note: patch.note,
              nowIso,
            })
          : baseNext;

      if (isSupabaseConfigured && supabase && isUuid(leaveId)) {
        const dbPatch = {
          leave_type: updated.leave_type,
          start_date: updated.start_date,
          end_date: updated.end_date,
          status: updated.status,
          reason: updated.reason,
          leave_year: updated.leave_year,
          day_portion: updated.day_portion,
          total_days: updated.total_days,
          custom_category_id: updated.custom_category_id ?? null,
          supporting_doc_ref: updated.supporting_doc_ref ?? '',
          status_history: updated.status_history ?? [],
          cancelled_at: updated.cancelled_at ?? null,
          cancelled_reason: updated.cancelled_reason ?? '',
        };
        let query = supabase.from('leaves').update(dbPatch).eq('id', leaveId);
        if (isUuid(userId)) query = query.eq('user_id', userId);
        const { error } = await query;
        if (error) {
          throw new Error(error.message || 'Failed to update leave record');
        }
      }

      setState((prev) => ({
        ...prev,
        leaves: prev.leaves.map((l) => (l.id === leaveId ? updated : l)),
      }));
    },
    []
  );

  // Soft cancellation preserves audit history and restores leave balance automatically
  const cancelLeaveRequest = useCallback(async (leaveId: string, reason?: string): Promise<void> => {
    await updateLeaveRecord(leaveId, {
      status: 'cancelled',
      note: reason?.trim() || 'Cancelled by worker',
    });
  }, [updateLeaveRecord]);

  // Explicit permanent hard delete
  const deleteLeaveRecord = useCallback(async (leaveId: string): Promise<void> => {
    const userId = stateRef.current.user?.id ?? stateRef.current.profile.id;
    if (isSupabaseConfigured && supabase && isUuid(leaveId)) {
      let query = supabase.from('leaves').delete().eq('id', leaveId);
      if (isUuid(userId)) {
        query = query.eq('user_id', userId);
      }
      const { error } = await query;
      if (error) {
        throw new Error(error.message || 'Failed to delete leave record');
      }
    }
    setState((prev) => ({
      ...prev,
      leaves: prev.leaves.filter((l) => l.id !== leaveId),
    }));
  }, []);

  const updateLeaveStatus = useCallback(
    async (leaveId: string, status: LeaveStatus, note?: string): Promise<void> => {
      await updateLeaveRecord(leaveId, { status, note });
    },
    [updateLeaveRecord]
  );

  const upsertHolidayEvent = useCallback(
    async (event: Omit<HolidayEvent, 'id' | 'user_id'> & { id?: string }): Promise<HolidayEvent> => {
      const userId = stateRef.current.user?.id ?? stateRef.current.profile.id;
      const nowIso = new Date().toISOString();
      const isEditing = Boolean(event.id);
      let resolvedId = event.id ?? `hol-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const rowPayload = {
        user_id: userId,
        date: event.date,
        name_en: event.name_en.trim(),
        name_bn: event.name_bn.trim(),
        event_type: event.event_type,
        is_paid: event.is_paid,
        source_ref: event.source_ref?.trim() ?? '',
        effective_year: event.effective_year,
        note: event.note?.trim() ?? '',
        linked_duty_date: event.linked_duty_date || null,
        status: event.status,
      };

      if (isSupabaseConfigured && supabase && isUuid(userId)) {
        if (isEditing && isUuid(resolvedId)) {
          const { error } = await supabase
            .from('holiday_events')
            .update(rowPayload)
            .eq('id', resolvedId)
            .eq('user_id', userId);
          if (error) throw new Error(error.message || 'Failed to update holiday event');
        } else {
          const { data, error } = await supabase
            .from('holiday_events')
            .insert(rowPayload)
            .select('id')
            .single();
          if (error) throw new Error(error.message || 'Failed to create holiday event');
          if (data && typeof data.id === 'string') resolvedId = data.id;
        }
      }

      const saved: HolidayEvent = {
        ...rowPayload,
        id: resolvedId,
        updated_at: nowIso,
        created_at: event.created_at ?? nowIso,
      };

      setState((prev) => {
        const exists = prev.holidayEvents.some((h) => h.id === saved.id);
        const nextList = exists
          ? prev.holidayEvents.map((h) => (h.id === saved.id ? saved : h))
          : [...prev.holidayEvents, saved];
        return {
          ...prev,
          holidayEvents: nextList.sort((a, b) => a.date.localeCompare(b.date)),
        };
      });
      return saved;
    },
    []
  );

  const deleteHolidayEvent = useCallback(async (eventId: string): Promise<void> => {
    const userId = stateRef.current.user?.id ?? stateRef.current.profile.id;
    if (isSupabaseConfigured && supabase && isUuid(eventId)) {
      let query = supabase.from('holiday_events').delete().eq('id', eventId);
      if (isUuid(userId)) query = query.eq('user_id', userId);
      const { error } = await query;
      if (error) throw new Error(error.message || 'Failed to delete holiday event');
    }
    setState((prev) => ({
      ...prev,
      holidayEvents: prev.holidayEvents.filter((h) => h.id !== eventId),
    }));
  }, []);

  const saveLeaveRule = useCallback(async (rule: LeaveCategoryRule): Promise<LeaveCategoryRule> => {
    const userId = stateRef.current.user?.id ?? stateRef.current.profile.id;
    const nowIso = new Date().toISOString();
    const saved: LeaveCategoryRule = {
      ...rule,
      user_id: userId,
      updated_at: nowIso,
    };

    if (isSupabaseConfigured && supabase && isUuid(userId)) {
      const { error } = await supabase.from('leave_category_rules').upsert(
        {
          id: saved.id,
          user_id: userId,
          leave_type: saved.leave_type,
          label_en: saved.label_en,
          label_bn: saved.label_bn,
          source_type: saved.source_type,
          is_paid: saved.is_paid,
          annual_entitlement: saved.annual_entitlement,
          accrual_method: saved.accrual_method,
          accrual_rate: saved.accrual_rate,
          min_service_months: saved.min_service_months,
          carry_forward_allowed: saved.carry_forward_allowed,
          max_accumulation: saved.max_accumulation,
          encashment_eligible: saved.encashment_eligible,
          requires_medical_doc: saved.requires_medical_doc,
          partial_day_allowed: saved.partial_day_allowed,
          effective_from: saved.effective_from,
          effective_to: saved.effective_to ?? null,
          is_active: saved.is_active,
          establishment_types: saved.establishment_types,
          legal_source: saved.legal_source,
          legal_section: saved.legal_section,
          verification_status: saved.verification_status,
          verification_note_en: saved.verification_note_en,
          verification_note_bn: saved.verification_note_bn,
        },
        { onConflict: 'user_id,id' }
      );
      if (error) throw new Error(error.message || 'Failed to save leave rule');
    }

    setState((prev) => {
      const exists = prev.leaveRules.some((r) => r.id === saved.id);
      return {
        ...prev,
        leaveRules: exists
          ? prev.leaveRules.map((r) => (r.id === saved.id ? saved : r))
          : [...prev.leaveRules, saved],
      };
    });
    return saved;
  }, []);

  const deleteLeaveRule = useCallback(async (ruleId: string): Promise<void> => {
    const userId = stateRef.current.user?.id ?? stateRef.current.profile.id;
    if (isSupabaseConfigured && supabase && isUuid(userId)) {
      const { error } = await supabase
        .from('leave_category_rules')
        .delete()
        .eq('id', ruleId)
        .eq('user_id', userId);
      if (error) throw new Error(error.message || 'Failed to delete leave rule');
    }
    setState((prev) => ({
      ...prev,
      leaveRules: prev.leaveRules.filter((r) => r.id !== ruleId),
    }));
  }, []);

  const addLeaveAdjustment = useCallback(
    async (
      adjustment: Omit<LeaveBalanceAdjustment, 'id' | 'user_id'>
    ): Promise<LeaveBalanceAdjustment> => {
      const userId = stateRef.current.user?.id ?? stateRef.current.profile.id;
      const nowIso = new Date().toISOString();
      let resolvedId = `adj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const payload = {
        user_id: userId,
        leave_type: adjustment.leave_type,
        custom_category_id: adjustment.custom_category_id ?? null,
        leave_year: adjustment.leave_year,
        adjustment_type: adjustment.adjustment_type,
        days: adjustment.days,
        reason: adjustment.reason.trim(),
        effective_date: adjustment.effective_date,
      };

      if (isSupabaseConfigured && supabase && isUuid(userId)) {
        const { data, error } = await supabase
          .from('leave_balance_adjustments')
          .insert(payload)
          .select('id')
          .single();
        if (error) throw new Error(error.message || 'Failed to save leave balance adjustment');
        if (data && typeof data.id === 'string') resolvedId = data.id;
      }

      const saved: LeaveBalanceAdjustment = {
        ...payload,
        id: resolvedId,
        created_at: nowIso,
      };
      setState((prev) => ({
        ...prev,
        leaveAdjustments: [saved, ...prev.leaveAdjustments],
      }));
      return saved;
    },
    []
  );

  const deleteLeaveAdjustment = useCallback(async (adjustmentId: string): Promise<void> => {
    const userId = stateRef.current.user?.id ?? stateRef.current.profile.id;
    if (isSupabaseConfigured && supabase && isUuid(adjustmentId)) {
      let query = supabase.from('leave_balance_adjustments').delete().eq('id', adjustmentId);
      if (isUuid(userId)) query = query.eq('user_id', userId);
      const { error } = await query;
      if (error) throw new Error(error.message || 'Failed to delete leave balance adjustment');
    }
    setState((prev) => ({
      ...prev,
      leaveAdjustments: prev.leaveAdjustments.filter((a) => a.id !== adjustmentId),
    }));
  }, []);

  const updateLeavePolicy = useCallback(async (patch: Partial<LeavePolicySettings>): Promise<void> => {
    const userId = stateRef.current.user?.id ?? stateRef.current.profile.id;
    const nowIso = new Date().toISOString();
    const nextPolicy: LeavePolicySettings = {
      ...stateRef.current.leavePolicy,
      ...patch,
      updated_at: nowIso,
    };

    if (isSupabaseConfigured && supabase && isUuid(userId)) {
      const { error } = await supabase.from('leave_policy_settings').upsert(
        {
          user_id: userId,
          establishment_type: nextPolicy.establishment_type,
          weekly_off_day: nextPolicy.weekly_off_day,
          earned_leave_divisor: nextPolicy.earned_leave_divisor,
          earned_leave_max_cap: nextPolicy.earned_leave_max_cap,
          maternity_entitlement_days: nextPolicy.maternity_entitlement_days,
          festival_holiday_entitlement_days: nextPolicy.festival_holiday_entitlement_days,
          reserve_pending_balance: nextPolicy.reserve_pending_balance,
          allow_intentional_overlap: nextPolicy.allow_intentional_overlap,
        },
        { onConflict: 'user_id' }
      );
      if (error) throw new Error(error.message || 'Failed to save leave policy settings');
    }

    setState((prev) => ({
      ...prev,
      leavePolicy: nextPolicy,
    }));
  }, []);

  const savePaySlip = useCallback(
    async (slip: Omit<PaySlip, 'id' | 'user_id'>) => {
      const userId = state.user?.id ?? state.profile.id;
      let resolvedId = `ps-${Date.now()}`;

      if (isSupabaseConfigured && supabase && isUuid(userId)) {
        try {
          const generatedAt = slip.generated_at ?? new Date().toISOString();
          const { data } = await supabase
            .from('pay_slips')
            .upsert(
              {
                user_id: userId,
                month_year: slip.month_year,
                basic_salary: slip.basic_salary,
                ot_amount: slip.ot_amount,
                allowances: slip.allowances,
                festival_bonus: slip.festival_bonus,
                attendance_bonus: slip.attendance_bonus,
                target_bonus: slip.target_bonus ?? 0,
                advance_deduction: slip.advance_deduction ?? 0,
                other_deduction: slip.other_deduction ?? 0,
                deductions: slip.deductions,
                net_salary: slip.net_salary,
                ot_hours: slip.ot_hours ?? 0,
                present_days: slip.present_days ?? 26,
                absent_days: slip.absent_days ?? 0,
                company_name: slip.company_name ?? '',
                worker_name: slip.worker_name ?? '',
                worker_id: slip.worker_id ?? '',
                grade_name: slip.grade_name ?? '',
                designation: slip.designation ?? '',
                join_date: slip.join_date ?? '',
                locked: slip.locked ?? true,
                generated_at: generatedAt,
              },
              { onConflict: 'user_id,month_year' }
            )
            .select('id')
            .single();
          if (data && typeof data.id === 'string') {
            resolvedId = data.id;
          }
        } catch {
          notifyNetworkFailure();
        }
      }

      setState((prev) => {
        const existingIdx = prev.paySlips.findIndex((p) => p.month_year === slip.month_year);
        const record: PaySlip = {
          ...slip,
          id: existingIdx >= 0 ? prev.paySlips[existingIdx].id : resolvedId,
          user_id: userId,
          locked: slip.locked ?? true,
          generated_at: slip.generated_at ?? new Date().toISOString(),
        };
        const nextSlips =
          existingIdx >= 0
            ? prev.paySlips.map((p, idx) => (idx === existingIdx ? record : p))
            : [record, ...prev.paySlips];
        return {
          ...prev,
          paySlips: nextSlips,
        };
      });
    },
    [notifyNetworkFailure, state.profile.id, state.user?.id]
  );

  const setNotificationPrefs = useCallback(
    (patch: Partial<NotificationPreferences>) => {
      const cur = stateRef.current;
      const userId = cur.user?.id ?? cur.profile.id;
      const nextPrefs = {
        ...cur.notificationPrefs,
        ...patch,
      };
      setState((prev) => ({
        ...prev,
        notificationPrefs: {
          ...prev.notificationPrefs,
          ...patch,
        },
      }));
      if (isSupabaseConfigured && supabase && isUuid(userId)) {
        supabase
          .from('worker_preferences')
          .upsert(
            {
              user_id: userId,
              push_enabled: nextPrefs.pushEnabled,
              daily_log_reminder: nextPrefs.dailyLogReminder,
              payday_alert: nextPrefs.paydayAlert,
              holiday_comp_alert: nextPrefs.holidayCompAlert,
            },
            { onConflict: 'user_id' }
          )
          .then(() => undefined);
      }
    },
    []
  );

  const hasAccountPassword = useMemo(() => {
    if (!state.user || isDemoUserId(state.user.id)) return false;
    if (isSupabaseConfigured && supabase && isUuid(state.user.id)) {
      return true;
    }
    return doesLocalAccountHavePassword(
      state.registeredAccounts,
      state.user.id,
      state.user.email
    );
  }, [state.registeredAccounts, state.user]);

  const changeEmail = useCallback(
    async ({
      currentPassword = '',
      newEmail,
    }: {
      currentPassword?: string;
      newEmail: string;
    }): Promise<{
      needsEmailConfirmation: boolean;
      updatedEmail: string;
      pendingEmail: string | null;
    }> => {
      if (isDemoUserId(state.user?.id)) {
        throw new Error('DEMO_ACCOUNT_IMMUTABLE');
      }

      const cleanNewEmail = newEmail.trim().toLowerCase();
      const cleanCurrentEmail = (state.user?.email ?? '').trim().toLowerCase();

      if (!isValidEmailAddress(cleanNewEmail)) {
        throw new Error('INVALID_EMAIL');
      }
      if (cleanCurrentEmail && cleanNewEmail === cleanCurrentEmail) {
        throw new Error('SAME_EMAIL');
      }

      if (!supabase || !canMutateSupabaseForUser(state.user?.id, isSupabaseConfigured)) {
        throw new Error('AUTH_PROVIDER_REQUIRED');
      }

      const opEpoch = authEpochRef.current;
      const uid = state.user!.id;
      const { data: userData, error: userErr } = await supabase.auth.getUser();
      if (userErr) {
        throw new Error(userErr.message);
      }
      const hasEmailIdentity = Boolean(
        userData?.user?.identities?.some((identity) => identity.provider === 'email')
      );

      if (hasEmailIdentity && cleanCurrentEmail) {
        if (!currentPassword) {
          throw new Error('WRONG_CURRENT_PASSWORD');
        }
        const { error: reauthError } = await supabase.auth.signInWithPassword({
          email: cleanCurrentEmail,
          password: currentPassword,
        });
        if (reauthError) {
          throw new Error('WRONG_CURRENT_PASSWORD');
        }
      }

      const { data, error } = await supabase.auth.updateUser({
        email: cleanNewEmail,
      });
      if (error) {
        const lower = error.message.toLowerCase();
        if (lower.includes('already') || lower.includes('registered') || lower.includes('exists')) {
          throw new Error('EMAIL_ALREADY_EXISTS');
        }
        throw new Error(error.message);
      }

      const confirmedImmediately = data.user?.email?.trim().toLowerCase() === cleanNewEmail;
      if (confirmedImmediately) {
        try {
          const { error: syncErr } = await supabase
            .from('users')
            .update({ email: cleanNewEmail })
            .eq('id', uid);
          if (syncErr) {
            console.warn('public.users email sync warning:', syncErr.message);
          }
        } catch {
          // Non-blocking sync to public.users
        }
        if (isFreshAuthEpoch(opEpoch, authEpochRef.current)) {
          setState((prev) => ({
            ...prev,
            user: prev.user && prev.user.id === uid ? { ...prev.user, email: cleanNewEmail } : prev.user,
          }));
        }
        return {
          needsEmailConfirmation: false,
          updatedEmail: cleanNewEmail,
          pendingEmail: null,
        };
      }

      return {
        needsEmailConfirmation: true,
        updatedEmail: cleanCurrentEmail,
        pendingEmail: cleanNewEmail,
      };
    },
    [state.user?.email, state.user?.id]
  );

  const changePassword = useCallback(
    async ({ currentPassword, newPassword }: { currentPassword: string; newPassword: string }) => {
      if (isDemoUserId(state.user?.id)) {
        throw new Error('DEMO_ACCOUNT_IMMUTABLE');
      }

      if (newPassword.length < 6) {
        throw new Error('PASSWORD_TOO_SHORT');
      }

      if (!supabase || !canMutateSupabaseForUser(state.user?.id, isSupabaseConfigured)) {
        throw new Error('AUTH_PROVIDER_REQUIRED');
      }

      const cleanCurrentEmail = (state.user?.email ?? '').trim().toLowerCase();
      const { data: userData, error: userErr } = await supabase.auth.getUser();
      if (userErr) {
        throw new Error(userErr.message);
      }
      const hasEmailIdentity = Boolean(
        userData?.user?.identities?.some((identity) => identity.provider === 'email')
      );

      if (hasEmailIdentity && cleanCurrentEmail) {
        if (!currentPassword) {
          throw new Error('WRONG_CURRENT_PASSWORD');
        }
        const { error: reauthError } = await supabase.auth.signInWithPassword({
          email: cleanCurrentEmail,
          password: currentPassword,
        });
        if (reauthError) {
          throw new Error('WRONG_CURRENT_PASSWORD');
        }
      }

      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        throw new Error(error.message);
      }
    },
    [state.user?.email, state.user?.id]
  );

  const value = useMemo<AppContextValue>(
    () => ({
      user: state.user,
      isDemoAccount: isDemoUserId(state.user?.id),
      authLoading,
      hasCompletedProfile: state.hasCompletedProfile,
      name: state.profile.full_name,
      custom_ot_rate: state.profile.custom_ot_rate,
      base_salary: state.profile.base_salary,
      role: state.user?.role ?? null,
      language,
      profile: state.profile,
      activeGrade,
      grades: resolvedGrades,
      companies: state.companies,
      helplines: state.helplines,
      ads: state.ads,
      notifications: state.notifications,
      unreadCount,
      attendance: state.attendance,
      overtime: state.overtime,
      leaves: state.leaves,
      holidayEvents: state.holidayEvents,
      leaveRules: state.leaveRules,
      leaveAdjustments: state.leaveAdjustments,
      leavePolicy: state.leavePolicy,
      paySlips: state.paySlips,
      notificationPrefs: state.notificationPrefs,
      holidayCompensationTarget: state.holidayCompensationTarget,
      completedHolidayAdjustments,
      setHolidayCompensationTarget,
      setNotificationPrefs,
      hasAccountPassword,
      changeEmail,
      changePassword,
      isSupabaseReady: isSupabaseConfigured,
      legacyPasswordNotice,
      dismissLegacyPasswordNotice,
      enterDemoMode,
      resetDemoData,
      signIn,
      signUp,
      signInWithGoogle,
      requestPasswordReset,
      signOut,
      setLanguage,
      addCustomCompany,
      addCompanyBranch,
      completeOnboarding,
      updateProfile,
      upsertAttendanceAndOt,
      markQuickAttendance,
      upsertOvertimeOnly,
      deleteDayLog,
      markNotificationRead,
      markAllNotificationsRead,
      dismissNotification,
      requestPushPermission,
      submitLeaveRequest,
      updateLeaveRecord,
      cancelLeaveRequest,
      deleteLeaveRecord,
      updateLeaveStatus,
      upsertHolidayEvent,
      deleteHolidayEvent,
      saveLeaveRule,
      deleteLeaveRule,
      addLeaveAdjustment,
      deleteLeaveAdjustment,
      updateLeavePolicy,
      savePaySlip,
    }),
    [
      activeGrade,
      addCompanyBranch,
      addCustomCompany,
      addLeaveAdjustment,
      authLoading,
      cancelLeaveRequest,
      changeEmail,
      changePassword,
      completedHolidayAdjustments,
      completeOnboarding,
      deleteDayLog,
      deleteHolidayEvent,
      deleteLeaveAdjustment,
      deleteLeaveRecord,
      deleteLeaveRule,
      dismissLegacyPasswordNotice,
      dismissNotification,
      enterDemoMode,
      hasAccountPassword,
      language,
      legacyPasswordNotice,
      markAllNotificationsRead,
      markNotificationRead,
      markQuickAttendance,
      requestPasswordReset,
      requestPushPermission,
      resetDemoData,
      resolvedGrades,
      saveLeaveRule,
      savePaySlip,
      setHolidayCompensationTarget,
      setLanguage,
      setNotificationPrefs,
      signIn,
      signInWithGoogle,
      signOut,
      signUp,
      state.ads,
      state.attendance,
      state.companies,
      state.hasCompletedProfile,
      state.helplines,
      state.holidayCompensationTarget,
      state.holidayEvents,
      state.leaveAdjustments,
      state.leavePolicy,
      state.leaveRules,
      state.leaves,
      state.notificationPrefs,
      state.notifications,
      state.overtime,
      state.paySlips,
      state.profile,
      state.user,
      submitLeaveRequest,
      unreadCount,
      updateLeavePolicy,
      updateLeaveRecord,
      updateLeaveStatus,
      updateProfile,
      upsertAttendanceAndOt,
      upsertHolidayEvent,
      upsertOvertimeOnly,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export const UserProvider = AppProvider;

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}

export const useAuth = useApp;
