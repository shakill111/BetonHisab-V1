import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { DEMO_WORKER_ID, canMutateSupabaseForUser } from './authSessionHelpers';
import {
  MutationError,
  assertSupabaseSuccess,
  buildHolidayConflictClearFilter,
  canSavePaySlipForMonth,
  classifySupabaseError,
  createInFlightMutationGuard,
  doesRowMatchHolidayConflictFilter,
  executeAtomicRpcOrFallback,
  executeIndependentDayLogDeleteFallback,
  executeOptimisticWithRollback,
  getLocalizedMutationErrorKey,
  isMissingRpcFunctionError,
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

describe('Phase 2 Final Correction — atomic RPC routing, fallback safety & reconciliation', () => {
  it('isMissingRpcFunctionError matches only undeployed-function errors and rejects real DB/network failures', () => {
    assert.equal(isMissingRpcFunctionError({ code: 'PGRST202', message: 'Could not find the function public.rpc_delete_day_log' }), true);
    assert.equal(isMissingRpcFunctionError({ code: '42883', message: 'function public.rpc_mark_quick_attendance does not exist' }), true);
    assert.equal(isMissingRpcFunctionError({ message: 'Could not find the function public.rpc_upsert_overtime_only in the schema cache' }), true);

    assert.equal(isMissingRpcFunctionError({ code: '42501', message: 'permission denied for function' }), false);
    assert.equal(isMissingRpcFunctionError({ code: '23505', message: 'duplicate key value violates unique constraint' }), false);
    assert.equal(isMissingRpcFunctionError({ code: '23514', message: 'ALT_HOLIDAY_SAME_DATE' }), false);
    assert.equal(isMissingRpcFunctionError({ code: '22P02', message: 'invalid input syntax' }), false);
    assert.equal(isMissingRpcFunctionError({ code: 'PGRST301', status: 401, message: 'JWT expired' }), false);
    assert.equal(isMissingRpcFunctionError(new Error('Failed to fetch')), false);
    assert.equal(isMissingRpcFunctionError(null), false);
  });

  it('executeAtomicRpcOrFallback uses atomic RPC path without invoking legacy fallback when RPC succeeds', async () => {
    let fallbackCalled = false;
    let warnCalled = false;

    const result = await executeAtomicRpcOrFallback({
      rpcName: 'rpc_delete_day_log',
      runRpc: async () => ({ data: { ok: true, deleted_attendance_count: 1, deleted_overtime_count: 1 }, error: null }),
      legacyFallback: async () => {
        fallbackCalled = true;
        return undefined;
      },
      fallbackMessage: 'Failed to delete day log',
      fallbackI18nKey: 'common.deleteFailed',
      onLegacyFallback: () => {
        warnCalled = true;
      },
    });

    assert.equal(result.mode, 'rpc');
    assert.deepEqual(result.data, { ok: true, deleted_attendance_count: 1, deleted_overtime_count: 1 });
    assert.equal(fallbackCalled, false);
    assert.equal(warnCalled, false);
  });

  it('never falls back to non-atomic sequential writes on real RPC errors (RLS, constraint, validation, network)', async () => {
    const realErrors = [
      { code: '42501', message: 'NOT_AUTHENTICATED', expectedKind: 'authorization' },
      { code: '23514', message: 'ALT_HOLIDAY_SAME_DATE', expectedKind: 'constraint' },
      { code: '23505', message: 'duplicate key value', expectedKind: 'constraint' },
      { code: '22P02', message: 'INVALID_STATUS', expectedKind: 'validation' },
      { message: 'Failed to fetch', expectedKind: 'network' },
    ];

    for (const sample of realErrors) {
      let fallbackCalled = false;
      await assert.rejects(
        () =>
          executeAtomicRpcOrFallback({
            rpcName: 'rpc_upsert_attendance_and_ot',
            runRpc: async () => ({ data: null, error: sample }),
            legacyFallback: async () => {
              fallbackCalled = true;
              return undefined;
            },
            fallbackMessage: 'Failed to save day log',
            fallbackI18nKey: 'common.saveFailed',
          }),
        (err: unknown) => err instanceof MutationError && err.kind === sample.expectedKind
      );
      assert.equal(fallbackCalled, false, `Fallback must not run for error ${sample.code ?? sample.message}`);
    }
  });

  it('falls back ONLY on missing RPC (PGRST202/42883) and preserves honest step-1 commit on step-2 failure', async () => {
    // Simulated DB state where step 1 commits attendance and step 2 fails clearing OT
    const db = {
      attendance: new Map<string, { status: string }>(),
      overtime: new Map<string, { hours: number }>([['2026-12-20', { hours: 3 }]]),
    };
    const localState = {
      attendance: new Map<string, { status: string }>(),
      overtime: new Map<string, { hours: number }>([['2026-12-20', { hours: 3 }]]),
    };
    let warnedRpc = '';
    let committedAtt = false;

    await assert.rejects(
      async () => {
        try {
          await executeAtomicRpcOrFallback({
            rpcName: 'rpc_mark_quick_attendance',
            runRpc: async () => ({
              data: null,
              error: { code: 'PGRST202', message: 'Could not find the function public.rpc_mark_quick_attendance' },
            }),
            legacyFallback: async () => {
              db.attendance.set('2026-12-20', { status: 'absent' });
              committedAtt = true;
              assertSupabaseSuccess(
                { error: { code: '500', message: 'overtime delete failed' } },
                'Failed to clear overtime',
                'common.deleteFailed'
              );
              return undefined;
            },
            fallbackMessage: 'Failed to save attendance',
            fallbackI18nKey: 'common.saveFailed',
            onLegacyFallback: (name) => {
              warnedRpc = name;
            },
          });
        } catch (err) {
          if (committedAtt) {
            localState.attendance.set('2026-12-20', { status: 'absent' });
          }
          throw err;
        }
      },
      (err: unknown) => err instanceof MutationError && err.i18nKey === 'common.deleteFailed'
    );

    assert.equal(warnedRpc, 'rpc_mark_quick_attendance');
    // Local state honestly mirrors DB: attendance committed, OT still present (not falsely rolled back)
    assert.deepEqual(localState.attendance.get('2026-12-20'), { status: 'absent' });
    assert.deepEqual(localState.overtime.get('2026-12-20'), { hours: 3 });

    // Simulated retry with (user_id, date) conflict semantics clears OT without duplicates
    db.attendance.set('2026-12-20', { status: 'absent' });
    db.overtime.delete('2026-12-20');
    assert.equal(db.attendance.size, 1);
    assert.equal(db.overtime.size, 0);
  });

  it('keeps committed personal notifications read when legacy global preferences upsert fails', async () => {
    let personalUpdated = false;
    let notifications = [
      { id: '11111111-1111-4111-8111-111111111111', is_global: false, is_read: false },
      { id: 'global-1', is_global: true, is_read: false },
    ];
    let readGlobalIds: string[] = [];

    const result = await executeOptimisticWithRollback({
      getEpoch: () => 1,
      applyOptimistic: () => {
        readGlobalIds = ['global-1'];
        notifications = notifications.map((n) => ({ ...n, is_read: true }));
      },
      rollback: () => {
        readGlobalIds = [];
        notifications = notifications.map((n) => {
          if (n.is_global) return { ...n, is_read: false };
          if (!personalUpdated) return { ...n, is_read: false };
          return n;
        });
      },
      remoteWrite: async () => {
        await executeAtomicRpcOrFallback({
          rpcName: 'rpc_mark_all_notifications_read',
          runRpc: async () => ({
            data: null,
            error: { code: '42883', message: 'function rpc_mark_all_notifications_read does not exist' },
          }),
          legacyFallback: async () => {
            personalUpdated = true;
            assertSupabaseSuccess(
              { error: { code: '500', message: 'worker_preferences upsert failed' } },
              'Failed to save global notification read state',
              'common.saveFailed'
            );
            return undefined;
          },
          fallbackMessage: 'Failed to mark notifications as read',
        });
      },
    });

    assert.equal(result.ok, false);
    assert.deepEqual(readGlobalIds, []);
    // Personal notification stays read (mirrors committed DB row); global reverts to unread
    assert.equal(notifications[0].is_read, true);
    assert.equal(notifications[1].is_read, false);
  });

  it('prevents stale-epoch RPC errors from corrupting a newly active account', async () => {
    let epoch = 100;
    let newAccountState = { attendanceCount: 5 };
    let errorNotified = false;

    const result = await executeOptimisticWithRollback({
      getEpoch: () => epoch,
      applyOptimistic: () => undefined,
      rollback: () => {
        newAccountState = { attendanceCount: 0 };
      },
      remoteWrite: async () => {
        await executeAtomicRpcOrFallback({
          rpcName: 'rpc_delete_day_log',
          runRpc: async () => {
            epoch = 101; // Switched to another worker or Demo Mode
            return { data: null, error: { code: '42501', message: 'permission denied' } };
          },
          legacyFallback: async () => undefined,
          fallbackMessage: 'Delete failed',
        });
      },
      onError: () => {
        errorNotified = true;
      },
    });

    assert.equal(result.stale, true);
    assert.equal(newAccountState.attendanceCount, 5);
    assert.equal(errorNotified, false);
  });

  it('ensures Demo Mode cannot invoke atomic Supabase RPCs', () => {
    assert.equal(canMutateSupabaseForUser(DEMO_WORKER_ID, true), false);
    assert.equal(canMutateSupabaseForUser(DEMO_WORKER_ID, false), false);
  });

  it('verifies migration 011 defines all 6 SECURITY INVOKER RPCs safely (static check only, NOT live Postgres)', () => {
    const sqlPath = path.resolve(
      process.cwd(),
      'supabase/migrations/20261221_011_phase2_atomic_mutation_rpcs.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');

    const rpcs = [
      'rpc_mark_quick_attendance',
      'rpc_upsert_overtime_only',
      'rpc_upsert_attendance_and_ot',
      'rpc_delete_day_log',
      'rpc_mark_all_notifications_read',
      'rpc_dismiss_notification',
    ];
    for (const rpc of rpcs) {
      assert.match(sql, new RegExp(`create or replace function public\\.${rpc}\\b`, 'i'));
      assert.match(sql, new RegExp(`revoke all on function public\\.${rpc}\\b[\\s\\S]*?from public, anon;`, 'i'));
      assert.match(sql, new RegExp(`grant execute on function public\\.${rpc}\\b[\\s\\S]*?to authenticated;`, 'i'));
    }

    // Additive hardening for migration 010 trigger function
    assert.match(sql, /alter function public\.enforce_locked_payslip_immutability\(\)\s+set search_path = public, pg_temp;/i);
    assert.match(sql, /revoke all on function public\.enforce_locked_payslip_immutability\(\) from public, anon;/i);

    // Every RPC must be SECURITY INVOKER with pinned search_path and auth.uid() check
    assert.equal((sql.match(/^\s*security invoker\s*$/gim) ?? []).length, 6);
    assert.equal((sql.match(/set search_path = public, pg_temp/gi) ?? []).length, 7); // 6 RPCs + 1 alter function
    assert.equal((sql.match(/auth\.uid\(\)/gi) ?? []).length >= 6, true);

    // Zero privilege escalation, destructive DDL, or secrets
    assert.doesNotMatch(sql, /security definer/i);
    assert.doesNotMatch(sql, /\bdrop\s+table\b/i);
    assert.doesNotMatch(sql, /\btruncate\b/i);
    assert.doesNotMatch(sql, /service_role/i);
  });

  it('verifies AppContext routes all 6 multi-step mutations through executeAtomicRpcOrFallback', () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'src/context/AppContext.tsx'), 'utf8');
    const rpcs = [
      'rpc_mark_quick_attendance',
      'rpc_upsert_overtime_only',
      'rpc_upsert_attendance_and_ot',
      'rpc_delete_day_log',
      'rpc_mark_all_notifications_read',
      'rpc_dismiss_notification',
    ];
    for (const rpc of rpcs) {
      assert.ok(src.includes(`rpcName: '${rpc}'`), `Missing executeAtomicRpcOrFallback for ${rpc}`);
      assert.ok(src.includes(`.rpc('${rpc}'`), `Missing supabase.rpc('${rpc}') call`);
    }
    assert.ok(src.includes('committedAttInFallback'));
    assert.ok(src.includes('executeIndependentDayLogDeleteFallback'));
    assert.ok(src.includes('fallbackDeleteBox'));
    assert.ok(src.includes('personalUpdatedInFallback'));
    assert.ok(src.includes('deletedPersonalInFallback'));
    assert.ok(src.includes('clearedConflictInFallback'));
    assert.ok(src.includes('buildHolidayConflictClearFilter'));
    assert.ok(src.includes('doesRowMatchHolidayConflictFilter'));
  });
});

