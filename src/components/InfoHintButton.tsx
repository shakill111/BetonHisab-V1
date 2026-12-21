import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Info, X } from 'lucide-react';
import {
  announceFloatingOverlayOpen,
  subscribeFloatingOverlayClose,
} from '../utils/floatingOverlayBus';

interface InfoHintButtonProps {
  title: string;
  body: string;
  ariaLabel: string;
}

interface PopoverPos {
  top: number;
  left: number;
  width: number;
  openUpward: boolean;
}

export const InfoHintButton: React.FC<InfoHintButtonProps> = ({
  title,
  body,
  ariaLabel,
}) => {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PopoverPos | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const popoverId = useId();
  const floatingId = `info-hint:${popoverId}`;

  const updatePosition = useCallback(() => {
    const el = btnRef.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const margin = 14;
    const width = Math.round(Math.min(300, viewportW - margin * 2));
    const spaceBelow = viewportH - box.bottom - margin;
    const spaceAbove = box.top - margin;
    const openUpward = spaceBelow < 150 && spaceAbove > spaceBelow;
    const left = Math.round(
      Math.max(margin, Math.min(box.left - width / 2 + box.width / 2, viewportW - width - margin))
    );
    const top = Math.round(openUpward ? box.top - 8 : box.bottom + 8);

    setPos((prev) => {
      if (
        prev &&
        prev.top === top &&
        prev.left === left &&
        prev.width === width &&
        prev.openUpward === openUpward
      ) {
        return prev;
      }
      return {
        top,
        left,
        width,
        openUpward,
      };
    });
  }, []);

  useEffect(() => {
    return subscribeFloatingOverlayClose(floatingId, () => {
      setOpen(false);
    });
  }, [floatingId]);

  useEffect(() => {
    if (!open) return;
    updatePosition();

    let rafId: number | null = null;
    const scheduleReposition = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        updatePosition();
      });
    };

    const onScroll = (e: Event) => {
      const target = e.target;
      if (target instanceof Node && popoverRef.current?.contains(target)) {
        return;
      }
      scheduleReposition();
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setOpen(false);
        btnRef.current?.focus({ preventScroll: true });
      }
    };

    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && (btnRef.current?.contains(target) || popoverRef.current?.contains(target))) {
        return;
      }
      setOpen(false);
    };

    const onFocusIn = (e: FocusEvent) => {
      const target = e.target as Node | null;
      if (target && (btnRef.current?.contains(target) || popoverRef.current?.contains(target))) {
        return;
      }
      setOpen(false);
    };

    window.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('focusin', onFocusIn, true);
    window.addEventListener('resize', scheduleReposition, { passive: true });
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('focusin', onFocusIn, true);
      window.removeEventListener('resize', scheduleReposition);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, updatePosition]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-expanded={open}
        aria-controls={popoverId}
        aria-label={ariaLabel}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!open) {
            announceFloatingOverlayOpen(floatingId);
            updatePosition();
            setOpen(true);
          } else {
            setOpen(false);
          }
        }}
        className={`inline-flex h-[18px] w-[18px] items-center justify-center rounded-full align-middle shrink-0 transition-transform active:scale-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#75E900] dark:focus-visible:ring-[#B8FF35] ${
          open
            ? 'bg-[#75E900] dark:bg-[#B8FF35] text-[#090D0A]'
            : 'text-accent-neon hover:bg-[#75E900]/15 dark:hover:bg-[#B8FF35]/15'
        }`}
      >
        <Info className="h-3.5 w-3.5 stroke-[2.3]" aria-hidden="true" />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.div
                ref={popoverRef}
                id={popoverId}
                role="dialog"
                data-floating-overlay={open ? 'true' : undefined}
                aria-label={title}
                initial={{ opacity: 0, y: pos.openUpward ? 4 : -4, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: pos.openUpward ? 4 : -4, scale: 0.97, pointerEvents: 'none' }}
                transition={{ duration: 0.1, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  position: 'fixed',
                  left: pos.left,
                  width: pos.width,
                  ...(pos.openUpward
                    ? { bottom: window.innerHeight - pos.top }
                    : { top: pos.top }),
                  zIndex: 150,
                  willChange: 'transform, opacity',
                }}
                className="rounded-2xl border border-[#75E900]/45 dark:border-[#B8FF35]/40 bg-[var(--bg-surface)] p-3.5 shadow-[0_18px_42px_-12px_rgba(0,0,0,0.55)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Info className="h-3.5 w-3.5 text-accent-neon shrink-0" aria-hidden="true" />
                    <p className="text-xs font-extrabold text-[var(--text-primary)] truncate">
                      {title}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Close hint"
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                <p className="mt-1.5 text-[11.5px] font-medium leading-relaxed text-[var(--text-secondary)]">
                  {body}
                </p>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
};
