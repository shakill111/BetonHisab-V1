import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, animate, motion, useReducedMotion } from 'motion/react';
import { CalendarCheck, ChevronRight, Clock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { InfoHintButton } from './InfoHintButton';
import type {
  AttendanceRecord,
  HolidayEvent,
  LeaveBalanceAdjustment,
  LeaveCategoryRule,
  LeavePolicySettings,
  LeaveRequest,
  LeaveType,
  OvertimeRecord,
  WorkerProfile,
} from '../types/rmg';
import {
  formatDateLocalized,
  formatNumberLocalized,
} from '../utils/dateHelpers';
import { isGeneralDutyRecord } from '../utils/fridayDutyEngine';
import {
  computeAllLeaveBalances,
  getTodayYearSafe,
  resolveEffectiveLeaveRules,
} from '../utils/leaveHolidayEngine';
import { getLeaveCategoryTheme, type LeaveCategoryTheme } from '../utils/leaveTheme';

const PRIMARY_ORDER: LeaveType[] = [
  'casual',
  'sick',
  'annual',
  'maternity',
  'festival_holiday',
  'compensatory_weekly_holiday',
  'unpaid',
  'custom',
];

// Precision 250-degree open-mouth watch dial geometry
const DIAL_SIZE = 48;
const DIAL_CENTER = DIAL_SIZE / 2;
const DIAL_RADIUS = 18.5;
const DIAL_STROKE = 3.2;
const ARC_START_DEG = 145;
const ARC_SWEEP_DEG = 250;
const MOUNT_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

const START_PT = polarToCartesian(DIAL_CENTER, DIAL_CENTER, DIAL_RADIUS, ARC_START_DEG);
const END_PT = polarToCartesian(DIAL_CENTER, DIAL_CENTER, DIAL_RADIUS, ARC_START_DEG + ARC_SWEEP_DEG);
const DIAL_ARC_PATH = `M ${START_PT.x.toFixed(2)} ${START_PT.y.toFixed(2)} A ${DIAL_RADIUS} ${DIAL_RADIUS} 0 1 1 ${END_PT.x.toFixed(2)} ${END_PT.y.toFixed(2)}`;

function formatLeaveMetric(value: number, language: 'bn' | 'en'): string {
  const safe = Number.isFinite(value) ? value : 0;
  const decimals = Number.isInteger(safe) ? 0 : 1;
  return formatNumberLocalized(safe, language, decimals);
}

interface DialItemData {
  rule: LeaveCategoryRule;
  used: number;
  remaining: number;
  pending: number;
  total: number;
  isUnpaid: boolean;
  ratio: number;
  theme: LeaveCategoryTheme;
}

interface AnimatedLeaveDialProps {
  item: DialItemData;
  index: number;
  language: 'bn' | 'en';
  isSelected: boolean;
  isScrollable: boolean;
  shortLabel: string;
  codeLabel: string;
  reduceMotion: boolean;
  onSelect: () => void;
}

/**
 * Individual 250° watch dial whose gradient arc, luminous tip dot, and centered
 * numeric counter animate in synchronized lockstep on mount/reload.
 */
const AnimatedLeaveDial: React.FC<AnimatedLeaveDialProps> = ({
  item,
  index,
  language,
  isSelected,
  isScrollable,
  shortLabel,
  codeLabel,
  reduceMotion,
  onSelect,
}) => {
  const targetValue = item.isUnpaid ? item.used : item.remaining;
  const targetIsInteger = Number.isInteger(targetValue);
  const [animProgress, setAnimProgress] = useState<number>(reduceMotion ? 1 : 0);
  const prevTargetRef = useRef<{ progress: number }>({ progress: reduceMotion ? 1 : 0 });

  useEffect(() => {
    if (reduceMotion) {
      setAnimProgress(1);
      prevTargetRef.current.progress = 1;
      return;
    }

    const from = prevTargetRef.current.progress === 1 ? 0 : prevTargetRef.current.progress;
    const controls = animate(from, 1, {
      duration: 0.9,
      delay: 0.06,
      ease: MOUNT_EASE,
      onUpdate: (latest) => {
        setAnimProgress(latest);
        prevTargetRef.current.progress = latest;
      },
    });

    return () => controls.stop();
    // Replay smoothly when the component mounts/reloads or target value changes
  }, [reduceMotion, targetValue, item.ratio]);

  const currentRatio = item.ratio * animProgress;
  const rawCurrentVal = targetValue * animProgress;
  const currentDisplayVal =
    animProgress >= 0.999
      ? targetValue
      : targetIsInteger
        ? Math.round(rawCurrentVal)
        : Math.round(rawCurrentVal * 10) / 10;

  const valueStr = formatLeaveMetric(currentDisplayVal, language);
  const finalValueStr = formatLeaveMetric(targetValue, language);
  const isWideNum = finalValueStr.length >= 3;
  const gradId = `bh-dial-${item.rule.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const tipAngle = ARC_START_DEG + currentRatio * ARC_SWEEP_DEG;
  const tipPt = polarToCartesian(DIAL_CENTER, DIAL_CENTER, DIAL_RADIUS, tipAngle);
  const dashOffset = 100 * (1 - currentRatio);

  return (
    <button
      type="button"
      role="tab"
      aria-selected={isSelected}
      aria-label={`${shortLabel} (${codeLabel}): ${finalValueStr}`}
      onClick={onSelect}
      className={`group relative flex flex-col items-center rounded-2xl py-1 px-0.5 transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8FF35]/70 ${
        isScrollable ? 'shrink-0 w-[56px] sm:w-[74px]' : 'min-w-0'
      }`}
    >
      {/* Soft radial spotlight behind ONLY the active dial (no hard rectangular box) */}
      {isSelected && (
        <motion.span
          layoutId="leave-dial-spotlight"
          transition={{ type: 'spring', stiffness: 320, damping: 28 }}
          className={`pointer-events-none absolute inset-0 rounded-2xl ${item.theme.spotlightClass}`}
          aria-hidden="true"
        />
      )}

      {/* Open-Arc Watch Complication */}
      <div
        className={`relative flex items-center justify-center w-[44px] h-[44px] sm:w-[52px] sm:h-[52px] transition-transform duration-200 ${
          isSelected ? `scale-[1.06] ${item.theme.glowFilter}` : 'opacity-85 group-hover:opacity-100'
        }`}
      >
        <svg
          className="w-full h-full overflow-visible"
          viewBox={`0 0 ${DIAL_SIZE} ${DIAL_SIZE}`}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradId} x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={item.theme.gradFrom} />
              <stop offset="100%" stopColor={item.theme.gradTo} />
            </linearGradient>
          </defs>

          {/* Outer hairline segmented tick rail */}
          <path
            d={DIAL_ARC_PATH}
            pathLength={100}
            fill="none"
            stroke="rgba(255,255,255,0.12)"
            strokeWidth={0.9}
            strokeDasharray="1 5"
          />

          {/* Main background track */}
          <path
            d={DIAL_ARC_PATH}
            pathLength={100}
            fill="none"
            stroke={item.theme.track}
            strokeWidth={DIAL_STROKE}
            strokeLinecap="round"
          />

          {/* Synchronized animated gradient arc */}
          <path
            d={DIAL_ARC_PATH}
            pathLength={100}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth={isSelected ? DIAL_STROKE + 0.5 : DIAL_STROKE}
            strokeLinecap="round"
            strokeDasharray={100}
            strokeDashoffset={dashOffset}
          />

          {/* Glowing live tip pip traveling along the arc edge */}
          {currentRatio > 0.015 && (
            <circle
              cx={tipPt.x}
              cy={tipPt.y}
              r={isSelected ? 2.4 : 1.7}
              fill={item.theme.tipHex}
            />
          )}
        </svg>

        {/* Centered primary metric ticking up in lockstep with the arc */}
        <span
          className={`absolute inset-0 flex items-center justify-center pb-1.5 font-black tabular-nums leading-none transition-colors ${
            isSelected ? 'text-white' : 'text-white/90'
          } ${isWideNum ? 'text-[10.5px] sm:text-[12px]' : 'text-[13px] sm:text-[15px]'}`}
        >
          {valueStr}
        </span>

        {/* Category micro-code nestled right in the open mouth of the dial */}
        <span
          className={`absolute bottom-[1px] sm:bottom-[2px] left-1/2 -translate-x-1/2 text-[8px] sm:text-[8.5px] font-extrabold tracking-tight leading-none whitespace-nowrap ${
            isSelected ? item.theme.textClass : 'text-white/60 group-hover:text-white/85'
          }`}
        >
          {codeLabel}
        </span>

        {/* Amber pending dot indicator */}
        {item.pending > 0 && (
          <span
            className="absolute top-0 right-0 h-2 w-2 rounded-full bg-[#FCD34D] ring-2 ring-[#0C1410]"
            aria-hidden="true"
          />
        )}
      </div>

      {/* Short label only on sm+ (keeps mobile super compact & crisp) */}
      <span
        className={`hidden sm:block mt-0.5 text-[10px] font-semibold leading-tight truncate max-w-full transition-colors ${
          isSelected ? 'text-white/95' : 'text-white/55 group-hover:text-white/80'
        }`}
      >
        {shortLabel}
      </span>

      {/* Active bottom hairline notch */}
      <span
        className={`mt-1 h-[2px] rounded-full transition-all duration-200 ${
          isSelected ? `w-4 ${item.theme.barClass}` : 'w-0 bg-transparent'
        }`}
        aria-hidden="true"
      />
    </button>
  );
};

interface LeaveSummaryHeroCardProps {
  today: string;
  language: 'bn' | 'en';
  profile: WorkerProfile;
  ownerUserId?: string;
  attendance: AttendanceRecord[];
  overtime: OvertimeRecord[];
  leaves: LeaveRequest[];
  holidayEvents: HolidayEvent[];
  leaveRules: LeaveCategoryRule[];
  leaveAdjustments: LeaveBalanceAdjustment[];
  leavePolicy: LeavePolicySettings;
  todayAttendance: AttendanceRecord | null;
  todayOvertime: OvertimeRecord | null;
  paydayInfo: { isWindow: boolean; daysLeft: number };
  onOpenDailyLog: () => void;
}

export const LeaveSummaryHeroCard: React.FC<LeaveSummaryHeroCardProps> = ({
  today,
  language,
  profile,
  ownerUserId,
  attendance,
  overtime,
  leaves,
  holidayEvents,
  leaveRules,
  leaveAdjustments,
  leavePolicy,
  todayAttendance,
  todayOvertime,
  paydayInfo,
  onOpenDailyLog,
}) => {
  const { t } = useTranslation();
  const reduceMotion = Boolean(useReducedMotion());
  const currentYear = getTodayYearSafe();
  const [selectedRuleId, setSelectedRuleId] = useState<string | null>(null);
  const resolvedOwnerUserId = ownerUserId ?? profile.id;

  const items = useMemo<DialItemData[]>(() => {
    const effectiveRules = resolveEffectiveLeaveRules({
      year: currentYear,
      policy: leavePolicy,
      customRules: leaveRules,
      referenceDateIso: today,
    });

    const snapshots = computeAllLeaveBalances({
      rules: effectiveRules,
      year: currentYear,
      leaves,
      adjustments: leaveAdjustments,
      attendance,
      overtime,
      holidayEvents,
      policy: leavePolicy,
      joinDate: profile.join_date,
      asOfDate: today,
      ownerUserId: resolvedOwnerUserId,
    });

    return [...effectiveRules]
      .sort((a, b) => PRIMARY_ORDER.indexOf(a.leave_type) - PRIMARY_ORDER.indexOf(b.leave_type))
      .map((rule) => {
        const snapshot = snapshots.find((s) => s.rule_id === rule.id);
        const used = snapshot?.used_leave ?? 0;
        const remaining = snapshot?.remaining_balance ?? 0;
        const pending = snapshot?.pending_leave ?? 0;
        const encashment = snapshot?.encashment ?? 0;
        const isUnpaid = rule.leave_type === 'unpaid';
        const total = isUnpaid ? 0 : Math.max(0, remaining + used + encashment);
        const ratio = isUnpaid
          ? used > 0
            ? Math.min(1, used / 10)
            : 0
          : total > 0
            ? Math.min(1, Math.max(0, remaining / total))
            : 0;

        return {
          rule,
          used,
          remaining,
          pending,
          total,
          isUnpaid,
          ratio,
          theme: getLeaveCategoryTheme(rule.leave_type),
        };
      });
  }, [
    attendance,
    currentYear,
    holidayEvents,
    leaveAdjustments,
    leavePolicy,
    leaveRules,
    leaves,
    overtime,
    profile.join_date,
    resolvedOwnerUserId,
    today,
  ]);

  const totalPaidRemaining = useMemo(
    () =>
      items
        .filter((i) => !i.isUnpaid && i.rule.leave_type !== 'maternity')
        .reduce((sum, i) => sum + i.remaining, 0),
    [items]
  );

  const spectrumItems = useMemo(
    () => items.filter((i) => !i.isUnpaid && i.remaining > 0),
    [items]
  );
  const spectrumTotal = useMemo(
    () => spectrumItems.reduce((sum, i) => sum + i.remaining, 0),
    [spectrumItems]
  );

  const activeItem = useMemo(() => {
    if (selectedRuleId) {
      const found = items.find((i) => i.rule.id === selectedRuleId);
      if (found) return found;
    }
    return items.find((i) => i.pending > 0 || i.used > 0) ?? items[0] ?? null;
  }, [items, selectedRuleId]);

  const getShortLabel = (rule: LeaveCategoryRule): string => {
    if (rule.leave_type === 'custom') {
      return language === 'bn' ? rule.label_bn || rule.label_en : rule.label_en || rule.label_bn;
    }
    return t(`dashboard.leaveShort_${rule.leave_type}`);
  };

  const getCodeLabel = (rule: LeaveCategoryRule): string => {
    return t(`dashboard.leaveCode_${rule.leave_type}`);
  };

  const isScrollable = items.length > 7;

  return (
    <section
      className="rounded-3xl glossy-hero text-white px-3.5 py-3 sm:px-5 sm:py-4 space-y-2.5"
      aria-label={t('dashboard.leaveOverviewTitle')}
    >
      {/* 1. Ultra-Clean Header with Headline Remaining Total */}
      <div className="relative z-10 flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-1.5 min-w-0">
          <h2 className="text-[13px] sm:text-sm font-extrabold tracking-tight text-white truncate">
            {t('dashboard.leaveOverviewTitle')}
          </h2>
          <span className="text-[11px] font-medium text-white/50 tabular-nums shrink-0">
            · {formatNumberLocalized(currentYear, language).replace(/,/g, '')}
          </span>
          <span className="hidden sm:inline text-[11px] font-medium text-white/45 truncate">
            · {formatDateLocalized(today, language)}
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="text-[10.5px] sm:text-[11px] font-bold text-white/70 tabular-nums whitespace-nowrap">
            {t('dashboard.leaveTotalRemaining')}:{' '}
            <strong className="text-[#B8FF35] font-black">
              {formatLeaveMetric(totalPaidRemaining, language)}
            </strong>{' '}
            {t('dashboard.leaveDaysUnit')}
          </span>
          <Link
            to="/leaves"
            className="text-[11px] sm:text-xs font-extrabold text-[#B8FF35] hover:text-[#D5FF80] inline-flex items-center gap-0.5 transition-colors whitespace-nowrap"
          >
            <span>{t('dashboard.manageLeavesBtn')}</span>
            <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* 2. Unified Proportional Leave Spectrum Ribbon (Silky GPU liquid sweep + subtle specular sheen) */}
      {spectrumTotal > 0 && (
        <div
          className="relative z-10 h-2 w-full rounded-full overflow-hidden bg-white/[0.08]"
          aria-hidden="true"
        >
          {/* Single liquid curtain reveal — zero layout jitter or double-squashing */}
          <motion.div
            className="flex h-full w-full gap-[2.5px]"
            initial={
              reduceMotion
                ? false
                : { clipPath: 'inset(0% 100% 0% 0% round 9999px)', opacity: 0.7 }
            }
            animate={{ clipPath: 'inset(0% 0% 0% 0% round 9999px)', opacity: 1 }}
            transition={{ duration: 0.95, delay: 0.08, ease: MOUNT_EASE }}
          >
            {spectrumItems.map((seg) => {
              const widthPct = Math.max(4, (seg.remaining / spectrumTotal) * 100);
              const isSelected = activeItem?.rule.id === seg.rule.id;
              return (
                <button
                  key={`seg-${seg.rule.id}`}
                  type="button"
                  tabIndex={-1}
                  onClick={() => setSelectedRuleId(seg.rule.id)}
                  style={{ flexGrow: widthPct, flexBasis: 0 }}
                  className={`relative h-full rounded-full overflow-hidden transition-all duration-300 ${seg.theme.barClass} ${
                    isSelected
                      ? 'opacity-100 brightness-110'
                      : 'opacity-45 hover:opacity-80'
                  }`}
                />
              );
            })}
          </motion.div>

          {/* One-time soft specular light sheen gliding smoothly across the ribbon */}
          {!reduceMotion && (
            <motion.span
              className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/45 to-transparent skew-x-[-20deg]"
              initial={{ x: '-120%', opacity: 0 }}
              animate={{ x: '420%', opacity: [0, 0.9, 0] }}
              transition={{ duration: 0.9, delay: 0.65, ease: [0.4, 0, 0.2, 1] }}
            />
          )}
        </div>
      )}

      {/* 3. Signature 250° Open-Arc Watch Dials (Synchronized sweep + tip dot + count-up on load) */}
      <div
        className={`relative z-10 pt-0.5 ${
          isScrollable
            ? 'flex items-start gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
            : 'grid grid-cols-7 gap-0.5 sm:gap-1.5'
        }`}
        role="tablist"
        aria-label={t('dashboard.leaveOverviewTitle')}
      >
        {items.map((item, idx) => (
          <AnimatedLeaveDial
            key={item.rule.id}
            item={item}
            index={idx}
            language={language}
            isSelected={activeItem?.rule.id === item.rule.id}
            isScrollable={isScrollable}
            shortLabel={getShortLabel(item.rule)}
            codeLabel={getCodeLabel(item.rule)}
            reduceMotion={reduceMotion}
            onSelect={() => setSelectedRuleId(item.rule.id)}
          />
        ))}
      </div>

      {/* 4. Animated Spotlight Readout Strip for the Active Dial */}
      {activeItem && (
        <div className="relative z-10 flex items-center justify-between gap-2 pt-2 border-t border-white/10 min-h-[28px]">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeItem.rule.id}
              initial={reduceMotion ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              className="flex items-center gap-2 min-w-0 tabular-nums"
            >
              <span
                className={`w-1 h-4 rounded-full shrink-0 ${activeItem.theme.accentBarClass}`}
                aria-hidden="true"
              />
              <span className="text-xs font-extrabold text-white truncate">
                {getShortLabel(activeItem.rule)}
              </span>
              <span className={`text-[10px] font-extrabold shrink-0 ${activeItem.theme.textClass}`}>
                {getCodeLabel(activeItem.rule)}
              </span>
              <span className="text-white/30 text-xs" aria-hidden="true">·</span>

              {activeItem.isUnpaid ? (
                <span className="text-[11px] sm:text-xs text-white/75 whitespace-nowrap">
                  {t('dashboard.leaveUsedShort')}:{' '}
                  <strong className={activeItem.theme.textClass}>
                    {formatLeaveMetric(activeItem.used, language)}
                  </strong>
                  <span className="ml-1.5 text-white/50 hidden sm:inline">
                    · {t('dashboard.leaveUnpaidNote')}
                  </span>
                </span>
              ) : (
                <span className="text-[11px] sm:text-xs text-white/75 whitespace-nowrap truncate">
                  <strong className={activeItem.theme.textClass}>
                    {formatLeaveMetric(activeItem.remaining, language)}
                  </strong>{' '}
                  {t('dashboard.leaveRemainingShort')}
                  <span className="mx-1.5 text-white/30" aria-hidden="true">/</span>
                  {t('dashboard.leaveUsedShort')}:{' '}
                  <strong className="text-white">
                    {formatLeaveMetric(activeItem.used, language)}
                  </strong>
                  {activeItem.pending > 0 && (
                    <span className="ml-1.5 text-[#FCD34D] font-bold">
                      · {t('dashboard.leavePendingShort')}: {formatLeaveMetric(activeItem.pending, language)}
                    </span>
                  )}
                </span>
              )}
            </motion.div>
          </AnimatePresence>

          <Link
            to="/leaves"
            className={`text-[10.5px] sm:text-[11px] font-extrabold shrink-0 whitespace-nowrap transition-opacity hover:opacity-80 ${activeItem.theme.textClass}`}
          >
            {t('dashboard.leaveDetailsLink')}
          </Link>
        </div>
      )}

      {/* 5. Compact Utility Footer: Today's Status & Payday Countdown */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
        <button
          type="button"
          onClick={onOpenDailyLog}
          className={`inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-bold transition-colors active:opacity-75 ${
            todayAttendance?.status === 'absent'
              ? 'text-[#FF8A8A]'
              : todayAttendance || todayOvertime
                ? 'text-[#B8FF35]'
                : 'text-white/80 hover:text-[#B8FF35]'
          }`}
        >
          <CalendarCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>
            {todayAttendance?.status === 'absent'
              ? t('dashboard.todayAbsentBadge')
              : todayAttendance || todayOvertime
                ? `${t('dashboard.todayLoggedSummary', {
                    status: isGeneralDutyRecord(todayAttendance)
                      ? t('fridayDuty.generalDutyShort')
                      : todayAttendance
                        ? t(`attendance.${todayAttendance.status}`)
                        : t('fridayDuty.overtimeDutyShort'),
                  })}${
                    todayOvertime && todayOvertime.hours > 0
                      ? ` · +${formatNumberLocalized(todayOvertime.hours, language, 1)} ${t(
                          'attendance.hoursSuffix'
                        )}`
                      : ''
                  }`
                : `${t('dashboard.todayStatus')}: ${t('dashboard.notLoggedYet')}`}
          </span>
        </button>

        <div className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-bold text-[#FFA754] tabular-nums">
          <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>
            {paydayInfo.isWindow
              ? t('dashboard.paydayToday')
              : t('dashboard.paydayCountdown', {
                  days: formatNumberLocalized(paydayInfo.daysLeft, language),
                })}
          </span>
          <InfoHintButton
            title={t('dashboard.paydayInfoTitle')}
            body={t('dashboard.paydayInfoBody')}
            ariaLabel={t('dashboard.paydayInfoTitle')}
          />
        </div>
      </div>
    </section>
  );
};
