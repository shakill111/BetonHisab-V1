export const OVERLAY_STACK_STATE_KEY = '__smStack';

export interface OverlayLayerEntry {
  id: string;
  bootId: string;
  meta?: Record<string, unknown>;
}

export interface DesiredOverlayLayer {
  id: string;
  order: number;
  meta?: Record<string, unknown>;
}

export type OverlayReconcileAction =
  | { type: 'noop' }
  | { type: 'push'; nextStack: OverlayLayerEntry[] }
  | { type: 'pop'; delta: number; nextStack: OverlayLayerEntry[] }
  | { type: 'replace'; nextStack: OverlayLayerEntry[] };

export interface PendingSelfNavigation {
  expectedStack: OverlayLayerEntry[];
}

export type LocationTransitionResult =
  | {
      kind: 'route_change';
      dismissedIds: string[];
      restoredEntries: OverlayLayerEntry[];
    }
  | {
      kind: 'self_nav';
      dismissedIds: string[];
      restoredEntries: OverlayLayerEntry[];
    }
  | {
      kind: 'pop_history';
      dismissedIds: string[];
      restoredEntries: OverlayLayerEntry[];
    }
  | {
      kind: 'noop';
      dismissedIds: string[];
      restoredEntries: OverlayLayerEntry[];
    };

export function readActiveOverlayStack(state: unknown, bootId: string): OverlayLayerEntry[] {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    return [];
  }
  const raw = (state as Record<string, unknown>)[OVERLAY_STACK_STATE_KEY];
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: OverlayLayerEntry[] = [];
  for (const item of raw) {
    if (
      item &&
      typeof item === 'object' &&
      typeof (item as OverlayLayerEntry).id === 'string' &&
      (item as OverlayLayerEntry).bootId === bootId
    ) {
      const typed = item as OverlayLayerEntry;
      result.push({
        id: typed.id,
        bootId: typed.bootId,
        ...(typed.meta !== undefined ? { meta: typed.meta } : {}),
      });
    }
  }
  return result;
}

export function withOverlayStackInState(
  state: unknown,
  stack: OverlayLayerEntry[]
): Record<string, unknown> {
  const base =
    state && typeof state === 'object' && !Array.isArray(state)
      ? { ...(state as Record<string, unknown>) }
      : {};
  if (stack.length === 0) {
    delete base[OVERLAY_STACK_STATE_KEY];
  } else {
    base[OVERLAY_STACK_STATE_KEY] = stack;
  }
  return base;
}

export function overlayStacksEqual(a: OverlayLayerEntry[], b: OverlayLayerEntry[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].id !== b[i].id || a[i].bootId !== b[i].bootId) {
      return false;
    }
  }
  return true;
}

