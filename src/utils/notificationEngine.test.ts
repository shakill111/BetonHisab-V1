import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAutomatedReminders } from './notificationEngine';
import type { AttendanceRecord, NotificationPreferences } from '../types/rmg';

const ENABLED_PREFS: NotificationPreferences = {
  pushEnabled: true,
  dailyLogReminder: true,
  paydayAlert: true,
  holidayCompAlert: true,
};

test('evaluateAutomatedReminders triggers 6 PM attendance reminder when today has no log', () => {
  const res = evaluateAutomatedReminders({
    userId: 'worker-1',
    todayIso: '2026-12-10',
    currentHour: 18,
    attendance: [],
    notificationPrefs: ENABLED_PREFS,
    tracker: { lastDailyReminderDate: null, lastSalaryReminderMonth: null },
  });

  assert.equal(res.reminders.length, 1);
  assert.equal(res.reminders[0].type, 'attendance');
  assert.equal(
    res.reminders[0].message,
    'Did you forget to mark your attendance today?'
  );
  assert.equal(res.nextTracker.lastDailyReminderDate, '2026-12-10');
});

test('evaluateAutomatedReminders skips attendance reminder before 6 PM or when today is logged', () => {
  const before6Pm = evaluateAutomatedReminders({
    userId: 'worker-1',
    todayIso: '2026-12-10',
    currentHour: 17,
    attendance: [],
    notificationPrefs: ENABLED_PREFS,
    tracker: { lastDailyReminderDate: null, lastSalaryReminderMonth: null },
  });
  assert.equal(before6Pm.reminders.length, 0);

  const logged: AttendanceRecord[] = [
    {
      id: 'att-1',
      user_id: 'worker-1',
      date: '2026-12-10',
      status: 'present',
      note: '',
      is_holiday_adjustment: false,
    },
  ];
  const afterLog = evaluateAutomatedReminders({
    userId: 'worker-1',
    todayIso: '2026-12-10',
    currentHour: 20,
    attendance: logged,
    notificationPrefs: ENABLED_PREFS,
    tracker: { lastDailyReminderDate: null, lastSalaryReminderMonth: null },
  });
  assert.equal(afterLog.reminders.length, 0);
});

test('evaluateAutomatedReminders triggers Salary Day reminder once on the 1st of the month', () => {
  const firstRun = evaluateAutomatedReminders({
    userId: 'worker-1',
    todayIso: '2026-12-01',
    currentHour: 9,
    attendance: [],
    notificationPrefs: ENABLED_PREFS,
    tracker: { lastDailyReminderDate: null, lastSalaryReminderMonth: null },
  });

  assert.equal(firstRun.reminders.length, 1);
  assert.equal(firstRun.reminders[0].type, 'salary');
  assert.ok(firstRun.reminders[0].message.includes("It's a new month!"));
  assert.equal(firstRun.nextTracker.lastSalaryReminderMonth, '2026-12');

  const secondRunSameMonth = evaluateAutomatedReminders({
    userId: 'worker-1',
    todayIso: '2026-12-01',
    currentHour: 10,
    attendance: [],
    notificationPrefs: ENABLED_PREFS,
    tracker: firstRun.nextTracker,
  });
  assert.equal(secondRunSameMonth.reminders.length, 0);
});
