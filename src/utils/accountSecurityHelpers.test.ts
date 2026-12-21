import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildAccountBackupPayload,
  doesLocalAccountHavePassword,
  formatBackupFilename,
  validateAndPrepareLocalEmailChange,
  validateAndPrepareLocalPasswordChange,
} from './accountSecurityHelpers';
import {
  DEMO_WORKER_EMAIL,
  DEMO_WORKER_ID,
  createDefaultNotificationPrefs,
  type LocalRegisteredAccount,
} from './authSessionHelpers';
import { createBlankProfile } from './profileHydrationHelpers';

const baseAccounts: LocalRegisteredAccount[] = [
  {
    email: 'sumi@example.com',
    role: 'worker',
    hasCompletedProfile: true,
    userId: 'worker-100',
  },
  {
    email: 'other@example.com',
    role: 'worker',
    hasCompletedProfile: false,
    userId: 'worker-200',
  },
];

describe('validateAndPrepareLocalEmailChange', () => {
  it('blocks email modification on the demo worker account', () => {
    assert.throws(
      () =>
        validateAndPrepareLocalEmailChange({
          currentUserId: DEMO_WORKER_ID,
          currentEmail: DEMO_WORKER_EMAIL,
          newEmail: 'new@example.com',
          currentPassword: '',
          registeredAccounts: baseAccounts,
        }),
      /DEMO_ACCOUNT_IMMUTABLE/
    );
  });

  it('rejects malformed email addresses', () => {
    assert.throws(
      () =>
        validateAndPrepareLocalEmailChange({
          currentUserId: 'worker-100',
          currentEmail: 'sumi@example.com',
          newEmail: 'not-an-email',
          currentPassword: '',
          registeredAccounts: baseAccounts,
        }),
      /INVALID_EMAIL/
    );
  });

  it('rejects changing to the exact same normalized email', () => {
    assert.throws(
      () =>
        validateAndPrepareLocalEmailChange({
          currentUserId: 'worker-100',
          currentEmail: 'sumi@example.com',
          newEmail: '  SUMI@example.com ',
          currentPassword: '',
          registeredAccounts: baseAccounts,
        }),
      /SAME_EMAIL/
    );
  });

  it('rejects non-Supabase local email mutation with AUTH_PROVIDER_REQUIRED', () => {
    assert.throws(
      () =>
        validateAndPrepareLocalEmailChange({
          currentUserId: 'worker-100',
          currentEmail: 'sumi@example.com',
          newEmail: 'sumi.updated@example.com',
          currentPassword: '',
          registeredAccounts: baseAccounts,
        }),
      /AUTH_PROVIDER_REQUIRED/
    );
  });
});

describe('validateAndPrepareLocalPasswordChange', () => {
  it('blocks password modification on the demo worker account', () => {
    assert.throws(
      () =>
        validateAndPrepareLocalPasswordChange({
          currentUserId: DEMO_WORKER_ID,
          currentEmail: DEMO_WORKER_EMAIL,
          currentPassword: '',
          newPassword: 'newpassword123',
          registeredAccounts: baseAccounts,
        }),
      /DEMO_ACCOUNT_IMMUTABLE/
    );
  });

  it('rejects short passwords under 6 characters', () => {
    assert.throws(
      () =>
        validateAndPrepareLocalPasswordChange({
          currentUserId: 'worker-100',
          currentEmail: 'sumi@example.com',
          currentPassword: '',
          newPassword: '12345',
          registeredAccounts: baseAccounts,
        }),
      /PASSWORD_TOO_SHORT/
    );
  });

  it('rejects local password storage with AUTH_PROVIDER_REQUIRED', () => {
    assert.throws(
      () =>
        validateAndPrepareLocalPasswordChange({
          currentUserId: 'worker-100',
          currentEmail: 'sumi@example.com',
          currentPassword: '',
          newPassword: 'newStrongPass9!',
          registeredAccounts: baseAccounts,
        }),
      /AUTH_PROVIDER_REQUIRED/
    );
  });

  it('always reports false for local password storage', () => {
    assert.equal(doesLocalAccountHavePassword(baseAccounts, 'worker-100', 'sumi@example.com'), false);
    assert.equal(doesLocalAccountHavePassword(baseAccounts, DEMO_WORKER_ID, DEMO_WORKER_EMAIL), false);
  });
});

describe('backup payload & filename helpers', () => {
  it('builds a clean backup payload without any password or registeredAccounts secrets', () => {
    const profile = { ...createBlankProfile('worker-100'), full_name: 'Sumi Begum' };
    const payload = buildAccountBackupPayload({
      userId: 'worker-100',
      email: 'sumi@example.com',
      profile,
      attendance: [],
      overtime: [],
      leaves: [],
      paySlips: [],
      holidayCompensationTarget: 2,
      notificationPrefs: createDefaultNotificationPrefs(),
      exportedAt: '2026-12-12T10:00:00.000Z',
    });

    const serialized = JSON.stringify(payload);
    assert.equal(payload.app, 'BetonHisab');
    assert.equal(payload.account.email, 'sumi@example.com');
    assert.equal(serialized.includes('password'), false);
    assert.equal(serialized.includes('registeredAccounts'), false);
    assert.equal(formatBackupFilename('2026-12-12'), 'BetonHisab_Backup_2026-12-12.json');
  });
});
