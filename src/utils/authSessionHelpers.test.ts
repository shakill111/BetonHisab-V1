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

// ---- PHASE 1 CORRECTION REGRESSION TESTS (1..11) ----

test('Regression 1: valid legacy Demo snapshot migrates with all existing records preserved', async () => {
  const {
    APP_STATE_STORAGE_KEY,
    LEGACY_STORAGE_KEY,
    migrateLegacyDemoFromLocalStorage,
  } = await import('./authSessionHelpers');

  const localStore = createMemoryStorage();
  const sessionStore = createMemoryStorage();
  const base = createDefaultPersistedState();
  const legacyDemo = {
    ...buildDemoSessionState(base, 'en', '2026-12', '2026-12-15'),
    profile: {
      ...buildDemoSessionState(base, 'en', '2026-12', '2026-12-15').profile,
      full_name: 'Edited Demo Rahima',
      worker_id: 'DEMO-CUSTOM-77',
      base_salary: 18500,
    },
    attendance: [
      {
        id: 'att-demo-edited',
        user_id: DEMO_WORKER_ID,
        date: '2026-12-14',
        status: 'present' as const,
        note: 'Custom demo note',
        is_holiday_adjustment: false,
      },
    ],
    overtime: [
      {
        id: 'ot-demo-edited',
        user_id: DEMO_WORKER_ID,
        date: '2026-12-14',
        hours: 3,
        snack_bill: true,
        night_bill: false,
        calculated_amount: 420,
      },
    ],
    leaves: [
      {
        id: 'lv-demo-edited',
        user_id: DEMO_WORKER_ID,
        leave_type: 'casual' as const,
        start_date: '2026-12-10',
        end_date: '2026-12-10',
        status: 'approved' as const,
        reason: 'Personal demo leave',
      },
    ],
    paySlips: [
      {
        id: 'ps-demo-edited',
        user_id: DEMO_WORKER_ID,
        month_year: '2026-11',
        basic_salary: 18500,
        ot_amount: 1200,
        allowances: 300,
        festival_bonus: 0,
        attendance_bonus: 500,
        deductions: 0,
        net_salary: 20500,
      },
    ],
    holidayCompensationTarget: 4,
    notificationPrefs: {
      pushEnabled: true,
      dailyLogReminder: false,
      paydayAlert: true,
      holidayCompAlert: false,
    },
  };

  const rawJson = JSON.stringify(legacyDemo);
  localStore.setItem(LEGACY_STORAGE_KEY, rawJson);

  const result = migrateLegacyDemoFromLocalStorage({
    rawJson,
    localStore,
    sessionStore,
    appStateKey: APP_STATE_STORAGE_KEY,
    legacyStorageKey: LEGACY_STORAGE_KEY,
    fallbackBase: base,
    language: 'bn',
    monthYear: '2026-12',
    todayIso: '2026-12-15',
  });

  assert.equal(result.status, 'migrated_preserved');
  assert.equal(result.usedFreshSeed, false);
  assert.equal(result.sourceCleared, true);
  assert.equal(result.state?.user?.language_pref, 'en');
  assert.equal(result.state?.profile.full_name, 'Edited Demo Rahima');
  assert.equal(result.state?.profile.worker_id, 'DEMO-CUSTOM-77');
  assert.equal(result.state?.profile.base_salary, 18500);
  assert.equal(result.state?.attendance[0].note, 'Custom demo note');
  assert.equal(result.state?.overtime[0].calculated_amount, 420);
  assert.equal(result.state?.leaves[0].reason, 'Personal demo leave');
  assert.equal(result.state?.paySlips[0].net_salary, 20500);
  assert.equal(result.state?.holidayCompensationTarget, 4);
  assert.equal(result.state?.notificationPrefs.pushEnabled, true);
  assert.equal(result.state?.notificationPrefs.dailyLogReminder, false);

  // Saved in sessionStorage and cleared from legacy localStorage
  assert.ok(sessionStore.getItem(DEMO_SESSION_STORAGE_KEY));
  assert.equal(localStore.getItem(LEGACY_STORAGE_KEY), null);
  const cleanedLocal = JSON.parse(localStore.getItem(APP_STATE_STORAGE_KEY) || '{}');
  assert.equal(cleanedLocal.user, null);
  assert.equal(cleanedLocal.attendance.length, 0);
});

test('Regression 2: legacy Demo snapshot with invalid identity is rejected and never preserves mismatched profile', async () => {
  const {
    APP_STATE_STORAGE_KEY,
    LEGACY_STORAGE_KEY,
    migrateLegacyDemoFromLocalStorage,
  } = await import('./authSessionHelpers');

  const localStore = createMemoryStorage();
  const sessionStore = createMemoryStorage();
  const base = createDefaultPersistedState();
  const badIdentity = {
    ...buildDemoSessionState(base, 'bn', '2026-12', '2026-12-15'),
    profile: {
      ...buildDemoSessionState(base, 'bn', '2026-12', '2026-12-15').profile,
      id: '99999999-9999-4999-8999-999999999999', // Mismatched real UUID!
      full_name: 'Private Real Name',
    },
    attendance: [
      {
        id: 'att-secret',
        user_id: '99999999-9999-4999-8999-999999999999',
        date: '2026-12-14',
        status: 'present' as const,
        note: 'SECRET',
        is_holiday_adjustment: false,
      },
    ],
  };

  const rawJson = JSON.stringify(badIdentity);
  localStore.setItem(APP_STATE_STORAGE_KEY, rawJson);

  const result = migrateLegacyDemoFromLocalStorage({
    rawJson,
    localStore,
    sessionStore,
    appStateKey: APP_STATE_STORAGE_KEY,
    legacyStorageKey: LEGACY_STORAGE_KEY,
    fallbackBase: base,
    language: 'bn',
    monthYear: '2026-12',
    todayIso: '2026-12-15',
  });

  assert.equal(result.status, 'recovered_fresh_seed');
  assert.equal(result.usedFreshSeed, true);
  assert.equal(result.state?.profile.id, DEMO_WORKER_ID);
  assert.equal(result.state?.profile.full_name, 'রহিমা আক্তার / Rahima Akter');
  assert.equal(JSON.stringify(result.state).includes('SECRET'), false);
  assert.equal(JSON.stringify(result.state).includes('Private Real Name'), false);
});

