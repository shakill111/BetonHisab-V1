export const HOLD_TO_UNLOCK_MS = 2000;
export const AUTO_RELOCK_SECONDS = 10;

/**
 * Returns true if `isoDate` (YYYY-MM-DD) is strictly earlier than `todayIsoDate`.
 */
export function isPreviousHistoryDate(isoDate: string, todayIsoDate: string): boolean {
  if (!isoDate || !todayIsoDate) return false;
  return isoDate < todayIsoDate;
}

/**
 * Past dates are locked by default and only interactive if either all past dates
 * are unlocked OR that specific single `isoDate` was unlocked.
 * Today and future dates remain unlocked.
 */
export function canInteractWithHistoryDate(params: {
  isoDate: string;
  todayIsoDate: string;
  isAllPastUnlocked: boolean;
  unlockedDates?: ReadonlySet<string> | readonly string[];
}): boolean {
  if (!isPreviousHistoryDate(params.isoDate, params.todayIsoDate)) {
    return true;
  }
  if (params.isAllPastUnlocked) {
    return true;
  }
  if (!params.unlockedDates) {
    return false;
  }
  if (Array.isArray(params.unlockedDates)) {
    return params.unlockedDates.includes(params.isoDate);
  }
  return (params.unlockedDates as ReadonlySet<string>).has(params.isoDate);
}

/**
 * Returns true when either all past days or at least one single past day is currently unlocked.
 */
export function hasAnyPastUnlock(params: {
  isAllPastUnlocked: boolean;
  unlockedDates: ReadonlySet<string> | readonly string[];
}): boolean {
  if (params.isAllPastUnlocked) return true;
  return Array.isArray(params.unlockedDates)
    ? params.unlockedDates.length > 0
    : (params.unlockedDates as ReadonlySet<string>).size > 0;
}

/**
 * Continuous 0..1 ratio for smooth native-refresh-rate (60Hz/120Hz) GPU progress bars and SVG rings.
 */
export function computeExactHoldFraction(
  elapsedMs: number,
  thresholdMs: number = HOLD_TO_UNLOCK_MS
): number {
  if (!Number.isFinite(elapsedMs) || !Number.isFinite(thresholdMs) || thresholdMs <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(1, elapsedMs / thresholdMs));
}

/**
 * Clamped 0..100 percentage progress for press-and-hold unlock UI.
 */
export function computeHoldProgress(
  elapsedMs: number,
  thresholdMs: number = HOLD_TO_UNLOCK_MS
): number {
  return Math.round(computeExactHoldFraction(elapsedMs, thresholdMs) * 100);
}

/**
 * Evaluates a 1-second tick for the auto-relock timer.
 * While inspecting or editing a day, countdown is paused and reset to AUTO_RELOCK_SECONDS
 * so the full 10-second window starts only after exiting.
 */
export function shouldAutoLockTick(params: {
  hasAnyUnlock: boolean;
  isEditingOrInspecting: boolean;
  remainingSeconds: number;
}): {
  nextRemainingSeconds: number;
  shouldLockNow: boolean;
} {
  if (!params.hasAnyUnlock) {
    return { nextRemainingSeconds: 0, shouldLockNow: false };
  }
  if (params.isEditingOrInspecting) {
    return { nextRemainingSeconds: AUTO_RELOCK_SECONDS, shouldLockNow: false };
  }
  if (params.remainingSeconds <= 1) {
    return { nextRemainingSeconds: 0, shouldLockNow: true };
  }
  return {
    nextRemainingSeconds: params.remainingSeconds - 1,
    shouldLockNow: false,
  };
}

export const CALENDAR_SWIPE_THRESHOLD_PX = 44;
export const CALENDAR_FLICK_MIN_PX = 20;
export const CALENDAR_FLICK_MAX_DURATION_MS = 220;

/**
 * Evaluates a horizontal drag or quick flick gesture across the calendar chart.
 * Swiping left (negative dx) moves to next month (+1);
 * swiping right (positive dx) moves to previous month (-1).
 */
export function resolveCalendarHorizontalSwipe(params: {
  dx: number;
  dy: number;
  durationMs?: number;
  thresholdPx?: number;
}): -1 | 0 | 1 {
  const { dx, dy, durationMs, thresholdPx = CALENDAR_SWIPE_THRESHOLD_PX } = params;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return 0;

  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);
  const isFastFlick =
    typeof durationMs === 'number' &&
    Number.isFinite(durationMs) &&
    durationMs > 0 &&
    durationMs <= CALENDAR_FLICK_MAX_DURATION_MS &&
    absDx >= CALENDAR_FLICK_MIN_PX &&
    absDx > absDy * 1.35;

  if (!isFastFlick && absDx < thresholdPx) return 0;
  if (absDx <= absDy * 1.2) return 0;
  return dx < 0 ? 1 : -1;
}
