import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Eye, Info, LogIn, RotateCcw, UserPlus } from 'lucide-react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { useApp } from '../context/AppContext';
import { useOverlayHistory } from '../context/OverlayHistoryContext';

interface DemoAccountBannerProps {
  variant: 'card' | 'strip';
}

export const DemoAccountBanner: React.FC<DemoAccountBannerProps> = ({ variant }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isDemoAccount, resetDemoData, signOut } = useApp();
  const overlayHistory = useOverlayHistory();
  const [switching, setSwitching] = useState(false);

  if (!isDemoAccount) return null;

  const handleResetDemo = () => {
    if (switching) return;
    resetDemoData();
    toast.success(t('demo.resetSuccessToast'));
  };

  const handleGoToAuth = async (targetMode: 'signup' | 'login') => {
    if (switching) return;
    setSwitching(true);
    try {
      overlayHistory?.prepareRouteExit();
      await signOut();
      navigate(targetMode === 'signup' ? '/login?mode=signup' : '/login', {
        replace: true,
      });
    } finally {
      setSwitching(false);
    }
  };

  if (variant === 'strip') {
    return (
      <section
        aria-label={t('demo.stripTitle')}
        className="mb-3.5 rounded-2xl border border-[#FF8A24]/45 bg-gradient-to-r from-[#FF8A24]/14 via-[var(--bg-surface)] to-[#B8FF35]/8 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-xs"
      >
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <span className="h-8 w-8 rounded-xl bg-[#FF8A24] text-[#090D0A] flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
            <Eye className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-xs sm:text-[13px] font-extrabold text-[#B84E00] dark:text-[#FFA754] leading-snug">
              {t('demo.stripTitle')}
            </p>
            <p className="text-[11px] sm:text-xs text-[var(--text-secondary)] leading-snug">
              {t('demo.stripDesc')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center shrink-0">
          <button
            type="button"
            disabled={switching}
            onClick={handleResetDemo}
            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl glossy-subcard px-3 py-1.5 text-xs font-extrabold text-[var(--text-primary)] whitespace-nowrap hover:border-[var(--border-strong)] active:scale-95 transition-all disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5 text-accent-neon shrink-0" aria-hidden="true" />
            <span>{t('demo.resetBtn')}</span>
          </button>

          <button
            type="button"
            disabled={switching}
            onClick={() => void handleGoToAuth('signup')}
            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl liquid-neon-btn px-3.5 py-1.5 text-xs font-extrabold whitespace-nowrap disabled:opacity-50"
          >
            <UserPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{t('demo.stripCta')}</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label={t('demo.bannerTitle')}
      className="rounded-3xl border border-[#FF8A24]/45 bg-gradient-to-br from-[#FF8A24]/14 via-[var(--bg-surface)] to-[#B8FF35]/8 p-3.5 sm:p-5 shadow-[var(--card-shadow)] space-y-2.5 sm:space-y-3.5"
    >
      <div className="flex items-start gap-3">
        <span className="h-10 w-10 rounded-2xl bg-[#FF8A24] text-[#090D0A] flex items-center justify-center shrink-0 mt-0.5 shadow-xs">
          <Eye className="w-5 h-5" aria-hidden="true" />
        </span>

        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-[11px] font-extrabold tracking-wide text-[#B84E00] dark:text-[#FFA754]">
            {t('demo.kicker')}
          </p>
          <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-[var(--text-primary)] leading-snug">
            {t('demo.bannerTitle')}
          </h2>
          <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] leading-relaxed">
            {t('demo.bannerDesc')}
          </p>
        </div>
      </div>

      <ul className="space-y-1.5 pl-0.5 text-xs sm:text-[13px] text-[var(--text-primary)]">
        <li className="flex items-start gap-2">
          <CheckCircle2
            className="w-4 h-4 text-accent-neon shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <span className="leading-snug">{t('demo.benefit1')}</span>
        </li>
        <li className="flex items-start gap-2">
          <CheckCircle2
            className="w-4 h-4 text-accent-neon shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <span className="leading-snug">{t('demo.benefit2')}</span>
        </li>
        <li className="flex items-start gap-2">
          <CheckCircle2
            className="w-4 h-4 text-accent-neon shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <span className="leading-snug">{t('demo.benefit3')}</span>
        </li>
      </ul>

      <p className="flex items-start gap-1.5 text-[11px] sm:text-xs font-semibold text-[#B84E00] dark:text-[#FFA754] leading-snug">
        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
        <span>{t('demo.resetNote')}</span>
      </p>

      <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
        <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
          <button
            type="button"
            disabled={switching}
            onClick={() => void handleGoToAuth('signup')}
            className="min-h-[46px] min-w-0 rounded-2xl liquid-neon-btn px-2.5 sm:px-4 py-2 text-[11px] sm:text-[13px] font-extrabold leading-tight inline-flex items-center justify-center gap-1.5 text-center disabled:opacity-50"
          >
            <UserPlus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{t('demo.signUpCta')}</span>
            <ArrowRight className="hidden sm:inline-block w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </button>

          <button
            type="button"
            disabled={switching}
            onClick={() => void handleGoToAuth('login')}
            className="min-h-[46px] min-w-0 rounded-2xl glossy-subcard px-2.5 sm:px-3.5 py-2 text-[11px] sm:text-[13px] font-extrabold leading-tight text-[var(--text-primary)] hover:border-[var(--border-strong)] active:scale-95 transition-all inline-flex items-center justify-center gap-1.5 text-center disabled:opacity-50"
          >
            <LogIn className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-accent-neon shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{t('demo.loginCta')}</span>
          </button>
        </div>

        <button
          type="button"
          disabled={switching}
          onClick={handleResetDemo}
          className="w-full min-h-[40px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 px-3 py-1.5 text-xs font-extrabold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] active:scale-[0.99] transition-all inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          <RotateCcw className="w-3.5 h-3.5 text-accent-neon shrink-0" aria-hidden="true" />
          <span>{t('demo.resetBtn')}</span>
        </button>
      </div>
    </section>
  );
};
