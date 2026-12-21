import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEMO_SESSION_STORAGE_KEY,
  DEMO_WORKER_EMAIL,
  DEMO_WORKER_ID,
  type StorageLike,
  buildCleanSignedOutState,
  buildDemoSessionState,
  canMutateSupabaseForUser,
  clearDemoSessionState,
  createDefaultPersistedState,
  getSessionKind,
  isDemoUserId,
  isFreshAuthEpoch,
  loadDemoSessionState,
  saveDemoSessionState,
  scrubLegacyAccountCredentials,
  shouldClearOnSupabaseSignedOut,
  stripSensitiveFieldsForStorage,
} from './authSessionHelpers';

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

test('createDefaultPersistedState contains zero hardcoded passwords or demo credential rows', () => {
  const defaults = createDefaultPersistedState();
  assert.equal(defaults.registeredAccounts.length, 0);
  const serialized = JSON.stringify(defaults);
  assert.equal(serialized.includes('password123'), false);
  assert.equal(serialized.includes('"password"'), false);
});

test('buildCleanSignedOutState wipes real user profile, logs, notifications, and custom companies', () => {
  const realUserId = '11111111-1111-4111-8111-111111111111';
  const base = createDefaultPersistedState();
  const realUserState = {
    ...base,
    user: {
      id: realUserId,
      email: 'real.worker@factory.bd',
      role: 'worker' as const,
      language_pref: 'bn' as const,
    },
    hasCompletedProfile: true,
    profile: {
      ...base.profile,
      id: realUserId,
      full_name: 'Real Worker Name',
      worker_id: 'REAL-999',
      company_id: '22222222-2222-4222-8222-222222222222',
      base_salary: 21500,
    },
    attendance: [
      {
        id: 'att-real-1',
        user_id: realUserId,
        date: '2026-12-05',
        status: 'present' as const,
        note: 'Real line',
        is_holiday_adjustment: false,
      },
    ],
    overtime: [
      {
        id: 'ot-real-1',
        user_id: realUserId,
        date: '2026-12-05',
        hours: 4,
        snack_bill: true,
        night_bill: false,
        calculated_amount: 500,
      },
    ],
    leaves: [
      {
        id: 'lv-real-1',
        user_id: realUserId,
        leave_type: 'sick' as const,
        start_date: '2026-12-02',
        end_date: '2026-12-02',
        status: 'approved' as const,
        reason: 'Fever',
      },
    ],
    paySlips: [
      {
        id: 'ps-real-1',
        user_id: realUserId,
        month_year: '2026-11',
        basic_salary: 21500,
        ot_amount: 2000,
        allowances: 200,
        festival_bonus: 0,
        attendance_bonus: 300,
        deductions: 0,
        net_salary: 24000,
      },
    ],
    companies: [
      {
        id: '22222222-2222-4222-8222-222222222222',
        name: 'Real Secret Factory Ltd.',
        branches: ['Unit A'],
        min_wage_grade: 'Grade 1',
      },
    ],
    notifications: [
      {
        id: 'notif-real-1',
        user_id: realUserId,
        title: 'Private Alert',
        message: 'Real user alert',
        type: 'general' as const,
        is_read: false,
        created_at: '2026-12-10T10:00:00.000Z',
      },
    ],
    dismissedNotificationIds: ['notif-x'],
    readGlobalNotificationIds: ['notif-g'],
    holidayCompensationTarget: 5,
  };

  const signedOut = buildCleanSignedOutState(realUserState);

  assert.equal(signedOut.user, null);
  assert.equal(signedOut.hasCompletedProfile, false);
  assert.equal(signedOut.profile.id, '');
  assert.equal(signedOut.profile.full_name, '');
  assert.equal(signedOut.attendance.length, 0);
  assert.equal(signedOut.overtime.length, 0);
  assert.equal(signedOut.leaves.length, 0);
  assert.equal(signedOut.paySlips.length, 0);
  assert.equal(signedOut.notifications.length, 0);
  assert.equal(signedOut.dismissedNotificationIds.length, 0);
  assert.equal(signedOut.readGlobalNotificationIds.length, 0);
  assert.equal(signedOut.companies[0].id, 'comp-1');
  assert.equal(signedOut.holidayCompensationTarget, 2);
});