test('Regression 3: corrupted legacy Demo JSON recovers safely to a fresh seed', async () => {
  const {
    APP_STATE_STORAGE_KEY,
    LEGACY_STORAGE_KEY,
    migrateLegacyDemoFromLocalStorage,
  } = await import('./authSessionHelpers');

  const localStore = createMemoryStorage();
  const sessionStore = createMemoryStorage();
  const base = createDefaultPersistedState();
  localStore.setItem(LEGACY_STORAGE_KEY, '{broken-json!!!');

  const result = migrateLegacyDemoFromLocalStorage({
    rawJson: '{broken-json!!!',
    localStore,
    sessionStore,
    appStateKey: APP_STATE_STORAGE_KEY,
    legacyStorageKey: LEGACY_STORAGE_KEY,
    fallbackBase: base,
    language: 'bn',
    monthYear: '2026-12',
    todayIso: '2026-12-15',
  });

  assert.equal(result.status, 'recovered_fresh_seed');
  assert.equal(result.usedFreshSeed, true);
  assert.equal(result.sourceCleared, true);
  assert.equal(result.state?.user?.id, DEMO_WORKER_ID);
  assert.equal(result.state?.profile.id, DEMO_WORKER_ID);
  assert.equal(localStore.getItem(LEGACY_STORAGE_KEY), null);
});

test('Regression 4: password, passwordHash, and token fields never survive migration', async () => {
  const {
    APP_STATE_STORAGE_KEY,
    LEGACY_STORAGE_KEY,
    migrateLegacyDemoFromLocalStorage,
  } = await import('./authSessionHelpers');

  const localStore = createMemoryStorage();
  const sessionStore = createMemoryStorage();
  const base = createDefaultPersistedState();
  const dirtyLegacy = {
    ...buildDemoSessionState(base, 'bn', '2026-12', '2026-12-15'),
    accessToken: 'top-secret-access',
    refreshToken: 'top-secret-refresh',
    passwordHash: 'legacy-hash-abc',
    user: {
      id: DEMO_WORKER_ID,
      email: DEMO_WORKER_EMAIL,
      role: 'worker',
      language_pref: 'bn',
      token: 'embedded-user-token',
    },
    profile: {
      ...buildDemoSessionState(base, 'bn', '2026-12', '2026-12-15').profile,
      full_name: 'Preserved Rahima',
      password: 'profile-leaked-password',
    },
    registeredAccounts: [
      {
        email: DEMO_WORKER_EMAIL,
        password: 'password123',
        role: 'worker',
        hasCompletedProfile: true,
        userId: DEMO_WORKER_ID,
      },
      {
        email: 'other.real@example.com',
        password: 'realPlaintextPassword',
        role: 'worker',
        hasCompletedProfile: true,
        userId: 'worker-real-99',
      },
    ],
  };

  const rawJson = JSON.stringify(dirtyLegacy);
  const result = migrateLegacyDemoFromLocalStorage({
    rawJson,
    localStore,
    sessionStore,
    appStateKey: APP_STATE_STORAGE_KEY,
    legacyStorageKey: LEGACY_STORAGE_KEY,
    fallbackBase: base,
    language: 'bn',
    monthYear: '2026-12',
    todayIso: '2026-12-15',
  });

  assert.equal(result.status, 'migrated_preserved');
  assert.equal(result.legacyPasswordRemoved, true);
  assert.equal(result.state?.profile.full_name, 'Preserved Rahima');

  const storedSession = sessionStore.getItem(DEMO_SESSION_STORAGE_KEY) || '';
  const storedLocal = localStore.getItem(APP_STATE_STORAGE_KEY) || '';
  for (const forbidden of [
    'top-secret-access',
    'top-secret-refresh',
    'legacy-hash-abc',
    'embedded-user-token',
    'profile-leaked-password',
    'password123',
    'realPlaintextPassword',
    '"password"',
    '"passwordHash"',
    '"accessToken"',
    '"refreshToken"',
    '"token"',
  ]) {
    assert.equal(storedSession.includes(forbidden), false, `sessionStorage leaked ${forbidden}`);
    assert.equal(storedLocal.includes(forbidden), false, `localStorage leaked ${forbidden}`);
  }
});

