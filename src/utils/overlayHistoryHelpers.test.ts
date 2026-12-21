import assert from 'node:assert/strict';
import test from 'node:test';
import {
  OVERLAY_STACK_STATE_KEY,
  analyzeLocationTransition,
  computeStackReconciliation,
  readActiveOverlayStack,
  withOverlayStackInState,
} from './overlayHistoryHelpers';

const BOOT_A = 'boot-a';
const BOOT_B = 'boot-b';

test('readActiveOverlayStack ignores stale stack entries from previous boot sessions', () => {
  const staleState = {
    foo: 'bar',
    [OVERLAY_STACK_STATE_KEY]: [
      { id: 'daily-log', bootId: BOOT_A },
      { id: 'info-hint:1', bootId: BOOT_B },
    ],
  };

  assert.deepEqual(readActiveOverlayStack(staleState, BOOT_B), [
    { id: 'info-hint:1', bootId: BOOT_B },
  ]);
  assert.deepEqual(readActiveOverlayStack(staleState, 'boot-c'), []);

  const updated = withOverlayStackInState(staleState, []);
  assert.equal(updated.foo, 'bar');
  assert.equal(OVERLAY_STACK_STATE_KEY in updated, false);
});

test('computeStackReconciliation pushes Step 1 and Step 2 incrementally and unwinds both at once', () => {
  // Open Step 1
  const pushStep1 = computeStackReconciliation({
    committedStack: [],
    desiredLayers: [{ id: 'daily-log', order: 1, meta: { date: '2026-12-08' } }],
    bootId: BOOT_A,
  });
  assert.equal(pushStep1.type, 'push');
  assert.deepEqual(
    pushStep1.nextStack.map((e) => e.id),
    ['daily-log']
  );

  // Advance to Step 2
  const pushStep2 = computeStackReconciliation({
    committedStack: pushStep1.nextStack,
    desiredLayers: [
      { id: 'daily-log', order: 1, meta: { date: '2026-12-08' } },
      { id: 'daily-log:step2', order: 2, meta: { step: 2 } },
    ],
    bootId: BOOT_A,
  });
  assert.equal(pushStep2.type, 'push');
  assert.deepEqual(
    pushStep2.nextStack.map((e) => e.id),
    ['daily-log', 'daily-log:step2']
  );

  // Close sheet directly from Step 2 (Save / X / Swipe down) -> pops -2 at once
  const closeBoth = computeStackReconciliation({
    committedStack: pushStep2.nextStack,
    desiredLayers: [],
    bootId: BOOT_A,
  });
  assert.deepEqual(closeBoth, {
    type: 'pop',
    delta: 2,
    nextStack: [],
  });
});

test('computeStackReconciliation handles sheet-to-sheet swaps atomically via replace', () => {
  const swapAction = computeStackReconciliation({
    committedStack: [{ id: 'history-day-summary', bootId: BOOT_A }],
    desiredLayers: [{ id: 'history-daily-log', order: 2, meta: { date: '2026-12-08' } }],
    bootId: BOOT_A,
  });

  assert.equal(swapAction.type, 'replace');
  assert.deepEqual(
    swapAction.nextStack.map((e) => e.id),
    ['history-daily-log']
  );
});

test('computeStackReconciliation respects suppressedPushIds and suppressedPopIds across POP timing', () => {
  // After browser Back pops daily-log:step2, React still renders step === 2 briefly until onDismiss flushes
  const afterBack = computeStackReconciliation({
    committedStack: [{ id: 'daily-log', bootId: BOOT_A }],
    desiredLayers: [
      { id: 'daily-log', order: 1 },
      { id: 'daily-log:step2', order: 2 },
    ],
    bootId: BOOT_A,
    suppressedPushIds: new Set(['daily-log:step2']),
  });
  assert.deepEqual(afterBack, { type: 'noop' });

  // After browser Forward restores daily-log:step2, React hasn't rendered step === 2 yet
  const afterForward = computeStackReconciliation({
    committedStack: [
      { id: 'daily-log', bootId: BOOT_A },
      { id: 'daily-log:step2', bootId: BOOT_A },
    ],
    desiredLayers: [{ id: 'daily-log', order: 1 }],
    bootId: BOOT_A,
    suppressedPopIds: new Set(['daily-log:step2']),
  });
  assert.deepEqual(afterForward, { type: 'noop' });
});

