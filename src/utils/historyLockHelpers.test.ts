import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_RELOCK_SECONDS,
  HOLD_TO_UNLOCK_MS,
  canInteractWithHistoryDate,
  computeExactHoldFraction,
  computeHoldProgress,
  hasAnyPastUnlock,
  isPreviousHistoryDate,
  resolveCalendarHorizontalSwipe,
  shouldAutoLockTick,
} from './historyLockHelpers.ts';

test('isPreviousHistoryDate marks only dates strictly before today as previous', () => {
  assert.equal(isPreviousHistoryDate('2026-12-10', '2026-12-11'), true);
  assert.equal(isPreviousHistoryDate('2026-11-30', '2026-12-11'), true);
  assert.equal(isPreviousHistoryDate('2026-12-11', '2026-12-11'), false);
  assert.equal(isPreviousHistoryDate('2026-12-12', '2026-12-11'), false);
});

test('canInteractWithHistoryDate supports single-day unlock independently from unlock-all', () => {
  const onlyDec9 = new Set(['2026-12-09']);

  // Single-day unlock opens only 2026-12-09, leaving 2026-12-10 locked
  assert.equal(
    canInteractWithHistoryDate({
      isoDate: '2026-12-09',
      todayIsoDate: '2026-12-11',
      isAllPastUnlocked: false,
      unlockedDates: onlyDec9,
    }),
    true
  );
  assert.equal(
    canInteractWithHistoryDate({
      isoDate: '2026-12-10',
      todayIsoDate: '2026-12-11',
      isAllPastUnlocked: false,
      unlockedDates: onlyDec9,
    }),
    false
  );

  // Unlock-all opens every previous day
  assert.equal(
    canInteractWithHistoryDate({
      isoDate: '2026-12-10',
      todayIsoDate: '2026-12-11',
      isAllPastUnlocked: true,
      unlockedDates: new Set(),
    }),
    true
  );

  // Today stays unlocked regardless
  assert.equal(
    canInteractWithHistoryDate({
      isoDate: '2026-12-11',
      todayIsoDate: '2026-12-11',
      isAllPastUnlocked: false,
      unlockedDates: new Set(),
    }),
    true
  );
});

test('hasAnyPastUnlock detects either unlock-all or single unlocked dates', () => {
  assert.equal(hasAnyPastUnlock({ isAllPastUnlocked: false, unlockedDates: new Set() }), false);
  assert.equal(
    hasAnyPastUnlock({ isAllPastUnlocked: false, unlockedDates: new Set(['2026-12-09']) }),
    true
  );
  assert.equal(hasAnyPastUnlock({ isAllPastUnlocked: true, unlockedDates: new Set() }), true);
});

test('computeHoldProgress clamps 2-second hold progress cleanly between 0 and 100', () => {
  assert.equal(HOLD_TO_UNLOCK_MS, 2000);
  assert.equal(computeExactHoldFraction(-100), 0);
  assert.equal(computeExactHoldFraction(500), 0.25);
  assert.equal(computeExactHoldFraction(1250), 0.625);
  assert.equal(computeExactHoldFraction(2600), 1);
  assert.equal(computeHoldProgress(-100), 0);
  assert.equal(computeHoldProgress(0), 0);
  assert.equal(computeHoldProgress(1000), 50);
  assert.equal(computeHoldProgress(2000), 100);
  assert.equal(computeHoldProgress(2600), 100);
});

test('shouldAutoLockTick pauses during edit/inspect and locks 10 seconds after exiting', () => {
  assert.equal(AUTO_RELOCK_SECONDS, 10);

  assert.deepEqual(
    shouldAutoLockTick({
      hasAnyUnlock: false,
      isEditingOrInspecting: false,
      remainingSeconds: 0,
    }),
    { nextRemainingSeconds: 0, shouldLockNow: false }
  );

  assert.deepEqual(
    shouldAutoLockTick({
      hasAnyUnlock: true,
      isEditingOrInspecting: true,
      remainingSeconds: 4,
    }),
    { nextRemainingSeconds: 10, shouldLockNow: false }
  );

  assert.deepEqual(
    shouldAutoLockTick({
      hasAnyUnlock: true,
      isEditingOrInspecting: false,
      remainingSeconds: 10,
    }),
    { nextRemainingSeconds: 9, shouldLockNow: false }
  );

  assert.deepEqual(
    shouldAutoLockTick({
      hasAnyUnlock: true,
      isEditingOrInspecting: false,
      remainingSeconds: 1,
    }),
    { nextRemainingSeconds: 0, shouldLockNow: true }
  );
});

test('resolveCalendarHorizontalSwipe switches months on horizontal drag or fast flick and ignores vertical scrolls or short taps', () => {
  // Swiping left (dx <= -44) navigates to next month (+1)
  assert.equal(resolveCalendarHorizontalSwipe({ dx: -68, dy: 10 }), 1);
  // Swiping right (dx >= 44) navigates to previous month (-1)
  assert.equal(resolveCalendarHorizontalSwipe({ dx: 64, dy: -12 }), -1);
  // Fast horizontal flicks (>= 20px within <= 220ms) switch months smoothly
  assert.equal(resolveCalendarHorizontalSwipe({ dx: -26, dy: 4, durationMs: 120 }), 1);
  assert.equal(resolveCalendarHorizontalSwipe({ dx: 24, dy: -5, durationMs: 150 }), -1);
  // Slow short drags below threshold do not navigate
  assert.equal(resolveCalendarHorizontalSwipe({ dx: 30, dy: 0, durationMs: 420 }), 0);
  assert.equal(resolveCalendarHorizontalSwipe({ dx: -30, dy: 0 }), 0);
  // Predominantly vertical drags yield to page scrolling
  assert.equal(resolveCalendarHorizontalSwipe({ dx: 55, dy: 70 }), 0);
  assert.equal(resolveCalendarHorizontalSwipe({ dx: -50, dy: 45 }), 0);
  assert.equal(resolveCalendarHorizontalSwipe({ dx: -24, dy: 20, durationMs: 110 }), 0);
});