test('buildDemoSessionState isolates Demo Worker from prior real account even without intermediate signOut reset', () => {
  const realUserId = '11111111-1111-4111-8111-111111111111';
  const base = createDefaultPersistedState();
  const realUserState = {
    ...base,
    user: null,
    hasCompletedProfile: true,
    profile: {
      ...base.profile,
      id: realUserId,
      full_name: 'Karim Uddin',
      worker_id: 'KU-888',
      company_id: '22222222-2222-4222-8222-222222222222',
      base_salary: 21500,
    },
    attendance: [
      {
        id: 'att-real-1',
        user_id: realUserId,
        date: '2026-12-09',
        status: 'absent' as const,
        note: 'Should never appear in demo',
        is_holiday_adjustment: false,
      },
    ],
    overtime: [
      {
        id: 'ot-real-1',
        user_id: realUserId,
        date: '2026-12-09',
        hours: 6,
        snack_bill: true,
        night_bill: true,
        calculated_amount: 999,
      },
    ],
    notifications: [
      {
        id: 'notif-real',
        user_id: realUserId,
        title: 'Real User Notification',
        message: 'Leaked message',
        type: 'salary' as const,
        is_read: false,
        created_at: '2026-12-10T00:00:00.000Z',
      },
    ],
  };

  const demo = buildDemoSessionState(realUserState, 'bn', '2026-12', '2026-12-11');

  assert.equal(demo.user?.id, DEMO_WORKER_ID);
  assert.equal(demo.user?.email, DEMO_WORKER_EMAIL);
  assert.equal(demo.hasCompletedProfile, true);
  assert.equal(demo.registeredAccounts.length, 0);
  assert.equal(demo.profile.id, DEMO_WORKER_ID);
  assert.equal(demo.profile.worker_id, 'DKL-2024-4082');
  assert.equal(demo.profile.full_name, 'রহিমা আক্তার / Rahima Akter');
  assert.equal(demo.profile.base_salary, 17000);
  assert.equal(demo.companies[0].id, 'comp-1');
  assert.equal(
    demo.attendance.some((a) => a.user_id === realUserId || a.note.includes('never appear')),
    false
  );
  assert.equal(
    demo.overtime.some((o) => o.user_id === realUserId || o.calculated_amount === 999),
    false
  );
  assert.equal(
    demo.notifications.some((n) => n.id === 'notif-real'),
    false
  );
  assert.equal(demo.notifications.length, 3);
  assert.equal(demo.paySlips[0].basic_salary, 17000);
  assert.equal(demo.paySlips[0].net_salary, 19351.94);
  assert.equal(
    demo.attendance.every((a) => a.date < '2026-12-11'),
    true
  );
});

test('shouldClearOnSupabaseSignedOut and canMutateSupabaseForUser protect Demo and enforce UUID identity', () => {
  const realUuid = '11111111-1111-4111-8111-111111111111';
  assert.equal(isDemoUserId(DEMO_WORKER_ID), true);
  assert.equal(getSessionKind(null), 'anonymous');
  assert.equal(getSessionKind(DEMO_WORKER_ID), 'demo');
  assert.equal(getSessionKind(realUuid), 'authenticated');

  assert.equal(shouldClearOnSupabaseSignedOut(DEMO_WORKER_ID), false);
  assert.equal(shouldClearOnSupabaseSignedOut(realUuid), true);
  assert.equal(shouldClearOnSupabaseSignedOut(null), true);

  assert.equal(canMutateSupabaseForUser(DEMO_WORKER_ID, true), false);
  assert.equal(canMutateSupabaseForUser('worker-local-99', true), false);
  assert.equal(canMutateSupabaseForUser('123456789', true), false);
  assert.equal(canMutateSupabaseForUser(null, true), false);
  assert.equal(canMutateSupabaseForUser(realUuid, false), false);
  assert.equal(canMutateSupabaseForUser(realUuid, true), true);
});