test('Regression 5: migration never copies real-user data or mixed non-demo rows into Demo Mode', async () => {
  const {
    APP_STATE_STORAGE_KEY,
    LEGACY_STORAGE_KEY,
    migrateLegacyDemoFromLocalStorage,
  } = await import('./authSessionHelpers');

  const realUuid = '22222222-2222-4222-8222-222222222222';
  const localStore = createMemoryStorage();
  const sessionStore = createMemoryStorage();
  const base = createDefaultPersistedState();

  // Case A: pure real-user snapshot is completely ignored
  const realSnapshot = {
    ...base,
    user: { id: realUuid, email: 'real@factory.bd', role: 'worker', language_pref: 'bn' },
    profile: { ...base.profile, id: realUuid, full_name: 'Real Secret User' },
  };
  const realRes = migrateLegacyDemoFromLocalStorage({
    rawJson: JSON.stringify(realSnapshot),
    localStore,
    sessionStore,
    appStateKey: APP_STATE_STORAGE_KEY,
    legacyStorageKey: LEGACY_STORAGE_KEY,
    fallbackBase: base,
    language: 'bn',
  });
  assert.equal(realRes.status, 'not_applicable');
  assert.equal(realRes.state, null);
  assert.equal(sessionStore.getItem(DEMO_SESSION_STORAGE_KEY), null);

  // Case B: Demo snapshot contaminated with a real UUID record filters out only the real row
  const demoBase = buildDemoSessionState(base, 'bn', '2026-12', '2026-12-15');
  const mixed = {
    ...demoBase,
    attendance: [
      {
        id: 'att-demo-ok',
        user_id: DEMO_WORKER_ID,
        date: '2026-12-14',
        status: 'present' as const,
        note: 'Demo row kept',
        is_holiday_adjustment: false,
      },
      {
        id: 'att-real-leak',
        user_id: realUuid,
        date: '2026-12-13',
        status: 'absent' as const,
        note: 'REAL_ROW_MUST_NOT_LEAK',
        is_holiday_adjustment: false,
      },
    ],
  };
  const mixedRes = migrateLegacyDemoFromLocalStorage({
    rawJson: JSON.stringify(mixed),
    localStore,
    sessionStore,
    appStateKey: APP_STATE_STORAGE_KEY,
    legacyStorageKey: LEGACY_STORAGE_KEY,
    fallbackBase: base,
    language: 'bn',
  });
  assert.equal(mixedRes.status, 'migrated_preserved');
  assert.equal(mixedRes.state?.attendance.length, 1);
  assert.equal(mixedRes.state?.attendance[0].note, 'Demo row kept');
});

test('Regression 6: sessionStorage write failure does not falsely succeed or destroy legacy localStorage copy', async () => {
  const {
    APP_STATE_STORAGE_KEY,
    LEGACY_STORAGE_KEY,
    migrateLegacyDemoFromLocalStorage,
  } = await import('./authSessionHelpers');

  const localStore = createMemoryStorage();
  const failingSessionStore: StorageLike = {
    getItem: () => null,
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
    removeItem: () => undefined,
  };
  const base = createDefaultPersistedState();
  const validLegacy = {
    ...buildDemoSessionState(base, 'bn', '2026-12', '2026-12-15'),
    attendance: [
      {
        id: 'att-keep',
        user_id: DEMO_WORKER_ID,
        date: '2026-12-14',
        status: 'present' as const,
        note: 'Only valid copy',
        is_holiday_adjustment: false,
      },
    ],
  };
  const rawJson = JSON.stringify(validLegacy);
  localStore.setItem(LEGACY_STORAGE_KEY, rawJson);
  localStore.setItem(APP_STATE_STORAGE_KEY, rawJson);

  const result = migrateLegacyDemoFromLocalStorage({
    rawJson,
    localStore,
    sessionStore: failingSessionStore,
    appStateKey: APP_STATE_STORAGE_KEY,
    legacyStorageKey: LEGACY_STORAGE_KEY,
    fallbackBase: base,
    language: 'bn',
  });

  assert.equal(result.status, 'migration_failed_source_kept');
  assert.equal(result.sourceCleared, false);
  // Original localStorage copies MUST remain intact!
  assert.equal(localStore.getItem(LEGACY_STORAGE_KEY), rawJson);
  assert.equal(localStore.getItem(APP_STATE_STORAGE_KEY), rawJson);
});

test('Regression 7 & 8: authenticated user enters Demo Mode cleanly even when Supabase emits SIGNED_OUT mid-transition', async () => {
  const { createDemoTransitionController, executeEnterDemoTransition } = await import(
    './authSessionHelpers'
  );

  const realUuid = '33333333-3333-4333-8333-333333333333';
  let epoch = 1;
  let activeUserId: string | null = realUuid;
  let signedOutListenerRanReset = false;
  let committedDemo = false;
  let clearedOnFailure = false;
  const controller = createDemoTransitionController();

  const onAuthStateChangeSignedOut = () => {
    if (!controller.shouldHandleSupabaseSignedOut(activeUserId)) {
      return;
    }
    epoch += 1;
    signedOutListenerRanReset = true;
    activeUserId = null;
  };

  const result = await executeEnterDemoTransition({
    getEpoch: () => epoch,
    incrementEpoch: () => ++epoch,
    controller,
    supabaseReady: true,
    hasActiveSession: async () => true,
    signOutSupabase: async () => {
      // Simulate Supabase synchronously/asynchronously firing SIGNED_OUT before signOut resolves
      onAuthStateChangeSignedOut();
      return { error: null };
    },
    onResetRefs: () => undefined,
    onCommitDemoState: () => {
      activeUserId = DEMO_WORKER_ID;
      committedDemo = true;
    },
    onClearPrivateStateOnFailure: () => {
      activeUserId = null;
      clearedOnFailure = true;
    },
  });

  assert.equal(result.ok, true);
  assert.equal(result.aborted, undefined);
  assert.equal(committedDemo, true);
  assert.equal(signedOutListenerRanReset, false);
  assert.equal(clearedOnFailure, false);
  assert.equal(activeUserId, DEMO_WORKER_ID);
  assert.equal(controller.isIntentionalDemoSignOut(), false);
  assert.equal(epoch, 2);
});

