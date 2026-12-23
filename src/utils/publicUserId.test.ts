import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  DEMO_WORKER_ID,
  buildDemoSessionState,
  createDefaultPersistedState,
  sanitizeDemoSnapshot,
} from './authSessionHelpers';
import {
  fetchUserRowWithPublicIdFallback,
  isValidPublicUserId,
  normalizePublicUserId,
  resolveHydratedPublicUserId,
} from './publicUserId';

const REAL_UID_A = '11111111-1111-4111-8111-111111111111';
const REAL_UID_B = '22222222-2222-4222-8222-222222222222';

test('isValidPublicUserId accepts exactly 9 numeric digits and rejects invalid inputs', () => {
  assert.equal(isValidPublicUserId('123456789'), true);
  assert.equal(isValidPublicUserId('906626028'), true);
  assert.equal(isValidPublicUserId('000000001'), true);

  assert.equal(isValidPublicUserId('12345678'), false, '8 digits must be rejected');
  assert.equal(isValidPublicUserId('1234567890'), false, '10 digits must be rejected');
  assert.equal(isValidPublicUserId('12345678a'), false, 'alphabetic chars must be rejected');
  assert.equal(isValidPublicUserId('ABCDEFGHI'), false, 'letters must be rejected');
  assert.equal(isValidPublicUserId(''), false, 'empty string must be rejected');
  assert.equal(isValidPublicUserId(' 123456789 '), false, 'whitespace must be rejected');
  assert.equal(isValidPublicUserId(REAL_UID_A), false, 'Supabase UUID must be rejected');
  assert.equal(isValidPublicUserId('DKL-2024-4082'), false, 'factory worker_id must be rejected');
  assert.equal(isValidPublicUserId(null), false);
  assert.equal(isValidPublicUserId(undefined), false);
  assert.equal(isValidPublicUserId(123456789), false, 'numeric primitive must be rejected');
});

test('normalizePublicUserId protects Demo Mode, UUID, and factory worker_id boundaries', () => {
  assert.equal(
    normalizePublicUserId('906626028', { isDemo: true }),
    null,
    'Demo user must never receive a real public_user_id'
  );
  assert.equal(
    normalizePublicUserId(REAL_UID_A, { isDemo: false, supabaseUserId: REAL_UID_A }),
    null
  );
  assert.equal(
    normalizePublicUserId('123456789', { isDemo: false, workerId: '123456789' }),
    null,
    'factory worker_id must never be treated as public_user_id'
  );
  assert.equal(
    normalizePublicUserId('906626028', {
      isDemo: false,
      supabaseUserId: REAL_UID_A,
      workerId: 'DKL-2024-4082',
    }),
    '906626028'
  );
});

test('resolveHydratedPublicUserId preserves valid existing ID and blocks overwrite', () => {
  assert.equal(
    resolveHydratedPublicUserId({
      isDemo: false,
      supabaseUserId: REAL_UID_A,
      existingLocalId: '906626028',
      dbPublicUserId: '295759675',
      untrustedMetadataId: '584893322',
    }),
    '906626028',
    'existing valid immutable ID must not be overwritten during same-user hydration'
  );
});

test('resolveHydratedPublicUserId prefers DB ID over untrusted metadata when local cache is empty', () => {
  assert.equal(
    resolveHydratedPublicUserId({
      isDemo: false,
      supabaseUserId: REAL_UID_A,
      existingLocalId: null,
      dbPublicUserId: '295759675',
      untrustedMetadataId: '999999999',
    }),
    '295759675'
  );

  assert.equal(
    resolveHydratedPublicUserId({
      isDemo: false,
      supabaseUserId: REAL_UID_A,
      existingLocalId: undefined,
      dbPublicUserId: null,
      untrustedMetadataId: '999999999',
    }),
    null,
    'untrusted metadata must never supply a public_user_id when DB value is absent'
  );
});