test('scrubLegacyAccountCredentials strips plaintext passwords and token fields without copying them', () => {
  const legacy = [
    {
      email: DEMO_WORKER_EMAIL,
      password: 'password123',
      role: 'worker',
      hasCompletedProfile: true,
      userId: DEMO_WORKER_ID,
    },
    {
      email: ' SUMI@example.com ',
      password: 'myPlaintextPassword!',
      passwordHash: 'fakehash',
      accessToken: 'secret-token',
      refreshToken: 'secret-refresh',
      role: 'worker',
      hasCompletedProfile: true,
      userId: 'worker-100',
      gender: 'female',
    },
  ];

  const scrubbed = scrubLegacyAccountCredentials(legacy);

  assert.equal(scrubbed.removedPlaintextPasswords, true);
  assert.equal(scrubbed.removedSensitiveFields, true);
  assert.deepEqual(scrubbed.affectedNonDemoEmails, ['sumi@example.com']);
  assert.equal(scrubbed.accounts.length, 1);
  assert.equal(scrubbed.accounts[0].email, 'sumi@example.com');
  assert.equal(scrubbed.accounts[0].gender, 'female');

  const serialized = JSON.stringify(scrubbed.accounts);
  assert.equal(serialized.includes('myPlaintextPassword'), false);
  assert.equal(serialized.includes('password'), false);
  assert.equal(serialized.includes('secret-token'), false);
  assert.equal(serialized.includes('secret-refresh'), false);
  assert.equal(serialized.includes(DEMO_WORKER_EMAIL), false);
});

test('stripSensitiveFieldsForStorage removes unexpected credential fields before localStorage write', () => {
  const base = createDefaultPersistedState();
  const dirty = {
    ...base,
    registeredAccounts: [
      {
        email: 'worker@example.com',
        role: 'worker' as const,
        hasCompletedProfile: false,
        password: 'leaked-password',
      } as unknown as (typeof base.registeredAccounts)[number],
    ],
  };

  const clean = stripSensitiveFieldsForStorage(dirty);
  assert.equal(JSON.stringify(clean).includes('leaked-password'), false);
  assert.equal(JSON.stringify(clean).includes('"password"'), false);
});

test('Demo sessionStorage persistence isolates demo state, rejects real user writes, and recovers from corruption', () => {
  const sessionStore = createMemoryStorage();
  const base = createDefaultPersistedState();
  const demo = buildDemoSessionState(base, 'en', '2026-12', '2026-12-11');

  // Real user state must never be saved into Demo storage
  const realState = {
    ...base,
    user: {
      id: '11111111-1111-4111-8111-111111111111',
      email: 'real@example.com',
      role: 'worker' as const,
      language_pref: 'bn' as const,
    },
  };
  assert.equal(saveDemoSessionState(sessionStore, realState), false);
  assert.equal(sessionStore.getItem(DEMO_SESSION_STORAGE_KEY), null);

  // Demo state saves and restores cleanly
  assert.equal(saveDemoSessionState(sessionStore, demo), true);
  const loaded = loadDemoSessionState(sessionStore, base, 'en', '2026-12', '2026-12-11');
  assert.equal(loaded.recoveredFromCorruption, false);
  assert.equal(loaded.state?.user?.id, DEMO_WORKER_ID);

  // Corrupted JSON recovers cleanly into fresh demo sandbox
  sessionStore.setItem(DEMO_SESSION_STORAGE_KEY, '{not-valid-json');
  const recovered = loadDemoSessionState(sessionStore, base, 'bn', '2026-12', '2026-12-11');
  assert.equal(recovered.recoveredFromCorruption, true);
  assert.equal(recovered.state?.user?.id, DEMO_WORKER_ID);
  assert.equal(recovered.state?.profile.worker_id, 'DKL-2024-4082');

  // Tampered snapshot claiming a non-demo user ID is rejected and reset
  sessionStore.setItem(
    DEMO_SESSION_STORAGE_KEY,
    JSON.stringify({
      ...demo,
      user: { ...demo.user, id: '11111111-1111-4111-8111-111111111111' },
    })
  );
  const recoveredFromTamper = loadDemoSessionState(sessionStore, base, 'bn', '2026-12', '2026-12-11');
  assert.equal(recoveredFromTamper.recoveredFromCorruption, true);
  assert.equal(recoveredFromTamper.state?.user?.id, DEMO_WORKER_ID);

  // Clearing demo removes sandbox completely
  clearDemoSessionState(sessionStore);
  assert.equal(sessionStore.getItem(DEMO_SESSION_STORAGE_KEY), null);
});

test('isFreshAuthEpoch invalidates stale async operations after account switch', () => {
  assert.equal(isFreshAuthEpoch(1, 1), true);
  assert.equal(isFreshAuthEpoch(1, 2), false);
});
