import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  type DesiredOverlayLayer,
  type OverlayLayerEntry,
  type PendingSelfNavigation,
  analyzeLocationTransition,
  computeStackReconciliation,
  readActiveOverlayStack,
  withOverlayStackInState,
} from '../utils/overlayHistoryHelpers';
import { closeAllFloatingOverlays } from '../utils/floatingOverlayBus';

const SESSION_BOOT_ID = `${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
const DEFERRED_POP_DELAY_MS = 180;

interface LayerHandlers {
  onDismiss: () => void;
  onRestore?: (meta?: Record<string, unknown>) => void;
}

interface OverlayHistoryContextValue {
  hasCommittedLayer: (id: string) => boolean;
  registerHandlers: (id: string, handlers: LayerHandlers) => () => void;
  syncLayerState: (
    id: string,
    isOpen: boolean,
    meta?: Record<string, unknown>
  ) => void;
  prepareRouteExit: () => void;
}

const OverlayHistoryContext = createContext<OverlayHistoryContextValue | null>(null);

export const OverlayHistoryProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const location = useLocation();
  const navigate = useNavigate();

  const committedStack = useMemo(
    () => readActiveOverlayStack(location.state, SESSION_BOOT_ID),
    [location.state]
  );

  const locationRef = useRef(location);
  locationRef.current = location;

  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  const committedStackRef = useRef<OverlayLayerEntry[]>(committedStack);
  committedStackRef.current = committedStack;

  const prevPathnameRef = useRef<string>(location.pathname);
  const prevCommittedStackRef = useRef<OverlayLayerEntry[]>(committedStack);

  const handlersRef = useRef<Map<string, LayerHandlers>>(new Map());
  const desiredMapRef = useRef<Map<string, DesiredOverlayLayer>>(new Map());
  const nextOrderRef = useRef<number>(1);

  const suppressedPushIdsRef = useRef<Set<string>>(new Set());
  const suppressedPopIdsRef = useRef<Set<string>>(new Set());

  const pendingSelfNavRef = useRef<PendingSelfNavigation | null>(null);
  const pendingTimerRef = useRef<number | null>(null);
  const deferredPopTimerRef = useRef<number | null>(null);
  const reconcileScheduledRef = useRef<boolean>(false);
  const scheduleReconcileRef = useRef<() => void>(() => {});
  const suppressUnmountReconcileRef = useRef<boolean>(false);
  const suppressTimerRef = useRef<number | null>(null);

  const clearDeferredPop = useCallback(() => {
    if (deferredPopTimerRef.current !== null) {
      window.clearTimeout(deferredPopTimerRef.current);
      deferredPopTimerRef.current = null;
    }
  }, []);

  const clearPendingSelfNav = useCallback(() => {
    pendingSelfNavRef.current = null;
    if (pendingTimerRef.current !== null) {
      window.clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
  }, []);

  const runReconcile = useCallback(() => {
    if (!reconcileScheduledRef.current) {
      return;
    }
    reconcileScheduledRef.current = false;

    clearDeferredPop();

    if (
      suppressUnmountReconcileRef.current ||
      pendingSelfNavRef.current !== null ||
      locationRef.current.pathname !== prevPathnameRef.current
    ) {
      return;
    }

    const action = computeStackReconciliation({
      committedStack: committedStackRef.current,
      desiredLayers: Array.from(desiredMapRef.current.values()),
      bootId: SESSION_BOOT_ID,
      suppressedPushIds: suppressedPushIdsRef.current,
      suppressedPopIds: suppressedPopIdsRef.current,
    });

    if (action.type === 'noop') {
      return;
    }

    const startPendingTimeout = (expectedStack: OverlayLayerEntry[]) => {
      pendingSelfNavRef.current = { expectedStack };
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
      }
      pendingTimerRef.current = window.setTimeout(() => {
        clearPendingSelfNav();
        scheduleReconcileRef.current();
      }, 600);
    };

    if (action.type === 'pop') {
      // Wait for modal/drawer GPU exit animation to finish before popping browser history
      // so React Router location updates never stall the closing frames.
      const expectedStack = action.nextStack;
      const delta = action.delta;
      deferredPopTimerRef.current = window.setTimeout(() => {
        deferredPopTimerRef.current = null;
        if (
          suppressUnmountReconcileRef.current ||
          pendingSelfNavRef.current !== null ||
          locationRef.current.pathname !== prevPathnameRef.current
        ) {
          return;
        }
        const rechecked = computeStackReconciliation({
          committedStack: committedStackRef.current,
          desiredLayers: Array.from(desiredMapRef.current.values()),
          bootId: SESSION_BOOT_ID,
          suppressedPushIds: suppressedPushIdsRef.current,
          suppressedPopIds: suppressedPopIdsRef.current,
        });
        if (rechecked.type !== 'pop') {
          scheduleReconcileRef.current();
          return;
        }
        startPendingTimeout(rechecked.nextStack.length === expectedStack.length ? rechecked.nextStack : expectedStack);
        navigateRef.current(-rechecked.delta || -delta);
      }, DEFERRED_POP_DELAY_MS);
      return;
    }

    startPendingTimeout(action.nextStack);

    const loc = locationRef.current;
    const href = `${loc.pathname}${loc.search}${loc.hash}`;
    const nextState = withOverlayStackInState(loc.state, action.nextStack);

    navigateRef.current(href, {
      replace: action.type === 'replace',
      state: nextState,
    });
  }, [clearDeferredPop, clearPendingSelfNav]);

  const scheduleReconcile = useCallback(() => {
    if (suppressUnmountReconcileRef.current || reconcileScheduledRef.current) return;
    reconcileScheduledRef.current = true;
    queueMicrotask(runReconcile);
  }, [runReconcile]);
  scheduleReconcileRef.current = scheduleReconcile;

  const prepareRouteExit = useCallback(() => {
    suppressUnmountReconcileRef.current = true;
    reconcileScheduledRef.current = false;
    clearDeferredPop();
    closeAllFloatingOverlays();
    desiredMapRef.current.clear();
    clearPendingSelfNav();
    if (suppressTimerRef.current !== null) {
      window.clearTimeout(suppressTimerRef.current);
    }
    suppressTimerRef.current = window.setTimeout(() => {
      suppressUnmountReconcileRef.current = false;
      suppressTimerRef.current = null;
    }, 500);
  }, [clearDeferredPop, clearPendingSelfNav]);

  // Handle browser Back / Forward (popstate) and route changes
  useEffect(() => {
    const prevPathname = prevPathnameRef.current;
    const prevStack = prevCommittedStackRef.current;

    prevPathnameRef.current = location.pathname;
    prevCommittedStackRef.current = committedStack;

    const transition = analyzeLocationTransition({
      prevPathname,
      nextPathname: location.pathname,
      prevCommittedStack: prevStack,
      nextCommittedStack: committedStack,
      pendingSelfNav: pendingSelfNavRef.current,
    });

    if (transition.kind === 'self_nav') {
      clearDeferredPop();
      clearPendingSelfNav();
      scheduleReconcile();
      return;
    }

    if (transition.kind === 'route_change') {
      clearDeferredPop();
      clearPendingSelfNav();
      closeAllFloatingOverlays();
      reconcileScheduledRef.current = false;
      suppressUnmountReconcileRef.current = false;
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
        suppressTimerRef.current = null;
      }
      suppressedPushIdsRef.current.clear();
      suppressedPopIdsRef.current.clear();
      // Dismiss any open layers belonging to persistent layout (e.g. AppShell) without mutating history
      for (const [id, desired] of Array.from(desiredMapRef.current.entries())) {
        if (desired) {
          suppressedPushIdsRef.current.add(id);
          desiredMapRef.current.delete(id);
          handlersRef.current.get(id)?.onDismiss();
          window.setTimeout(() => {
            suppressedPushIdsRef.current.delete(id);
          }, 250);
        }
      }
      for (const entry of transition.restoredEntries) {
        const handler = handlersRef.current.get(entry.id);
        if (handler?.onRestore) {
          suppressedPopIdsRef.current.add(entry.id);
          handler.onRestore(entry.meta);
          window.setTimeout(() => {
            suppressedPopIdsRef.current.delete(entry.id);
          }, 250);
        }
      }
      return;
    }

    if (transition.kind === 'pop_history') {
      clearDeferredPop();
      clearPendingSelfNav();
      closeAllFloatingOverlays();

      for (const id of transition.dismissedIds) {
        suppressedPushIdsRef.current.add(id);
        desiredMapRef.current.delete(id);
        handlersRef.current.get(id)?.onDismiss();
        window.setTimeout(() => {
          suppressedPushIdsRef.current.delete(id);
        }, 250);
      }

      for (const entry of transition.restoredEntries) {
        const handler = handlersRef.current.get(entry.id);
        if (handler?.onRestore) {
          suppressedPopIdsRef.current.add(entry.id);
          handler.onRestore(entry.meta);
          window.setTimeout(() => {
            suppressedPopIdsRef.current.delete(entry.id);
          }, 250);
        }
      }
    }
  }, [
    location.key,
    location.pathname,
    committedStack,
    clearDeferredPop,
    clearPendingSelfNav,
    scheduleReconcile,
  ]);

  // Android / Capacitor / Cordova WebView hardware backbutton bridge
  useEffect(() => {
    const handleHardwareBackButton = (e: Event) => {
      if (committedStackRef.current.length > 0) {
        e.preventDefault();
        window.history.back();
      }
    };
    document.addEventListener('backbutton', handleHardwareBackButton);
    return () => {
      document.removeEventListener('backbutton', handleHardwareBackButton);
      clearDeferredPop();
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
      }
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
      }
    };
  }, [clearDeferredPop]);

  const hasCommittedLayer = useCallback((id: string) => {
    return committedStackRef.current.some((entry) => entry.id === id);
  }, []);

  const registerHandlers = useCallback(
    (id: string, handlers: LayerHandlers) => {
      handlersRef.current.set(id, handlers);
      return () => {
        if (handlersRef.current.get(id) === handlers) {
          handlersRef.current.delete(id);
        }
        if (desiredMapRef.current.has(id)) {
          desiredMapRef.current.delete(id);
          if (!suppressUnmountReconcileRef.current) {
            scheduleReconcile();
          }
        }
      };
    },
    [scheduleReconcile]
  );

  const syncLayerState = useCallback(
    (id: string, isOpen: boolean, meta?: Record<string, unknown>) => {
      if (suppressUnmountReconcileRef.current) {
        return;
      }
      if (isOpen) {
        suppressedPopIdsRef.current.delete(id);
        if (suppressedPushIdsRef.current.has(id)) {
          return;
        }
        const existing = desiredMapRef.current.get(id);
        desiredMapRef.current.set(id, {
          id,
          order: existing ? existing.order : nextOrderRef.current++,
          ...(meta !== undefined ? { meta } : {}),
        });
      } else {
        suppressedPushIdsRef.current.delete(id);
        desiredMapRef.current.delete(id);
      }
      scheduleReconcile();
    },
    [scheduleReconcile]
  );

  const value = useMemo<OverlayHistoryContextValue>(
    () => ({
      hasCommittedLayer,
      registerHandlers,
      syncLayerState,
      prepareRouteExit,
    }),
    [hasCommittedLayer, prepareRouteExit, registerHandlers, syncLayerState]
  );

  return (
    <OverlayHistoryContext.Provider value={value}>
      {children}
    </OverlayHistoryContext.Provider>
  );
};

export function useOverlayHistory(): OverlayHistoryContextValue | null {
  return useContext(OverlayHistoryContext);
}

interface UseOverlayLayerOptions {
  id: string;
  isOpen: boolean;
  meta?: Record<string, unknown>;
  onDismiss: () => void;
  onRestore?: (meta?: Record<string, unknown>) => void;
}

export function useOverlayLayer({
  id,
  isOpen,
  meta,
  onDismiss,
  onRestore,
}: UseOverlayLayerOptions): void {
  const ctx = useOverlayHistory();

  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  const onRestoreRef = useRef(onRestore);
  onRestoreRef.current = onRestore;

  const metaRef = useRef(meta);
  metaRef.current = meta;

  const hasRestore = Boolean(onRestore);

  useEffect(() => {
    if (!ctx) return;
    const handlers: LayerHandlers = {
      onDismiss: () => onDismissRef.current(),
      ...(hasRestore
        ? { onRestore: (restoredMeta?: Record<string, unknown>) => onRestoreRef.current?.(restoredMeta) }
        : {}),
    };
    return ctx.registerHandlers(id, handlers);
  }, [ctx, id, hasRestore]);

  useEffect(() => {
    if (!ctx) return;
    ctx.syncLayerState(id, isOpen, metaRef.current);
  }, [ctx, id, isOpen]);
}