test('resolveHydratedPublicUserId handles legacy cache, account switch, and Demo Mode safely', () => {
  // Legacy local session without public_user_id hydrates cleanly from DB
  assert.equal(
    resolveHydratedPublicUserId({
      isDemo: false,
      supabaseUserId: REAL_UID_A,
      existingLocalId: undefined,
      dbPublicUserId: '874026969',
    }),
    '874026969'
  );

  // Account switch passes existingLocalId: null so user B never inherits user A's ID
  assert.equal(
    resolveHydratedPublicUserId({
      isDemo: false,
      supabaseUserId: REAL_UID_B,
      existingLocalId: null,
      dbPublicUserId: '263160616',
    }),
    '263160616'
  );

  // Demo Mode always returns null even if tampered values exist
  assert.equal(
    resolveHydratedPublicUserId({
      isDemo: true,
      supabaseUserId: DEMO_WORKER_ID,
      existingLocalId: '906626028',
      dbPublicUserId: '295759675',
      untrustedMetadataId: '584893322',
    }),
    null
  );
});

test('fetchUserRowWithPublicIdFallback falls back gracefully when public_user_id column is missing', async () => {
  const seenColumns: string[] = [];
  const res = await fetchUserRowWithPublicIdFallback(
    {
      selectUserRow: async (columns) => {
        seenColumns.push(columns);
        if (columns.includes('public_user_id')) {
          return {
            data: null,
            error: { code: '42703', message: 'column users.public_user_id does not exist' },
          };
        }
        return {
          data: { role: 'worker', is_banned: false, language_pref: 'bn' },
          error: null,
        };
      },
    },
    REAL_UID_A
  );

  assert.deepEqual(seenColumns, [
    'role, is_banned, language_pref, public_user_id',
    'role, is_banned, language_pref',
  ]);
  assert.equal(res.publicUserIdColumnMissing, true);
  assert.equal(res.error, null);
  assert.equal(res.userRow?.public_user_id, null);
  assert.equal(res.userRow?.language_pref, 'bn');
});

test('fetchUserRowWithPublicIdFallback returns authoritative DB ID and never falls back on permission errors', async () => {
  const ok = await fetchUserRowWithPublicIdFallback(
    {
      selectUserRow: async () => ({
        data: { role: 'worker', is_banned: false, language_pref: 'en', public_user_id: '552294263' },
        error: null,
      }),
    },
    REAL_UID_A
  );
  assert.equal(ok.publicUserIdColumnMissing, false);
  assert.equal(ok.userRow?.public_user_id, '552294263');

  let calls = 0;
  const denied = await fetchUserRowWithPublicIdFallback(
    {
      selectUserRow: async () => {
        calls += 1;
        return {
          data: null,
          error: { code: '42501', message: 'permission denied for table users' },
        };
      },
    },
    REAL_UID_A
  );
  assert.equal(calls, 1, 'must not fall back on real permission errors');
  assert.equal(denied.publicUserIdColumnMissing, false);
  assert.equal(denied.error?.code, '42501');
});

test('Demo Mode state builders and sanitizer always force public_user_id to null', () => {
  const base = createDefaultPersistedState();
  const demo = buildDemoSessionState(base, 'bn', '2026-12', '2026-12-22');
  assert.equal(demo.user?.id, DEMO_WORKER_ID);
  assert.equal(demo.user?.public_user_id, null);

  const tampered = {
    ...demo,
    user: {
      ...demo.user!,
      public_user_id: '906626028',
    },
  };
  const sanitized = sanitizeDemoSnapshot(tampered, base, 'bn', '2026-12', '2026-12-22');
  assert.equal(sanitized.user?.public_user_id, null);
});

