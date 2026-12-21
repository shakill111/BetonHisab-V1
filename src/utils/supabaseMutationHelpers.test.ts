import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { DEMO_WORKER_ID, canMutateSupabaseForUser } from './authSessionHelpers';
import {
  MutationError,
  assertSupabaseSuccess,
  canSavePaySlipForMonth,
  classifySupabaseError,
  createInFlightMutationGuard,
  executeOptimisticWithRollback,
  getLocalizedMutationErrorKey,
  isSchemaColumnFallbackError,
} from './supabaseMutationHelpers';

describe('supabaseMutationHelpers — error inspection & classification', () => {
  it('never treats a resolved Supabase insert { error } response as success', () => {
    assert.throws(
      () =>
        assertSupabaseSuccess(
          { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } },
          'Insert failed',
          'common.saveFailed'
        ),
      (err: unknown) =>
        err instanceof MutationError &&
        err.kind === 'constraint' &&
        err.i18nKey === 'common.duplicateOrConflict'
    );
  });

  it('never treats a resolved Supabase update { error } response as success', () => {
    assert.throws(
      () =>
        assertSupabaseSuccess(
          { data: null, error: { code: '42501', message: 'new row violates row-level security policy' } },
          'Update failed',
          'common.saveFailed'
        ),
      (err: unknown) =>
        err instanceof MutationError &&
        err.kind === 'authorization' &&
        err.i18nKey === 'common.permissionDenied'
    );
  });

  it('never treats a resolved Supabase delete { error } response as success', () => {
    assert.throws(
      () =>
        assertSupabaseSuccess(
          { data: null, error: { code: '500', message: 'internal delete failure' } },
          'Delete failed',
          'common.deleteFailed'
        ),
      (err: unknown) =>
        err instanceof MutationError &&
        err.kind === 'unexpected' &&
        err.i18nKey === 'common.deleteFailed'
    );
  });

  it('returns data on successful responses and undefined for empty responses', () => {
    assert.deepEqual(
      assertSupabaseSuccess({ data: { id: 'row-1' }, error: null }, 'Failed'),
      { id: 'row-1' }
    );
    assert.equal(assertSupabaseSuccess(null, 'Failed'), undefined);
    assert.equal(assertSupabaseSuccess(undefined, 'Failed'), undefined);
  });

  it('classifies locked payslip, auth, constraint, validation, network, and unexpected errors', () => {
    const locked = classifySupabaseError({
      code: '42501',
      message: 'LOCKED_PAYSLIP_IMMUTABLE: Locked payslips cannot be modified or unlocked.',
    });
    assert.equal(locked.kind, 'locked_payslip');
    assert.equal(locked.isLockedPayslip, true);
    assert.equal(locked.i18nKey, 'common.lockedPayslipError');

    const auth = classifySupabaseError({ code: 'PGRST301', status: 401, message: 'JWT expired' });
    assert.equal(auth.kind, 'authorization');
    assert.equal(auth.i18nKey, 'common.permissionDenied');

    const conflict = classifySupabaseError({ code: '23505', status: 409, message: 'already exists' });
    assert.equal(conflict.kind, 'constraint');
    assert.equal(conflict.i18nKey, 'common.duplicateOrConflict');

    const validation = classifySupabaseError({ code: '22P02', message: 'invalid input syntax for type date' });
    assert.equal(validation.kind, 'validation');
    assert.equal(validation.i18nKey, 'common.validationFailed');

    const network = classifySupabaseError(new Error('TypeError: Failed to fetch'));
    assert.equal(network.kind, 'network');
    assert.equal(network.i18nKey, 'common.networkError');

    const unexpected = classifySupabaseError({ message: 'weird backend failure' }, 'Oops', 'common.deleteFailed');
    assert.equal(unexpected.kind, 'unexpected');
    assert.equal(unexpected.i18nKey, 'common.deleteFailed');
    assert.equal(getLocalizedMutationErrorKey({ message: 'weird backend failure' }, 'common.deleteFailed'), 'common.deleteFailed');
  });

  it('redacts accidental Bearer tokens and JWTs from error messages', () => {
    const fakeJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
    const classified = classifySupabaseError({
      message: `Auth failed with Bearer super_secret_token_123 and ${fakeJwt}`,
    });
    assert.equal(classified.message.includes('super_secret_token_123'), false);
    assert.equal(classified.message.includes(fakeJwt), false);
    assert.equal(classified.message.includes('[redacted]'), true);
    assert.equal(classified.message.includes('[redacted-token]'), true);
  });

  it('detects schema-cache column fallback errors without matching unrelated DB errors', () => {
    assert.equal(isSchemaColumnFallbackError({ code: 'PGRST204', message: 'missing column' }), true);
    assert.equal(isSchemaColumnFallbackError({ code: '42703', message: 'column foo does not exist' }), true);
    assert.equal(isSchemaColumnFallbackError({ message: "Could not find the 'gender' column in schema cache" }), true);
    assert.equal(isSchemaColumnFallbackError({ code: '42501', message: 'permission denied' }), false);
    assert.equal(isSchemaColumnFallbackError({ code: '23505', message: 'duplicate key value' }), false);
  });
});