export function computeStackReconciliation(params: {
  committedStack: OverlayLayerEntry[];
  desiredLayers: DesiredOverlayLayer[];
  bootId: string;
  suppressedPushIds?: ReadonlySet<string>;
  suppressedPopIds?: ReadonlySet<string>;
}): OverlayReconcileAction {
  const {
    committedStack,
    desiredLayers,
    bootId,
    suppressedPushIds,
    suppressedPopIds,
  } = params;

  const sortedDesired = [...desiredLayers]
    .filter((layer) => !suppressedPushIds?.has(layer.id))
    .sort((a, b) => a.order - b.order);

  const desiredById = new Map<string, DesiredOverlayLayer>();
  for (const layer of sortedDesired) {
    desiredById.set(layer.id, layer);
  }

  // Keep layers recently restored via Browser Forward while waiting for onRestore -> re-render
  const committedRestored: OverlayLayerEntry[] = [];
  if (suppressedPopIds && suppressedPopIds.size > 0) {
    for (const entry of committedStack) {
      if (suppressedPopIds.has(entry.id) && !desiredById.has(entry.id)) {
        committedRestored.push(entry);
      }
    }
  }

  const effectiveIds = new Set<string>([
    ...desiredById.keys(),
    ...committedRestored.map((e) => e.id),
  ]);

  let firstRemovedIdx = -1;
  for (let i = 0; i < committedStack.length; i++) {
    if (!effectiveIds.has(committedStack[i].id)) {
      firstRemovedIdx = i;
      break;
    }
  }

  const keptPrefix =
    firstRemovedIdx === -1 ? committedStack : committedStack.slice(0, firstRemovedIdx);
  const keptIds = new Set(keptPrefix.map((e) => e.id));

  const toPush: OverlayLayerEntry[] = [];
  for (const layer of sortedDesired) {
    if (!keptIds.has(layer.id)) {
      toPush.push({
        id: layer.id,
        bootId,
        ...(layer.meta !== undefined ? { meta: layer.meta } : {}),
      });
    }
  }
  for (const restored of committedRestored) {
    if (!keptIds.has(restored.id) && !toPush.some((item) => item.id === restored.id)) {
      toPush.push(restored);
    }
  }

  if (firstRemovedIdx === -1 && toPush.length === 0) {
    return { type: 'noop' };
  }

  // Keep a strict 1:1 correspondence between committed stack layers and browser history entries:
  // push at most one layer per navigation; remaining layers will be pushed after self_nav commits.
  if (firstRemovedIdx === -1 && toPush.length > 0) {
    return {
      type: 'push',
      nextStack: [...committedStack, toPush[0]],
    };
  }

  if (firstRemovedIdx !== -1 && toPush.length === 0) {
    return {
      type: 'pop',
      delta: committedStack.length - firstRemovedIdx,
      nextStack: keptPrefix,
    };
  }

  // Sheet-to-sheet swap: only replace atomically when replacing a single top entry with one new entry.
  // If multiple committed layers are being closed, pop back to keptPrefix first so history never leaks entries.
  const removedCount = committedStack.length - firstRemovedIdx;
  if (removedCount === 1) {
    return {
      type: 'replace',
      nextStack: [...keptPrefix, toPush[0]],
    };
  }

  return {
    type: 'pop',
    delta: removedCount,
    nextStack: keptPrefix,
  };
}

export function analyzeLocationTransition(params: {
  prevPathname: string;
  nextPathname: string;
  prevCommittedStack: OverlayLayerEntry[];
  nextCommittedStack: OverlayLayerEntry[];
  pendingSelfNav: PendingSelfNavigation | null;
}): LocationTransitionResult {
  const {
    prevPathname,
    nextPathname,
    prevCommittedStack,
    nextCommittedStack,
    pendingSelfNav,
  } = params;

  if (prevPathname !== nextPathname) {
    return {
      kind: 'route_change',
      dismissedIds: [...prevCommittedStack].reverse().map((l) => l.id),
      restoredEntries: nextCommittedStack,
    };
  }

  if (pendingSelfNav && overlayStacksEqual(pendingSelfNav.expectedStack, nextCommittedStack)) {
    return {
      kind: 'self_nav',
      dismissedIds: [],
      restoredEntries: [],
    };
  }

  if (overlayStacksEqual(prevCommittedStack, nextCommittedStack)) {
    return {
      kind: 'noop',
      dismissedIds: [],
      restoredEntries: [],
    };
  }

  const prevIds = new Set(prevCommittedStack.map((l) => l.id));
  const nextIds = new Set(nextCommittedStack.map((l) => l.id));

  const dismissedIds: string[] = [];
  for (let i = prevCommittedStack.length - 1; i >= 0; i--) {
    if (!nextIds.has(prevCommittedStack[i].id)) {
      dismissedIds.push(prevCommittedStack[i].id);
    }
  }

  const restoredEntries: OverlayLayerEntry[] = [];
  for (const entry of nextCommittedStack) {
    if (!prevIds.has(entry.id)) {
      restoredEntries.push(entry);
    }
  }

  return {
    kind: 'pop_history',
    dismissedIds,
    restoredEntries,
  };
}