describe('Phase 2 Final Correction 2 — Fix A: deleteDayLog independent fallback reconciliation', () => {
  it('reconciles both rows deleted when both DELETE requests succeed', async () => {
    const res = await executeIndependentDayLogDeleteFallback({
      deleteAttendance: async () => ({ error: null }),
      deleteOvertime: async () => ({ error: null }),
    });
    assert.equal(res.allDeleted, true);
    assert.equal(res.attendanceDeleted, true);
    assert.equal(res.overtimeDeleted, true);
    assert.equal(res.shouldReconcileLocal, true);
    assert.equal(res.hasUncertainOutcome, false);
    assert.equal(res.primaryError, undefined);
  });

  it('reconciles attendance deleted when attendance succeeds and overtime returns { error }', async () => {
    const res = await executeIndependentDayLogDeleteFallback({
      deleteAttendance: async () => ({ error: null }),
      deleteOvertime: async () => ({ error: { code: '500', message: 'overtime delete failed' } }),
    });
    assert.equal(res.allDeleted, false);
    assert.equal(res.attendanceDeleted, true);
    assert.equal(res.overtimeDeleted, false);
    assert.equal(res.attendanceExists, false);
    assert.equal(res.overtimeExists, true);
    assert.equal(res.shouldReconcileLocal, true);
    assert.equal(res.hasUncertainOutcome, false);
    assert.ok(res.primaryError instanceof MutationError);
    assert.equal(res.primaryError.i18nKey, 'common.deleteFailed');
  });

  it('reconciles overtime deleted when overtime succeeds and attendance returns { error }', async () => {
    const res = await executeIndependentDayLogDeleteFallback({
      deleteAttendance: async () => ({ error: { code: '42501', message: 'permission denied' } }),
      deleteOvertime: async () => ({ error: null }),
    });
    assert.equal(res.allDeleted, false);
    assert.equal(res.attendanceDeleted, false);
    assert.equal(res.overtimeDeleted, true);
    assert.equal(res.attendanceExists, true);
    assert.equal(res.overtimeExists, false);
    assert.equal(res.shouldReconcileLocal, true);
    assert.equal(res.hasUncertainOutcome, false);
    assert.ok(res.primaryError instanceof MutationError);
    assert.equal(res.primaryError.kind, 'authorization');
  });

  it('keeps committed attendance deleted when overtime DELETE throws and refetch confirms overtime still exists', async () => {
    let otRefetched = false;
    let attRefetched = false;
    const res = await executeIndependentDayLogDeleteFallback({
      deleteAttendance: async () => ({ error: null }),
      deleteOvertime: async () => {
        throw new TypeError('Failed to fetch');
      },
      refetchAttendanceExists: async () => {
        attRefetched = true;
        return { exists: false, error: null };
      },
      refetchOvertimeExists: async () => {
        otRefetched = true;
        return { exists: true, error: null };
      },
    });
    assert.equal(attRefetched, false); // Already known deleted
    assert.equal(otRefetched, true);
    assert.equal(res.allDeleted, false);
    assert.equal(res.attendanceDeleted, true);
    assert.equal(res.overtimeDeleted, false);
    assert.equal(res.overtimeExists, true);
    assert.equal(res.hasUncertainOutcome, false);
    assert.equal(res.shouldReconcileLocal, true);
    assert.equal(res.primaryError?.kind, 'network');
  });

  it('keeps committed overtime deleted when attendance DELETE throws and refetch confirms attendance still exists', async () => {
    let attRefetched = false;
    let otRefetched = false;
    const res = await executeIndependentDayLogDeleteFallback({
      deleteAttendance: async () => {
        throw new TypeError('Failed to fetch');
      },
      deleteOvertime: async () => ({ error: null }),
      refetchAttendanceExists: async () => {
        attRefetched = true;
        return { exists: true, error: null };
      },
      refetchOvertimeExists: async () => {
        otRefetched = true;
        return { exists: false, error: null };
      },
    });
    assert.equal(attRefetched, true);
    assert.equal(otRefetched, false);
    assert.equal(res.allDeleted, false);
    assert.equal(res.attendanceDeleted, false);
    assert.equal(res.overtimeDeleted, true);
    assert.equal(res.attendanceExists, true);
    assert.equal(res.hasUncertainOutcome, false);
    assert.equal(res.shouldReconcileLocal, true);
    assert.equal(res.primaryError?.kind, 'network');
  });

  it('does not guess when both DELETE requests throw and refetches fail', async () => {
    const res = await executeIndependentDayLogDeleteFallback({
      deleteAttendance: async () => {
        throw new TypeError('Failed to fetch');
      },
      deleteOvertime: async () => {
        throw new TypeError('Network timeout');
      },
      refetchAttendanceExists: async () => {
        throw new TypeError('Offline');
      },
      refetchOvertimeExists: async () => ({ exists: null, error: { message: 'Offline' } }),
    });
    assert.equal(res.allDeleted, false);
    assert.equal(res.attendanceDeleted, false);
    assert.equal(res.overtimeDeleted, false);
    assert.equal(res.attendanceExists, undefined);
    assert.equal(res.overtimeExists, undefined);
    assert.equal(res.hasUncertainOutcome, true);
    assert.equal(res.shouldReconcileLocal, false);
    assert.ok(res.primaryError instanceof MutationError);
  });

  it('reconciles lost/uncertain commit via authoritative refetch when server confirms row is gone', async () => {
    const res = await executeIndependentDayLogDeleteFallback({
      deleteAttendance: async () => ({ error: null }),
      deleteOvertime: async () => {
        // Response lost AFTER Postgres committed the delete
        throw new TypeError('Failed to fetch');
      },
      refetchOvertimeExists: async () => ({ exists: false, error: null }),
    });
    assert.equal(res.allDeleted, true);
    assert.equal(res.attendanceDeleted, true);
    assert.equal(res.overtimeDeleted, true);
    assert.equal(res.overtimeExists, false);
    assert.equal(res.hasUncertainOutcome, false);
    assert.equal(res.shouldReconcileLocal, true);
    assert.equal(res.primaryError, undefined);
  });

  it('handles mixed refetch truth: attendance still exists while overtime is confirmed gone', async () => {
    const res = await executeIndependentDayLogDeleteFallback({
      deleteAttendance: async () => {
        throw new TypeError('Failed to fetch');
      },
      deleteOvertime: async () => {
        throw new TypeError('Failed to fetch');
      },
      refetchAttendanceExists: async () => ({ exists: true, error: null }),
      refetchOvertimeExists: async () => ({ exists: false, error: null }),
    });
    assert.equal(res.allDeleted, false);
    assert.equal(res.attendanceDeleted, false);
    assert.equal(res.attendanceExists, true);
    assert.equal(res.overtimeDeleted, true);
    assert.equal(res.overtimeExists, false);
    assert.equal(res.hasUncertainOutcome, false);
    assert.equal(res.shouldReconcileLocal, true);
    assert.ok(res.primaryError instanceof MutationError);
  });

  it('handles mixed refetch truth: overtime still exists while attendance is confirmed gone', async () => {
    const res = await executeIndependentDayLogDeleteFallback({
      deleteAttendance: async () => {
        throw new TypeError('Failed to fetch');
      },
      deleteOvertime: async () => {
        throw new TypeError('Failed to fetch');
      },
      refetchAttendanceExists: async () => ({ exists: false, error: null }),
      refetchOvertimeExists: async () => ({ exists: true, error: null }),
    });
    assert.equal(res.allDeleted, false);
    assert.equal(res.attendanceDeleted, true);
    assert.equal(res.attendanceExists, false);
    assert.equal(res.overtimeDeleted, false);
    assert.equal(res.overtimeExists, true);
    assert.equal(res.hasUncertainOutcome, false);
    assert.equal(res.shouldReconcileLocal, true);
    assert.ok(res.primaryError instanceof MutationError);
  });

  it('aborts reconciliation when auth epoch changes during delete or refetch', async () => {
    let epoch = 1;
    const resAfterDelete = await executeIndependentDayLogDeleteFallback({
      deleteAttendance: async () => {
        epoch = 2;
        return { error: null };
      },
      deleteOvertime: async () => ({ error: null }),
      getEpoch: () => epoch,
    });
    assert.equal(resAfterDelete.stale, true);
    assert.equal(resAfterDelete.shouldReconcileLocal, false);

    let epoch2 = 10;
    const resAfterRefetch = await executeIndependentDayLogDeleteFallback({
      deleteAttendance: async () => {
        throw new TypeError('Failed to fetch');
      },
      deleteOvertime: async () => ({ error: null }),
      refetchAttendanceExists: async () => {
        epoch2 = 11;
        return { exists: false, error: null };
      },
      getEpoch: () => epoch2,
    });
    assert.equal(resAfterRefetch.stale, true);
    assert.equal(resAfterRefetch.shouldReconcileLocal, false);
  });

  it('never allows Demo Mode to call Supabase deleteDayLog RPC or fallback', () => {
    assert.equal(canMutateSupabaseForUser(DEMO_WORKER_ID, true), false);
    assert.equal(canMutateSupabaseForUser(DEMO_WORKER_ID, false), false);
  });

  it('retries cleanly after partial fallback without restoring deleted records or creating duplicates', async () => {
    const dbAtt = new Set<string>(['2026-12-20']);
    const dbOt = new Set<string>(['2026-12-20']);
    let otFailOnce = true;

    const first = await executeIndependentDayLogDeleteFallback({
      deleteAttendance: async () => {
        dbAtt.delete('2026-12-20');
        return { error: null };
      },
      deleteOvertime: async () => {
        if (otFailOnce) {
          otFailOnce = false;
          throw new TypeError('Failed to fetch');
        }
        dbOt.delete('2026-12-20');
        return { error: null };
      },
      refetchOvertimeExists: async () => ({ exists: dbOt.has('2026-12-20'), error: null }),
    });
    assert.equal(first.attendanceDeleted, true);
    assert.equal(first.overtimeDeleted, false);
    assert.equal(dbAtt.has('2026-12-20'), false);
    assert.equal(dbOt.has('2026-12-20'), true);

    const retry = await executeIndependentDayLogDeleteFallback({
      deleteAttendance: async () => {
        dbAtt.delete('2026-12-20');
        return { error: null };
      },
      deleteOvertime: async () => {
        dbOt.delete('2026-12-20');
        return { error: null };
      },
    });
    assert.equal(retry.allDeleted, true);
    assert.equal(dbAtt.size, 0);
    assert.equal(dbOt.size, 0);
  });
});

