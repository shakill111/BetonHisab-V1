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

export interface LocalRegisteredAccount {
  email: string;
  password: string;
  role: UserRole;
  hasCompletedProfile: boolean;
  userId?: string;
  gender?: Gender | '';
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

export function isDemoUserId(userId: string | null | undefined): boolean {
  return userId === DEMO_WORKER_ID;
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
    registeredAccounts: [
      {
        email: DEMO_WORKER_EMAIL,
        password: 'password123',
        role: 'worker',
        hasCompletedProfile: true,
        userId: DEMO_WORKER_ID,
        gender: 'female',
      },
    ],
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
  return isUuid(userId);
}
