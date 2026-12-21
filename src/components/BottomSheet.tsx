import React, { useEffect, useId } from 'react';
import { AnimatePresence, motion, useDragControls, type PanInfo } from 'motion/react';
import { X } from 'lucide-react';
import { useOverlayLayer } from '../context/OverlayHistoryContext';
import { useIsDesktopViewport } from '../hooks/useIsDesktopViewport';
import { closeAllFloatingOverlays } from '../utils/floatingOverlayBus';

interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  titleExtra?: React.ReactNode;
  subtitle?: string;
  children: React.ReactNode;
  historyId?: string;
  historyMeta?: Record<string, unknown>;
  onRestore?: (meta?: Record<string, unknown>) => void;
}

const DESKTOP_SHEET_EASE = [0.22, 1, 0.36, 1] as const;

export const BottomSheet: React.FC<BottomSheetProps> = ({
  isOpen,
  onClose,
  title,
  titleExtra,
  subtitle,
  children,
  historyId,
  historyMeta,
  onRestore,
}) => {
  const dragControls = useDragControls();
  const isDesktop = useIsDesktopViewport();
  const autoId = useId();
  const resolvedLayerId = historyId ?? `bottom-sheet:${autoId}`;

  useOverlayLayer({
    id: resolvedLayerId,
    isOpen,
    meta: historyMeta,
    onDismiss: onClose,
    onRestore,
  });

  useEffect(() => {
    if (!isOpen) {
      closeAllFloatingOverlays();
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.querySelector('[data-floating-overlay="true"]')) return;
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (isDesktop) return;
    if (info.offset.y > 70 || info.velocity.y > 300) {
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="bottom-sheet-layer"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 1, pointerEvents: 'none' }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-4 overscroll-contain"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, pointerEvents: 'none' }}
            transition={{ duration: 0.13, ease: DESKTOP_SHEET_EASE }}
            onClick={onClose}
            style={{ willChange: 'opacity' }}
            className="fixed inset-0 bg-[#090D0A]/68 overscroll-contain"
            aria-hidden="true"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={
              isDesktop
                ? { opacity: 0, scale: 0.97, y: 10 }
                : { y: '100%', opacity: 0.96 }
            }
            animate={
              isDesktop
                ? { opacity: 1, scale: 1, y: 0 }
                : { y: 0, opacity: 1 }
            }
            exit={
              isDesktop
                ? { opacity: 0, scale: 0.97, y: 8, pointerEvents: 'none' }
                : { y: '100%', opacity: 0.96, pointerEvents: 'none' }
            }
            transition={{
              duration: isDesktop ? 0.14 : 0.2,
              ease: DESKTOP_SHEET_EASE,
            }}
            style={{ willChange: 'transform, opacity' }}
            drag={isDesktop ? false : 'y'}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0 }}
            dragElastic={{ top: 0, bottom: 0.18 }}
            dragSnapToOrigin
            dragMomentum={false}
            onDragEnd={handleDragEnd}
            className="relative z-10 flex w-full max-w-md max-h-[90dvh] flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[0_24px_60px_-14px_rgba(0,0,0,0.65)] pb-[env(safe-area-inset-bottom)]"
          >
            <div
              onPointerDown={isDesktop ? undefined : (e) => dragControls.start(e)}
              className={`shrink-0 bg-[var(--bg-surface)] px-5 pt-3 sm:pt-4 pb-3 border-b border-[var(--border-subtle)] select-none ${
                isDesktop ? '' : 'touch-none cursor-grab active:cursor-grabbing'
              }`}
            >
              <div
                className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-[var(--border-strong)] sm:hidden"
                aria-hidden="true"
              />
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <h2 className="text-lg font-extrabold text-[var(--text-primary)] truncate">{title}</h2>
                    {titleExtra && (
                      <span
                        className="shrink-0 flex items-center"
                        onPointerDown={(e) => e.stopPropagation()}
                      >
                        {titleExtra}
                      </span>
                    )}
                  </div>
                  {subtitle && <p className="text-xs text-[var(--text-muted)] mt-0.5">{subtitle}</p>}
                </div>
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={onClose}
                  aria-label="Close modal"
                  className="min-h-[44px] min-w-[44px] -mr-2 -mt-1 flex items-center justify-center rounded-2xl text-[var(--text-muted)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)] active:scale-95 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain px-5 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
              {children}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
