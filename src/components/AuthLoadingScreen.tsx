import React from 'react';
import { useTranslation } from 'react-i18next';
import { BrandLogo, BrandWordmark } from './BrandLogo';

interface AuthLoadingScreenProps {
  showStatus?: boolean;
}

export const AuthLoadingScreen: React.FC<AuthLoadingScreenProps> = ({ showStatus = true }) => {
  const { t } = useTranslation();

  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="min-h-screen bg-[var(--bg-canvas)] flex flex-col items-center justify-center px-6"
    >
      <div className="flex flex-col items-center gap-4 text-center">
        <div className="relative flex h-28 w-28 items-center justify-center">
          <span
            className="absolute inset-4 rounded-full bg-[#B8FF35]/24 blur-xl dark:bg-[#B8FF35]/28"
            aria-hidden="true"
          />
          <span
            className="bh-orbit-ring absolute inset-1 rounded-full border-[2.5px] border-transparent border-t-[#75E900] border-r-[#B8FF35]/75 dark:border-t-[#B8FF35] dark:border-r-[#B8FF35]/65"
            aria-hidden="true"
          />
          <span
            className="bh-orbit-ring-reverse absolute inset-3 rounded-full border-[1.5px] border-transparent border-b-[#75E900]/55 border-l-[#B8FF35]/40 dark:border-b-[#B8FF35]/45 dark:border-l-[#B8FF35]/25"
            aria-hidden="true"
          />
          <div className="bh-logo-breathe relative z-10 flex items-center justify-center">
            <BrandLogo size={64} glow />
          </div>
        </div>

        <div className="flex flex-col items-center">
          <BrandWordmark className="text-xl font-extrabold tracking-tight text-[var(--text-primary)]" />
          <div
            className="mt-3 h-[3px] w-32 overflow-hidden rounded-full bg-[var(--border-subtle)]"
            aria-hidden="true"
          >
            <div className="bh-shimmer-beam h-full w-14 rounded-full bg-gradient-to-r from-transparent via-[#75E900] to-transparent dark:via-[#B8FF35]" />
          </div>
          {showStatus && (
            <p className="mt-2.5 text-xs font-medium text-[var(--text-muted)]">
              {t('common.checkingSession')}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