test('Regression 8b: failed Supabase sign-out during Demo entry never fakes success or leaves mixed state', async () => {
  const { createDemoTransitionController, executeEnterDemoTransition } = await import(
    './authSessionHelpers'
  );

  const realUuid = '33333333-3333-4333-8333-333333333333';
  let epoch = 1;
  let activeUserId: string | null = realUuid;
  let committedDemo = false;
  let clearedPrivate = false;
  const controller = createDemoTransitionController();

  const result = await executeEnterDemoTransition({
    getEpoch: () => epoch,
    incrementEpoch: () => ++epoch,
    controller,
    supabaseReady: true,
    hasActiveSession: async () => true,
    signOutSupabase: async () => ({ error: { message: 'Network unavailable' } }),
    onResetRefs: () => undefined,
    onCommitDemoState: () => {
      committedDemo = true;
      activeUserId = DEMO_WORKER_ID;
    },
    onClearPrivateStateOnFailure: () => {
      clearedPrivate = true;
      activeUserId = null;
    },
  });

  assert.equal(result.ok, false);
  assert.equal(result.error, 'Network unavailable');
  assert.equal(committedDemo, false);
  assert.equal(clearedPrivate, true);
  assert.equal(activeUserId, null);
  assert.equal(controller.isIntentionalDemoSignOut(), false);
});

test('Regression 9: stale hydration started before Demo entry cannot overwrite new Demo state', async () => {
  const { createDemoTransitionController, executeEnterDemoTransition } = await import(
    './authSessionHelpers'
  );

  let epoch = 1;
  let activeUserId: string | null = '44444444-4444-4444-8444-444444444444';
  const controller = createDemoTransitionController();

  // Start slow hydration while authenticated
  const hydrationStartEpoch = epoch;
  const staleHydration = async () => {
    await new Promise((r) => setTimeout(r, 10));
    if (!isFreshAuthEpoch(hydrationStartEpoch, epoch)) {
      return false; // Discarded safely
    }
    activeUserId = '44444444-4444-4444-8444-444444444444';
    return true;
  };

  const hydrationPromise = staleHydration();
  const demoResult = await executeEnterDemoTransition({
    getEpoch: () => epoch,
    incrementEpoch: () => ++epoch,
    controller,
    supabaseReady: false,
    hasActiveSession: async () => false,
    signOutSupabase: async () => ({ error: null }),
    onResetRefs: () => undefined,
    onCommitDemoState: () => {
      activeUserId = DEMO_WORKER_ID;
    },
    onClearPrivateStateOnFailure: () => {
      activeUserId = null;
    },
  });
  const hydrationApplied = await hydrationPromise;

  assert.equal(demoResult.ok, true);
  assert.equal(hydrationApplied, false);
  assert.equal(activeUserId, DEMO_WORKER_ID);
});

test('Regression 10: external Supabase SIGNED_OUT still clears authenticated private state', async () => {
  const { createDemoTransitionController } = await import('./authSessionHelpers');
  const controller = createDemoTransitionController();
  const realUuid = '55555555-5555-4555-8555-555555555555';

  assert.equal(controller.isIntentionalDemoSignOut(), false);
  assert.equal(controller.shouldHandleSupabaseSignedOut(realUuid), true);

  // Even after Demo entry finishes, real-user external SIGNED_OUT must be honored
  const id = controller.beginDemoEntry(2);
  controller.completeDemoEntry(id);
  assert.equal(controller.shouldHandleSupabaseSignedOut(realUuid), true);
  // While active in Demo Mode itself, late SIGNED_OUT does not wipe Demo sandbox
  assert.equal(controller.shouldHandleSupabaseSignedOut(DEMO_WORKER_ID), false);
});

test('Regression 11: Demo Mode mutations remain strictly blocked from Supabase', () => {
  assert.equal(canMutateSupabaseForUser(DEMO_WORKER_ID, true), false);
  assert.equal(canMutateSupabaseForUser(DEMO_WORKER_ID, false), false);
  assert.equal(canMutateSupabaseForUser('worker-local-01', true), false);
  assert.equal(canMutateSupabaseForUser('11111111-1111-4111-8111-111111111111', true), true);
});

// ---- PHASE 1 FINAL CORRECTION: DETERMINISTIC DELAYED SIGNED_OUT & CLEANUP SAFETY TESTS ----

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('Delayed Event 1: SIGNED_OUT emitted synchronously while signOut() is in progress', async () => {
  const { createDemoTransitionController, executeEnterDemoTransition } = await import(
    './authSessionHelpers'
  );

  const realUuid = 'aaaa1111-1111-4111-8111-111111111111';
  let epoch = 1;
  let stateRefUserId: string | null = realUuid;
  let signedOutWipedState = false;
  let committedDemo = false;
  const controller = createDemoTransitionController();

  const emitSignedOut = () => {
    if (!controller.shouldHandleSupabaseSignedOut(stateRefUserId, epoch)) {
      return;
    }
    epoch += 1;
    signedOutWipedState = true;
    stateRefUserId = null;
  };

  const result = await executeEnterDemoTransition({
    getEpoch: () => epoch,
    incrementEpoch: () => ++epoch,
    controller,
    sourceUserId: stateRefUserId,
    supabaseReady: true,
    hasActiveSession: async () => true,
    signOutSupabase: async () => {
      emitSignedOut();
      return { error: null };
    },
    onResetRefs: () => undefined,
    onCommitDemoState: () => {
      stateRefUserId = DEMO_WORKER_ID;
      committedDemo = true;
    },
    onClearPrivateStateOnFailure: () => {
      stateRefUserId = null;
    },
  });

  assert.equal(result.ok, true);
  assert.equal(committedDemo, true);
  assert.equal(signedOutWipedState, false);
  assert.equal(stateRefUserId, DEMO_WORKER_ID);
  assert.equal(controller.isIntentionalDemoSignOut(), false);
  assert.equal(controller.hasPendingDelayedSignOut(), false);
});