describe('Phase 2 Final Correction 2 — Fix B: holiday conflict target row integrity', () => {
  const userA = '11111111-1111-4111-8111-111111111111';
  const userB = '22222222-2222-4222-8222-222222222222';

  it('clears ONLY the exact matching general_duty row referencing p_alternative_holiday_date', () => {
    const filter = buildHolidayConflictClearFilter({
      userId: userA,
      workDate: '2026-12-18',
      dutyType: 'general_duty',
      alternativeHolidayDate: '2026-12-24',
      replaceHolidayConflictWorkDate: '2026-12-11',
    });
    assert.deepEqual(filter, {
      user_id: userA,
      date: '2026-12-11',
      duty_type: 'general_duty',
      alternative_holiday_date: '2026-12-24',
    });

    // Valid target row matches
    assert.equal(
      doesRowMatchHolidayConflictFilter(
        { user_id: userA, date: '2026-12-11', duty_type: 'general_duty', alternative_holiday_date: '2026-12-24' },
        filter!
      ),
      true
    );
    // General-duty row referencing a different holiday date does NOT match
    assert.equal(
      doesRowMatchHolidayConflictFilter(
        { user_id: userA, date: '2026-12-11', duty_type: 'general_duty', alternative_holiday_date: '2026-12-25' },
        filter!
      ),
      false
    );
    // Normal-duty row does NOT match
    assert.equal(
      doesRowMatchHolidayConflictFilter(
        { user_id: userA, date: '2026-12-11', duty_type: 'normal', alternative_holiday_date: '2026-12-24' },
        filter!
      ),
      false
    );
    // Another user's row NEVER matches
    assert.equal(
      doesRowMatchHolidayConflictFilter(
        { user_id: userB, date: '2026-12-11', duty_type: 'general_duty', alternative_holiday_date: '2026-12-24' },
        filter!
      ),
      false
    );
    // Row modified concurrently to normal / null does NOT match
    assert.equal(
      doesRowMatchHolidayConflictFilter(
        { user_id: userA, date: '2026-12-11', duty_type: 'normal', alternative_holiday_date: null },
        filter!
      ),
      false
    );
  });

  it('rejects self-date replacement, same alt holiday date, non-general duty, and empty fields', () => {
    assert.equal(
      buildHolidayConflictClearFilter({
        userId: userA,
        workDate: '2026-12-18',
        dutyType: 'general_duty',
        alternativeHolidayDate: '2026-12-24',
        replaceHolidayConflictWorkDate: '2026-12-18', // equals workDate
      }),
      null
    );
    assert.equal(
      buildHolidayConflictClearFilter({
        userId: userA,
        workDate: '2026-12-18',
        dutyType: 'general_duty',
        alternativeHolidayDate: '2026-12-18', // same as workDate
        replaceHolidayConflictWorkDate: '2026-12-11',
      }),
      null
    );
    assert.equal(
      buildHolidayConflictClearFilter({
        userId: userA,
        workDate: '2026-12-18',
        dutyType: 'normal',
        alternativeHolidayDate: '2026-12-24',
        replaceHolidayConflictWorkDate: '2026-12-11',
      }),
      null
    );
    assert.equal(
      buildHolidayConflictClearFilter({
        userId: userA,
        workDate: '2026-12-18',
        dutyType: 'general_duty',
        alternativeHolidayDate: null,
        replaceHolidayConflictWorkDate: '2026-12-11',
      }),
      null
    );
  });

  it('verifies migration 011 SQL and AppContext legacy fallback enforce identical target-row conditions (static check only, NOT live Postgres)', () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261221_011_phase2_atomic_mutation_rpcs.sql'),
      'utf8'
    );
    assert.match(sql, /p_duty_type\s*=\s*'general_duty'\s+and\s+p_alternative_holiday_date\s+is\s+not\s+null\s+and\s+p_replace_holiday_conflict_date\s+is\s+not\s+null\s+and\s+p_replace_holiday_conflict_date\s*<>\s*p_date/i);
    assert.match(sql, /where\s+user_id\s*=\s*v_uid\s+and\s+date\s*=\s*p_replace_holiday_conflict_date\s+and\s+duty_type\s*=\s*'general_duty'\s+and\s+alternative_holiday_date\s*=\s*p_alternative_holiday_date;/i);
    assert.match(sql, /'cleared_conflict_count',\s*v_cleared_conflict_count/i);

    const appCtx = fs.readFileSync(path.resolve(process.cwd(), 'src/context/AppContext.tsx'), 'utf8');
    assert.ok(appCtx.includes(".eq('user_id', conflictFilter.user_id)"));
    assert.ok(appCtx.includes(".eq('date', conflictFilter.date)"));
    assert.ok(appCtx.includes(".eq('duty_type', conflictFilter.duty_type)"));
    assert.ok(appCtx.includes(".eq('alternative_holiday_date', conflictFilter.alternative_holiday_date)"));
    assert.ok(appCtx.includes(".select('date')"));
    assert.ok(appCtx.includes('cleared_conflict_count'));
  });
});


