import React, { useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useOverlayLayer } from '../context/OverlayHistoryContext';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { t } = useTranslation();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useOverlayLayer({
    id: 'pwa-ios-guide',
    isOpen: showIOSGuide,
    onDismiss: () => setShowIOSGuide(false),
    onRestore: () => setShowIOSGuide(true),
  });

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-2xl liquid-neon-btn px-4 py-3 text-sm font-extrabold"
      >
        <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span className="whitespace-nowrap">{t('profile.installApp')}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-2xl glossy-subcard px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:border-[#75E900]/50 active:scale-95 transition-colors"
        >
          <Smartphone className="w-4 h-4 shrink-0 text-accent-neon" aria-hidden="true" />
          <span className="whitespace-nowrap">{t('profile.installIos')}</span>
        </button>

        {showIOSGuide && (
          <div
            onClick={() => setShowIOSGuide(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#090D0A]/68 overscroll-contain p-4"
            role="dialog"
            aria-modal="true"
            aria-label={t('common.installIosTitle')}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-3xl glossy-card p-6"
            >
              <h3 className="text-lg font-extrabold text-[var(--text-primary)]">{t('common.installIosTitle')}</h3>
              <p className="mt-3 text-sm text-[var(--text-secondary)] leading-relaxed">
                {t('common.installIosStep1')}
                <br />
                {t('common.installIosStep2')}
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full min-h-[44px] rounded-2xl bg-[#090D0A] dark:bg-[var(--bg-surface-2)] border border-[#28312A] dark:border-[#B8FF35]/40 py-2.5 text-sm font-extrabold text-[#B8FF35] hover:border-[#B8FF35] active:scale-95 transition-colors"
              >
                {t('common.close')}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
