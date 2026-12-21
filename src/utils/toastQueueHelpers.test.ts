import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeToastCascadeTimers,
  getOverflowToastActions,
} from './toastQueueHelpers';

test('getOverflowToastActions allows up to 4 visible toasts without dismissing any', () => {
  const toasts = [
    { id: 't4', visible: true, createdAt: 400 },
    { id: 't3', visible: true, createdAt: 300 },
    { id: 't2', visible: true, createdAt: 200 },
    { id: 't1', visible: true, createdAt: 100 },
  ];

  assert.deepEqual(getOverflowToastActions(toasts), {
    dismissIds: [],
    removeIds: [],
  });
});

test('getOverflowToastActions dismisses oldest visible toasts FIFO beyond 4', () => {
  // Simulates react-hot-toast store order (newest at index 0, oldest at tail)
  const toasts = [
    { id: 't6', visible: true, createdAt: 600 },
    { id: 't5', visible: true, createdAt: 500 },
    { id: 't4', visible: true, createdAt: 400 },
    { id: 't3', visible: true, createdAt: 300 },
    { id: 't2', visible: true, createdAt: 200 },
    { id: 't1', visible: true, createdAt: 100 },
  ];

  assert.deepEqual(getOverflowToastActions(toasts), {
    dismissIds: ['t1', 't2'],
    removeIds: [],
  });
});

test('getOverflowToastActions preserves FIFO order when multiple clicks share the same millisecond', () => {
  const sameMs = 1700000000000;
  // In react-hot-toast, newest is prepended at index 0 -> 't5' newest, 't1' oldest
  const toasts = [
    { id: 't5', visible: true, createdAt: sameMs },
    { id: 't4', visible: true, createdAt: sameMs },
    { id: 't3', visible: true, createdAt: sameMs },
    { id: 't2', visible: true, createdAt: sameMs },
    { id: 't1', visible: true, createdAt: sameMs },
  ];

  assert.deepEqual(getOverflowToastActions(toasts), {
    dismissIds: ['t1'],
    removeIds: [],
  });
});

test('getOverflowToastActions prunes stale exiting toasts while leaving visible cap untouched', () => {
  const toasts = [
    { id: 'v4', visible: true, createdAt: 900 },
    { id: 'v3', visible: true, createdAt: 800 },
    { id: 'v2', visible: true, createdAt: 700 },
    { id: 'v1', visible: true, createdAt: 600 },
    { id: 'e5', visible: false, createdAt: 500 },
    { id: 'e4', visible: false, createdAt: 400 },
    { id: 'e3', visible: false, createdAt: 300 },
    { id: 'e2', visible: false, createdAt: 200 },
    { id: 'e1', visible: false, createdAt: 100 },
  ];

  assert.deepEqual(getOverflowToastActions(toasts), {
    dismissIds: [],
    removeIds: ['e1'],
  });
});

test('computeToastCascadeTimers leaves a single toast untouched at full normal duration', () => {
  const toasts = [{ id: 't1', visible: true, createdAt: 1000, duration: 2000 }];
  assert.deepEqual(computeToastCascadeTimers(toasts, 1000), []);
});

test('computeToastCascadeTimers schedules oldest-first serial cascade while preserving newest full duration', () => {
  const toasts = [
    { id: 't4', visible: true, createdAt: 1150, duration: 2000 },
    { id: 't3', visible: true, createdAt: 1100, duration: 2000 },
    { id: 't2', visible: true, createdAt: 1050, duration: 2000 },
    { id: 't1', visible: true, createdAt: 1000, duration: 2000 },
  ];

  const plan = computeToastCascadeTimers(toasts, 1150);
  assert.deepEqual(plan, [
    { id: 't3', delayMs: 1450, rank: 1 },
    { id: 't2', delayMs: 950, rank: 2 },
    { id: 't1', delayMs: 500, rank: 3 },
  ]);
  // Verify strict oldest-first ordering: t1 (500ms) < t2 (950ms) < t3 (1450ms) < t4 (2000ms natural)
  const delayById = Object.fromEntries(plan.map((p) => [p.id, p.delayMs]));
  assert.ok(delayById.t1 < delayById.t2);
  assert.ok(delayById.t2 < delayById.t3);
  assert.ok(delayById.t3 < 2000);
});

test('computeToastCascadeTimers preserves serial FIFO exit even when older error toast has longer duration than newest success toast', () => {
  const toasts = [
    { id: 'newest-success', visible: true, createdAt: 1100, duration: 2000 },
    { id: 'older-error', visible: true, createdAt: 1000, duration: 2800 },
  ];

  const plan = computeToastCascadeTimers(toasts, 1100);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].id, 'older-error');
  assert.ok(plan[0].delayMs <= 2000 - 240);
});

test('computeToastCascadeTimers suspends timers while toaster is hovered/paused', () => {
  const toasts = [
    { id: 't2', visible: true, createdAt: 1100, duration: 2000 },
    { id: 't1', visible: true, createdAt: 1000, duration: 2000 },
  ];
  assert.deepEqual(computeToastCascadeTimers(toasts, 1200, 1150), []);
});