describe('supabaseMutationHelpers — optimistic rollback & auth epoch safety', () => {
  it('commits optimistic change without rollback when remote write succeeds', async () => {
    let value = 'en';
    let rolledBack = false;
    let errorCalled = false;

    const result = await executeOptimisticWithRollback({
      getEpoch: () => 1,
      applyOptimistic: () => {
        value = 'bn';
      },
      rollback: () => {
        rolledBack = true;
        value = 'en';
      },
      remoteWrite: async () => ({ error: null }),
      onError: () => {
        errorCalled = true;
      },
    });

    assert.equal(result.ok, true);
    assert.equal(value, 'bn');
    assert.equal(rolledBack, false);
    assert.equal(errorCalled, false);
  });

  it('rolls back local state and notifies error when remote write returns { error }', async () => {
    let items = [{ id: 'n-1', is_read: false }];
    let capturedKind = '';

    const result = await executeOptimisticWithRollback({
      getEpoch: () => 5,
      applyOptimistic: () => {
        items = items.map((n) => ({ ...n, is_read: true }));
      },
      rollback: () => {
        items = [{ id: 'n-1', is_read: false }];
      },
      remoteWrite: async () => ({
        error: { code: '42501', message: 'row-level security policy violation' },
      }),
      onError: (err) => {
        capturedKind = err.kind;
      },
    });

    assert.equal(result.ok, false);
    assert.equal(capturedKind, 'authorization');
    assert.deepEqual(items, [{ id: 'n-1', is_read: false }]);
  });

  it('rolls back failed delete so original record stays intact', async () => {
    const original = [{ id: 'att-1', date: '2026-12-20' }];
    let records = [...original];
    let errorKey = '';

    const result = await executeOptimisticWithRollback({
      getEpoch: () => 2,
      applyOptimistic: () => {
        records = [];
      },
      rollback: () => {
        records = [...original];
      },
      remoteWrite: async () => {
        throw new Error('Failed to fetch');
      },
      onError: (err) => {
        errorKey = err.i18nKey;
      },
      fallbackI18nKey: 'common.deleteFailed',
    });

    assert.equal(result.ok, false);
    assert.equal(errorKey, 'common.networkError');
    assert.deepEqual(records, original);
  });

  it('ignores stale-epoch success responses after account switch', async () => {
    let epoch = 10;
    let rolledBack = false;
    let errorCalled = false;

    const result = await executeOptimisticWithRollback({
      getEpoch: () => epoch,
      applyOptimistic: () => undefined,
      rollback: () => {
        rolledBack = true;
      },
      remoteWrite: async () => {
        epoch = 11; // User switched account / entered Demo Mode mid-flight
        return { error: null };
      },
      onError: () => {
        errorCalled = true;
      },
    });

    assert.equal(result.ok, false);
    assert.equal(result.stale, true);
    assert.equal(rolledBack, false);
    assert.equal(errorCalled, false);
  });

  it('does not roll back new account state when a stale-epoch mutation fails', async () => {
    let epoch = 20;
    let activeUserPrefs = { pushEnabled: true };
    let errorCalled = false;

    const result = await executeOptimisticWithRollback({
      getEpoch: () => epoch,
      applyOptimistic: () => undefined,
      rollback: () => {
        activeUserPrefs = { pushEnabled: false };
      },
      remoteWrite: async () => {
        epoch = 21; // Account switched before error arrived
        return { error: { code: '500', message: 'boom' } };
      },
      onError: () => {
        errorCalled = true;
      },
    });

    assert.equal(result.ok, false);
    assert.equal(result.stale, true);
    assert.equal(activeUserPrefs.pushEnabled, true);
    assert.equal(errorCalled, false);
  });
});

