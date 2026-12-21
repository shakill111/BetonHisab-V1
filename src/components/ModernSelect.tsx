import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';
import {
  announceFloatingOverlayOpen,
  subscribeFloatingOverlayClose,
} from '../utils/floatingOverlayBus';

export interface ModernSelectOptionAccent {
  chipText: string;
  chipClass: string;
  selectedRowClass: string;
  idleRowClass: string;
  badgeClass: string;
  checkClass: string;
  triggerClass: string;
  openTriggerClass: string;
  textClass: string;
}

export interface ModernSelectOption {
  value: string;
  label: string;
  subtitle?: string;
  hint?: string;
  badge?: string;
  accent?: ModernSelectOptionAccent;
}

interface ModernSelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: ModernSelectOption[];
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
  showSelectedCheck?: boolean;
  onAddCustom?: (customValue: string) => void | Promise<void>;
  customAddLabel?: string;
  customAddInputPlaceholder?: string;
  customAddConfirmLabel?: string;
  menuMinWidth?: number;
}

interface DropdownRect {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  openUpward: boolean;
}

export const ModernSelect: React.FC<ModernSelectProps> = ({
  id,
  value,
  onChange,
  options,
  placeholder = 'Select...',
  searchable = false,
  searchPlaceholder = 'Search...',
  emptyText = 'No options',
  ariaLabel,
  disabled = false,
  className = '',
  showSelectedCheck = false,
  onAddCustom,
  customAddLabel = 'Add Custom',
  customAddInputPlaceholder = 'Type custom name...',
  customAddConfirmLabel = 'Add',
  menuMinWidth,
}) => {
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isCustomMode, setIsCustomMode] = useState(false);
  const [customDraft, setCustomDraft] = useState('');
  const [addingCustom, setAddingCustom] = useState(false);
  const [rect, setRect] = useState<DropdownRect | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const customInputRef = useRef<HTMLInputElement | null>(null);
  const generatedId = useId();
  const listboxId = `${id ?? generatedId}-listbox`;
  const floatingId = `select:${listboxId}`;

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  );

  const trimmedQuery = searchQuery.trim();

  const filteredOptions = useMemo(() => {
    const q = trimmedQuery.toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.subtitle && opt.subtitle.toLowerCase().includes(q)) ||
        (opt.hint && opt.hint.toLowerCase().includes(q)) ||
        (opt.badge && opt.badge.toLowerCase().includes(q))
    );
  }, [options, trimmedQuery]);

  const hasExactMatch = useMemo(() => {
    if (!trimmedQuery) return false;
    const q = trimmedQuery.toLowerCase();
    return options.some(
      (opt) => opt.label.trim().toLowerCase() === q || opt.value.trim().toLowerCase() === q
    );
  }, [options, trimmedQuery]);

  const hasAccents = useMemo(
    () => options.some((opt) => Boolean(opt.accent)),
    [options]
  );

  const measurePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const margin = 12;
    const gap = 6;
    const spaceBelow = viewportH - box.bottom - margin;
    const spaceAbove = box.top - margin;
    const openUpward = spaceBelow < (hasAccents ? 310 : 240) && spaceAbove > spaceBelow;
    const availableSpace = openUpward ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(
      150,
      Math.min(hasAccents ? 380 : 280, availableSpace - gap - (searchable ? 58 : 0))
    );
    const minMenuWidth = menuMinWidth ?? (hasAccents ? 356 : 280);
    const width = Math.min(Math.max(box.width, minMenuWidth), viewportW - margin * 2);
    const left = Math.max(margin, Math.min(box.left, viewportW - width - margin));
    const top = Math.round(openUpward ? box.top - gap : box.bottom + gap);
    const roundedLeft = Math.round(left);
    const roundedWidth = Math.round(width);
    const roundedMaxHeight = Math.round(maxHeight);

    setRect((prev) => {
      if (
        prev &&
        prev.top === top &&
        prev.left === roundedLeft &&
        prev.width === roundedWidth &&
        prev.maxHeight === roundedMaxHeight &&
        prev.openUpward === openUpward
      ) {
        return prev;
      }
      return {
        top,
        left: roundedLeft,
        width: roundedWidth,
        maxHeight: roundedMaxHeight,
        openUpward,
      };
    });
  }, [searchable, hasAccents, menuMinWidth]);

  useEffect(() => {
    return subscribeFloatingOverlayClose(floatingId, () => {
      setOpen(false);
    });
  }, [floatingId]);

  useEffect(() => {
    if (!open) {
      setSearchQuery('');
      setIsCustomMode(false);
      setCustomDraft('');
      setAddingCustom(false);
      return;
    }

    measurePosition();

    let rafId: number | null = null;
    const scheduleReposition = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        measurePosition();
      });
    };

    const handleScroll = (e: Event) => {
      const target = e.target;
      if (target instanceof Node && menuRef.current?.contains(target)) {
        return;
      }
      scheduleReposition();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (isCustomMode) {
          setIsCustomMode(false);
          setCustomDraft('');
          window.setTimeout(() => searchInputRef.current?.focus(), 20);
          return;
        }
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleOutsidePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        (triggerRef.current?.contains(target) || menuRef.current?.contains(target))
      ) {
        return;
      }
      setOpen(false);
    };

    const handleOutsideFocusIn = (e: FocusEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        (triggerRef.current?.contains(target) || menuRef.current?.contains(target))
      ) {
        return;
      }
      setOpen(false);
    };

    window.addEventListener('resize', scheduleReposition, { passive: true });
    window.addEventListener('scroll', handleScroll, { capture: true, passive: true });
    window.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('pointerdown', handleOutsidePointerDown, true);
    document.addEventListener('focusin', handleOutsideFocusIn, true);

    let focusTimer: number | undefined;
    if (searchable && !isCustomMode) {
      focusTimer = window.setTimeout(() => {
        searchInputRef.current?.focus({ preventScroll: true });
      }, 24);
    }

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (focusTimer !== undefined) window.clearTimeout(focusTimer);
      window.removeEventListener('resize', scheduleReposition);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('pointerdown', handleOutsidePointerDown, true);
      document.removeEventListener('focusin', handleOutsideFocusIn, true);
    };
  }, [open, searchable, isCustomMode, measurePosition]);

  useEffect(() => {
    if (open && isCustomMode) {
      const timer = window.setTimeout(() => {
        customInputRef.current?.focus({ preventScroll: true });
      }, 20);
      return () => window.clearTimeout(timer);
    }
  }, [open, isCustomMode]);

  const handleToggle = () => {
    if (disabled) return;
    if (!open) {
      announceFloatingOverlayOpen(floatingId);
      measurePosition();
      setOpen(true);
    } else {
      setOpen(false);
    }
  };

  const handleSelect = (optValue: string) => {
    onChange(optValue);
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  const submitCustom = async (rawValue: string) => {
    const cleaned = rawValue.trim();
    if (!cleaned || !onAddCustom || addingCustom) return;
    setAddingCustom(true);
    try {
      await onAddCustom(cleaned);
      setIsCustomMode(false);
      setCustomDraft('');
      setSearchQuery('');
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    } finally {
      setAddingCustom(false);
    }
  };

  const displayLabel = selectedOption ? selectedOption.label : value || '';

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-label={ariaLabel}
        onClick={handleToggle}
        className={`app-input flex items-center justify-between gap-2 text-left cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
          selectedOption?.accent
            ? open
              ? selectedOption.accent.openTriggerClass
              : selectedOption.accent.triggerClass
            : open
              ? 'border-[#75E900] dark:border-[#B8FF35] bg-[var(--bg-surface)]'
              : ''
        } ${className}`}
      >
        <span className="min-w-0 flex-1 flex items-center gap-2">
          {selectedOption?.accent && (
            <span
              className={`h-6 min-w-[26px] px-1.5 rounded-lg inline-flex items-center justify-center text-[10px] font-black tracking-tight shrink-0 tabular-nums ${selectedOption.accent.chipClass}`}
              aria-hidden="true"
            >
              {selectedOption.accent.chipText}
            </span>
          )}
          <span className="min-w-0 flex-1 truncate font-semibold text-[var(--text-primary)]">
            {displayLabel ? (
              displayLabel
            ) : (
              <span className="text-[var(--text-muted)] font-normal">{placeholder}</span>
            )}
          </span>
        </span>
        <span className="flex items-center gap-1.5 shrink-0">
          {showSelectedCheck && Boolean(value) && (
            <span
              className={`flex h-4 w-4 items-center justify-center rounded-full ${
                selectedOption?.accent
                  ? selectedOption.accent.checkClass
                  : 'bg-[#75E900] dark:bg-[#B8FF35] text-[#090D0A]'
              }`}
              aria-hidden="true"
            >
              <Check className="h-2.5 w-2.5 stroke-[3]" />
            </span>
          )}
          <ChevronDown
            className={`h-4 w-4 text-[var(--text-muted)] transition-transform duration-150 ${
              open ? 'rotate-180 text-accent-neon' : ''
            }`}
            aria-hidden="true"
          />
        </span>
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && rect && (
              <motion.div
                ref={menuRef}
                id={listboxId}
                role="listbox"
                data-floating-overlay={open ? 'true' : undefined}
                aria-label={ariaLabel ?? placeholder}
                initial={{ opacity: 0, y: rect.openUpward ? 4 : -4, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: rect.openUpward ? 4 : -4, scale: 0.98, pointerEvents: 'none' }}
                transition={{ duration: 0.1, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  position: 'fixed',
                  left: rect.left,
                  width: rect.width,
                  ...(rect.openUpward
                    ? { bottom: window.innerHeight - rect.top }
                    : { top: rect.top }),
                  zIndex: 140,
                  willChange: 'transform, opacity',
                }}
                className="rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[0_22px_50px_-14px_rgba(0,0,0,0.58)] overflow-hidden"
              >
                {searchable && (
                  <div className="p-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]">
                    {isCustomMode && onAddCustom ? (
                      <div className="flex items-center gap-1.5 rounded-xl border border-[#75E900] dark:border-[#B8FF35] bg-[var(--bg-surface)] p-1 pl-3">
                        <input
                          ref={customInputRef}
                          type="text"
                          value={customDraft}
                          onChange={(e) => setCustomDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                              e.preventDefault();
                              void submitCustom(customDraft);
                            }
                          }}
                          placeholder={customAddInputPlaceholder}
                          className="flex-1 min-w-0 bg-transparent py-1.5 text-xs font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={!customDraft.trim() || addingCustom}
                          onClick={() => void submitCustom(customDraft)}
                          className="liquid-neon-btn min-h-[34px] shrink-0 rounded-lg px-3 py-1.5 text-xs font-extrabold whitespace-nowrap disabled:opacity-45 disabled:pointer-events-none"
                        >
                          {customAddConfirmLabel}
                        </button>
                        <button
                          type="button"
                          aria-label="Cancel custom input"
                          onClick={() => {
                            setIsCustomMode(false);
                            setCustomDraft('');
                            window.setTimeout(
                              () => searchInputRef.current?.focus({ preventScroll: true }),
                              20
                            );
                          }}
                          className="min-h-[34px] min-w-[34px] shrink-0 flex items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--text-primary)] active:scale-95 transition-transform"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 pl-2.5 transition-all focus-within:border-[#75E900] dark:focus-within:border-[#B8FF35]">
                        <Search
                          className="w-3.5 h-3.5 text-accent-neon shrink-0 pointer-events-none"
                          aria-hidden="true"
                        />
                        <input
                          ref={searchInputRef}
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          onKeyDown={(e) => {
                            if (
                              e.key === 'Enter' &&
                              !e.nativeEvent.isComposing &&
                              onAddCustom &&
                              trimmedQuery.length > 0 &&
                              filteredOptions.length === 0
                            ) {
                              e.preventDefault();
                              void submitCustom(trimmedQuery);
                            }
                          }}
                          placeholder={searchPlaceholder}
                          className="min-w-0 flex-1 bg-transparent py-1.5 text-xs font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                        />
                        {onAddCustom && (
                          <button
                            type="button"
                            disabled={addingCustom}
                            onClick={() => {
                              if (trimmedQuery && !hasExactMatch) {
                                void submitCustom(trimmedQuery);
                              } else {
                                setCustomDraft(trimmedQuery);
                                setIsCustomMode(true);
                              }
                            }}
                            className="liquid-neon-btn min-h-[34px] shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold whitespace-nowrap flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Plus className="w-3.5 h-3.5 shrink-0 stroke-[2.75]" aria-hidden="true" />
                            <span>{customAddLabel}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div
                  style={{ maxHeight: rect.maxHeight }}
                  className="overflow-y-auto overscroll-contain p-1.5 space-y-1"
                >
                  {filteredOptions.length === 0 ? (
                    <p className="px-3 py-4 text-center text-xs font-medium text-[var(--text-muted)]">
                      {emptyText}
                    </p>
                  ) : (
                    filteredOptions.map((opt) => {
                      const isSelected = opt.value === value;
                      const accent = opt.accent;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => handleSelect(opt.value)}
                          className={`w-full min-h-[44px] rounded-xl px-3 py-2 text-left flex items-center justify-between gap-2.5 transition-all ${
                            accent
                              ? isSelected
                                ? `border ${accent.selectedRowClass} text-[var(--text-primary)]`
                                : `border ${accent.idleRowClass} text-[var(--text-primary)]`
                              : isSelected
                                ? 'bg-[#75E900]/16 dark:bg-[#B8FF35]/16 border border-[#75E900]/45 dark:border-[#B8FF35]/40 text-[var(--text-primary)]'
                                : 'border border-transparent hover:bg-[var(--bg-surface-2)] text-[var(--text-primary)]'
                          }`}
                        >
                          {accent && (
                            <span
                              className={`h-7 min-w-[30px] px-1.5 rounded-lg inline-flex items-center justify-center text-[11px] font-black tracking-tight shrink-0 tabular-nums ${accent.chipClass}`}
                              aria-hidden="true"
                            >
                              {accent.chipText}
                            </span>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <span
                                className={`text-[13px] font-bold leading-snug ${
                                  accent && isSelected ? accent.textClass : ''
                                }`}
                              >
                                {opt.label}
                              </span>
                              {opt.badge && (
                                <span
                                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold shrink-0 tabular-nums ${
                                    accent
                                      ? accent.badgeClass
                                      : 'bg-[#090D0A] border border-[#B8FF35]/30 dark:bg-[var(--bg-surface-2)] dark:border-[var(--border-subtle)] text-[#B8FF35]'
                                  }`}
                                >
                                  {opt.badge}
                                </span>
                              )}
                            </div>
                            {(opt.subtitle ?? opt.hint) && (
                              <p className="text-[11px] font-medium text-[var(--text-muted)] leading-snug mt-0.5 tabular-nums">
                                {opt.subtitle ?? opt.hint}
                              </p>
                            )}
                          </div>

                          {isSelected && (
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                                accent
                                  ? accent.checkClass
                                  : 'bg-[#75E900] dark:bg-[#B8FF35] text-[#090D0A]'
                              }`}
                              aria-hidden="true"
                            >
                              <Check className="h-3.5 w-3.5 stroke-[2.75]" />
                            </span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
};
