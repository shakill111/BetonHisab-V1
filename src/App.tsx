/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { Suspense, lazy, useEffect } from 'react';
import { MotionConfig } from 'motion/react';
import toast, { type DefaultToastOptions, ToastBar, Toaster, useToasterStore } from 'react-hot-toast';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  OnboardingPageGuard,
  OnboardingRoute,
  ProtectedRoute,
} from './components/ProtectedRoute';
import { AuthLoadingScreen } from './components/AuthLoadingScreen';
import { UserProvider } from './context/AuthContext';
import { OverlayHistoryProvider } from './context/OverlayHistoryContext';
import { ThemeProvider } from './context/ThemeContext';
import {
  DEFAULT_TOAST_DURATION_MS,
  MAX_EXITING_TOASTS,
  MAX_VISIBLE_TOASTS,
  computeToastCascadeTimers,
  getOverflowToastActions,
} from './utils/toastQueueHelpers';

const TOAST_OPTIONS: DefaultToastOptions = {
  duration: DEFAULT_TOAST_DURATION_MS,
  removeDelay: 260,
  style: {
    borderRadius: '16px',
    background: '#090D0A',
    color: '#FFFFFF',
    border: '1px solid rgba(184, 255, 53, 0.28)',
    boxShadow: '0 14px 30px rgba(0, 0, 0, 0.35)',
    fontSize: '13px',
    fontWeight: 600,
  },
  success: {
    duration: 2000,
    iconTheme: {
      primary: '#B8FF35',
      secondary: '#090D0A',
    },
  },
  error: {
    duration: 2800,
    iconTheme: {
      primary: '#FF4545',
      secondary: '#FFFFFF',
    },
  },
};

const CalculatorPage = lazy(() =>
  import('./pages/CalculatorPage').then((m) => ({ default: m.CalculatorPage }))
);
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const FinalSettlementPage = lazy(() =>
  import('./pages/FinalSettlementPage').then((m) => ({ default: m.FinalSettlementPage }))
);
const HistoryPage = lazy(() =>
  import('./pages/HistoryPage').then((m) => ({ default: m.HistoryPage }))
);
const InfoHubPage = lazy(() =>
  import('./pages/InfoHubPage').then((m) => ({ default: m.InfoHubPage }))
);
const LeavesPage = lazy(() =>
  import('./pages/LeavesPage').then((m) => ({ default: m.LeavesPage }))
);
const LoginPage = lazy(() =>
  import('./pages/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const NotFound404Page = lazy(() =>
  import('./pages/NotFound404Page').then((m) => ({ default: m.NotFound404Page }))
);
const OnboardingPage = lazy(() =>
  import('./pages/OnboardingPage').then((m) => ({ default: m.OnboardingPage }))
);
const PrivacyPolicyPage = lazy(() =>
  import('./pages/PrivacyPolicyPage').then((m) => ({ default: m.PrivacyPolicyPage }))
);
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const ReportsPage = lazy(() =>
  import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage }))
);
const SalaryPage = lazy(() =>
  import('./pages/SalaryPage').then((m) => ({ default: m.SalaryPage }))
);

function ToastLimitController() {
  const { toasts, pausedAt } = useToasterStore(TOAST_OPTIONS);

  useEffect(() => {
    const { dismissIds, removeIds } = getOverflowToastActions(
      toasts,
      MAX_VISIBLE_TOASTS,
      MAX_EXITING_TOASTS
    );
    for (const id of dismissIds) {
      toast.dismiss(id);
    }
    for (const id of removeIds) {
      toast.remove(id);
    }

    const dismissSet = new Set(dismissIds);
    const surviving = toasts.filter((t) => !dismissSet.has(t.id));
    const cascadeTimers = computeToastCascadeTimers(
      surviving,
      Date.now(),
      pausedAt,
      MAX_VISIBLE_TOASTS
    );

    const handles = cascadeTimers.map(({ id, delayMs }) =>
      window.setTimeout(() => {
        toast.dismiss(id);
      }, delayMs)
    );

    return () => {
      for (const handle of handles) {
        window.clearTimeout(handle);
      }
    };
  }, [toasts, pausedAt]);

  return null;
}

