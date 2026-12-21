import React, { Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import toast from 'react-hot-toast';
import {
  BarChart3,
  Bell,
  BookOpen,
  Calculator,
  CalendarDays,
  CalendarHeart,
  CalendarOff,
  CheckCircle2,
  ChevronRight,
  Copy,
  Download,
  FileLock2,
  Globe,
  Headphones,
  Home,
  KeyRound,
  LogIn,
  LogOut,
  Menu,
  MessageCircle,
  PhoneCall,
  Scale,
  Share2,
  Smartphone,
  SunMoon,
  UserCircle,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useApp } from '../context/AppContext';
import { useOverlayHistory, useOverlayLayer } from '../context/OverlayHistoryContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { formatNumberLocalized } from '../utils/dateHelpers';
import { BottomSheet } from './BottomSheet';
import { BrandLogo, BrandWordmark } from './BrandLogo';
import { DemoAccountBanner } from './DemoAccountBanner';
import { HolidayAdjustmentsModal } from './HolidayAdjustmentsModal';
import { InfoHintButton } from './InfoHintButton';
import { LanguageToggle } from './LanguageToggle';
import { OfflineIndicator } from './OfflineIndicator';
import { PWAInstallPromptSheet } from './PWAInstallPromptSheet';
import { SkeletonLoader } from './SkeletonLoader';
import { ThemeToggle } from './ThemeToggle';

interface SidebarToggleRowProps {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

const SidebarToggleRow: React.FC<SidebarToggleRowProps> = ({
  id,
  label,
  description,
  checked,
  onChange,
}) => (
  <div className="flex min-h-[56px] items-center justify-between gap-3 px-2 py-2">
    <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
      <p className="text-sm font-semibold text-[var(--text-primary)]">{label}</p>
      <p className="mt-0.5 text-xs text-[var(--text-muted)]">{description}</p>
    </label>
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus:outline-none ${
        checked ? 'bg-[#75E900] dark:bg-[#B8FF35]' : 'bg-[var(--border-strong)]'
      }`}
    >
      <span
        className={`inline-block h-5 w-5 transform rounded-full shadow-sm transition-transform ${
          checked ? 'translate-x-6 bg-white dark:bg-[#090D0A]' : 'translate-x-1 bg-white'
        }`}
      />
    </button>
  </div>
);

export const AppShell: React.FC = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const {
    user,
    isDemoAccount,
    language,
    setLanguage,
    notificationPrefs,
    setNotificationPrefs,
    requestPushPermission,
    holidayCompensationTarget,
    completedHolidayAdjustments,
    signOut,
  } = useApp();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const overlayHistory = useOverlayHistory();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [remindersSheetOpen, setRemindersSheetOpen] = useState(false);
  const [holidayModalOpen, setHolidayModalOpen] = useState(false);
  const [contactSheetOpen, setContactSheetOpen] = useState(false);
  const [logoutSheetOpen, setLogoutSheetOpen] = useState(false);
  const [shareSheetOpen, setShareSheetOpen] = useState(false);

  useOverlayLayer({
    id: 'app-mobile-drawer',
    isOpen: sidebarOpen,
    onDismiss: () => setSidebarOpen(false),
    onRestore: () => setSidebarOpen(true),
  });

  useOverlayLayer({
    id: 'app-install-guide',
    isOpen: installGuideOpen,
    onDismiss: () => setInstallGuideOpen(false),
    onRestore: () => setInstallGuideOpen(true),
  });

  // Close mobile sidebar when route changes
  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  // Escape closes mobile drawer or install guide modal
  useEffect(() => {
    if (!sidebarOpen && !installGuideOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSidebarOpen(false);
        setInstallGuideOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen, installGuideOpen]);

  // Unified 5-Tab Bottom Navigation: Home, History, Pay Slip, Leaves, Profile
  const primaryNavItems = [
    { to: '/', label: t('nav.home'), icon: Home, end: true },
    { to: '/history', label: t('nav.history'), icon: CalendarDays, end: false },
    { to: '/payslip', label: t('nav.payslip'), icon: Wallet, end: false },
    { to: '/leaves', label: t('nav.leaves'), icon: CalendarOff, end: false },
    { to: '/profile', label: t('nav.profile'), icon: UserCircle, end: false },
  ];

  const toolsNavItems = [
    { to: '/calculator', label: t('nav.calculator'), icon: Calculator },
    { to: '/settlement', label: t('nav.settlement'), icon: Scale },
    { to: '/reports', label: t('nav.reports'), icon: BarChart3 },
    { to: '/info', label: t('nav.infoHub'), icon: BookOpen },
  ];

  const handleInstallClick = async () => {
    if (isInstalled) return;
    if (isInstallable) {
      const installPromise = install();
      setSidebarOpen(false);
      await installPromise;
      return;
    }
    setSidebarOpen(false);
    setInstallGuideOpen(true);
  };

  const copyAppLink = async (shareUrl: string) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(shareUrl);
        return true;
      }
    } catch {
      // Fallback below
    }
    try {
      const textarea = document.createElement('textarea');
      textarea.value = shareUrl;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      return copied;
    } catch {
      return false;
    }
  };

  const handleShareApp = async () => {
    const shareUrl = window.location.origin;
    const shareTitle = t('appName');
    const shareText = t('nav.shareMessage');

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl,
        });
        setSidebarOpen(false);
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          setSidebarOpen(false);
          return;
        }
      }
    }

    const copied = await copyAppLink(shareUrl);
    if (copied) {
      toast.success(t('nav.linkCopiedToast'));
    }
    setSidebarOpen(false);
    setShareSheetOpen(true);
  };

  const handleLoginOrSwitch = async () => {
    overlayHistory?.prepareRouteExit();
    setSidebarOpen(false);
    if (user) {
      await signOut();
    }
    navigate('/login', { replace: true });
  };

  const handleCreateRealAccount = async () => {
    overlayHistory?.prepareRouteExit();
    setSidebarOpen(false);
    if (user) {
      await signOut();
    }
    navigate('/login?mode=signup', { replace: true });
  };

  const handleTogglePush = async (next: boolean) => {
    if (!next) {
      setNotificationPrefs({ pushEnabled: false });
      return;
    }
    const result = await requestPushPermission();
    if (result.granted) {
      toast.success(t('profile.pushEnabledToast'));
    } else if (result.status === 'unsupported') {
      toast(t('profile.pushUnsupportedToast'));
    } else {
      toast.error(t('profile.pushPermissionDeniedToast'));
    }
  };

  const handleOpenAccountSecurity = (isMobileDrawer: boolean) => {
    if (location.pathname !== '/profile') {
      overlayHistory?.prepareRouteExit();
    }
    setSidebarOpen(false);
    navigate('/profile?section=security#account-security', {
      replace: isMobileDrawer,
      state: { focusSecurity: true, ts: Date.now() },
    });
  };

  const renderSidebarContent = (isMobileDrawer: boolean) => (
    <div className="flex flex-col h-full justify-between gap-4">
      <div className="space-y-4">
        {/* Section 1: Main 5 Tabs (with compact Close button inline on Mobile Drawer) */}
        <section className="space-y-2">
          <div className="flex items-center justify-between px-1.5">
            <h2 className="text-sm font-extrabold tracking-tight text-[var(--text-primary)]">
              {t('nav.menuSection')}
            </h2>
            {isMobileDrawer && (
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label={t('nav.closeMenu')}
                className="min-h-[36px] min-w-[36px] -mr-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-primary)] flex items-center justify-center active:scale-95 transition-transform shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <nav
            className="rounded-3xl glossy-subcard p-1.5 space-y-1"
            aria-label={t('nav.menuSection')}
          >
            {primaryNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  replace={isMobileDrawer}
                  onClick={(e) => {
                    if (location.pathname === item.to) {
                      if (isMobileDrawer) e.preventDefault();
                      setSidebarOpen(false);
                      return;
                    }
                    overlayHistory?.prepareRouteExit();
                    setSidebarOpen(false);
                  }}
                  className={({ isActive }) =>
                    `min-h-[46px] flex items-center gap-3.5 rounded-2xl px-3.5 py-2.5 text-[15px] tracking-tight transition-all whitespace-nowrap ${
                      isActive
                        ? 'liquid-neon-btn font-extrabold'
                        : 'font-bold text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon
                        className={`w-[18px] h-[18px] shrink-0 ${
                          isActive ? 'text-[#090D0A]' : 'text-accent-neon'
                        }`}
                        aria-hidden="true"
                      />
                      <span>{item.label}</span>
                    </>
                  )}
                </NavLink>
              );
            })}
          </nav>
        </section>

        {/* Section 2: Tools & Resources */}
        <section className="space-y-2">
          <h2 className="px-1.5 text-sm font-extrabold tracking-tight text-[var(--text-primary)]">
            {t('nav.toolsSection')}
          </h2>
          <nav
            className="rounded-3xl glossy-subcard p-1.5 space-y-1"
            aria-label={t('nav.toolsSection')}
          >
            {toolsNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  replace={isMobileDrawer}
                  onClick={(e) => {
                    if (location.pathname === item.to) {
                      if (isMobileDrawer) e.preventDefault();
                      setSidebarOpen(false);
                      return;
                    }
                    overlayHistory?.prepareRouteExit();
                    setSidebarOpen(false);
                  }}
                  className={({ isActive }) =>
                    `min-h-[46px] flex items-center gap-3.5 rounded-2xl px-3.5 py-2.5 text-[15px] tracking-tight transition-all whitespace-nowrap ${
                      isActive
                        ? 'bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30 dark:bg-[#B8FF35] dark:text-[#090D0A] dark:border-transparent font-extrabold shadow-xs'
                        : 'font-bold text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon
                        className={`w-[18px] h-[18px] shrink-0 ${
                          isActive ? 'text-[#B8FF35] dark:text-[#090D0A]' : 'text-accent-neon'
                        }`}
                        aria-hidden="true"
                      />
                      <span>{item.label}</span>
                    </>
                  )}
                </NavLink>
              );
            })}

            <button
              type="button"
              onClick={() => {
                setSidebarOpen(false);
                setHolidayModalOpen(true);
              }}
              className="w-full min-h-[46px] flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-[15px] font-bold tracking-tight text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-all"
            >
              <span className="flex items-center gap-3.5 min-w-0">
                <CalendarHeart className="w-[18px] h-[18px] text-accent-neon shrink-0" aria-hidden="true" />
                <span className="truncate">{t('profile.holidayAdjustmentsLink')}</span>
              </span>
              <span className="px-2.5 py-0.5 rounded-xl bg-[#090D0A] dark:bg-[var(--bg-surface)] border border-[#B8FF35]/35 dark:border-[#B8FF35]/30 text-xs font-extrabold text-[#B8FF35] tabular-nums shrink-0">
                {formatNumberLocalized(completedHolidayAdjustments, language)}/
                {formatNumberLocalized(holidayCompensationTarget, language)}
              </span>
            </button>
          </nav>
        </section>

        {/* Section 3: Account, Security & Support (Moved above App & Preferences) */}
        <section className="space-y-2">
          <div className="px-1.5 space-y-0.5">
            <h2 className="text-sm font-extrabold tracking-tight text-[var(--text-primary)]">
              {t('nav.accountSection')}
            </h2>
            {isDemoAccount && (
              <p className="text-[11px] font-extrabold text-[#B84E00] dark:text-[#FFA754] leading-snug">
                {t('demo.sidebarStatus')}
              </p>
            )}
          </div>

          <div className="rounded-3xl glossy-subcard p-1.5 space-y-1">
            {isDemoAccount && (
              <button
                type="button"
                onClick={() => void handleCreateRealAccount()}
                className="w-full min-h-[44px] flex items-center justify-between gap-2 rounded-2xl liquid-neon-btn px-3.5 py-2 text-[13px] font-extrabold tracking-tight"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <UserPlus className="w-[17px] h-[17px] shrink-0" aria-hidden="true" />
                  <span className="truncate">{t('demo.sidebarSignUpCta')}</span>
                </span>
                <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={() => handleOpenAccountSecurity(isMobileDrawer)}
              className="w-full min-h-[46px] flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-[15px] font-bold tracking-tight text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors"
            >
              <span className="flex items-center gap-3.5 min-w-0">
                <KeyRound className="w-[18px] h-[18px] text-accent-neon shrink-0" aria-hidden="true" />
                <span className="truncate">{t('nav.accountSecurityLink')}</span>
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => {
                setSidebarOpen(false);
                setContactSheetOpen(true);
              }}
              className="w-full min-h-[46px] flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-[15px] font-bold tracking-tight text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors"
            >
              <span className="flex items-center gap-3.5 min-w-0">
                <Headphones className="w-[18px] h-[18px] text-accent-neon shrink-0" aria-hidden="true" />
                <span className="truncate">{t('profile.contactUsBtn')}</span>
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
            </button>

            <NavLink
              to="/privacy-policy"
              state={{ from: location.pathname }}
              replace={isMobileDrawer}
              onClick={(e) => {
                if (location.pathname === '/privacy-policy') {
                  if (isMobileDrawer) e.preventDefault();
                  setSidebarOpen(false);
                  return;
                }
                overlayHistory?.prepareRouteExit();
                setSidebarOpen(false);
              }}
              className={({ isActive }) =>
                `w-full min-h-[46px] flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-[15px] font-bold tracking-tight transition-colors ${
                  isActive
                    ? 'bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30 dark:bg-[#B8FF35] dark:text-[#090D0A] dark:border-transparent font-extrabold'
                    : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span className="flex items-center gap-3.5 min-w-0">
                    <FileLock2
                      className={`w-[18px] h-[18px] shrink-0 ${
                        isActive ? 'text-[#B8FF35] dark:text-[#090D0A]' : 'text-accent-neon'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{t('profile.privacyPolicyLink')}</span>
                  </span>
                  <ChevronRight
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-[#B8FF35] dark:text-[#090D0A]' : 'text-[var(--text-muted)]'
                    }`}
                    aria-hidden="true"
                  />
                </>
              )}
            </NavLink>

            <button
              type="button"
              onClick={handleLoginOrSwitch}
              className="w-full min-h-[46px] flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-[15px] font-extrabold tracking-tight text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors"
            >
              <span className="flex items-center gap-3.5 min-w-0">
                <LogIn className="w-[18px] h-[18px] text-accent-neon shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {user ? t('nav.switchAccount') : t('nav.loginSignup')}
                </span>
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
            </button>
          </div>
        </section>

        {/* Section 4: App & Preferences */}
        <section className="space-y-2">
          <h2 className="px-1.5 text-sm font-extrabold tracking-tight text-[var(--text-primary)]">
            {t('nav.appSection')}
          </h2>
          <div className="rounded-3xl glossy-subcard p-2 space-y-3">
            {/* Theme Mode (Light / Dark / System) */}
            <div className="space-y-1.5 px-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-secondary)]">
                <SunMoon className="w-3.5 h-3.5 text-accent-neon shrink-0" aria-hidden="true" />
                <span>{t('profile.themeHeading')}</span>
              </div>
              <ThemeToggle variant="segmented" />
            </div>

            {/* Language Selector */}
            <div className="space-y-1.5 px-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-secondary)]">
                <Globe className="w-3.5 h-3.5 text-accent-neon shrink-0" aria-hidden="true" />
                <span>{t('profile.language')}</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 rounded-2xl p-1 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <button
                  type="button"
                  onClick={() => setLanguage('bn')}
                  className={`min-h-[40px] rounded-xl text-[13px] font-extrabold active:scale-95 transition-all ${
                    language === 'bn'
                      ? 'liquid-neon-btn'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  বাংলা
                </button>
                <button
                  type="button"
                  onClick={() => setLanguage('en')}
                  className={`min-h-[40px] rounded-xl text-[13px] font-extrabold active:scale-95 transition-all ${
                    language === 'en'
                      ? 'liquid-neon-btn'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  English
                </button>
              </div>
            </div>

            {/* Reminders & Install App */}
            <div className="pt-1.5 border-t border-[var(--border-subtle)] space-y-2">
              <button
                type="button"
                onClick={() => {
                  setSidebarOpen(false);
                  setRemindersSheetOpen(true);
                }}
                className="w-full min-h-[46px] flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-[15px] font-bold tracking-tight text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors"
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <Bell className="w-[18px] h-[18px] text-accent-neon shrink-0" aria-hidden="true" />
                  <span className="truncate">{t('profile.notificationsHeading')}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
              </button>

              <div className="flex items-center gap-2 px-1">
                {isInstalled ? (
                  <div className="flex-1 min-w-0 min-h-[42px] rounded-2xl bg-[#090D0A] dark:bg-[#B8FF35]/12 border border-[#B8FF35]/35 px-3 py-2 flex items-center gap-2 text-[13px] font-extrabold text-[#B8FF35]">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t('nav.appInstalled')}</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleInstallClick}
                    className="flex-1 min-w-0 min-h-[42px] rounded-2xl bg-[#090D0A] dark:bg-[var(--bg-surface)] border border-[#28312A] dark:border-[#B8FF35]/40 px-3 py-2 flex items-center justify-center gap-1.5 text-[13px] font-extrabold text-white hover:border-[#B8FF35] active:scale-95 transition-all shadow-xs"
                  >
                    <Download className="w-4 h-4 text-[#B8FF35] shrink-0" aria-hidden="true" />
                    <span className="truncate">{t('nav.installApp')}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    void handleShareApp();
                  }}
                  aria-label={t('nav.shareApp')}
                  className="shrink-0 min-h-[42px] rounded-2xl liquid-neon-btn px-3.5 py-2 flex items-center justify-center gap-1.5 text-[13px] font-extrabold"
                >
                  <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t('nav.shareApp')}</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Prominent Red Sign-Out Button at Bottom */}
      {user && (
        <div className="pt-2 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => {
              setSidebarOpen(false);
              setLogoutSheetOpen(true);
            }}
            className="w-full min-h-[48px] rounded-2xl liquid-red-btn px-4 py-2.5 flex items-center justify-center gap-2.5 text-[15px] font-extrabold"
          >
            <LogOut className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
            <span className="truncate">{t('auth.signOut')}</span>
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <OfflineIndicator />
      <PWAInstallPromptSheet />

      <div className="w-full min-h-screen relative bg-[var(--bg-canvas)] overflow-x-clip lg:grid lg:grid-cols-[292px_1fr] xl:grid-cols-[312px_1fr] lg:gap-6 lg:px-6 lg:py-6">
        {/* Desktop Navigation Rail */}
        <aside className="hidden lg:flex lg:flex-col lg:sticky lg:top-6 lg:h-[calc(100vh-3rem)] rounded-3xl glossy-card p-5 overflow-y-auto overscroll-contain">
          {renderSidebarContent(false)}
        </aside>

        {/* Mobile Left Slide-Over Sidebar Drawer */}
        <AnimatePresence>
          {sidebarOpen && (
            <motion.div
              key="app-mobile-drawer-layer"
              initial={{ opacity: 1 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 1, pointerEvents: 'none' }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 z-50 lg:hidden overscroll-contain"
            >
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, pointerEvents: 'none' }}
                transition={{ duration: 0.14 }}
                onClick={() => setSidebarOpen(false)}
                style={{ willChange: 'opacity' }}
                className="fixed inset-0 bg-[#090D0A]/68 overscroll-contain"
                aria-hidden="true"
              />
              <motion.aside
                role="dialog"
                aria-modal="true"
                aria-label={t('nav.openMenu')}
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%', pointerEvents: 'none' }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                style={{ willChange: 'transform' }}
                className="relative z-10 h-full w-[min(86vw,328px)] bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] shadow-[0_24px_60px_-14px_rgba(0,0,0,0.65)] p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain"
              >
                {renderSidebarContent(true)}
              </motion.aside>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Install Guide Modal when native browser prompt isn't available yet */}
        <AnimatePresence>
          {installGuideOpen && (
            <motion.div
              key="app-install-guide-layer"
              initial={{ opacity: 1 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 1, pointerEvents: 'none' }}
              transition={{ duration: 0.14 }}
              className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center p-4 overscroll-contain"
            >
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, pointerEvents: 'none' }}
                transition={{ duration: 0.12 }}
                onClick={() => setInstallGuideOpen(false)}
                style={{ willChange: 'opacity' }}
                className="fixed inset-0 bg-[#090D0A]/68 overscroll-contain"
                aria-hidden="true"
              />
              <motion.div
                role="dialog"
                aria-modal="true"
                aria-label={t('nav.installGuideTitle')}
                initial={{ opacity: 0, y: 12, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.97, pointerEvents: 'none' }}
                transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                style={{ willChange: 'transform, opacity' }}
                className="relative z-10 w-full max-w-sm rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-2xl space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="h-9 w-9 rounded-2xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30 flex items-center justify-center shrink-0">
                      <Smartphone className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <h2 className="text-sm font-extrabold text-[var(--text-primary)] truncate">
                      {t('nav.installGuideTitle')}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInstallGuideOpen(false)}
                    aria-label={t('common.close')}
                    className="min-h-[36px] min-w-[36px] rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-surface-2)] flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-2 text-xs text-[var(--text-secondary)] leading-relaxed">
                  {!isIOS && (
                    <div className="rounded-2xl glossy-subcard p-3">
                      {t('nav.installGuideAndroid')}
                    </div>
                  )}
                  <div className="rounded-2xl glossy-subcard p-3">
                    {t('nav.installGuideIos')}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setInstallGuideOpen(false)}
                  className="w-full min-h-[46px] rounded-2xl liquid-neon-btn text-sm font-extrabold"
                >
                  {t('common.close')}
                </button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Mobile-First Viewport Column */}
        <div className="flex flex-col min-h-screen min-w-0 lg:min-h-0">
          {/* Unified Mobile Sticky Top Bar with Top-Left Menu Trigger + Brand Logo (No Info Hub icon) */}
          <header className="sticky top-0 z-30 top-header-safe px-4 sm:px-6 glass-bar border-b flex items-center justify-between lg:hidden">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label={t('nav.openMenu')}
                aria-expanded={sidebarOpen}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[#75E900]/60 active:scale-95 transition-transform shrink-0"
              >
                <Menu className="w-5 h-5" aria-hidden="true" />
              </button>

              <NavLink
                to="/"
                className="flex items-center gap-2 text-base font-extrabold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0"
              >
                <BrandLogo size={34} />
                <BrandWordmark className="text-[17px] font-extrabold tracking-tight text-[var(--text-primary)]" />
              </NavLink>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <ThemeToggle variant="compact" />
              <LanguageToggle />
            </div>
          </header>

          {/* Animated Page Outlet */}
          <main className="flex-1 min-w-0 px-4 sm:px-6 pt-3 sm:pt-4 main-safe-pb lg:px-0 lg:pt-0 lg:pb-8">
            {isDemoAccount && location.pathname !== '/' && (
              <DemoAccountBanner variant="strip" />
            )}
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.08, ease: [0.2, 0, 0, 1] }}
            >
              <Suspense fallback={<SkeletonLoader />}>
                <Outlet />
              </Suspense>
            </motion.div>
          </main>

          {/* Glossy Liquid-Glass Fixed 5-Tab Bottom Navigation Bar */}
          <nav
            aria-label="Mobile bottom navigation"
            className="lg:hidden fixed bottom-0 left-0 right-0 z-40 glass-bar border-t bottom-nav-safe shadow-[0_-10px_30px_rgba(0,0,0,0.08)] dark:shadow-[0_-12px_36px_rgba(0,0,0,0.6)]"
          >
            <div className="w-full max-w-2xl mx-auto grid grid-cols-5 h-16 items-center px-2 sm:px-6 gap-1">
              {primaryNavItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      `relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-2xl active:scale-95 transition-all ${
                        isActive
                          ? 'text-[#090D0A]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && (
                          <motion.span
                            layoutId="bottom-nav-active-pill"
                            transition={{ type: 'spring', stiffness: 640, damping: 38, mass: 0.7 }}
                            className="absolute inset-x-0.5 inset-y-1 rounded-2xl bg-gradient-to-b from-[#CCFF66] via-[#B8FF35] to-[#75E900] shadow-[0_6px_18px_rgba(117,233,0,0.42),inset_0_1px_0_rgba(255,255,255,0.65)]"
                            aria-hidden="true"
                          />
                        )}
                        <Icon
                          className="relative z-10 w-[18px] h-[18px] shrink-0"
                          strokeWidth={isActive ? 2.5 : 1.9}
                          aria-hidden="true"
                        />
                        <span
                          className={`relative z-10 text-[11px] leading-none whitespace-nowrap ${
                            isActive ? 'font-extrabold' : 'font-bold'
                          }`}
                        >
                          {item.label}
                        </span>
                      </>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </nav>
        </div>
      </div>

      {/* BottomSheet: Reminders & Push Alerts */}
      <BottomSheet
        isOpen={remindersSheetOpen}
        onClose={() => setRemindersSheetOpen(false)}
        title={t('profile.notificationsHeading')}
        titleExtra={
          <InfoHintButton
            title={t('profile.remindersInfoTitle')}
            body={t('profile.remindersInfoBody')}
            ariaLabel={t('profile.remindersInfoTitle')}
          />
        }
        historyId="app-reminders"
        onRestore={() => setRemindersSheetOpen(true)}
      >
        <div className="divide-y divide-[var(--border-subtle)]">
          <SidebarToggleRow
            id="sidebar-pref-push"
            label={t('profile.pushNotificationsLabel')}
            description={t('profile.pushNotificationsDesc')}
            checked={notificationPrefs.pushEnabled}
            onChange={(val) => {
              void handleTogglePush(val);
            }}
          />
          <SidebarToggleRow
            id="sidebar-pref-daily-log"
            label={t('profile.dailyLogReminder')}
            description={t('profile.dailyLogReminderDesc')}
            checked={notificationPrefs.dailyLogReminder}
            onChange={(val) => setNotificationPrefs({ dailyLogReminder: val })}
          />
          <SidebarToggleRow
            id="sidebar-pref-payday"
            label={t('profile.paydayAlert')}
            description={t('profile.paydayAlertDesc')}
            checked={notificationPrefs.paydayAlert}
            onChange={(val) => setNotificationPrefs({ paydayAlert: val })}
          />
          <SidebarToggleRow
            id="sidebar-pref-holiday"
            label={t('profile.holidayAlert')}
            description={t('profile.holidayAlertDesc')}
            checked={notificationPrefs.holidayCompAlert}
            onChange={(val) => setNotificationPrefs({ holidayCompAlert: val })}
          />
        </div>
      </BottomSheet>

      {/* BottomSheet: Contact Support */}
      <BottomSheet
        isOpen={contactSheetOpen}
        onClose={() => setContactSheetOpen(false)}
        title={t('profile.contactUsBtn')}
        historyId="app-contact"
        onRestore={() => setContactSheetOpen(true)}
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{t('profile.contactUsDesc')}</p>
          <div className="rounded-2xl glossy-subcard px-4 py-3 text-sm font-semibold text-[var(--text-primary)]">
            {t('profile.supportEmailLabel')}
          </div>
          <Link
            to="/info"
            replace
            onClick={(e) => {
              if (location.pathname === '/info') {
                e.preventDefault();
                setContactSheetOpen(false);
                return;
              }
              overlayHistory?.prepareRouteExit();
              setContactSheetOpen(false);
            }}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl liquid-neon-btn px-4 py-3 text-sm font-extrabold"
          >
            <PhoneCall className="h-4 w-4" aria-hidden="true" />
            <span>{t('profile.helplinesLink')}</span>
          </Link>
        </div>
      </BottomSheet>

      {/* BottomSheet: Logout Confirmation */}
      <BottomSheet
        isOpen={logoutSheetOpen}
        onClose={() => setLogoutSheetOpen(false)}
        title={t('profile.logoutConfirmTitle')}
        subtitle={t('profile.logoutConfirmDesc')}
        historyId="app-logout"
        onRestore={() => setLogoutSheetOpen(true)}
      >
        <div className="grid grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            onClick={() => setLogoutSheetOpen(false)}
            className="min-h-[48px] rounded-2xl glossy-subcard px-4 text-sm font-extrabold text-[var(--text-primary)] active:scale-95 transition-transform"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            onClick={async () => {
              overlayHistory?.prepareRouteExit();
              setLogoutSheetOpen(false);
              await signOut();
              navigate('/login', { replace: true });
            }}
            className="min-h-[48px] rounded-2xl liquid-red-btn px-4 text-sm font-extrabold"
          >
            {t('profile.confirmLogoutBtn')}
          </button>
        </div>
      </BottomSheet>

      {/* BottomSheet: Fallback Share Sheet (when native Web Share API is unavailable) */}
      <BottomSheet
        isOpen={shareSheetOpen}
        onClose={() => setShareSheetOpen(false)}
        title={t('nav.shareSheetTitle')}
        historyId="app-share"
        onRestore={() => setShareSheetOpen(true)}
      >
        <div className="space-y-3">
          <div className="rounded-2xl glossy-subcard px-3.5 py-3 text-xs font-semibold text-[var(--text-secondary)] break-all select-text">
            {typeof window !== 'undefined' ? window.location.origin : ''}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <a
              href={`https://wa.me/?text=${encodeURIComponent(
                `${t('nav.shareMessage')} ${typeof window !== 'undefined' ? window.location.origin : ''}`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setShareSheetOpen(false)}
              className="min-h-[46px] rounded-2xl liquid-neon-btn px-4 py-2.5 text-sm font-extrabold flex items-center justify-center gap-2"
            >
              <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>WhatsApp</span>
            </a>

            <button
              type="button"
              onClick={async () => {
                const ok = await copyAppLink(window.location.origin);
                if (ok) toast.success(t('nav.linkCopiedToast'));
                setShareSheetOpen(false);
              }}
              className="min-h-[46px] rounded-2xl bg-[#090D0A] dark:bg-[var(--bg-surface-2)] border border-[#28312A] dark:border-[#B8FF35]/40 text-[#B8FF35] hover:border-[#B8FF35] px-4 py-2.5 text-sm font-extrabold flex items-center justify-center gap-2 active:scale-95 transition-all"
            >
              <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t('nav.copyLinkBtn')}</span>
            </button>
          </div>
        </div>
      </BottomSheet>

      {/* Holiday Adjustments Modal */}
      <HolidayAdjustmentsModal
        isOpen={holidayModalOpen}
        onClose={() => setHolidayModalOpen(false)}
        historyId="app-holiday-adjustments"
        onRestore={() => setHolidayModalOpen(true)}
      />
    </div>
  );
};