test('Phase 2 migration SQL enforces strict owner-only policies and immutable 9-digit public_user_id', () => {
  const migrationPath = path.resolve(
    process.cwd(),
    'supabase/migrations/20261223_012_phase2_public_user_id_and_strict_owner_rls.sql'
  );
  const sql = fs.readFileSync(migrationPath, 'utf8');

  // Must not contain any `or public.is_admin()` inside CREATE POLICY statements
  const createPolicyBlocks = sql.split(/create policy/i).slice(1);
  assert.ok(createPolicyBlocks.length >= 40, 'expected strict policies for all 12 personal tables');
  for (const block of createPolicyBlocks) {
    const stmt = block.split(';')[0];
    assert.equal(
      /is_admin\s*\(/i.test(stmt),
      false,
      `Policy statement must not reference is_admin(): ${stmt.slice(0, 100)}`
    );
  }

  // Must drop known live policy names so permissive OR logic cannot retain bypasses
  const requiredLiveDrops = [
    'users_select_self_or_admin',
    'users_update_self_or_admin',
    'users_delete_admin',
    'profiles_select_self',
    'worker_preferences_all_self',
    'attendance_owner_all',
    'overtime_owner_all',
    'payslips_select_owner',
    'payslips_update_unlocked_owner',
    'payslips_delete_unlocked_owner',
    'leaves_owner_all',
    'notifications_select_owner_or_global',
    'notifications_insert_owner_or_admin',
    'notifications_update_owner_or_admin',
    'notifications_delete_owner_or_admin',
    'leave_rules_owner_all',
    'leave_adjustments_owner_all',
    'holiday_events_owner_all',
    'leave_policy_owner_all',
  ];
  for (const policyName of requiredLiveDrops) {
    assert.ok(
      sql.includes(`drop policy if exists "${policyName}"`),
      `Missing DROP POLICY for live policy: ${policyName}`
    );
  }

  // Must keep public.is_admin() function intact for unrelated catalog policies
  assert.equal(/drop function.*is_admin/i.test(sql), false);

  // Must enforce 9-digit constraint, unique index, NOT NULL, and immutability triggers
  assert.ok(sql.includes("check (public_user_id ~ '^[0-9]{9}$')"));
  assert.ok(sql.includes('create unique index if not exists idx_users_public_user_id_unique'));
  assert.ok(sql.includes('alter column public_user_id set not null'));
  assert.ok(sql.includes('trg_users_assign_public_user_id'));
  assert.ok(sql.includes('trg_users_enforce_identity_guards'));

  // Must restore authoritative JWT email check + non-blank guard on users_insert_owner_strict
  const usersInsertMatch = sql.match(/create policy "users_insert_owner_strict"[\s\S]*?;/i);
  assert.ok(usersInsertMatch, 'users_insert_owner_strict policy must exist');
  assert.ok(
    usersInsertMatch[0].includes("lower(email) = lower(coalesce((select auth.jwt() ->> 'email'), ''))"),
    'users_insert_owner_strict must verify JWT email'
  );
  assert.ok(
    usersInsertMatch[0].includes("btrim(email) <> ''"),
    'users_insert_owner_strict must reject blank email strings'
  );

  // Must NOT allow NULL-owner reads on leave_category_rules (user_id is NOT NULL)
  assert.ok(
    sql.includes('drop policy if exists "leave_rules_select_owner_or_shared_strict"'),
    'must drop previous leave_rules_select_owner_or_shared_strict policy for idempotency'
  );
  const leaveRulesSelectMatch = sql.match(/create policy "leave_rules_select_owner_strict"[\s\S]*?;/i);
  assert.ok(leaveRulesSelectMatch, 'leave_rules_select_owner_strict policy must exist');
  assert.equal(
    /user_id\s+is\s+null/i.test(leaveRulesSelectMatch[0]),
    false,
    'leave_rules_select_owner_strict must not include user_id is null'
  );

  // Must NOT rely on current_user inside SECURITY DEFINER triggers
  const assignFnMatch = sql.match(
    /create or replace function public\.assign_public_user_id_on_insert\(\)[\s\S]*?\$\$;/i
  );
  assert.ok(assignFnMatch, 'assign_public_user_id_on_insert must exist');
  assert.equal(
    /current_user\s+in\s*\(/i.test(assignFnMatch[0]),
    false,
    'assign_public_user_id_on_insert must not rely on current_user inside SECURITY DEFINER'
  );
  assert.ok(
    /begin\s+new\.public_user_id\s*:=\s*public\.generate_unique_public_user_id\(\);\s+return new;\s+end;/i.test(
      assignFnMatch[0]
    ),
    'assign_public_user_id_on_insert must unconditionally assign server-generated public_user_id'
  );

  const guardFnMatch = sql.match(
    /create or replace function public\.enforce_users_identity_guards\(\)[\s\S]*?\$\$;/i
  );
  assert.ok(guardFnMatch, 'enforce_users_identity_guards must exist');
  assert.equal(
    /current_user\s+in\s*\(/i.test(guardFnMatch[0]),
    false,
    'enforce_users_identity_guards must not rely on current_user inside SECURITY DEFINER'
  );
  assert.ok(
    guardFnMatch[0].includes("auth.jwt() ->> 'role'"),
    'enforce_users_identity_guards must check current JWT role claim via auth.jwt()'
  );
  assert.ok(
    guardFnMatch[0].includes("session_user in ('authenticated', 'anon')"),
    'enforce_users_identity_guards must check session_user for direct client sessions'
  );
});
