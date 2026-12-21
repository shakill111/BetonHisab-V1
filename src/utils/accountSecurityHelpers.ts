import type {
  AttendanceRecord,
  LeaveRequest,
  NotificationPreferences,
  OvertimeRecord,
  PaySlip,
  WorkerProfile,
} from '../types/rmg';
import { type LocalRegisteredAccount, isDemoUserId } from './authSessionHelpers';
import { isValidEmailAddress } from './passwordStrength';

export interface AccountBackupPayload {
  app: 'BetonHisab';
  version: 1;
  exportedAt: string;
  account: {
    id: string;
    email: string;
    role: 'worker';
  };
  profile: WorkerProfile;
  attendance: AttendanceRecord[];
  overtime: OvertimeRecord[];
  leaves: LeaveRequest[];
  paySlips: PaySlip[];
  holidayCompensationTarget: number;
  notificationPrefs: NotificationPreferences;
}

export function findLocalAccount(
  accounts: LocalRegisteredAccount[],
  currentUserId: string | null | undefined,
  currentEmail: string | null | undefined
): LocalRegisteredAccount | undefined {
  const normalizedEmail = (currentEmail ?? '').trim().toLowerCase();
  return accounts.find(
    (acc) =>
      (normalizedEmail && acc.email.trim().toLowerCase() === normalizedEmail) ||
      (Boolean(currentUserId) && Boolean(acc.userId) && acc.userId === currentUserId)
  );
}

export function doesLocalAccountHavePassword(
  accounts: LocalRegisteredAccount[],
  currentUserId: string | null | undefined,
  currentEmail: string | null | undefined
): boolean {
  const account = findLocalAccount(accounts, currentUserId, currentEmail);
  return Boolean(account?.password && account.password.length > 0);
}

export function validateAndPrepareLocalEmailChange(params: {
  currentUserId: string | null | undefined;
  currentEmail: string | null | undefined;
  newEmail: string;
  currentPassword: string;
  registeredAccounts: LocalRegisteredAccount[];
}): {
  updatedEmail: string;
  updatedAccounts: LocalRegisteredAccount[];
} {
  if (isDemoUserId(params.currentUserId)) {
    throw new Error('DEMO_ACCOUNT_IMMUTABLE');
  }

  const cleanNewEmail = params.newEmail.trim().toLowerCase();
  const cleanCurrentEmail = (params.currentEmail ?? '').trim().toLowerCase();

  if (!isValidEmailAddress(cleanNewEmail)) {
    throw new Error('INVALID_EMAIL');
  }

  if (cleanCurrentEmail && cleanNewEmail === cleanCurrentEmail) {
    throw new Error('SAME_EMAIL');
  }

  const activeAccount = findLocalAccount(
    params.registeredAccounts,
    params.currentUserId,
    cleanCurrentEmail
  );

  if (activeAccount?.password && activeAccount.password !== params.currentPassword) {
    throw new Error('WRONG_CURRENT_PASSWORD');
  }

  const hasCollision = params.registeredAccounts.some((acc) => {
    if (acc === activeAccount) return false;
    return acc.email.trim().toLowerCase() === cleanNewEmail;
  });

  if (hasCollision) {
    throw new Error('EMAIL_ALREADY_EXISTS');
  }

  const updatedAccounts = activeAccount
    ? params.registeredAccounts.map((acc) =>
        acc === activeAccount ? { ...acc, email: cleanNewEmail } : acc
      )
    : params.registeredAccounts;

  return {
    updatedEmail: cleanNewEmail,
    updatedAccounts,
  };
}

export function validateAndPrepareLocalPasswordChange(params: {
  currentUserId: string | null | undefined;
  currentEmail: string | null | undefined;
  currentPassword: string;
  newPassword: string;
  registeredAccounts: LocalRegisteredAccount[];
}): {
  updatedAccounts: LocalRegisteredAccount[];
} {
  if (isDemoUserId(params.currentUserId)) {
    throw new Error('DEMO_ACCOUNT_IMMUTABLE');
  }

  if (params.newPassword.length < 6) {
    throw new Error('PASSWORD_TOO_SHORT');
  }

  const activeAccount = findLocalAccount(
    params.registeredAccounts,
    params.currentUserId,
    params.currentEmail
  );

  if (activeAccount?.password && activeAccount.password !== params.currentPassword) {
    throw new Error('WRONG_CURRENT_PASSWORD');
  }

  const updatedAccounts = activeAccount
    ? params.registeredAccounts.map((acc) =>
        acc === activeAccount ? { ...acc, password: params.newPassword } : acc
      )
    : params.registeredAccounts;

  return {
    updatedAccounts,
  };
}

export function buildAccountBackupPayload(params: {
  userId: string;
  email: string;
  profile: WorkerProfile;
  attendance: AttendanceRecord[];
  overtime: OvertimeRecord[];
  leaves: LeaveRequest[];
  paySlips: PaySlip[];
  holidayCompensationTarget: number;
  notificationPrefs: NotificationPreferences;
  exportedAt?: string;
}): AccountBackupPayload {
  return {
    app: 'BetonHisab',
    version: 1,
    exportedAt: params.exportedAt ?? new Date().toISOString(),
    account: {
      id: params.userId,
      email: params.email,
      role: 'worker',
    },
    profile: params.profile,
    attendance: params.attendance,
    overtime: params.overtime,
    leaves: params.leaves,
    paySlips: params.paySlips,
    holidayCompensationTarget: params.holidayCompensationTarget,
    notificationPrefs: params.notificationPrefs,
  };
}

export function formatBackupFilename(dateIso: string): string {
  const safeDate = dateIso.replace(/[^0-9-]/g, '').slice(0, 10) || 'backup';
  return `BetonHisab_Backup_${safeDate}.json`;
}
