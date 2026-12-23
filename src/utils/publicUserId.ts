import { isDemoUserId } from './authSessionHelpers';
import { isSchemaColumnFallbackError } from './supabaseMutationHelpers';

export const PUBLIC_USER_ID_REGEX = /^[0-9]{9}$/;

/**
 * Validates that a value is a permanent BetonHisab 9-digit numeric public user ID.
 * Rejects 8-digit, 10-digit, alphanumeric, empty, UUID, or whitespace-padded strings.
 */
export function isValidPublicUserId(value: unknown): value is string {
  return typeof value === 'string' && PUBLIC_USER_ID_REGEX.test(value);
}

export interface NormalizePublicUserIdOptions {
  isDemo?: boolean;
  supabaseUserId?: string | null;
  workerId?: string | null;
}

/**
 * Safely normalizes an optional `public_user_id` value.
 * - Always returns `null` for Demo Mode users.
 * - Never accepts a Supabase Auth UUID or factory `worker_id`.
 * - Returns the exact 9-digit string only when strictly valid, otherwise `null`.
 */
export function normalizePublicUserId(
  value: unknown,
  options?: NormalizePublicUserIdOptions
): string | null {
  if (options?.isDemo) return null;
  if (!isValidPublicUserId(value)) return null;
  if (options?.supabaseUserId && value === options.supabaseUserId) return null;
  if (options?.workerId && value === options.workerId.trim()) return null;
  return value;
}

export interface ResolveHydratedPublicUserIdParams {
  isDemo?: boolean;
  supabaseUserId?: string | null;
  workerId?: string | null;
  existingLocalId?: unknown;
  dbPublicUserId?: unknown;
  /** Explicitly ignored as untrusted — included so callers/tests prove metadata cannot override DB. */
  untrustedMetadataId?: unknown;
}

/**
 * Resolves the authoritative `public_user_id` during authentication/session hydration:
 * 1. Demo sessions never receive a real or fake 9-digit public ID (`null`).
 * 2. Untrusted auth metadata is never accepted as an authoritative source.
 * 3. If a valid immutable ID is already present for the SAME authenticated user,
 *    a different incoming value cannot overwrite it during client hydration.
 * 4. Otherwise (fresh login, account switch, or legacy cache without an ID),
 *    the authoritative database value from `public.users.public_user_id` is used.
 */
export function resolveHydratedPublicUserId(
  params: ResolveHydratedPublicUserIdParams
): string | null {
  if (params.isDemo || isDemoUserId(params.supabaseUserId)) {
    return null;
  }

  // Intentionally ignore `params.untrustedMetadataId` — DB is authoritative.
  const validExisting = normalizePublicUserId(params.existingLocalId, {
    isDemo: false,
    supabaseUserId: params.supabaseUserId,
    workerId: params.workerId,
  });

  if (validExisting) {
    return validExisting;
  }

  return normalizePublicUserId(params.dbPublicUserId, {
    isDemo: false,
    supabaseUserId: params.supabaseUserId,
    workerId: params.workerId,
  });
}

export interface UserRowQueryResult {
  data: {
    role?: string | null;
    is_banned?: boolean | null;
    language_pref?: string | null;
    public_user_id?: string | null;
  } | null;
  error: { code?: string; message?: string } | null;
}

export interface UsersTableReader {
  selectUserRow: (columns: string, uid: string) => Promise<UserRowQueryResult>;
}

export interface FetchUserRowResult {
  userRow: UserRowQueryResult['data'];
  publicUserIdColumnMissing: boolean;
  error: UserRowQueryResult['error'];
}

/**
 * Queries `public.users` including `public_user_id`, and gracefully falls back to
 * legacy columns (`role, is_banned, language_pref`) ONLY when the database reports
 * that `public_user_id` does not yet exist (`42703` / `PGRST204` / schema cache miss).
 * Never fabricates a client-side ID when the column is missing.
 */
export async function fetchUserRowWithPublicIdFallback(
  reader: UsersTableReader,
  uid: string
): Promise<FetchUserRowResult> {
  const primary = await reader.selectUserRow('role, is_banned, language_pref, public_user_id', uid);
  if (!primary.error) {
    return {
      userRow: primary.data,
      publicUserIdColumnMissing: false,
      error: null,
    };
  }

  if (isSchemaColumnFallbackError(primary.error)) {
    const fallback = await reader.selectUserRow('role, is_banned, language_pref', uid);
    return {
      userRow: fallback.data ? { ...fallback.data, public_user_id: null } : null,
      publicUserIdColumnMissing: true,
      error: fallback.error,
    };
  }

  return {
    userRow: null,
    publicUserIdColumnMissing: false,
    error: primary.error,
  };
}
