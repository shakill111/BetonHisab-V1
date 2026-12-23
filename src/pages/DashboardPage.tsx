import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  Bell,
  Calculator,
  CalendarCheck,
  CalendarHeart,
  CheckCircle2,
  ChevronRight,
  Clock,
  Flame,
  Moon,
  Plus,
  Scale,
  Timer,
  UserCheck,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { DailyLogBottomSheet } from '../components/DailyLogBottomSheet';
import { DemoAccountBanner } from '../components/DemoAccountBanner';
import { HolidayAdjustmentsModal } from '../components/HolidayAdjustmentsModal';
import { InfoHintButton } from '../components/InfoHintButton';
import { LeaveSummaryHeroCard } from '../components/LeaveSummaryHeroCard';
import { NativeAdBanner } from '../components/NativeAdBanner';
import { NotificationsSheet } from '../components/NotificationsSheet';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { useApp } from '../context/AppContext';
import {
  DEFAULT_NIGHT_BILL_BDT,
  DEFAULT_SNACK_BILL_BDT,
  calculateLifetimeOtSummary,
  calculateMonthlyPayroll,
  calculatePresentDaysForMonth,
} from '../utils/calculations';
import {
  formatCurrencyBDT,
  formatDateLocalized,
  formatNumberLocalized,
  getCurrentMonthYear,
  getRelativeDayLabel,
  getTodayIsoDate,
} from '../utils/dateHelpers';
import {
  belongsToOwner,
  isGeneralDutyRecord,
  isOvertimeOnlyDutyRecord,
} from '../utils/fridayDutyEngine';

interface RecentFeedItem {
  id: string;
  type: 'ot' | 'attendance';
  date: string;
  title: string;
  subtitle: string;
  valueLabel: string;
}

