export const VISIT_COUNT_KEY = 'betonhisab_visit_count';
export const SESSION_COUNTED_KEY = 'betonhisab_session_counted';
export const A2HS_DISMISSED_AT_KEY = 'betonhisab_a2hs_dismissed_at';
export const A2HS_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

export interface A2HSVisibilityInput {
  visitCount: number;
  isInstalled: boolean;
  isInstallable: boolean;
  isIOS: boolean;
  dismissedAt: number | null;
  nowMs?: number;
}

export function shouldShowA2HSPrompt(input: A2HSVisibilityInput): boolean {
  const {
    visitCount,
    isInstalled,
    isInstallable,
    isIOS,
    dismissedAt,
    nowMs = Date.now(),
  } = input;

  if (isInstalled) return false;
  if (!isInstallable && !isIOS) return false;
  if (visitCount < 2) return false;

  if (dismissedAt !== null && Number.isFinite(dismissedAt)) {
    if (nowMs - dismissedAt < A2HS_SNOOZE_MS) {
      return false;
    }
  }

  return true;
}

export function recordSessionVisit(): number {
  if (typeof window === 'undefined') return 1;
  try {
    const rawCount = Number(window.localStorage.getItem(VISIT_COUNT_KEY) ?? '0');
    const safeCurrent = Number.isFinite(rawCount) && rawCount >= 0 ? rawCount : 0;

    if (window.sessionStorage.getItem(SESSION_COUNTED_KEY) === '1') {
      return Math.max(1, safeCurrent);
    }

    const nextCount = safeCurrent + 1;
    window.localStorage.setItem(VISIT_COUNT_KEY, String(nextCount));
    window.sessionStorage.setItem(SESSION_COUNTED_KEY, '1');
    return nextCount;
  } catch {
    return 1;
  }
}

export function readA2HSDismissedAt(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(A2HS_DISMISSED_AT_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveA2HSDismissedAt(timestampMs = Date.now()): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(A2HS_DISMISSED_AT_KEY, String(timestampMs));
  } catch {
    // Ignore storage quota failures
  }
}