export default function App() {
  useEffect(() => {
    const win = window as unknown as {
      Capacitor?: { Plugins?: { SplashScreen?: { hide?: () => Promise<void> } } };
    };
    void win.Capacitor?.Plugins?.SplashScreen?.hide?.();

    let focusTimer: number | undefined;
    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const tag = target.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return;
      if (target.closest('[data-floating-overlay="true"]')) return;
      // Only run virtual-keyboard scroll assist on mobile/touch viewports; desktop never needs scroll hijacking on click.
      const isCoarsePointer =
        typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
      if (!isCoarsePointer || window.innerWidth >= 1024) return;
      if (focusTimer) window.clearTimeout(focusTimer);
      focusTimer = window.setTimeout(() => {
        const box = target.getBoundingClientRect();
        if (box.top >= 72 && box.bottom <= window.innerHeight * 0.56) return;
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 180);
    };

    const isEditableOrSelectable = (target: EventTarget | null): boolean => {
      if (!(target instanceof Element)) return false;
      return Boolean(
        target.closest(
          'input, textarea, select, [contenteditable="true"], .select-text, .payslip-selectable'
        )
      );
    };

    const preventLongPressPopup = (e: Event) => {
      if (isEditableOrSelectable(e.target)) return;
      e.preventDefault();
    };

    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('contextmenu', preventLongPressPopup, { capture: true });
    document.addEventListener('selectstart', preventLongPressPopup, { capture: true });
    document.addEventListener('dragstart', preventLongPressPopup, { capture: true });
    return () => {
      if (focusTimer) window.clearTimeout(focusTimer);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('contextmenu', preventLongPressPopup, true);
      document.removeEventListener('selectstart', preventLongPressPopup, true);
      document.removeEventListener('dragstart', preventLongPressPopup, true);
    };
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <ErrorBoundary>
          <UserProvider>
            <ToastLimitController />
            <Toaster
              position="top-center"
              gutter={10}
              containerClassName="pointer-events-none"
              toastOptions={TOAST_OPTIONS}
            >
              {(t) => (
                <ToastBar
                  toast={t}
                  position="top-center"
                  style={{
                    animation: t.visible
                      ? 'smToastIn 260ms cubic-bezier(0.22, 1, 0.36, 1) forwards'
                      : 'smToastOut 240ms cubic-bezier(0.4, 0, 0.2, 1) forwards',
                    pointerEvents: t.visible ? 'auto' : 'none',
                    willChange: 'transform, opacity',
                  }}
                />
              )}
            </Toaster>
            <BrowserRouter>
              <OverlayHistoryProvider>
                <Suspense fallback={<AuthLoadingScreen showStatus={false} />}>
                  <Routes>
                    <Route path="/login" element={<LoginPage />} />
                    <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />

                    <Route element={<ProtectedRoute />}>
                      <Route element={<OnboardingPageGuard />}>
                        <Route path="/onboarding" element={<OnboardingPage />} />
                      </Route>

                      <Route element={<OnboardingRoute />}>
                        <Route element={<AppShell />}>
                          <Route path="/" element={<DashboardPage />} />
                          <Route path="/history" element={<HistoryPage />} />
                          <Route path="/attendance" element={<Navigate to="/history" replace />} />
                          <Route path="/overtime" element={<Navigate to="/history" replace />} />
                          <Route path="/payslip" element={<SalaryPage />} />
                          <Route path="/salary" element={<Navigate to="/payslip" replace />} />
                          <Route path="/leaves" element={<LeavesPage />} />
                          <Route path="/profile" element={<ProfilePage />} />
                          <Route path="/reports" element={<ReportsPage />} />
                          <Route path="/calculator" element={<CalculatorPage />} />
                          <Route path="/settlement" element={<FinalSettlementPage />} />
                          <Route path="/info" element={<InfoHubPage />} />
                          <Route path="/helplines" element={<Navigate to="/info" replace />} />
                        </Route>
                      </Route>
                    </Route>

                    <Route path="*" element={<NotFound404Page />} />
                  </Routes>
                </Suspense>
              </OverlayHistoryProvider>
            </BrowserRouter>
          </UserProvider>
        </ErrorBoundary>
      </ThemeProvider>
    </MotionConfig>
  );
}