describe('supabaseMutationHelpers — duplicate guards, payslip lock & Demo isolation', () => {
  it('blocks duplicate concurrent mutations for the same key and releases lock in finally', async () => {
    const guard = createInFlightMutationGuard();
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let calls = 0;

    const p1 = guard.runExclusive('payslip:2026-12', async () => {
      calls += 1;
      await firstGate;
      throw new Error('simulated network failure');
    });

    assert.equal(guard.isBusy('payslip:2026-12'), true);
    assert.equal(guard.isBusy('payslip:2026-11'), false);

    // Concurrent duplicate for the same key is skipped
    const duplicate = await guard.runExclusive('payslip:2026-12', async () => {
      calls += 1;
      return 'dup';
    });
    assert.equal(duplicate.skipped, true);
    assert.equal(calls, 1);

    // Different key runs concurrently without blocking
    const other = await guard.runExclusive('payslip:2026-11', async () => 'ok');
    assert.equal(other.skipped, false);
    assert.equal(other.value, 'ok');

    // Release first call so it throws; lock must be freed in finally
    releaseFirst();
    await assert.rejects(p1, /simulated network failure/);
    assert.equal(guard.isBusy('payslip:2026-12'), false);

    // Retry succeeds cleanly without duplicate
    const retry = await guard.runExclusive('payslip:2026-12', async () => {
      calls += 1;
      return 'retried';
    });
    assert.equal(retry.skipped, false);
    assert.equal(retry.value, 'retried');
    assert.equal(calls, 2);
  });

  it('prevents re-saving or overwriting already-locked payslips while allowing unlocked or new months', () => {
    const slips = [
      { month_year: '2026-11', locked: true },
      { month_year: '2026-12', locked: false },
    ];
    assert.deepEqual(canSavePaySlipForMonth(slips, '2026-11'), {
      allowed: false,
      reason: 'already_locked',
    });
    assert.deepEqual(canSavePaySlipForMonth(slips, '2026-12'), { allowed: true });
    assert.deepEqual(canSavePaySlipForMonth(slips, '2027-01'), { allowed: true });
  });

  it('blocks Demo Mode and unconfigured clients from mutating Supabase', () => {
    const realUuid = '11111111-2222-4333-8444-555555555555';
    assert.equal(canMutateSupabaseForUser(DEMO_WORKER_ID, true), false);
    assert.equal(canMutateSupabaseForUser('demo-worker', true), false);
    assert.equal(canMutateSupabaseForUser(null, true), false);
    assert.equal(canMutateSupabaseForUser('local-user-123', true), false);
    assert.equal(canMutateSupabaseForUser(realUuid, false), false);
    assert.equal(canMutateSupabaseForUser(realUuid, true), true);
  });
});

describe('Phase 2 static SQL, source-safety & i18n parity checks', () => {
  it('verifies new migration enforces locked payslip immutability trigger and aligned RLS (static check only)', () => {
    const sqlPath = path.resolve(
      process.cwd(),
      'supabase/migrations/20261221_010_phase2_rls_and_payslip_immutability.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');

    assert.match(sql, /create or replace function public\.enforce_locked_payslip_immutability\(\)/i);
    assert.match(sql, /before update or delete on public\.pay_slips/i);
    assert.match(sql, /LOCKED_PAYSLIP_IMMUTABLE/);
    assert.match(sql, /PAYSLIP_OWNER_IMMUTABLE/);
    assert.match(sql, /errcode\s*=\s*'42501'/i);
    assert.match(sql, /alter table public\.pay_slips enable row level security/i);
    assert.match(sql, /using\s*\(\(auth\.uid\(\) = user_id or public\.is_admin\(\)\) and locked = false\)/i);

    // Ensure zero destructive operations or service_role leaks
    assert.doesNotMatch(sql, /\bdrop\s+table\b/i);
    assert.doesNotMatch(sql, /\btruncate\b/i);
    assert.doesNotMatch(sql, /\bdelete\s+from\b/i);
    assert.doesNotMatch(sql, /service_role/i);
  });

  it('preserves legitimate worker self-service public.leaves INSERT policy in migration 009', () => {
    const sqlPath = path.resolve(
      process.cwd(),
      'supabase/migrations/20261218_009_leave_and_holiday_management.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');
    assert.match(sql, /create policy\s+"Workers submit own leave requests"/i);
    assert.match(sql, /with check\s*\(\s*auth\.uid\(\)\s*=\s*user_id\s+or\s+public\.is_admin\(\)\s*\)/i);
  });

  it('ensures AppContext contains no silent .then(() => undefined) Supabase mutation swallows', () => {
    const appCtxPath = path.resolve(process.cwd(), 'src/context/AppContext.tsx');
    const src = fs.readFileSync(appCtxPath, 'utf8');
    assert.equal(src.includes('.then(() => undefined)'), false);
  });

  it('ensures all localized mutation error keys exist in both en.json and bn.json', () => {
    const en = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'src/i18n/en.json'), 'utf8'));
    const bn = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'src/i18n/bn.json'), 'utf8'));
    const requiredKeys = [
      'networkError',
      'saveFailed',
      'deleteFailed',
      'permissionDenied',
      'duplicateOrConflict',
      'validationFailed',
      'lockedPayslipError',
    ];
    for (const key of requiredKeys) {
      assert.equal(typeof en.common?.[key], 'string', `Missing en.common.${key}`);
      assert.equal(typeof bn.common?.[key], 'string', `Missing bn.common.${key}`);
      assert.ok(en.common[key].trim().length > 0, `Empty en.common.${key}`);
      assert.ok(bn.common[key].trim().length > 0, `Empty bn.common.${key}`);
    }
  });
});