test('Delayed Event 2: SIGNED_OUT emitted after signOut() resolves but before Demo state commits', async () => {
  const { createDemoTransitionController, executeEnterDemoTransition } = await import(
    './authSessionHelpers'
  );

  const realUuid = 'bbbb2222-2222-4222-8222-222222222222';
  let epoch = 1;
  let stateRefUserId: string | null = realUuid;
  let signedOutWipedState = false;
  let committedDemo = false;
  const signOutDeferred = createDeferred<{ error: { message: string } | null }>();
  const controller = createDemoTransitionController();

  const emitSignedOut = () => {
    if (!controller.shouldHandleSupabaseSignedOut(stateRefUserId, epoch)) {
      return;
    }
    epoch += 1;
    signedOutWipedState = true;
    stateRefUserId = null;
  };

  const transitionPromise = executeEnterDemoTransition({
    getEpoch: () => epoch,
    incrementEpoch: () => ++epoch,
    controller,
    sourceUserId: stateRefUserId,
    supabaseReady: true,
    hasActiveSession: async () => true,
    signOutSupabase: () => signOutDeferred.promise,
    onResetRefs: () => undefined,
    onCommitDemoState: () => {
      stateRefUserId = DEMO_WORKER_ID;
      committedDemo = true;
    },
    onClearPrivateStateOnFailure: () => {
      stateRefUserId = null;
    },
  });

  // Flush microtasks so executeEnterDemoTransition is suspended on signOutDeferred.promise
  await Promise.resolve();
  assert.equal(controller.isIntentionalDemoSignOut(), true);
  assert.equal(committedDemo, false);

  // Resolve signOut(), then emit SIGNED_OUT synchronously before transitionPromise resumes
  signOutDeferred.resolve({ error: null });
  emitSignedOut();

  const result = await transitionPromise;
  assert.equal(result.ok, true);
  assert.equal(committedDemo, true);
  assert.equal(signedOutWipedState, false);
  assert.equal(stateRefUserId, DEMO_WORKER_ID);
  assert.equal(controller.isIntentionalDemoSignOut(), false);
  assert.equal(controller.hasPendingDelayedSignOut(), false);
});

test('Delayed Event 3: SIGNED_OUT emitted after completeDemoEntry() while React stateRef propagation is still pending', async () => {
  const { createDemoTransitionController, executeEnterDemoTransition, isFreshAuthEpoch } =
    await import('./authSessionHelpers');

  const realUuid = 'cccc3333-3333-4333-8333-333333333333';
  let epoch = 1;
  let stateRefUserId: string | null = realUuid;
  let signedOutWipedCount = 0;
  let queuedDemoUpdater: (() => void) | null = null;
  const controller = createDemoTransitionController();

  const emitSignedOut = () => {
    if (!controller.shouldHandleSupabaseSignedOut(stateRefUserId, epoch)) {
      return;
    }
    epoch += 1;
    signedOutWipedCount += 1;
    stateRefUserId = null;
  };

  const result = await executeEnterDemoTransition({
    getEpoch: () => epoch,
    incrementEpoch: () => ++epoch,
    controller,
    sourceUserId: stateRefUserId,
    supabaseReady: true,
    hasActiveSession: async () => true,
    // signOut resolves WITHOUT emitting SIGNED_OUT yet
    signOutSupabase: async () => ({ error: null }),
    onResetRefs: () => undefined,
    onCommitDemoState: (transitionEpoch) => {
      // Simulate React 18 batched setState: stateRefUserId stays realUuid until flush!
      queuedDemoUpdater = () => {
        if (!isFreshAuthEpoch(transitionEpoch, epoch)) return;
        stateRefUserId = DEMO_WORKER_ID;
      };
    },
    onClearPrivateStateOnFailure: () => {
      stateRefUserId = null;
    },
  });

  assert.equal(result.ok, true);
  assert.equal(controller.isIntentionalDemoSignOut(), false);
  assert.equal(controller.hasPendingDelayedSignOut(), true);
  // React has NOT flushed yet: stateRefUserId is still the old authenticated UUID
  assert.equal(stateRefUserId, realUuid);

  // Delayed intentional SIGNED_OUT arrives while stateRef propagation is still pending
  emitSignedOut();
  assert.equal(signedOutWipedCount, 0);
  assert.equal(controller.hasPendingDelayedSignOut(), false);

  // Now React flushes the queued Demo updater — Demo state commits cleanly!
  queuedDemoUpdater!();
  assert.equal(stateRefUserId, DEMO_WORKER_ID);

  // Verify single-use guarantee: if a second SIGNED_OUT arrived for realUuid before flush,
  // it would NOT be suppressed indefinitely.
  assert.equal(controller.shouldHandleSupabaseSignedOut(realUuid, epoch), true);
});

