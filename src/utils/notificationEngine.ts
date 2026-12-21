import type {
  AppNotification,
  AttendanceRecord,
  LanguagePref,
  NotificationPreferences,
  NotificationType,
} from '../types/rmg';

export interface ReminderTracker {
  lastDailyReminderDate: string | null;
  lastSalaryReminderMonth: string | null;
}

export interface EvaluateRemindersParams {
  userId: string;
  todayIso: string;
  currentHour: number;
  attendance: AttendanceRecord[];
  notificationPrefs: NotificationPreferences;
  tracker: ReminderTracker;
}

export interface AutomatedReminderCandidate {
  id: string;
  type: NotificationType;
  title: string;
  title_bn: string;
  message: string;
  message_bn: string;
  tag: string;
}

export interface EvaluateRemindersResult {
  reminders: AutomatedReminderCandidate[];
  nextTracker: ReminderTracker;
}

/**
 * Pure automated reminder evaluator:
 * 1. After 6:00 PM (hour >= 18), if no attendance exists for todayIso -> attendance reminder
 * 2. On the 1st of the month (DD === '01') -> monthly salary & pay slip reminder
 */
export function evaluateAutomatedReminders(
  params: EvaluateRemindersParams
): EvaluateRemindersResult {
  const { userId, todayIso, currentHour, attendance, notificationPrefs, tracker } = params;
  const reminders: AutomatedReminderCandidate[] = [];
  const nextTracker: ReminderTracker = { ...tracker };

  const currentMonth = todayIso.slice(0, 7);
  const isFirstOfMonth = todayIso.endsWith('-01');
  const hasTodayAttendance = attendance.some(
    (a) => a.user_id === userId && a.date === todayIso
  );

  // 1. 6:00 PM Daily Attendance Reminder
  if (
    notificationPrefs.dailyLogReminder &&
    currentHour >= 18 &&
    !hasTodayAttendance &&
    tracker.lastDailyReminderDate !== todayIso
  ) {
    reminders.push({
      id: `notif-daily-rem-${todayIso}`,
      type: 'attendance',
      title: 'Attendance Reminder',
      title_bn: 'হাজিরা রিমাইন্ডার',
      message: 'Did you forget to mark your attendance today?',
      message_bn: 'আজকের হাজিরা ও ওভারটাইম লিখতে কি ভুলে গেছেন?',
      tag: `daily-attendance-${todayIso}`,
    });
    nextTracker.lastDailyReminderDate = todayIso;
  }

  // 2. Salary Day Reminder (1st of every month)
  if (
    notificationPrefs.paydayAlert &&
    isFirstOfMonth &&
    tracker.lastSalaryReminderMonth !== currentMonth
  ) {
    reminders.push({
      id: `notif-salary-rem-${currentMonth}`,
      type: 'salary',
      title: 'Salary Day Reminder',
      title_bn: 'মাসিক বেতন রিমাইন্ডার',
      message:
        "It's a new month! Check your estimated salary and generate your last month's pay slip.",
      message_bn:
        'নতুন মাস শুরু হয়েছে! আপনার আনুমানিক বেতন দেখুন এবং গত মাসের পে-স্লিপ তৈরি করুন।',
      tag: `salary-day-${currentMonth}`,
    });
    nextTracker.lastSalaryReminderMonth = currentMonth;
  }

  return { reminders, nextTracker };
}

export function getNotificationLocalizedText(
  notification: AppNotification,
  language: LanguagePref
): { title: string; message: string } {
  const title =
    language === 'bn' && notification.title_bn ? notification.title_bn : notification.title;
  const message =
    language === 'bn' && notification.message_bn
      ? notification.message_bn
      : notification.message;
  return { title, message };
}

export async function dispatchBrowserPushNotification(params: {
  title: string;
  body: string;
  tag?: string;
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (window.Notification.permission !== 'granted') {
    return false;
  }

  const options: NotificationOptions = {
    body: params.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: params.tag,
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(params.title, options);
        return true;
      }
    }
    new window.Notification(params.title, options);
    return true;
  } catch {
    return false;
  }
}
