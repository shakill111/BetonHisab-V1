import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import toast from 'react-hot-toast';
import {
  Award,
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  PieChart as PieChartIcon,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useTranslation } from 'react-i18next';
import { InfoHintButton } from '../components/InfoHintButton';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { useApp } from '../context/AppContext';
import { useTheme } from '../context/ThemeContext';
import type { LanguagePref } from '../types/rmg';
import {
  formatCurrencyBDT,
  formatNumberLocalized,
  getCurrentMonthYear,
  toBengaliDigits,
} from '../utils/dateHelpers';
import {
  buildYearlyReportData,
  formatYearLocalized,
  generateYearlyReportCsv,
  type IncomeBreakdownSlice,
  type YearlyMonthReportRow,
} from '../utils/yearlyReportEngine';

function formatCompactTaka(value: number, language: LanguagePref): string {
  if (value <= 0) {
    return language === 'bn' ? '৳০' : '৳0';
  }
  if (value >= 1000) {
    const k = Math.round((value / 1000) * 10) / 10;
    const str = Number.isInteger(k) ? String(k) : k.toFixed(1);
    return language === 'bn' ? `৳${toBengaliDigits(str)}k` : `৳${str}k`;
  }
  return formatCurrencyBDT(value, language, 0);
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: YearlyMonthReportRow }>;
  language: LanguagePref;
  mode: 'earnings' | 'ot';
  labels: {
    netSalary: string;
    otHours: string;
    presentDays: string;
    otPay: string;
    hoursSuffix: string;
    noLog: string;
    locked: string;
    estimated: string;
  };
}