test('analyzeLocationTransition identifies Back, Forward, self-navigation, and route changes accurately', () => {
  const stackStep1 = [{ id: 'daily-log', bootId: BOOT_A, meta: { date: '2026-12-08' } }];
  const stackStep2 = [
    ...stackStep1,
    { id: 'daily-log:step2', bootId: BOOT_A, meta: { step: 2 } },
  ];

  // Hardware/Browser Back from Step 2 -> Step 1
  const backRes = analyzeLocationTransition({
    prevPathname: '/',
    nextPathname: '/',
    prevCommittedStack: stackStep2,
    nextCommittedStack: stackStep1,
    pendingSelfNav: null,
  });
  assert.deepEqual(backRes, {
    kind: 'pop_history',
    dismissedIds: ['daily-log:step2'],
    restoredEntries: [],
  });

  // Browser Forward from Step 1 -> Step 2
  const forwardRes = analyzeLocationTransition({
    prevPathname: '/',
    nextPathname: '/',
    prevCommittedStack: stackStep1,
    nextCommittedStack: stackStep2,
    pendingSelfNav: null,
  });
  assert.deepEqual(forwardRes, {
    kind: 'pop_history',
    dismissedIds: [],
    restoredEntries: [{ id: 'daily-log:step2', bootId: BOOT_A, meta: { step: 2 } }],
  });

  // Programmatic close via Save/X matches pendingSelfNav -> self_nav
  const selfCloseRes = analyzeLocationTransition({
    prevPathname: '/',
    nextPathname: '/',
    prevCommittedStack: stackStep2,
    nextCommittedStack: [],
    pendingSelfNav: { expectedStack: [] },
  });
  assert.equal(selfCloseRes.kind, 'self_nav');

  // Route change
  const routeRes = analyzeLocationTransition({
    prevPathname: '/',
    nextPathname: '/history',
    prevCommittedStack: stackStep1,
    nextCommittedStack: [],
    pendingSelfNav: null,
  });
  assert.equal(routeRes.kind, 'route_change');
});

test('computeStackReconciliation maintains 1:1 browser history depth on multi-layer pushes and swaps', () => {
  // Replacing single summary layer with 2 desired layers only replaces 1:1 first, then pushes step2 next
  const step1Replace = computeStackReconciliation({
    committedStack: [{ id: 'history-day-summary', bootId: BOOT_A }],
    desiredLayers: [
      { id: 'history-daily-log', order: 2, meta: { date: '2026-12-06' } },
      { id: 'history-daily-log:step2', order: 3, meta: { step: 2 } },
    ],
    bootId: BOOT_A,
  });
  assert.equal(step1Replace.type, 'replace');
  assert.deepEqual(
    step1Replace.nextStack.map((e) => e.id),
    ['history-daily-log']
  );

  // Next reconciliation pushes step2 onto its own history entry
  const step2Push = computeStackReconciliation({
    committedStack: step1Replace.nextStack,
    desiredLayers: [
      { id: 'history-daily-log', order: 2, meta: { date: '2026-12-06' } },
      { id: 'history-daily-log:step2', order: 3, meta: { step: 2 } },
    ],
    bootId: BOOT_A,
  });
  assert.equal(step2Push.type, 'push');
  assert.deepEqual(
    step2Push.nextStack.map((e) => e.id),
    ['history-daily-log', 'history-daily-log:step2']
  );

  // If 2 committed layers close simultaneously while another layer opens, unwind committed stack first
  const popThenPush = computeStackReconciliation({
    committedStack: [
      { id: 'history-daily-log', bootId: BOOT_A },
      { id: 'history-daily-log:step2', bootId: BOOT_A },
    ],
    desiredLayers: [{ id: 'history-day-summary', order: 4 }],
    bootId: BOOT_A,
  });
  assert.deepEqual(popThenPush, {
    type: 'pop',
    delta: 2,
    nextStack: [],
  });
});