test('Delayed Event 4: genuine external SIGNED_OUT after Demo entry must not be suppressed', async () => {
  const { createDemoTransitionController, executeEnterDemoTransition } = await import(
    './authSessionHelpers'
  );

  const userA = 'dddd4444-4444-4444-8444-444444444444';
  const userB = 'eeee5555-5555-4555-8555-555555555555';
  let epoch = 1;
  const controller = createDemoTransitionController();

  // Enter Demo from userA where signOut resolved before SIGNED_OUT arrived
  const res = await executeEnterDemoTransition({
    getEpoch: () => epoch,
    incrementEpoch: () => ++epoch,
    controller,
    sourceUserId: userA,
    supabaseReady: true,
    hasActiveSession: async () => true,
    signOutSupabase: async () => ({ error: null }),
    onResetRefs: () => undefined,
    onCommitDemoState: () => undefined,
    onClearPrivateStateOnFailure: () => undefined,
  });
  assert.equal(res.ok, true);
  assert.equal(controller.hasPendingDelayedSignOut(), true);

  // Case 4a: A different real user (userB) emits SIGNED_OUT — must NOT be suppressed
  assert.equal(controller.shouldHandleSupabaseSignedOut(userB, epoch), true);
  assert.equal(controller.hasPendingDelayedSignOut(), false);

  // Case 4b: Re-arm via another Demo entry, then simulate signing back into userA (abort + epoch bump)
  const res2 = await executeEnterDemoTransition({
    getEpoch: () => epoch,
    incrementEpoch: () => ++epoch,
    controller,
    sourceUserId: userA,
    supabaseReady: true,
    hasActiveSession: async () => true,
    signOutSupabase: async () => ({ error: null }),
    onResetRefs: () => undefined,
    onCommitDemoState: () => undefined,
    onClearPrivateStateOnFailure: () => undefined,
  });
  assert.equal(res2.ok, true);
  assert.equal(controller.hasPendingDelayedSignOut(), true);

  epoch += 1;
  controller.abortDemoEntry();
  assert.equal(controller.hasPendingDelayedSignOut(), false);
  // Genuine external SIGNED_OUT for userA after re-login must be honored
  assert.equal(controller.shouldHandleSupabaseSignedOut(userA, epoch), true);

  // Case 4c: Once Demo identity is visible in stateRef, pending token is consumed and Demo stays intact
  const res3 = await executeEnterDemoTransition({
    getEpoch: () => epoch,
    incrementEpoch: () => ++epoch,
    controller,
    sourceUserId: userA,
    supabaseReady: true,
    hasActiveSession: async () => true,
    signOutSupabase: async () => ({ error: null }),
    onResetRefs: () => undefined,
    onCommitDemoState: () => undefined,
    onClearPrivateStateOnFailure: () => undefined,
  });
  assert.equal(res3.ok, true);
  assert.equal(controller.hasPendingDelayedSignOut(), true);
  assert.equal(controller.shouldHandleSupabaseSignedOut(DEMO_WORKER_ID, epoch), false);
  assert.equal(controller.hasPendingDelayedSignOut(), false);
});

test('Delayed Event 5: new sign-in/account-switch supersedes an in-flight Demo transition', async () => {
  const { createDemoTransitionController, executeEnterDemoTransition, isFreshAuthEpoch } =
    await import('./authSessionHelpers');

  const userA = '12121212-1212-4121-8121-121212121212';
  const userB = '34343434-3434-4343-8343-343434343434';
  let epoch = 1;
  let stateRefUserId: string | null = userA;
  let committedDemo = false;
  const signOutDeferred = createDeferred<{ error: { message: string } | null }>();
  const controller = createDemoTransitionController();

  const demoPromise = executeEnterDemoTransition({
    getEpoch: () => epoch,
    incrementEpoch: () => ++epoch,
    controller,
    sourceUserId: stateRefUserId,
    supabaseReady: true,
    hasActiveSession: async () => true,
    signOutSupabase: () => signOutDeferred.promise,
    onResetRefs: () => undefined,
    onCommitDemoState: (transitionEpoch) => {
      if (!isFreshAuthEpoch(transitionEpoch, epoch)) return;
      stateRefUserId = DEMO_WORKER_ID;
      committedDemo = true;
    },
    onClearPrivateStateOnFailure: () => {
      stateRefUserId = null;
    },
  });

  await Promise.resolve();
  assert.equal(controller.isIntentionalDemoSignOut(), true);

  // User signs in as userB while Demo transition is still awaiting signOut()
  epoch += 1;
  controller.abortDemoEntry();
  stateRefUserId = userB;

  // Now the old Demo signOut resolves
  signOutDeferred.resolve({ error: null });
  const result = await demoPromise;

  assert.equal(result.ok, false);
  assert.equal(result.aborted, true);
  assert.equal(committedDemo, false);
  assert.equal(stateRefUserId, userB);
  assert.equal(controller.hasPendingDelayedSignOut(), false);
  // External SIGNED_OUT for userB must NOT be suppressed
  assert.equal(controller.shouldHandleSupabaseSignedOut(userB, epoch), true);
});

test('Delayed Event 6: stale hydration response (deferred) cannot overwrite Demo state', async () => {
  const { createDemoTransitionController, executeEnterDemoTransition, isFreshAuthEpoch } =
    await import('./authSessionHelpers');

  const userA = '56565656-5656-4565-8565-565656565656';
  let epoch = 1;
  let stateRefUserId: string | null = userA;
  const hydrationDeferred = createDeferred<void>();
  const controller = createDemoTransitionController();

  const hydrationStartEpoch = epoch;
  const staleHydrationPromise = (async () => {
    await hydrationDeferred.promise;
    if (!isFreshAuthEpoch(hydrationStartEpoch, epoch)) {
      return false;
    }
    stateRefUserId = userA;
    return true;
  })();

  const demoResult = await executeEnterDemoTransition({
    getEpoch: () => epoch,
    incrementEpoch: () => ++epoch,
    controller,
    sourceUserId: stateRefUserId,
    supabaseReady: true,
    hasActiveSession: async () => true,
    signOutSupabase: async () => ({ error: null }),
    onResetRefs: () => undefined,
    onCommitDemoState: () => {
      stateRefUserId = DEMO_WORKER_ID;
    },
    onClearPrivateStateOnFailure: () => {
      stateRefUserId = null;
    },
  });

  // Resolve slow hydration deterministically AFTER Demo entry completed
  hydrationDeferred.resolve();
  const applied = await staleHydrationPromise;

  assert.equal(demoResult.ok, true);
  assert.equal(applied, false);
  assert.equal(stateRefUserId, DEMO_WORKER_ID);
});