const MonthChartTooltip: React.FC<CustomTooltipProps> = ({
  active,
  payload,
  language,
  mode,
  labels,
}) => {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0].payload;
  const statusText = !row.hasData
    ? labels.noLog
    : row.isLocked
    ? labels.locked
    : labels.estimated;

  return (
    <div className="rounded-2xl glossy-card px-3.5 py-2.5 shadow-xl text-xs min-w-[168px] border border-[#75E900]/35 dark:border-[#B8FF35]/30">
      <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-[var(--border-subtle)]">
        <span className="font-extrabold text-[var(--text-primary)]">{row.monthFull}</span>
        <span className="text-[11px] font-bold text-[var(--text-muted)]">{statusText}</span>
      </div>
      {mode === 'earnings' ? (
        <div className="space-y-1 tabular-nums">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[var(--text-muted)]">{labels.netSalary}</span>
            <span className="font-extrabold text-accent-neon">
              {formatCurrencyBDT(row.netSalary, language, 0)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[var(--text-muted)]">{labels.otHours}</span>
            <span className="font-bold text-[var(--text-primary)]">
              {formatNumberLocalized(row.otHours, language, 1)} {labels.hoursSuffix}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[var(--text-muted)]">{labels.presentDays}</span>
            <span className="font-bold text-[var(--text-primary)]">
              {formatNumberLocalized(row.presentDays, language)}
            </span>
          </div>
        </div>
      ) : (
        <div className="space-y-1 tabular-nums">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[var(--text-muted)]">{labels.otHours}</span>
            <span className="font-extrabold text-accent-neon">
              {formatNumberLocalized(row.otHours, language, 1)} {labels.hoursSuffix}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[var(--text-muted)]">{labels.otPay}</span>
            <span className="font-bold text-[var(--text-primary)]">
              {formatCurrencyBDT(row.otAndAllowances, language, 0)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

interface BreakdownTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: IncomeBreakdownSlice }>;
  language: LanguagePref;
}

const BreakdownTooltip: React.FC<BreakdownTooltipProps> = ({ active, payload, language }) => {
  if (!active || !payload || !payload.length) return null;
  const item = payload[0].payload;
  return (
    <div className="rounded-2xl glossy-card px-3.5 py-2.5 shadow-xl text-xs border border-[#75E900]/35 dark:border-[#B8FF35]/30">
      <p className="font-extrabold text-[var(--text-primary)]">{item.name}</p>
      <p className="mt-1 font-extrabold text-accent-neon tabular-nums">
        {formatCurrencyBDT(item.value, language, 0)} (
        {formatNumberLocalized(item.percentage, language, 1)}%)
      </p>
    </div>
  );
};

export const ReportsPage: React.FC = () => {
  const { t } = useTranslation();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const {
    authLoading,
    user,
    language,
    profile,
    activeGrade,
    companies,
    attendance,
    overtime,
    leaves,
    holidayEvents,
    leavePolicy,
    paySlips,
  } = useApp();

  const currentYear = Number(getCurrentMonthYear().split('-')[0]) || new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [activeBarIndex, setActiveBarIndex] = useState<number | null>(null);
  const [activeSliceIndex, setActiveSliceIndex] = useState<number | null>(null);

  const activeUserId = user?.id ?? profile.id;

  const companyName = useMemo(
    () =>
      companies.find((c) => c.id === profile.company_id)?.name ??
      profile.custom_company_name ??
      'Desh Knitwear & Apparels Ltd.',
    [companies, profile.company_id, profile.custom_company_name]
  );

  const report = useMemo(
    () =>
      buildYearlyReportData({
        userId: activeUserId,
        year: selectedYear,
        profile,
        grade: activeGrade,
        attendance,
        overtime,
        leaves,
        holidayEvents,
        weeklyOffDay: leavePolicy.weekly_off_day,
        paySlips,
        language,
        labels: {
          basic: t('reports.basicSlice'),
          overtime: t('reports.overtimeSlice'),
          bonuses: t('reports.bonusesSlice'),
        },
      }),
    [activeGrade, activeUserId, attendance, holidayEvents, language, leavePolicy.weekly_off_day, leaves, overtime, paySlips, profile, selectedYear, t]
  );

  const pieSlices = useMemo(
    () => report.breakdown.filter((s) => s.value > 0),
    [report.breakdown]
  );

  const peakMonth = useMemo(() => {
    const active = report.months.filter((m) => m.hasData);
    if (active.length === 0) return null;
    return active.reduce((best, cur) => (cur.netSalary > best.netSalary ? cur : best), active[0]);
  }, [report.months]);

  const peakOtMonth = useMemo(() => {
    const active = report.months.filter((m) => m.otHours > 0);
    if (active.length === 0) return null;
    return active.reduce((best, cur) => (cur.otHours > best.otHours ? cur : best), active[0]);
  }, [report.months]);

  const activeSlice =
    activeSliceIndex !== null && pieSlices[activeSliceIndex] ? pieSlices[activeSliceIndex] : null;

  const handleExportCsv = () => {
    const csvContent = generateYearlyReportCsv(report, {
      workerName: profile.full_name,
      workerId: profile.worker_id,
      companyName,
      branch: profile.branch,
    });

    const blob = new Blob(['\uFEFF' + csvContent], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const filename = `BetonHisab_Report_${selectedYear}.csv`;

    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    toast.success(t('reports.exportSuccessToast', { filename }));
  };

  if (authLoading) {
    return <SkeletonLoader variant="reports" />;
  }

  const localizedYear = formatYearLocalized(selectedYear, language);

  const tooltipLabels = {
    netSalary: t('reports.netSalaryLabel'),
    otHours: t('reports.otHoursLabel'),
    presentDays: t('reports.presentDaysLabel'),
    otPay: t('reports.overtimeSlice'),
    hoursSuffix: t('attendance.hoursSuffix'),
    noLog: t('reports.noLogLabel'),
    locked: t('reports.lockedLabel'),
    estimated: t('reports.estimatedLabel'),
  };

  const gridStroke = isDark ? '#28312A' : '#E1E8D9';
  const axisTickColor = isDark ? '#879188' : '#5C675E';
  const getSliceColor = (key: IncomeBreakdownSlice['key']) => {
    if (key === 'basic') return isDark ? '#FFFFFF' : '#090D0A';
    if (key === 'overtime') return isDark ? '#B8FF35' : '#75E900';
    return '#FF8A24';
  };

  return (
    <div className="space-y-4 pb-4">
      {/* Top Header with Year Selector & CSV Export */}
      <header className="flex flex-col gap-3 px-1 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--text-primary)] leading-tight">
              {t('reports.title')}
            </h1>
            <InfoHintButton
              title={t('reports.summaryInfoTitle')}
              body={t('reports.summaryInfoBody')}
              ariaLabel={t('reports.summaryInfoTitle')}
            />
          </div>
          <p className="mt-0.5 text-xs sm:text-[13px] font-medium text-[var(--text-muted)] leading-relaxed">
            {t('reports.subtitle')}
          </p>
        </div>

        <div className="flex items-center justify-between gap-2 sm:justify-end shrink-0">
          <div className="flex items-center gap-0.5 rounded-2xl glossy-card p-1">
            <button
              type="button"
              onClick={() => {
                setActiveBarIndex(null);
                setActiveSliceIndex(null);
                setSelectedYear((y) => y - 1);
              }}
              aria-label="Previous year"
              className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-surface-2)] active:scale-95 transition-transform"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <span className="px-2.5 text-sm font-extrabold text-[var(--text-primary)] tabular-nums whitespace-nowrap">
              {localizedYear}
            </span>
            <button
              type="button"
              onClick={() => {
                setActiveBarIndex(null);
                setActiveSliceIndex(null);
                setSelectedYear((y) => y + 1);
              }}
              aria-label="Next year"
              className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-surface-2)] active:scale-95 transition-transform"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="min-h-[46px] rounded-2xl liquid-neon-btn px-4 text-[13px] sm:text-sm font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t('reports.exportBtn')}</span>
          </button>
        </div>
      </header>

      {/* 3 Animated Yearly Summary KPI Cards */}
      <section
        aria-label="Yearly financial summary"
        className="flex overflow-x-auto snap-x snap-mandatory no-scrollbar gap-3 -mx-4 px-4 pb-1 sm:mx-0 sm:px-0 sm:grid sm:grid-cols-3"
      >
        {/* Total Earned (Yearly) */}
        <motion.div
          key={`kpi-earned-${selectedYear}`}
          initial={{ opacity: 0, y: 10, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
          className="min-w-[220px] snap-start shrink-0 sm:min-w-0 rounded-3xl border border-[#75E900]/45 dark:border-[#B8FF35]/40 bg-gradient-to-br from-[#B8FF35]/22 via-[var(--bg-surface)] to-[#75E900]/8 p-4 shadow-[var(--card-shadow)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--text-secondary)] truncate">
              {t('reports.totalEarnedLabel')}
            </span>
            <span className="h-8 w-8 rounded-2xl bg-[#090D0A] text-[#B8FF35] flex items-center justify-center shrink-0 shadow-xs">
              <Wallet className="w-4 h-4" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2.5 text-xl sm:text-2xl font-extrabold text-[var(--text-primary)] tabular-nums truncate">
            {formatCurrencyBDT(report.totalEarned, language, 0)}
          </p>
          <p className="mt-1 text-xs font-bold text-accent-neon tabular-nums truncate">
            {t('reports.totalEarnedSub', {
              months: formatNumberLocalized(report.activeMonthsCount, language),
            })}
          </p>
        </motion.div>

        {/* Total OT Hours */}
        <motion.div
          key={`kpi-ot-${selectedYear}`}
          initial={{ opacity: 0, y: 10, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.22, delay: 0.05, ease: [0.2, 0, 0, 1] }}
          className="min-w-[220px] snap-start shrink-0 sm:min-w-0 rounded-3xl glossy-card p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--text-secondary)] truncate">
              {t('reports.totalOtLabel')}
            </span>
            <span className="h-8 w-8 rounded-2xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30 flex items-center justify-center shrink-0 shadow-xs">
              <Clock className="w-4 h-4" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2.5 text-xl sm:text-2xl font-extrabold text-[var(--text-primary)] tabular-nums">
            {formatNumberLocalized(report.totalOtHours, language, 1)}{' '}
            <span className="text-xs font-semibold text-[var(--text-muted)]">
              {t('attendance.hoursSuffix')}
            </span>
          </p>
          <p className="mt-1 text-xs font-medium text-[var(--text-muted)] truncate">
            {t('reports.totalOtSub')}
          </p>
        </motion.div>

        {/* Total Bonuses */}
        <motion.div
          key={`kpi-bonus-${selectedYear}`}
          initial={{ opacity: 0, y: 10, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.22, delay: 0.1, ease: [0.2, 0, 0, 1] }}
          className="min-w-[220px] snap-start shrink-0 sm:min-w-0 rounded-3xl border border-[#FF8A24]/40 bg-gradient-to-br from-[#FF8A24]/18 via-[var(--bg-surface)] to-[#FF8A24]/5 p-4 shadow-[var(--card-shadow)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--text-secondary)] truncate">
              {t('reports.totalBonusesLabel')}
            </span>
            <span className="h-8 w-8 rounded-2xl bg-[#FF8A24] text-[#090D0A] flex items-center justify-center shrink-0 shadow-xs">
              <Award className="w-4 h-4" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2.5 text-xl sm:text-2xl font-extrabold text-[var(--text-primary)] tabular-nums truncate">
            {formatCurrencyBDT(report.totalBonuses, language, 0)}
          </p>
          <p className="mt-1 text-xs font-bold text-[#C85A00] dark:text-[#FF8A24] truncate">
            {t('reports.totalBonusesSub')}
          </p>
        </motion.div>
      </section>

      {/* Staggered Animated Recharts Grid */}
      <motion.div
        key={`charts-grid-${selectedYear}`}
        initial="hidden"
        animate="visible"
        variants={{ visible: { transition: { staggerChildren: 0.06 } } }}
        className="grid grid-cols-1 gap-4 lg:grid-cols-2"
      >
        {/* 1. Bar Chart: Monthly Earnings (Jan–Dec) */}
        <motion.section
          variants={{ hidden: { opacity: 0, y: 12 }, visible: { opacity: 1, y: 0 } }}
          transition={{ duration: 0.24, ease: [0.2, 0, 0, 1] }}
          className="lg:col-span-2 rounded-3xl glossy-card p-4 sm:p-5 min-w-0"
        >
          <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
                <span className="h-7 w-7 rounded-xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30 flex items-center justify-center shrink-0">
                  <BarChart3 className="w-4 h-4" aria-hidden="true" />
                </span>
                <span className="truncate">{t('reports.monthlyEarningsTitle')}</span>
              </h2>
              <p className="text-xs sm:text-[13px] font-medium text-[var(--text-muted)] mt-0.5">
                {t('reports.monthlyEarningsSub')}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {peakMonth && (
                <span className="inline-flex items-center gap-1 rounded-xl border border-[#B8FF35]/35 bg-[#090D0A] text-[#B8FF35] dark:bg-[#B8FF35]/12 px-2.5 py-1 text-[11px] font-extrabold tabular-nums">
                  <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>
                    {peakMonth.monthShort}: {formatCompactTaka(peakMonth.netSalary, language)}
                  </span>
                </span>
              )}
              <span className="rounded-xl glossy-subcard px-2.5 py-1 text-[11px] font-extrabold text-[var(--text-muted)] tabular-nums">
                {localizedYear}
              </span>
            </div>
          </div>

          {!report.hasAnyData ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-2)] px-4 py-8 text-center">
              <span className="mx-auto mb-2.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30">
                <CalendarDays className="w-6 h-6" aria-hidden="true" />
              </span>
              <p className="text-sm font-bold text-[var(--text-primary)]">
                {t('reports.emptyYearTitle', { year: localizedYear })}
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)] max-w-sm mx-auto leading-relaxed">
                {t('reports.emptyYearDesc')}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <Link
                  to="/history"
                  className="min-h-[42px] px-4 rounded-2xl liquid-neon-btn text-sm font-extrabold inline-flex items-center justify-center"
                >
                  {t('reports.logFirstEntryBtn')}
                </Link>
                <Link
                  to="/payslip"
                  className="min-h-[42px] px-4 rounded-2xl glossy-subcard text-[var(--text-primary)] text-sm font-extrabold inline-flex items-center justify-center hover:border-[#75E900]/50 active:scale-95 transition-all"
                >
                  {t('reports.openPaySlipBtn')}
                </Link>
              </div>
            </div>
          ) : (
            <div className="h-64 sm:h-72 w-full min-w-0 select-none">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={report.months}
                  margin={{ top: 10, right: 6, left: -10, bottom: 0 }}
                  accessibilityLayer={false}
                  onMouseLeave={() => setActiveBarIndex(null)}
                >
                  <defs>
                    <linearGradient id="monthlyEarningsGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={isDark ? '#CCFF66' : '#B8FF35'} stopOpacity={1} />
                      <stop offset="100%" stopColor="#75E900" stopOpacity={0.9} />
                    </linearGradient>
                    <linearGradient id="monthlyEarningsActiveGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#FFA754" stopOpacity={1} />
                      <stop offset="100%" stopColor="#FF8A24" stopOpacity={0.92} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="monthShort"
                    interval={0}
                    tick={{ fill: axisTickColor, fontSize: 11, fontWeight: 600 }}
                    tickLine={false}
                    axisLine={{ stroke: gridStroke }}
                  />
                  <YAxis
                    width={46}
                    tick={{ fill: axisTickColor, fontSize: 10, fontWeight: 600 }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(val: number) => formatCompactTaka(val, language)}
                  />
                  <Tooltip
                    cursor={{ fill: isDark ? 'rgba(184, 255, 53, 0.08)' : 'rgba(117, 233, 0, 0.1)' }}
                    content={
                      <MonthChartTooltip
                        language={language}
                        mode="earnings"
                        labels={tooltipLabels}
                      />
                    }
                  />
                  <Bar
                    dataKey="netSalary"
                    name={t('reports.netSalaryLabel')}
                    radius={[8, 8, 0, 0]}
                    maxBarSize={34}
                    isAnimationActive={true}
                    animationDuration={650}
                    animationEasing="ease-out"
                    onClick={(_data, index) => {
                      setActiveBarIndex((prev) => (prev === index ? null : index));
                    }}
                  >
                    {report.months.map((entry, idx) => (
                      <Cell
                        key={entry.monthYear}
                        fill={
                          activeBarIndex === idx
                            ? 'url(#monthlyEarningsActiveGradient)'
                            : 'url(#monthlyEarningsGradient)'
                        }
                        stroke="none"
                        style={{ outline: 'none', cursor: 'pointer' }}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </motion.section>

        {/* 2. Glowing Area Chart: Monthly OT Trends */}
        <motion.section
          variants={{ hidden: { opacity: 0, y: 12 }, visible: { opacity: 1, y: 0 } }}
          transition={{ duration: 0.24, ease: [0.2, 0, 0, 1] }}
          className="rounded-3xl glossy-card p-4 sm:p-5 min-w-0"
        >
          <div className="flex items-start justify-between gap-2 mb-4">
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
                <span className="h-7 w-7 rounded-xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30 flex items-center justify-center shrink-0">
                  <TrendingUp className="w-4 h-4" aria-hidden="true" />
                </span>
                <span className="truncate">{t('reports.otTrendsTitle')}</span>
              </h2>
              <p className="text-xs sm:text-[13px] font-medium text-[var(--text-muted)] mt-0.5">
                {t('reports.otTrendsSub')}
              </p>
            </div>
            {peakOtMonth && (
              <span className="rounded-xl border border-[#FF8A24]/35 bg-[#FF8A24]/12 px-2.5 py-1 text-[11px] font-extrabold text-[#C85A00] dark:text-[#FF8A24] tabular-nums shrink-0">
                {peakOtMonth.monthShort}: {formatNumberLocalized(peakOtMonth.otHours, language, 1)}{' '}
                {t('attendance.hoursSuffix')}
              </span>
            )}
          </div>

          {!report.hasOtData ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-2)] px-4 py-8 text-center">
              <span className="mx-auto mb-2.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30">
                <Clock className="w-6 h-6" aria-hidden="true" />
              </span>
              <p className="text-sm font-bold text-[var(--text-primary)]">
                {t('reports.emptyOtTitle', { year: localizedYear })}
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)] max-w-xs mx-auto leading-relaxed">
                {t('reports.emptyOtDesc')}
              </p>
              <Link
                to="/history"
                className="mt-4 min-h-[42px] px-4 rounded-2xl liquid-neon-btn text-sm font-extrabold inline-flex items-center justify-center"
              >
                {t('reports.logFirstEntryBtn')}
              </Link>
            </div>
          ) : (
            <div className="h-60 w-full min-w-0 select-none">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={report.months}
                  margin={{ top: 10, right: 8, left: -16, bottom: 0 }}
                  accessibilityLayer={false}
                >
                  <defs>
                    <linearGradient id="otTrendAreaFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={isDark ? '#B8FF35' : '#75E900'} stopOpacity={0.38} />
                      <stop offset="100%" stopColor={isDark ? '#B8FF35' : '#75E900'} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="monthShort"
                    interval={0}
                    tick={{ fill: axisTickColor, fontSize: 11, fontWeight: 600 }}
                    tickLine={false}
                    axisLine={{ stroke: gridStroke }}
                  />
                  <YAxis
                    width={38}
                    allowDecimals={false}
                    tick={{ fill: axisTickColor, fontSize: 10, fontWeight: 600 }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v: number) => formatNumberLocalized(v, language)}
                  />
                  <Tooltip
                    content={
                      <MonthChartTooltip
                        language={language}
                        mode="ot"
                        labels={tooltipLabels}
                      />
                    }
                  />
                  <Area
                    type="monotone"
                    dataKey="otHours"
                    name={t('reports.otHoursLabel')}
                    stroke={isDark ? '#B8FF35' : '#75E900'}
                    strokeWidth={2.75}
                    fill="url(#otTrendAreaFill)"
                    dot={{ r: 3.5, fill: isDark ? '#B8FF35' : '#75E900', strokeWidth: 0 }}
                    activeDot={{
                      r: 6.5,
                      fill: '#FF8A24',
                      stroke: isDark ? '#090D0A' : '#ffffff',
                      strokeWidth: 2,
                    }}
                    isAnimationActive={true}
                    animationDuration={700}
                    animationEasing="ease-out"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </motion.section>

        {/* 3. Animated Interactive Donut Chart: Income Breakdown */}
        <motion.section
          variants={{ hidden: { opacity: 0, y: 12 }, visible: { opacity: 1, y: 0 } }}
          transition={{ duration: 0.24, ease: [0.2, 0, 0, 1] }}
          className="rounded-3xl glossy-card p-4 sm:p-5 min-w-0"
        >
          <div className="mb-4">
            <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
              <span className="h-7 w-7 rounded-xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30 flex items-center justify-center shrink-0">
                <PieChartIcon className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="truncate">{t('reports.breakdownTitle')}</span>
            </h2>
            <p className="text-xs sm:text-[13px] font-medium text-[var(--text-muted)] mt-0.5">
              {t('reports.breakdownSub')}
            </p>
          </div>

          {!report.hasAnyData || pieSlices.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-2)] px-4 py-8 text-center">
              <span className="mx-auto mb-2.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30">
                <PieChartIcon className="w-6 h-6" aria-hidden="true" />
              </span>
              <p className="text-sm font-bold text-[var(--text-primary)]">
                {t('reports.emptyYearTitle', { year: localizedYear })}
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)] max-w-xs mx-auto leading-relaxed">
                {t('reports.emptyYearDesc')}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative h-52 w-full min-w-0 select-none">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart accessibilityLayer={false}>
                    <Pie
                      data={pieSlices}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      startAngle={90}
                      endAngle={-270}
                      innerRadius={54}
                      outerRadius={82}
                      paddingAngle={3}
                      cornerRadius={7}
                      isAnimationActive={true}
                      animationDuration={680}
                      animationBegin={60}
                      animationEasing="ease-out"
                      onMouseEnter={(_data, idx) => setActiveSliceIndex(idx)}
                      onMouseLeave={() => setActiveSliceIndex(null)}
                      onClick={(_data, idx) =>
                        setActiveSliceIndex((prev) => (prev === idx ? null : idx))
                      }
                    >
                      {pieSlices.map((entry, idx) => (
                        <Cell
                          key={entry.key}
                          fill={getSliceColor(entry.key)}
                          stroke="none"
                          fillOpacity={
                            activeSliceIndex === null || activeSliceIndex === idx ? 1 : 0.45
                          }
                          style={{ outline: 'none', cursor: 'pointer' }}
                        />
                      ))}
                    </Pie>
                    <Tooltip content={<BreakdownTooltip language={language} />} />
                  </PieChart>
                </ResponsiveContainer>

                {/* Center Ring KPI Summary */}
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] max-w-[92px] truncate">
                    {activeSlice ? activeSlice.name : localizedYear}
                  </span>
                  <span className="mt-0.5 text-sm sm:text-base font-extrabold text-[var(--text-primary)] tabular-nums">
                    {activeSlice
                      ? `${formatNumberLocalized(activeSlice.percentage, language, 1)}%`
                      : formatCompactTaka(report.totalEarned, language)}
                  </span>
                </div>
              </div>

              {/* Animated Share Progress Legend */}
              <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                {report.breakdown.map((slice) => {
                  const pieIdx = pieSlices.findIndex((p) => p.key === slice.key);
                  const isHighlighted = pieIdx !== -1 && activeSliceIndex === pieIdx;
                  const sliceColor = getSliceColor(slice.key);

                  return (
                    <button
                      key={slice.key}
                      type="button"
                      onClick={() => {
                        if (pieIdx === -1) return;
                        setActiveSliceIndex((prev) => (prev === pieIdx ? null : pieIdx));
                      }}
                      className={`w-full rounded-2xl px-3 py-2 text-left transition-all ${
                        isHighlighted
                          ? 'glossy-subcard ring-1 ring-[#75E900]/55 dark:ring-[#B8FF35]/45'
                          : 'hover:bg-[var(--bg-surface-2)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="h-3 w-3 rounded-full shrink-0"
                            style={{ backgroundColor: sliceColor }}
                            aria-hidden="true"
                          />
                          <span className="font-bold text-[var(--text-primary)] truncate">
                            {slice.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                          <span className="font-bold text-[var(--text-muted)]">
                            {formatNumberLocalized(slice.percentage, language, 1)}%
                          </span>
                          <span className="font-extrabold text-[var(--text-primary)]">
                            {formatCurrencyBDT(slice.value, language, 0)}
                          </span>
                        </div>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${Math.min(100, Math.max(0, slice.percentage))}%` }}
                          transition={{ duration: 0.65, ease: [0.2, 0, 0, 1] }}
                          className="h-full rounded-full"
                          style={{ backgroundColor: sliceColor }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </motion.section>
      </motion.div>
    </div>
  );
};
