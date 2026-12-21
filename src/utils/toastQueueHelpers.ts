export interface ToastQueueItem {
  id: string;
  visible: boolean;
  createdAt: number;
  duration?: number;
  pauseDuration?: number;
}

export interface ToastQueuePlan {
  dismissIds: string[];
  removeIds: string[];
}

export interface ToastCascadeTimerPlan {
  id: string;
  delayMs: number;
  rank: number;
}

export const MAX_VISIBLE_TOASTS = 4;
export const MAX_EXITING_TOASTS = 4;
export const DEFAULT_TOAST_DURATION_MS = 2200;
export const MIN_CASCADE_GAP_MS = 240;

/**
 * Maximum lifetime measured from the newest toast's `createdAt` for each rank (newest = 0).
 * - Rank 0 (newest toast) is `null`: keeps its full natural duration (never shortened).
 * - Rank 1 (2nd newest, exits 3rd): slightly shortened (~1450ms)
 * - Rank 2 (3rd newest, exits 2nd): shorter (~950ms)
 * - Rank 3 (oldest of 4, exits 1st): shortest (~500ms)
 */
export const TOAST_CASCADE_CAPS_FROM_LATEST_MS: ReadonlyArray<number | null> = [
  null,
  1450,
  950,
  500,
];

/**
 * Computes FIFO eviction actions for react-hot-toast store snapshots.
 * In react-hot-toast, newest items sit at the front (index 0) and oldest items at the tail.
 * Iterating from the tail while sorting ascending by `createdAt` preserves exact oldest-first order
 * even when rapid clicks occur within the same millisecond.
 */
export function getOverflowToastActions(
  toasts: ReadonlyArray<ToastQueueItem>,
  maxVisible: number = MAX_VISIBLE_TOASTS,
  maxExiting: number = MAX_EXITING_TOASTS
): ToastQueuePlan {
  const oldestFirst = [...toasts].reverse().sort((a, b) => a.createdAt - b.createdAt);

  const visible = oldestFirst.filter((t) => t.visible);
  const excessVisible = Math.max(0, visible.length - Math.max(0, maxVisible));
  const dismissIds = visible.slice(0, excessVisible).map((t) => t.id);

  const exiting = oldestFirst.filter((t) => !t.visible);
  const excessExiting = Math.max(0, exiting.length - Math.max(0, maxExiting));
  const removeIds = exiting.slice(0, excessExiting).map((t) => t.id);

  return { dismissIds, removeIds };
}

/**
 * Computes staggered FIFO exit timers for up to `maxVisible` surviving visible toasts.
 * Ensures the oldest toast exits fastest, followed sequentially by newer toasts,
 * while the newest toast (rank 0) ALWAYS retains its full natural duration.
 */
export function computeToastCascadeTimers(
  toasts: ReadonlyArray<ToastQueueItem>,
  now: number,
  pausedAt?: number,
  maxVisible: number = MAX_VISIBLE_TOASTS
): ToastCascadeTimerPlan[] {
  if (pausedAt !== undefined) {
    return [];
  }

  // react-hot-toast prepends newest toasts at index 0; stable sort descending by createdAt preserves newest-first
  const newestFirst = [...toasts]
    .filter((t) => t.visible)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, Math.max(0, maxVisible));

  if (newestFirst.length <= 1) {
    return [];
  }

  const latest = newestFirst[0];
  const latestEffectiveStart = latest.createdAt + (latest.pauseDuration ?? 0);
  const latestDuration = latest.duration ?? DEFAULT_TOAST_DURATION_MS;
  let nextNewerTargetAt = Number.isFinite(latestDuration)
    ? latestEffectiveStart + latestDuration
    : Number.POSITIVE_INFINITY;

  const timers: ToastCascadeTimerPlan[] = [];

  for (let rank = 1; rank < newestFirst.length; rank++) {
    const item = newestFirst[rank];
    const duration = item.duration ?? DEFAULT_TOAST_DURATION_MS;
    if (!Number.isFinite(duration)) {
      continue;
    }

    const effectiveStart = item.createdAt + (item.pauseDuration ?? 0);
    const naturalEndAt = effectiveStart + duration;
    const capFromLatest = TOAST_CASCADE_CAPS_FROM_LATEST_MS[rank] ?? 500;
    const cappedAt = latestEffectiveStart + capFromLatest;

    let targetDismissAt = Math.min(naturalEndAt, cappedAt);
    if (Number.isFinite(nextNewerTargetAt)) {
      targetDismissAt = Math.min(targetDismissAt, nextNewerTargetAt - MIN_CASCADE_GAP_MS);
    }

    nextNewerTargetAt = targetDismissAt;

    timers.push({
      id: item.id,
      delayMs: Math.max(0, Math.round(targetDismissAt - now)),
      rank,
    });
  }

  return timers;
}