test('Delayed Event 7: failed sign-out cannot commit Demo state or leave pending suppression token', async () => {
  const { createDemoTransitionController, executeEnterDemoTransition } = await import(
    './authSessionHelpers'
  );

  const userA = '78787878-7878-4787-8787-787878787878';
  let epoch = 1;
  let stateRefUserId: string | null = userA;
  let committedDemo = false;
  let clearedPrivate = false;
  const controller = createDemoTransitionController();

  // Case A: signOut returns { error }
  const errRes = await executeEnterDemoTransition({
    getEpoch: () => epoch,
    incrementEpoch: () => ++epoch,
    controller,
    sourceUserId: userA,
    supabaseReady: true,
    hasActiveSession: async () => true,
    signOutSupabase: async () => {
      controller.shouldHandleSupabaseSignedOut(userA, epoch);
      return { error: { message: 'Sign-out rejected' } };
    },
    onResetRefs: () => undefined,
    onCommitDemoState: () => {
      committedDemo = true;
      stateRefUserId = DEMO_WORKER_ID;
    },
    onClearPrivateStateOnFailure: () => {
      clearedPrivate = true;
      stateRefUserId = null;
    },
  });
  assert.equal(errRes.ok, false);
  assert.equal(errRes.error, 'Sign-out rejected');
  assert.equal(committedDemo, false);
  assert.equal(clearedPrivate, true);
  assert.equal(stateRefUserId, null);
  assert.equal(controller.isIntentionalDemoSignOut(), false);
  assert.equal(controller.hasPendingDelayedSignOut(), false);

  // Case B: signOut throws
  clearedPrivate = false;
  stateRefUserId = userA;
  const throwRes = await executeEnterDemoTransition({
    getEpoch: () => epoch,
    incrementEpoch: () => ++epoch,
    controller,
    sourceUserId: userA,
    supabaseReady: true,
    hasActiveSession: async () => true,
    signOutSupabase: async () => {
      throw new Error('Socket closed');
    },
    onResetRefs: () => undefined,
    onCommitDemoState: () => {
      committedDemo = true;
      stateRefUserId = DEMO_WORKER_ID;
    },
    onClearPrivateStateOnFailure: () => {
      clearedPrivate = true;
      stateRefUserId = null;
    },
  });
  assert.equal(throwRes.ok, false);
  assert.equal(throwRes.error, 'Socket closed');
  assert.equal(committedDemo, false);
  assert.equal(clearedPrivate, true);
  assert.equal(stateRefUserId, null);
  assert.equal(controller.hasPendingDelayedSignOut(), false);
});

test('Delayed Event 8: anonymous-to-Demo entry remains functional without pending sign-out token', async () => {
  const { createDemoTransitionController, executeEnterDemoTransition } = await import(
    './authSessionHelpers'
  );

  let epoch = 0;
  let stateRefUserId: string | null = null;
  let signOutCalled = false;
  let committedDemo = false;
  const controller = createDemoTransitionController();

  const res = await executeEnterDemoTransition({
    getEpoch: () => epoch,
    incrementEpoch: () => ++epoch,
    controller,
    sourceUserId: null,
    supabaseReady: true,
    hasActiveSession: async () => false,
    signOutSupabase: async () => {
      signOutCalled = true;
      return { error: null };
    },
    onResetRefs: () => undefined,
    onCommitDemoState: () => {
      stateRefUserId = DEMO_WORKER_ID;
      committedDemo = true;
    },
    onClearPrivateStateOnFailure: () => {
      stateRefUserId = null;
    },
  });

  assert.equal(res.ok, true);
  assert.equal(signOutCalled, false);
  assert.equal(committedDemo, true);
  assert.equal(stateRefUserId, DEMO_WORKER_ID);
  assert.equal(controller.isIntentionalDemoSignOut(), false);
  assert.equal(controller.hasPendingDelayedSignOut(), false);
});

test('Cleanup Safety 1: when clean signed-out write to appStateKey fails, fallback removes appStateKey so no stale copy remains', async () => {
  const {
    APP_STATE_STORAGE_KEY,
    LEGACY_STORAGE_KEY,
    migrateLegacyDemoFromLocalStorage,
  } = await import('./authSessionHelpers');

  const backing = new Map<string, string>();
  const localStore: StorageLike = {
    getItem: (k) => backing.get(k) ?? null,
    setItem: (k) => {
      if (k === APP_STATE_STORAGE_KEY) {
        throw new Error('QuotaExceededError');
      }
      backing.set(k, 'x');
    },
    removeItem: (k) => {
      backing.delete(k);
    },
  };
  const sessionStore = createMemoryStorage();
  const base = createDefaultPersistedState();
  const legacyDemo = {
    ...buildDemoSessionState(base, 'bn', '2026-12', '2026-12-15'),
    attendance: [
      {
        id: 'att-legacy-1',
        user_id: DEMO_WORKER_ID,
        date: '2026-12-14',
        status: 'present' as const,
        note: 'Migrated safely',
        is_holiday_adjustment: false,
      },
    ],
  };
  const rawJson = JSON.stringify(legacyDemo);
  backing.set(LEGACY_STORAGE_KEY, rawJson);
  backing.set(APP_STATE_STORAGE_KEY, rawJson);

  const result = migrateLegacyDemoFromLocalStorage({
    rawJson,
    localStore,
    sessionStore,
    appStateKey: APP_STATE_STORAGE_KEY,
    legacyStorageKey: LEGACY_STORAGE_KEY,
    fallbackBase: base,
    language: 'bn',
    monthYear: '2026-12',
    todayIso: '2026-12-15',
  });

  assert.equal(result.status, 'migrated_preserved');
  assert.equal(result.legacyRemoved, true);
  assert.equal(result.appStateCleaned, true);
  assert.equal(result.sourceCleared, true);
  // Authoritative copy is in sessionStorage
  assert.ok(sessionStore.getItem(DEMO_SESSION_STORAGE_KEY));
  // Neither localStorage key retains stale Demo data for a subsequent startup!
  assert.equal(backing.get(LEGACY_STORAGE_KEY), undefined);
  assert.equal(backing.get(APP_STATE_STORAGE_KEY), undefined);
});

