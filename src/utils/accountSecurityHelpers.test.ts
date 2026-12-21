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
    email: DEMO_WORKER_EMAIL,
    password: 'password123',
    role: 'worker',
    hasCompletedProfile: true,
    userId: DEMO_WORKER_ID,
  },
  {
    email: 'sumi@example.com',
    password: 'secret123',
    role: 'worker',
    hasCompletedProfile: true,
    userId: 'worker-100',
  },
  {
    email: 'other@example.com',
    password: 'other123',
    role: 'worker',
    hasCompletedProfile: false,
    userId: 'worker-200',
  },
  {
    email: 'google.worker@betonhisab.bd',
    password: '',
    role: 'worker',
    hasCompletedProfile: true,
    userId: 'worker-google-1',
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
          currentPassword: 'password123',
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
          currentPassword: 'secret123',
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
          currentPassword: 'secret123',
          registeredAccounts: baseAccounts,
        }),
      /SAME_EMAIL/
    );
  });

  it('rejects wrong current password when account uses a password', () => {
    assert.throws(
      () =>
        validateAndPrepareLocalEmailChange({
          currentUserId: 'worker-100',
          currentEmail: 'sumi@example.com',
          newEmail: 'sumi.new@example.com',
          currentPassword: 'wrong-password',
          registeredAccounts: baseAccounts,
        }),
      /WRONG_CURRENT_PASSWORD/
    );
  });

  it('blocks duplicate email collision against another registered account', () => {
    assert.throws(
      () =>
        validateAndPrepareLocalEmailChange({
          currentUserId: 'worker-100',
          currentEmail: 'sumi@example.com',
          newEmail: 'OTHER@example.com',
          currentPassword: 'secret123',
          registeredAccounts: baseAccounts,
        }),
      /EMAIL_ALREADY_EXISTS/
    );
  });

  it('updates matching local account email cleanly and preserves other accounts', () => {
    const result = validateAndPrepareLocalEmailChange({
      currentUserId: 'worker-100',
      currentEmail: 'sumi@example.com',
      newEmail: ' Sumi.Updated@Example.COM ',
      currentPassword: 'secret123',
      registeredAccounts: baseAccounts,
    });

    assert.equal(result.updatedEmail, 'sumi.updated@example.com');
    const updatedAcc = result.updatedAccounts.find((a) => a.userId === 'worker-100');
    assert.equal(updatedAcc?.email, 'sumi.updated@example.com');
    assert.equal(updatedAcc?.password, 'secret123');
    assert.equal(result.updatedAccounts.find((a) => a.userId === 'worker-200')?.email, 'other@example.com');
  });

  it('allows OAuth preview local user with empty password to update email without a prior password', () => {
    const result = validateAndPrepareLocalEmailChange({
      currentUserId: 'worker-google-1',
      currentEmail: 'google.worker@betonhisab.bd',
      newEmail: 'mina.rmg@example.com',
      currentPassword: '',
      registeredAccounts: baseAccounts,
    });

    assert.equal(result.updatedEmail, 'mina.rmg@example.com');
  });
});

describe('validateAndPrepareLocalPasswordChange', () => {
  it('blocks password modification on the demo worker account', () => {
    assert.throws(
      () =>
        validateAndPrepareLocalPasswordChange({
          currentUserId: DEMO_WORKER_ID,
          currentEmail: DEMO_WORKER_EMAIL,
          currentPassword: 'password123',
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
          currentPassword: 'secret123',
          newPassword: '12345',
          registeredAccounts: baseAccounts,
        }),
      /PASSWORD_TOO_SHORT/
    );
  });

  it('rejects wrong current password', () => {
    assert.throws(
      () =>
        validateAndPrepareLocalPasswordChange({
          currentUserId: 'worker-100',
          currentEmail: 'sumi@example.com',
          currentPassword: 'bad',
          newPassword: 'newStrongPass9!',
          registeredAccounts: baseAccounts,
        }),
      /WRONG_CURRENT_PASSWORD/
    );
  });

  it('updates password for matching userId even after email change', () => {
    const { updatedAccounts } = validateAndPrepareLocalPasswordChange({
      currentUserId: 'worker-100',
      currentEmail: 'sumi.updated@example.com',
      currentPassword: 'secret123',
      newPassword: 'newStrongPass9!',
      registeredAccounts: baseAccounts.map((acc) =>
        acc.userId === 'worker-100' ? { ...acc, email: 'sumi.updated@example.com' } : acc
      ),
    });

    assert.equal(updatedAccounts.find((a) => a.userId === 'worker-100')?.password, 'newStrongPass9!');
  });

  it('reports whether local account has an existing password', () => {
    assert.equal(doesLocalAccountHavePassword(baseAccounts, 'worker-100', 'sumi@example.com'), true);
    assert.equal(
      doesLocalAccountHavePassword(baseAccounts, 'worker-google-1', 'google.worker@betonhisab.bd'),
      false
    );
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
