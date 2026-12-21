import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  CalendarCheck,
  CalendarHeart,
  CheckCheck,
  CheckCircle2,
  Clock,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { useApp } from '../context/AppContext';
import { useIsDesktopViewport } from '../hooks/useIsDesktopViewport';
import type { NotificationType } from '../types/rmg';
import { formatDateLocalized } from '../utils/dateHelpers';
import { getNotificationLocalizedText } from '../utils/notificationEngine';
import { classifySupabaseError } from '../utils/supabaseMutationHelpers';
import { BottomSheet } from './BottomSheet';

interface NotificationsSheetProps {
  isOpen: boolean;
  onClose: () => void;
  historyId?: string;
  onRestore?: () => void;
}

function getNotificationVisuals(type: NotificationType, isRead: boolean): {
  Icon: React.ComponentType<{ className?: string }>;
  badgeClass: string;
} {
  if (type === 'holiday') {
    return {
      Icon: CalendarHeart,
      badgeClass: isRead
        ? 'bg-[#FF8A24]/12 text-[#C85A00] dark:text-[#FF8A24]'
        : 'bg-[#FF8A24] text-[#090D0A]',
    };
  }
  if (type === 'ot') {
    return {
      Icon: Clock,
      badgeClass: isRead
        ? 'bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/25 dark:bg-[#B8FF35]/14 dark:border-[#B8FF35]/20'
        : 'bg-gradient-to-br from-[#CCFF66] to-[#75E900] text-[#090D0A]',
    };
  }
  if (type === 'salary') {
    return {
      Icon: CheckCircle2,
      badgeClass: isRead
        ? 'bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/25 dark:bg-[#B8FF35]/14 dark:border-[#B8FF35]/20'
        : 'bg-[#090D0A] dark:bg-[#B8FF35] text-[#B8FF35] dark:text-[#090D0A]',
    };
  }
  if (type === 'attendance') {
    return {
      Icon: CalendarCheck,
      badgeClass: isRead
        ? 'bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
        : 'bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30 dark:bg-[#B8FF35]/20',
    };
  }
  return {
    Icon: Bell,
    badgeClass: isRead
      ? 'bg-[var(--bg-surface-2)] text-[var(--text-muted)]'
      : 'bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30 dark:bg-[#B8FF35]/20',
  };
}

export const NotificationsSheet: React.FC<NotificationsSheetProps> = ({
  isOpen,
  onClose,
  historyId = 'notifications-sheet',
  onRestore,
}) => {
  const { t } = useTranslation();
  const isDesktop = useIsDesktopViewport();
  const {
    language,
    notifications,
    unreadCount,
    markNotificationRead,
    markAllNotificationsRead,
    dismissNotification,
  } = useApp();

  // Automatically clear unread badges shortly after opening the notification tray
  useEffect(() => {
    if (!isOpen || unreadCount === 0) return;
    const timer = window.setTimeout(() => {
      markAllNotificationsRead();
    }, 650);
    return () => {
      window.clearTimeout(timer);
    };
  }, [isOpen, unreadCount, markAllNotificationsRead]);

  const [dismissingIds, setDismissingIds] = useState<Set<string>>(() => new Set());

  const handleDismiss = async (id: string) => {
    if (dismissingIds.has(id)) return;
    setDismissingIds((prev) => new Set(prev).add(id));
    try {
      await dismissNotification(id);
      toast.success(t('dashboard.notificationDismissedToast'), { id: `dismiss-${id}` });
    } catch (err) {
      const classified = classifySupabaseError(err, 'Delete failed', 'common.deleteFailed');
      toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
    } finally {
      setDismissingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={t('dashboard.notificationsTitle')}
      historyId={historyId}
      onRestore={onRestore}
    >
      <div className="space-y-3 overflow-x-hidden">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-medium text-[var(--text-muted)]">
            {t('dashboard.swipeToDismissHint')}
          </p>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={markAllNotificationsRead}
              className="min-h-[38px] px-3.5 rounded-2xl text-[13px] font-extrabold text-[#B8FF35] bg-[#090D0A] dark:bg-[#B8FF35]/14 border border-[#B8FF35]/30 hover:border-[#B8FF35] active:scale-95 transition-transform inline-flex items-center gap-1.5 shrink-0"
            >
              <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('dashboard.markAllRead')}</span>
            </button>
          )}
        </div>

        {notifications.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30">
              <Bell className="w-5 h-5" aria-hidden="true" />
            </span>
            <p className="text-sm font-medium text-[var(--text-muted)]">{t('dashboard.noNotifications')}</p>
          </div>
        ) : (
          <ul className="space-y-2.5">
            <AnimatePresence mode="popLayout" initial={false}>
              {notifications.map((item) => {
                const { title, message } = getNotificationLocalizedText(item, language);
                const { Icon, badgeClass } = getNotificationVisuals(item.type, item.is_read);
                const dateLabel = formatDateLocalized(item.created_at.slice(0, 10), language);

                return (
                  <motion.li
                    key={item.id}
                    layout="position"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, x: 140, scale: 0.94, pointerEvents: 'none' }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                    drag={isDesktop ? false : 'x'}
                    dragConstraints={{ left: -120, right: 120 }}
                    dragElastic={0.35}
                    dragSnapToOrigin
                    onDragEnd={(_event, info) => {
                      if (isDesktop) return;
                      if (Math.abs(info.offset.x) > 75 || Math.abs(info.velocity.x) > 500) {
                        void handleDismiss(item.id);
                      }
                    }}
                    onClick={() => {
                      if (!item.is_read) {
                        markNotificationRead(item.id);
                      }
                    }}
                    style={{
                      touchAction: isDesktop ? 'auto' : 'pan-y',
                      willChange: 'transform, opacity',
                    }}
                    className={`${isDesktop ? '' : 'cursor-grab active:cursor-grabbing '}rounded-2xl border p-3.5 transition-colors ${
                      item.is_read
                        ? 'glossy-card'
                        : item.type === 'holiday'
                          ? 'border-[#FF8A24]/45 bg-[#FF8A24]/8'
                          : 'border-[#75E900]/45 dark:border-[#B8FF35]/40 bg-[#75E900]/8 dark:bg-[#B8FF35]/8'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={`mt-0.5 h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${badgeClass}`}
                      >
                        <Icon className="w-4 h-4" aria-hidden="true" />
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-bold text-[var(--text-primary)] leading-snug">
                                {title}
                              </p>
                              {!item.is_read && (
                                <span
                                  className="h-2 w-2 rounded-full bg-[#FF4545] shrink-0"
                                  aria-label="Unread"
                                />
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={dismissingIds.has(item.id)}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDismiss(item.id);
                            }}
                            aria-label={`${t('dashboard.dismissNotification')}: ${title}`}
                            className="flex h-8 w-8 -mr-1 -mt-1 shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)] active:scale-95 transition-transform disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <X className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>

                        <p className="mt-1 text-xs text-[var(--text-secondary)] leading-relaxed">{message}</p>

                        <p className="mt-1.5 text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
                          {item.is_global
                            ? `${t('dashboard.globalAlertBadge')} · ${dateLabel}`
                            : dateLabel}
                        </p>
                      </div>
                    </div>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
      </div>
    </BottomSheet>
  );
};
