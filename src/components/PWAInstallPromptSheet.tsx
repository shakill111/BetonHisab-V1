import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useDragControls, type PanInfo } from 'motion/react';
import { Download, Share, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useOverlayLayer } from '../context/OverlayHistoryContext';
import { useIsDesktopViewport } from '../hooks/useIsDesktopViewport';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { BrandLogo } from './BrandLogo';

export const PWAInstallPromptSheet: React.FC = () => {
  const { t } = useTranslation();
  const dragControls = useDragControls();
  const isDesktop = useIsDesktopViewport();
  const { isInstallable, isIOS, shouldPromptA2HS, install, dismissA2HS } = usePWAInstall();
  const [delayedVisible, setDelayedVisible] = useState(false);
  const [showIOSSteps, setShowIOSSteps] = useState(false);

  useEffect(() => {
    if (!shouldPromptA2HS) {
      setDelayedVisible(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setDelayedVisible(true);
    }, 1200);
    return () => {
      window.clearTimeout(timer);
    };
  }, [shouldPromptA2HS]);

  const handleInstallClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        dismissA2HS();
      }
      setDelayedVisible(false);
      return;
    }
    if (isIOS) {
      setShowIOSSteps(true);
    }
  };

  const handleDismiss = () => {
    dismissA2HS();
    setDelayedVisible(false);
  };

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (isDesktop) return;
    if (info.offset.y > 65 || info.velocity.y > 280) {
      handleDismiss();
    }
  };

  const isSheetVisible = delayedVisible && shouldPromptA2HS;

  useOverlayLayer({
    id: 'pwa-install-prompt',
    isOpen: isSheetVisible,
    onDismiss: handleDismiss,
  });

  useOverlayLayer({
    id: 'pwa-install-ios-steps',
    isOpen: isSheetVisible && showIOSSteps,
    onDismiss: () => setShowIOSSteps(false),
    onRestore: () => setShowIOSSteps(true),
  });

  return (
    <AnimatePresence>
      {delayedVisible && shouldPromptA2HS && (
        <motion.div
          key="pwa-install-prompt-layer"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 1, pointerEvents: 'none' }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-end pointer-events-none"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, pointerEvents: 'none' }}
            transition={{ duration: 0.13 }}
            onClick={handleDismiss}
            style={{ willChange: 'opacity' }}
            className="fixed inset-0 bg-[#090D0A]/60 pointer-events-auto overscroll-contain"
            aria-hidden="true"
          />

          <motion.section
            role="dialog"
            aria-modal="true"
            aria-label={t('pwa.installPromptTitle')}
            initial={
              isDesktop
                ? { opacity: 0, scale: 0.97, y: 14 }
                : { y: '100%', opacity: 0.94 }
            }
            animate={
              isDesktop
                ? { opacity: 1, scale: 1, y: 0 }
                : { y: 0, opacity: 1 }
            }
            exit={
              isDesktop
                ? { opacity: 0, scale: 0.97, y: 12, pointerEvents: 'none' }
                : { y: '100%', opacity: 0.94, pointerEvents: 'none' }
            }
            transition={{ duration: isDesktop ? 0.14 : 0.2, ease: [0.22, 1, 0.36, 1] }}
            style={{ willChange: 'transform, opacity' }}
            drag={isDesktop ? false : 'y'}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0 }}
            dragElastic={{ top: 0, bottom: 0.18 }}
            dragSnapToOrigin
            dragMomentum={false}
            onDragEnd={handleDragEnd}
            className="pointer-events-auto relative z-10 w-full max-w-md rounded-t-3xl sm:mb-4 sm:rounded-3xl glossy-card px-5 pt-3 sm:pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
          >
            <div
              onPointerDown={isDesktop ? undefined : (e) => dragControls.start(e)}
              className="-mx-5 px-5 pt-1 pb-3 touch-none select-none cursor-grab active:cursor-grabbing sm:hidden"
              aria-hidden="true"
            >
              <div className="mx-auto h-1.5 w-12 rounded-full bg-[var(--border-strong)]" />
            </div>

            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <BrandLogo size={48} glow />
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)] leading-snug">
                    {t('pwa.installPromptTitle')}
                  </h2>
                  <p className="mt-0.5 text-xs font-medium text-[var(--text-muted)] leading-relaxed">
                    {t('pwa.installPromptDesc')}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleDismiss}
                aria-label={t('pwa.notNowBtn')}
                className="flex h-9 w-9 -mr-1 -mt-1 shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {showIOSSteps ? (
              <div className="mt-4 space-y-3 rounded-2xl glossy-subcard p-3.5">
                <p className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                  <Share className="h-4 w-4 text-accent-neon shrink-0" aria-hidden="true" />
                  <span>{t('common.installIosStep1')}</span>
                </p>
                <p className="text-xs font-medium text-[var(--text-secondary)] pl-6">
                  {t('common.installIosStep2')}
                </p>
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="w-full min-h-[44px] rounded-2xl bg-[#090D0A] dark:bg-[var(--bg-surface-2)] border border-[#28312A] dark:border-[#B8FF35]/40 text-sm font-extrabold text-[#B8FF35] hover:border-[#B8FF35] active:scale-95 transition-all"
                >
                  {t('common.close')}
                </button>
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="min-h-[46px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-4 text-sm font-extrabold text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 transition-transform"
                >
                  {t('pwa.notNowBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void handleInstallClick();
                  }}
                  className="min-h-[46px] rounded-2xl liquid-neon-btn px-4 text-sm font-extrabold inline-flex items-center justify-center gap-2"
                >
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t('pwa.installBtn')}</span>
                </button>
              </div>
            )}
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