export const DashboardPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    user,
    isDemoAccount,
    authLoading,
    language,
    profile,
    activeGrade,
    attendance,
    overtime,
    leaves,
    holidayEvents,
    leaveRules,
    leaveAdjustments,
    leavePolicy,
    unreadCount,
    holidayCompensationTarget,
    completedHolidayAdjustments,
  } = useApp();

  const ownerUserId = user?.id ?? profile.id;

  const today = getTodayIsoDate();
  const currentMonth = getCurrentMonthYear();

  const [dailyLogOpen, setDailyLogOpen] = useState(false);
  const [dailyLogStep, setDailyLogStep] = useState<1 | 2>(1);
  const [dailyLogHasOt, setDailyLogHasOt] = useState<boolean | undefined>(undefined);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [holidayModalOpen, setHolidayModalOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState(today);
  const [profilePromptDismissed, setProfilePromptDismissed] = useState(false);

  const openDailyLog = (opts: { date?: string; step?: 1 | 2; hasOt?: boolean }) => {
    setSelectedDate(opts.date ?? today);
    setDailyLogStep(opts.step ?? 1);
    setDailyLogHasOt(opts.hasOt);
    setDailyLogOpen(true);
  };

  const payroll = useMemo(() => {
    return calculateMonthlyPayroll({
      userId: ownerUserId,
      monthYear: currentMonth,
      profile,
      grade: activeGrade,
      attendance,
      overtime,
      leaves,
      holidayEvents,
      weeklyOffDay: leavePolicy.weekly_off_day,
    });
  }, [ownerUserId, currentMonth, profile, activeGrade, attendance, overtime, leaves, holidayEvents, leavePolicy.weekly_off_day]);

  const presentDays = useMemo(() => {
    return calculatePresentDaysForMonth(attendance, currentMonth, ownerUserId);
  }, [attendance, currentMonth, ownerUserId]);

  const snackRate =
    typeof profile.snack_bill_rate === 'number' &&
    Number.isFinite(profile.snack_bill_rate) &&
    profile.snack_bill_rate >= 0
      ? profile.snack_bill_rate
      : DEFAULT_SNACK_BILL_BDT;

  const nightRate =
    typeof profile.night_bill_rate === 'number' &&
    Number.isFinite(profile.night_bill_rate) &&
    profile.night_bill_rate >= 0
      ? profile.night_bill_rate
      : DEFAULT_NIGHT_BILL_BDT;

  const lifetimeOtSummary = useMemo(() => {
    return calculateLifetimeOtSummary({
      overtime,
      hourlyOtRate: payroll.hourlyOtRate,
      snackRate,
      nightRate,
      ownerUserId,
    });
  }, [nightRate, overtime, ownerUserId, payroll.hourlyOtRate, snackRate]);

  const firstName = useMemo(() => {
    const raw = (profile.full_name || '').trim();
    if (!raw) return language === 'bn' ? 'শ্রমিক' : 'Worker';
    const parts = raw.split('/').map((s) => s.trim());
    const chosen = language === 'en' && parts.length > 1 ? parts[1] : parts[0];
    return chosen.split(' ')[0] || chosen;
  }, [language, profile.full_name]);

  const avatarInitial = firstName.charAt(0).toUpperCase();

  // Merge attendance & overtime logs, sort newest-first, keep last 3 entries
  const recentLogs = useMemo<RecentFeedItem[]>(() => {
    const items: RecentFeedItem[] = [];
    const ownedAttendance = attendance.filter((a) => belongsToOwner(a.user_id, ownerUserId));
    const ownedOvertime = overtime.filter((o) => belongsToOwner(o.user_id, ownerUserId));

    for (const ot of ownedOvertime) {
      const matchingAtt = ownedAttendance.find((a) => a.date === ot.date);
      const isOtOnly = isOvertimeOnlyDutyRecord(ot, matchingAtt);
      const dayLabel = getRelativeDayLabel(ot.date, language, today);
      const hrsText = `${formatNumberLocalized(ot.hours, language, 1)} ${t('attendance.hoursSuffix')}`;
      items.push({
        id: `log-ot-${ot.id}`,
        type: 'ot',
        date: ot.date,
        title: isOtOnly
          ? `${dayLabel}: ${t('fridayDuty.overtimeDutyShort')} · ${hrsText}`
          : `${dayLabel}: ${hrsText} ${t('dashboard.otShort')}`,
        subtitle: isOtOnly ? t('fridayDuty.otOnlyZeroBaseNote') : t('dashboard.thisMonthOt'),
        valueLabel: formatCurrencyBDT(ot.calculated_amount, language),
      });
    }

    for (const att of ownedAttendance) {
      const dayLabel = getRelativeDayLabel(att.date, language, today);
      const isGen = isGeneralDutyRecord(att);
      items.push({
        id: `log-att-${att.id}`,
        type: 'attendance',
        date: att.date,
        title: isGen
          ? `${dayLabel}: ${t('fridayDuty.generalDutyShort')}`
          : `${dayLabel}: ${t(`attendance.${att.status}`)}`,
        subtitle:
          isGen && att.alternative_holiday_date
            ? t('fridayDuty.linkedPairBadge', {
                workDate: formatDateLocalized(att.date, language),
                holidayDate: formatDateLocalized(att.alternative_holiday_date, language),
              })
            : att.note || t('dashboard.attendanceCard'),
        valueLabel: att.is_holiday_adjustment ? t('dashboard.holidayAdjust') : '',
      });
    }

    return items
      .sort((a, b) => {
        const cmp = b.date.localeCompare(a.date);
        if (cmp !== 0) return cmp;
        return a.type === 'ot' ? -1 : 1;
      })
      .slice(0, 3);
  }, [attendance, language, overtime, ownerUserId, t, today]);

  const monthSnackPay = payroll.snackBillCount * snackRate;
  const monthNightPay = payroll.nightBillCount * nightRate;
  const monthOtTotalTaka = payroll.otAmount + monthSnackPay + monthNightPay;
  const salaryNetAdjustments =
    payroll.holidayDutyBonus +
    payroll.attendanceBonusEarned +
    payroll.targetBonus +
    payroll.festivalBonus -
    payroll.absenceDeduction -
    payroll.unpaidLeaveDeduction;

  const formatCompactMetric = (value: number, maxDecimals = 2) => {
    const decimals = Number.isInteger(value) ? 0 : maxDecimals === 2 && Number.isInteger(value * 10) ? 1 : maxDecimals;
    return formatNumberLocalized(value, language, decimals);
  };

  const todayAttendance = useMemo(
    () => attendance.find((a) => belongsToOwner(a.user_id, ownerUserId) && a.date === today) ?? null,
    [attendance, ownerUserId, today]
  );
  const todayOvertime = useMemo(
    () => overtime.find((o) => belongsToOwner(o.user_id, ownerUserId) && o.date === today) ?? null,
    [overtime, ownerUserId, today]
  );

  const paydayInfo = useMemo(() => {
    const now = new Date();
    const dayOfMonth = now.getDate();
    if (dayOfMonth <= 7) {
      return { isWindow: true, daysLeft: 0 };
    }
    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const nextSeventh = new Date(now.getFullYear(), now.getMonth() + 1, 7);
    const diffDays = Math.max(
      1,
      Math.ceil((nextSeventh.getTime() - todayMidnight.getTime()) / 86400000)
    );
    return { isWindow: false, daysLeft: diffDays };
  }, []);

  if (authLoading) {
    return <SkeletonLoader variant="dashboard" />;
  }

  return (
    <div className="space-y-4">
      {/* 1. Top Header */}
      <header className="flex items-center justify-between gap-3 safe-pt lg:pt-1 px-0.5">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/profile"
            className="h-11 w-11 rounded-2xl bg-[#090D0A] dark:bg-[#B8FF35] text-[#B8FF35] dark:text-[#090D0A] border border-[#B8FF35]/40 font-extrabold text-base flex items-center justify-center shrink-0 shadow-sm active:scale-95 transition-transform"
            aria-label={t('nav.profile')}
          >
            {avatarInitial}
          </Link>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--text-primary)] truncate leading-tight">
              {t('dashboard.hiName', { name: firstName })}
            </h1>
            <p
              className={`text-xs sm:text-[13px] truncate ${
                isDemoAccount
                  ? 'font-extrabold text-[#B84E00] dark:text-[#FFA754]'
                  : 'font-medium text-[var(--text-muted)]'
              }`}
            >
              {isDemoAccount ? t('demo.dashboardSubtitle') : t('dashboard.welcomeBack')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setNotificationsOpen(true)}
            aria-label={t('dashboard.notificationsTitle')}
            className="relative min-h-[44px] min-w-[44px] rounded-2xl glossy-card flex items-center justify-center text-[var(--text-primary)] hover:border-[#75E900]/50 active:scale-95 transition-all"
          >
            <Bell className="w-5 h-5 text-accent-neon" aria-hidden="true" />
            {unreadCount > 0 && (
              <span
                className="absolute top-2.5 right-2.5 h-2.5 w-2.5 rounded-full bg-[#FF4545] ring-2 ring-[var(--bg-surface)]"
                aria-label={`${unreadCount} unread`}
              />
            )}
          </button>
        </div>
      </header>

      {/* Hero Card: 7-Category Color-Coded Leave Indicators, Today Status & Payday Countdown */}
      <LeaveSummaryHeroCard
        today={today}
        language={language}
        profile={profile}
        ownerUserId={ownerUserId}
        attendance={attendance}
        overtime={overtime}
        leaves={leaves}
        holidayEvents={holidayEvents}
        leaveRules={leaveRules}
        leaveAdjustments={leaveAdjustments}
        leavePolicy={leavePolicy}
        todayAttendance={todayAttendance}
        todayOvertime={todayOvertime}
        paydayInfo={paydayInfo}
        onOpenDailyLog={() => openDailyLog({ date: today, step: 1 })}
      />

      {isDemoAccount && <DemoAccountBanner variant="card" />}

      {!profile.worker_id?.trim() && !profilePromptDismissed && (
        <section
          aria-label={t('profile.incompleteBannerTitle')}
          className="rounded-2xl border border-[#75E900]/40 dark:border-[#B8FF35]/35 bg-[#B8FF35]/10 px-4 py-3 flex items-center justify-between gap-2.5"
        >
          <Link to="/profile" className="flex items-center gap-2.5 min-w-0 flex-1">
            <span className="h-9 w-9 rounded-xl bg-[#090D0A] text-[#B8FF35] flex items-center justify-center shrink-0">
              <UserCheck className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-extrabold text-[var(--text-primary)] truncate">
                {t('profile.incompleteBannerTitle')}
              </p>
              <p className="text-[11px] text-[var(--text-secondary)] truncate">
                {t('profile.incompleteBannerDesc')}
              </p>
            </div>
          </Link>
          <div className="flex items-center gap-1 shrink-0">
            <Link
              to="/profile"
              className="min-h-[42px] inline-flex items-center gap-1 rounded-xl liquid-neon-btn px-3 py-1.5 text-xs font-extrabold whitespace-nowrap"
            >
              <span>{t('profile.completeProfileBtn')}</span>
              <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={() => setProfilePromptDismissed(true)}
              aria-label={t('common.close')}
              className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-2)]"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      {/* 2. Live Summary Cards (Compact 2x2 Grid on Mobile matching original height) */}
      <section
        className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-stretch"
        aria-label="Live summary"
      >
        {/* Card 1: Neon Highlight — This Month OT */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={() => navigate('/history')}
          className="h-full flex flex-col justify-between rounded-3xl border border-[#75E900]/45 dark:border-[#B8FF35]/40 bg-gradient-to-br from-[#B8FF35]/20 via-[var(--bg-surface)] to-[#75E900]/8 p-3 sm:p-3.5 text-left shadow-[var(--card-shadow)] transition-all hover:border-[#75E900]"
        >
          <div className="w-full min-w-0">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] sm:text-xs font-bold text-[var(--text-secondary)] leading-tight">
                {t('dashboard.thisMonthOt')}
              </span>
              <span className="h-6 w-6 sm:h-7 sm:w-7 rounded-xl bg-[#090D0A] text-[#B8FF35] flex items-center justify-center shrink-0">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            </div>

            <div className="mt-2 flex items-center justify-between gap-1">
              <div className="shrink-0 leading-none">
                <p className="text-[20px] sm:text-[25px] font-black text-[var(--text-primary)] tabular-nums tracking-tight">
                  {formatCompactMetric(payroll.totalOtHours, 1)}
                </p>
                <p className="mt-0.5 text-[11px] sm:text-xs font-bold text-[var(--text-secondary)]">
                  {t('attendance.hoursSuffix')}
                </p>
              </div>

              {/* Clean right-aligned lines with distinct bold color-coded category badges */}
              <div className="min-w-0 flex flex-col items-end gap-1 text-[8.5px] sm:text-[10px] leading-none tabular-nums">
                <div className="flex items-center gap-1 whitespace-nowrap">
                  <span className="rounded px-1 py-[1.5px] text-[7.5px] sm:text-[8.5px] font-extrabold tracking-tight bg-[#090D0A] text-[#B8FF35] dark:bg-[#B8FF35]/18 dark:text-[#B8FF35]">
                    {t('dashboard.otTag')}
                  </span>
                  <span className="font-medium text-[var(--text-secondary)]">
                    {formatCompactMetric(payroll.hourlyOtRate, 2)}×
                    {formatCompactMetric(payroll.totalOtHours, 1)}=
                    <span className="font-extrabold text-[var(--text-primary)]">
                      {formatCurrencyBDT(payroll.otAmount, language)}
                    </span>
                  </span>
                </div>

                {payroll.snackBillCount > 0 && (
                  <div className="flex items-center gap-1 whitespace-nowrap">
                    <span className="rounded px-1 py-[1.5px] text-[7.5px] sm:text-[8.5px] font-extrabold tracking-tight bg-[#090D0A]/12 dark:bg-white/16 text-[#090D0A] dark:text-[#E8EFE9]">
                      {t('dashboard.snackTag')}
                    </span>
                    <span className="font-medium text-[var(--text-secondary)]">
                      {formatCompactMetric(snackRate, 0)}×
                      {formatNumberLocalized(payroll.snackBillCount, language)}=
                      <span className="font-extrabold text-[var(--text-primary)]">
                        {formatCurrencyBDT(monthSnackPay, language)}
                      </span>
                    </span>
                  </div>
                )}

                {payroll.nightBillCount > 0 && (
                  <div className="flex items-center gap-1 whitespace-nowrap">
                    <span className="rounded px-1 py-[1.5px] text-[7.5px] sm:text-[8.5px] font-extrabold tracking-tight bg-[#FF8A24]/20 text-[#B84E00] dark:text-[#FFA754]">
                      {t('dashboard.nightTag')}
                    </span>
                    <span className="font-medium text-[var(--text-secondary)]">
                      {formatCompactMetric(nightRate, 0)}×
                      {formatNumberLocalized(payroll.nightBillCount, language)}=
                      <span className="font-extrabold text-[#B84E00] dark:text-[#FFB703]">
                        {formatCurrencyBDT(monthNightPay, language)}
                      </span>
                    </span>
                  </div>
                )}

                {payroll.snackBillCount === 0 && payroll.nightBillCount === 0 && (
                  <p className="text-[8.5px] sm:text-[9.5px] font-medium text-[var(--text-muted)]">
                    {t('dashboard.noSnackNightYet')}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="mt-2 pt-1.5 border-t border-[#75E900]/25 dark:border-[#B8FF35]/20 w-full flex items-center justify-between gap-1">
            <span className="text-[8.5px] sm:text-[10px] font-bold tracking-tight text-[var(--text-secondary)] leading-tight">
              {t('dashboard.totalOtCombinedLabel')}
            </span>
            <span className="text-[11px] sm:text-xs font-extrabold text-accent-neon tabular-nums shrink-0">
              {formatCurrencyBDT(monthOtTotalTaka, language)}
            </span>
          </div>
        </motion.button>

        {/* Card 2: Attendance & Bonus Eligibility / Missed Indicator */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={() => navigate('/history')}
          className={`h-full flex flex-col justify-between rounded-3xl p-3 sm:p-3.5 text-left transition-all ${
            payroll.absentDays > 0
              ? 'border border-[#FF4545]/50 bg-gradient-to-br from-[#FF4545]/10 via-[var(--bg-surface)] to-[var(--bg-surface)] shadow-[var(--card-shadow)] hover:border-[#FF4545]'
              : 'glossy-card hover:border-[#75E900]/50'
          }`}
        >
          <div className="w-full min-w-0">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] sm:text-xs font-bold text-[var(--text-secondary)] leading-tight">
                {t('dashboard.attendanceCard')}
              </span>
              <span
                className={`h-6 w-6 sm:h-7 sm:w-7 rounded-xl flex items-center justify-center shrink-0 ${
                  payroll.absentDays > 0
                    ? 'bg-[#FF4545]/15 text-[#D91E18] dark:text-[#FF7B7B]'
                    : 'bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30'
                }`}
              >
                <CalendarCheck className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            </div>

            <p className="mt-2 text-[20px] sm:text-[25px] font-black text-[var(--text-primary)] tabular-nums leading-none tracking-tight">
              {t('dashboard.daysOutOf26', {
                present: formatNumberLocalized(presentDays, language),
              })}
            </p>
          </div>

          <div className="mt-2 w-full">
            {payroll.absentDays > 0 ? (
              <div className="rounded-xl border border-[#FF4545]/45 bg-[#FF4545]/12 px-2 py-1.5 flex items-center gap-1.5 text-[#C81E1E] dark:text-[#FF7B7B]">
                <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <div className="min-w-0 leading-tight">
                  <p className="text-[9.5px] sm:text-[10.5px] font-extrabold">
                    {t('dashboard.bonusMissedTitle')}
                  </p>
                  <p className="text-[8.5px] sm:text-[9.5px] font-semibold opacity-95 tabular-nums">
                    {profile.attendance_bonus > 0
                      ? t('dashboard.bonusMissedDesc', {
                          days: formatNumberLocalized(payroll.absentDays, language),
                          amount: formatCurrencyBDT(profile.attendance_bonus, language),
                        })
                      : t('dashboard.absentDaysCountLabel', {
                          days: formatNumberLocalized(payroll.absentDays, language),
                        })}
                  </p>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-[#75E900]/70 dark:border-[#B8FF35]/35 bg-[#B8FF35]/24 dark:bg-[#B8FF35]/12 px-2 py-1.5 flex items-center gap-1.5 text-[#090D0A] dark:text-[#B8FF35]">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-[#52C400] dark:text-[#B8FF35]" aria-hidden="true" />
                <div className="min-w-0 leading-tight">
                  <p className="text-[9.5px] sm:text-[10.5px] font-extrabold">
                    {t('dashboard.bonusWillGetTitle')}
                  </p>
                  <p className="text-[8.5px] sm:text-[9.5px] font-semibold opacity-95 tabular-nums">
                    {profile.attendance_bonus > 0
                      ? t('dashboard.bonusWillGetDesc', {
                          amount: formatCurrencyBDT(payroll.attendanceBonusEarned, language),
                        })
                      : t('dashboard.zeroAbsentContinuous')}
                  </p>
                </div>
              </div>
            )}
          </div>
        </motion.button>

        {/* Card 3: Vibrant Orange Accent — Est. Salary */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={() => navigate('/payslip')}
          className="h-full flex flex-col justify-between rounded-3xl border border-[#FF8A24]/40 bg-gradient-to-br from-[#FF8A24]/16 via-[var(--bg-surface)] to-[#FF8A24]/4 p-3 sm:p-3.5 text-left shadow-[var(--card-shadow)] transition-all hover:border-[#FF8A24]"
        >
          <div className="w-full min-w-0">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] sm:text-xs font-bold text-[var(--text-secondary)] leading-tight">
                {t('dashboard.estSalaryCard')}
              </span>
              <span className="h-6 w-6 sm:h-7 sm:w-7 rounded-xl bg-[#FF8A24] text-[#090D0A] flex items-center justify-center shrink-0">
                <Wallet className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            </div>

            <div className="mt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
              <p className="text-[20px] sm:text-[25px] font-black text-[var(--text-primary)] tabular-nums leading-none tracking-tight shrink-0">
                {formatCurrencyBDT(payroll.netSalary, language)}
              </p>

              <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-1 sm:flex-col sm:items-end sm:gap-1 text-[8.5px] sm:text-[10px] leading-none tabular-nums">
                <div className="flex items-center gap-1 whitespace-nowrap">
                  <span className="rounded px-1 py-[1.5px] text-[7.5px] sm:text-[8.5px] font-extrabold tracking-tight bg-[#FF8A24]/18 text-[#A84700] dark:text-[#FFA754]">
                    {t('dashboard.salaryBasePart')}
                  </span>
                  <span className="font-extrabold text-[var(--text-primary)]">
                    {formatCurrencyBDT(payroll.grossBaseSalary, language)}
                  </span>
                </div>

                <div className="flex items-center gap-1 whitespace-nowrap">
                  <span className="rounded px-1 py-[1.5px] text-[7.5px] sm:text-[8.5px] font-extrabold tracking-tight bg-[#090D0A] text-[#B8FF35] dark:bg-[#B8FF35]/16 dark:text-[#B8FF35]">
                    {t('dashboard.salaryOtBillsPart')}
                  </span>
                  <span className="font-extrabold text-[var(--text-primary)]">
                    +{formatCurrencyBDT(monthOtTotalTaka, language)}
                  </span>
                </div>

                <div className="flex items-center gap-1 whitespace-nowrap">
                  <span
                    className={`rounded px-1 py-[1.5px] text-[7.5px] sm:text-[8.5px] font-extrabold tracking-tight ${
                      salaryNetAdjustments < 0
                        ? 'bg-[#FF4545]/16 text-[#C81E1E] dark:text-[#FF7B7B]'
                        : 'bg-[#090D0A]/12 dark:bg-white/16 text-[#090D0A] dark:text-[#E8EFE9]'
                    }`}
                  >
                    {t('dashboard.salaryBonusPart')}
                  </span>
                  <span
                    className={`font-extrabold ${
                      salaryNetAdjustments < 0
                        ? 'text-[#D91E18] dark:text-[#FF7B7B]'
                        : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {salaryNetAdjustments < 0
                      ? `-${formatCurrencyBDT(Math.abs(salaryNetAdjustments), language)}`
                      : `+${formatCurrencyBDT(salaryNetAdjustments, language)}`}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <p className="mt-2 pt-1.5 border-t border-[#FF8A24]/20 w-full text-[8.5px] sm:text-[10px] font-bold text-[#C85A00] dark:text-[#FF8A24] leading-tight">
            {t('dashboard.salaryNetHint')}
          </p>
        </motion.button>

        {/* Card 4: Deep Subcard — Lifetime OT */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={() => navigate('/history')}
          className="h-full flex flex-col justify-between rounded-3xl glossy-subcard p-3 sm:p-3.5 text-left transition-all hover:border-[#75E900]/40"
        >
          <div className="w-full min-w-0">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] sm:text-xs font-bold text-[var(--text-secondary)] leading-tight">
                {t('dashboard.lifetimeOt')}
              </span>
              <span className="h-6 w-6 sm:h-7 sm:w-7 rounded-xl ot-fire-badge border border-[#FFB703]/65 text-[#FFF8DC] flex items-center justify-center shrink-0">
                <Flame
                  className="w-3.5 h-3.5 animate-flame-flicker drop-shadow-[0_0_6px_rgba(255,224,130,0.9)]"
                  aria-hidden="true"
                />
              </span>
            </div>

            <div className="mt-2 flex items-center justify-between gap-1">
              <div className="shrink-0 leading-none">
                <p className="text-[20px] sm:text-[25px] font-black text-[var(--text-primary)] tabular-nums tracking-tight">
                  {formatCompactMetric(lifetimeOtSummary.totalHours, 1)}
                </p>
                <p className="mt-0.5 text-[11px] sm:text-xs font-bold text-[var(--text-secondary)]">
                  {t('attendance.hoursSuffix')}
                </p>
              </div>

              {/* Clean right-aligned lines matching Card 1 badges */}
              <div className="min-w-0 flex flex-col items-end gap-1 text-[8.5px] sm:text-[10px] leading-none tabular-nums">
                <div className="flex items-center gap-1 whitespace-nowrap">
                  <span className="rounded px-1 py-[1.5px] text-[7.5px] sm:text-[8.5px] font-extrabold tracking-tight bg-[#090D0A] text-[#B8FF35] dark:bg-[#B8FF35]/18 dark:text-[#B8FF35]">
                    {t('dashboard.otTag')}
                  </span>
                  <span className="font-medium text-[var(--text-secondary)]">
                    {formatCompactMetric(lifetimeOtSummary.hourlyOtRate, 2)}×
                    {formatCompactMetric(lifetimeOtSummary.totalHours, 1)}=
                    <span className="font-extrabold text-[var(--text-primary)]">
                      {formatCurrencyBDT(lifetimeOtSummary.otPayOnly, language)}
                    </span>
                  </span>
                </div>

                {lifetimeOtSummary.snackCount > 0 && (
                  <div className="flex items-center gap-1 whitespace-nowrap">
                    <span className="rounded px-1 py-[1.5px] text-[7.5px] sm:text-[8.5px] font-extrabold tracking-tight bg-[#090D0A]/12 dark:bg-white/16 text-[#090D0A] dark:text-[#E8EFE9]">
                      {t('dashboard.snackTag')}
                    </span>
                    <span className="font-medium text-[var(--text-secondary)]">
                      {formatCompactMetric(lifetimeOtSummary.snackRate, 0)}×
                      {formatNumberLocalized(lifetimeOtSummary.snackCount, language)}=
                      <span className="font-extrabold text-[var(--text-primary)]">
                        {formatCurrencyBDT(lifetimeOtSummary.snackPay, language)}
                      </span>
                    </span>
                  </div>
                )}

                <div className="flex items-center gap-1 whitespace-nowrap">
                  <span
                    className={`inline-flex items-center gap-0.5 rounded px-1 py-[1.5px] text-[7.5px] sm:text-[8.5px] font-extrabold tracking-tight ${
                      lifetimeOtSummary.nightCount > 0
                        ? 'bg-[#FF8A24]/22 text-[#B84E00] dark:text-[#FFB703]'
                        : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                    }`}
                  >
                    <Moon className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                    <span>
                      {t('dashboard.nightCountTag', {
                        count: formatNumberLocalized(lifetimeOtSummary.nightCount, language),
                      })}
                    </span>
                  </span>
                  <span className="font-medium text-[var(--text-secondary)]">
                    {lifetimeOtSummary.nightCount > 0 ? (
                      <>
                        {formatCompactMetric(lifetimeOtSummary.nightRate, 0)}×
                        {formatNumberLocalized(lifetimeOtSummary.nightCount, language)}=
                        <span className="font-extrabold text-[#B84E00] dark:text-[#FFB703]">
                          {formatCurrencyBDT(lifetimeOtSummary.nightPay, language)}
                        </span>
                      </>
                    ) : (
                      <span className="font-extrabold text-[var(--text-muted)]">
                        {formatCurrencyBDT(0, language)}
                      </span>
                    )}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-2 pt-1.5 border-t border-[var(--border-subtle)] w-full flex items-center justify-between gap-1">
            <span className="text-[8.5px] sm:text-[10px] font-bold tracking-tight text-[var(--text-secondary)] leading-tight">
              {t('dashboard.totalOtCombinedLabel')}
            </span>
            <span className="text-[11px] sm:text-xs font-extrabold text-[var(--text-primary)] tabular-nums shrink-0">
              {formatCurrencyBDT(lifetimeOtSummary.totalCombinedPay, language)}
            </span>
          </div>
        </motion.button>
      </section>

      {/* 3. Quick Actions — Unified Daily Log Entry + Calculator Shortcut */}
      <section className="space-y-2.5">
        <div className="flex items-center gap-1.5 px-1">
          <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)]">
            {t('dashboard.quickActions')}
          </h2>
          <InfoHintButton
            title={t('dashboard.quickActionsInfoTitle')}
            body={t('dashboard.quickActionsInfoBody')}
            ariaLabel={t('dashboard.quickActionsInfoTitle')}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => openDailyLog({ date: today, step: 1 })}
            className="min-h-[58px] rounded-2xl liquid-neon-btn px-3.5 py-3 text-sm sm:text-[15px] font-extrabold flex items-center justify-center gap-2"
          >
            <CalendarCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="truncate">{t('dailyLog.quickDailyLogBtn')}</span>
          </button>

          <button
            type="button"
            onClick={() => openDailyLog({ date: today, step: 2, hasOt: true })}
            className="min-h-[58px] rounded-2xl bg-[#090D0A] dark:bg-[var(--bg-surface)] border border-[#28312A] dark:border-[#B8FF35]/35 px-3.5 py-3 text-sm sm:text-[15px] font-extrabold text-white hover:border-[#B8FF35] active:scale-95 transition-all flex items-center justify-center gap-2 shadow-sm"
          >
            <Plus className="w-5 h-5 text-[#B8FF35] shrink-0" aria-hidden="true" />
            <span className="truncate">{t('dashboard.addOvertime')}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
          <Link
            to="/calculator"
            className="min-h-[54px] rounded-2xl glossy-card px-2.5 sm:px-3.5 py-2.5 flex items-center justify-between gap-1.5 sm:gap-2.5 hover:border-[#75E900]/50 active:scale-[0.99] transition-all"
          >
            <span className="flex items-center gap-2 sm:gap-2.5 min-w-0">
              <span className="h-7 w-7 sm:h-8 sm:w-8 rounded-xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30 flex items-center justify-center shrink-0">
                <Calculator className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
              </span>
              <span className="text-[11.5px] sm:text-[13px] font-extrabold leading-[1.2] text-[var(--text-primary)] line-clamp-2 break-words">
                {t('dashboard.openCalculator')}
              </span>
            </span>
            <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
          </Link>

          <Link
            to="/settlement"
            className="min-h-[54px] rounded-2xl glossy-card px-2.5 sm:px-3.5 py-2.5 flex items-center justify-between gap-1.5 sm:gap-2.5 hover:border-[#75E900]/50 active:scale-[0.99] transition-all"
          >
            <span className="flex items-center gap-2 sm:gap-2.5 min-w-0">
              <span className="h-7 w-7 sm:h-8 sm:w-8 rounded-xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30 flex items-center justify-center shrink-0">
                <Scale className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
              </span>
              <span className="text-[11.5px] sm:text-[13px] font-extrabold leading-[1.2] text-[var(--text-primary)] line-clamp-2 break-words">
                {t('dashboard.openSettlement')}
              </span>
            </span>
            <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* Holiday Compensation Progress Bar (shown when target > 0) */}
      {holidayCompensationTarget > 0 && (
        <section>
          <button
            type="button"
            onClick={() => setHolidayModalOpen(true)}
            className="w-full rounded-3xl glossy-card p-4 text-left hover:border-[#75E900]/50 active:scale-[0.99] transition-all space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-bold text-[var(--text-primary)] min-w-0">
                <span className="h-7 w-7 rounded-xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30 flex items-center justify-center shrink-0">
                  <CalendarHeart className="w-4 h-4" aria-hidden="true" />
                </span>
                <span className="truncate">{t('holidayComp.progressTitle')}</span>
              </span>
              <span className="text-xs font-extrabold text-accent-neon tabular-nums shrink-0">
                {t('holidayComp.progressStatus', {
                  completed: formatNumberLocalized(completedHolidayAdjustments, language),
                  target: formatNumberLocalized(holidayCompensationTarget, language),
                })}
              </span>
            </div>
            <div
              className="h-2.5 w-full rounded-full bg-[var(--bg-surface-2)] overflow-hidden"
              role="progressbar"
              aria-label={t('holidayComp.progressTitle')}
              aria-valuenow={completedHolidayAdjustments}
              aria-valuemin={0}
              aria-valuemax={holidayCompensationTarget}
            >
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-[#75E900] to-[#B8FF35]"
                initial={false}
                animate={{
                  width: `${Math.min(
                    100,
                    Math.round((completedHolidayAdjustments / holidayCompensationTarget) * 100)
                  )}%`,
                }}
                transition={{ type: 'spring', stiffness: 260, damping: 28 }}
              />
            </div>
          </button>
        </section>
      )}

      {/* 4. Recent Activity Feed (Last 3 Logs) */}
      <section className="rounded-3xl glossy-card p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
              <Timer className="w-4 h-4 text-accent-neon" aria-hidden="true" />
              <span>{t('dashboard.recentLogs')}</span>
            </h2>
            <InfoHintButton
              title={t('dashboard.recentLogsInfoTitle')}
              body={t('dashboard.recentLogsInfoBody')}
              ariaLabel={t('dashboard.recentLogsInfoTitle')}
            />
          </div>
          <Link
            to="/history"
            className="text-[13px] font-extrabold text-accent-neon hover:underline whitespace-nowrap"
          >
            {t('dailyLog.viewHistory')}
          </Link>
        </div>

        {recentLogs.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-3">{t('attendance.noEntries')}</p>
        ) : (
          <motion.ul
            initial="hidden"
            animate="visible"
            variants={{ visible: { transition: { staggerChildren: 0.05 } } }}
            className="divide-y divide-[var(--border-subtle)]"
          >
            {recentLogs.map((item) => (
              <motion.li
                key={item.id}
                variants={{ hidden: { opacity: 0, y: 6 }, visible: { opacity: 1, y: 0 } }}
              >
                <button
                  type="button"
                  onClick={() =>
                    openDailyLog({
                      date: item.date,
                      step: item.type === 'ot' ? 2 : 1,
                      hasOt: item.type === 'ot' ? true : undefined,
                    })
                  }
                  className="w-full min-h-[52px] py-2.5 px-1.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-surface-2)] rounded-xl transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                        item.type === 'ot' ? 'bg-[#75E900] dark:bg-[#B8FF35]' : 'bg-[#FF8A24]'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--text-primary)] truncate">{item.title}</p>
                      <p className="text-xs text-[var(--text-muted)] truncate">{item.subtitle}</p>
                    </div>
                  </div>
                  {item.valueLabel && (
                    <span className="text-xs font-extrabold text-[var(--text-primary)] tabular-nums shrink-0">
                      {item.valueLabel}
                    </span>
                  )}
                </button>
              </motion.li>
            ))}
          </motion.ul>
        )}
      </section>

      {/* 5. Native Ad Banner */}
      <NativeAdBanner placement="dashboard" />

      <DailyLogBottomSheet
        isOpen={dailyLogOpen}
        onClose={() => setDailyLogOpen(false)}
        targetDate={selectedDate}
        initialStep={dailyLogStep}
        initialHasOt={dailyLogHasOt}
        entrySource="daily_log"
        historyId="dashboard-daily-log"
        onRestore={(meta) => {
          openDailyLog({
            date: typeof meta?.date === 'string' ? meta.date : today,
            step: meta?.initialStep === 2 ? 2 : 1,
            hasOt: typeof meta?.initialHasOt === 'boolean' ? meta.initialHasOt : undefined,
          });
        }}
      />
      <NotificationsSheet
        isOpen={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        historyId="dashboard-notifications"
        onRestore={() => setNotificationsOpen(true)}
      />
      <HolidayAdjustmentsModal
        isOpen={holidayModalOpen}
        onClose={() => setHolidayModalOpen(false)}
        onLogAdjustment={() => openDailyLog({ date: today, step: 1 })}
        historyId="dashboard-holiday-adjustments"
        onRestore={() => setHolidayModalOpen(true)}
      />
    </div>
  );
};