test('Cleanup Safety 2: total appStateKey cleanup failure reports honestly and retry preserves authoritative sessionStorage edits', async () => {
  const {
    APP_STATE_STORAGE_KEY,
    LEGACY_STORAGE_KEY,
    migrateLegacyDemoFromLocalStorage,
  } = await import('./authSessionHelpers');

  const backing = new Map<string, string>();
  let appStateLocked = true;
  const localStore: StorageLike = {
    getItem: (k) => backing.get(k) ?? null,
    setItem: (k, v) => {
      if (k === APP_STATE_STORAGE_KEY && appStateLocked) {
        throw new Error('QuotaExceededError');
      }
      backing.set(k, v);
    },
    removeItem: (k) => {
      if (k === APP_STATE_STORAGE_KEY && appStateLocked) {
        throw new Error('ReadOnlyError');
      }
      backing.delete(k);
    },
  };
  const sessionStore = createMemoryStorage();
  const base = createDefaultPersistedState();
  const staleLegacyDemo = {
    ...buildDemoSessionState(base, 'bn', '2026-12', '2026-12-15'),
    profile: {
      ...buildDemoSessionState(base, 'bn', '2026-12', '2026-12-15').profile,
      full_name: 'Old Stale Demo Name',
    },
  };
  const rawJson = JSON.stringify(staleLegacyDemo);
  backing.set(LEGACY_STORAGE_KEY, rawJson);
  backing.set(APP_STATE_STORAGE_KEY, rawJson);

  // Startup 1: sessionStorage succeeds, legacy key removed, appStateKey locked (both set & remove fail)
  const firstRun = migrateLegacyDemoFromLocalStorage({
    rawJson,
    localStore,
    sessionStore,
    appStateKey: APP_STATE_STORAGE_KEY,
    legacyStorageKey: LEGACY_STORAGE_KEY,
    fallbackBase: base,
    language: 'bn',
    monthYear: '2026-12',
    todayIso: '2026-12-15',
  });
  assert.equal(firstRun.status, 'migrated_preserved');
  assert.equal(firstRun.legacyRemoved, true);
  assert.equal(firstRun.appStateCleaned, false);
  assert.equal(firstRun.sourceCleared, false);
  assert.equal(firstRun.reusedExistingSession, false);

  // User edits Demo profile in sessionStorage (newer authoritative copy!)
  const editedSession = {
    ...firstRun.state!,
    profile: { ...firstRun.state!.profile, full_name: 'Newer Edited Demo Name' },
  };
  assert.equal(saveDemoSessionState(sessionStore, editedSession), true);

  // Startup 2 (same tab reload, storage now writable): stale appStateKey must NOT overwrite sessionStorage!
  appStateLocked = false;
  const retryRun = migrateLegacyDemoFromLocalStorage({
    rawJson: backing.get(APP_STATE_STORAGE_KEY) ?? null,
    localStore,
    sessionStore,
    appStateKey: APP_STATE_STORAGE_KEY,
    legacyStorageKey: LEGACY_STORAGE_KEY,
    fallbackBase: base,
    language: 'bn',
    monthYear: '2026-12',
    todayIso: '2026-12-15',
  });
  assert.equal(retryRun.status, 'migrated_preserved');
  assert.equal(retryRun.reusedExistingSession, true);
  assert.equal(retryRun.legacyRemoved, true);
  assert.equal(retryRun.appStateCleaned, true);
  assert.equal(retryRun.sourceCleared, true);
  assert.equal(retryRun.state?.profile.full_name, 'Newer Edited Demo Name');

  // localStorage appStateKey now holds only clean signed-out state
  const cleaned = JSON.parse(backing.get(APP_STATE_STORAGE_KEY) || '{}');
  assert.equal(cleaned.user, null);
  assert.equal(cleaned.attendance.length, 0);
});

test('Cleanup Safety 3: failed legacyStorageKey removal with clean appStateKey write reports honestly without losing safety', async () => {
  const {
    APP_STATE_STORAGE_KEY,
    LEGACY_STORAGE_KEY,
    migrateLegacyDemoFromLocalStorage,
  } = await import('./authSessionHelpers');

  const backing = new Map<string, string>();
  const localStore: StorageLike = {
    getItem: (k) => backing.get(k) ?? null,
    setItem: (k, v) => {
      backing.set(k, v);
    },
    removeItem: (k) => {
      if (k === LEGACY_STORAGE_KEY) {
        throw new Error('LegacyRemoveFailed');
      }
      backing.delete(k);
    },
  };
  const sessionStore = createMemoryStorage();
  const base = createDefaultPersistedState();
  const rawJson = JSON.stringify(buildDemoSessionState(base, 'bn', '2026-12', '2026-12-15'));
  backing.set(LEGACY_STORAGE_KEY, rawJson);

  const result = migrateLegacyDemoFromLocalStorage({
    rawJson,
    localStore,
    sessionStore,
    appStateKey: APP_STATE_STORAGE_KEY,
    legacyStorageKey: LEGACY_STORAGE_KEY,
    fallbackBase: base,
    language: 'bn',
    monthYear: '2026-12',
    todayIso: '2026-12-15',
  });

  assert.equal(result.status, 'migrated_preserved');
  assert.equal(result.legacyRemoved, false);
  assert.equal(result.appStateCleaned, true);
  assert.equal(result.sourceCleared, false);
  // appStateKey contains clean signed-out state (takes precedence over rawLegacy on next boot)
  const cleaned = JSON.parse(backing.get(APP_STATE_STORAGE_KEY) || '{}');
  assert.equal(cleaned.user, null);
  assert.equal(cleaned.attendance.length, 0);
});
