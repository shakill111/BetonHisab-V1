import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import { CalendarPlus, BarChart3, Calculator, ChevronLeft, ChevronRight, FileText, Info, Lock, Sparkles, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { InfoHintButton } from '../components/InfoHintButton';
import { NativeAdBanner } from '../components/NativeAdBanner';
import { PaySlipView, type PaySlipDisplayData } from '../components/PaySlipView';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { useApp } from '../context/AppContext';
import { resolveDesignationLabel } from '../data/rmgReference';
import { belongsToOwner, roundCurrency } from '../utils/calculations';
import { buildPaySlipMonthSummaries, calculateMonthSalary } from '../utils/salaryEngine';
import {
  formatCurrencyBDT,
  formatMonthYearLocalized,
  formatNumberLocalized,
  getCurrentMonthYear,
  toBengaliDigits,
} from '../utils/dateHelpers';

export const SalaryPage: React.FC = () => {
  const { t } = useTranslation();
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
    savePaySlip,
  } = useApp();

  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const currentMonthYear = getCurrentMonthYear();
  const currentYearNum = Number(currentMonthYear.slice(0, 4));

  const rawMonthParam = searchParams.get('month');
  const activeMonthYear =
    rawMonthParam && /^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonthParam) ? rawMonthParam : null;

  const [selectedYear, setSelectedYear] = useState(() => {
    if (activeMonthYear) {
      return Number(activeMonthYear.slice(0, 4));
    }
    return currentYearNum;
  });

  const openedMonthFromListRef = useRef(false);

  const handleOpenMonth = (monthYear: string) => {
    openedMonthFromListRef.current = true;
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('month', monthYear);
      return next;
    });
  };

  const handleCloseMonth = () => {
    if (openedMonthFromListRef.current) {
      openedMonthFromListRef.current = false;
      navigate(-1);
      return;
    }
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('month');
      return next;
    });
  };

  // Manual inputs for editable/un-locked pay slips
  const [targetBonusInput, setTargetBonusInput] = useState<string>(
    String(profile.target_bonus ?? 0)
  );
  const [advanceInput, setAdvanceInput] = useState<string>('0');
  const [otherDeductionInput, setOtherDeductionInput] = useState<string>('0');
  const [includeFestivalBonus, setIncludeFestivalBonus] = useState<boolean>(false);

  const activeUserId = user?.id ?? profile.id;

  const companyName = useMemo(() => {
    return (
      companies.find((c) => c.id === profile.company_id)?.name ??
      profile.custom_company_name ??
      'Desh Knitwear & Apparels Ltd.'
    );
  }, [companies, profile.company_id, profile.custom_company_name]);

  const gradeName = useMemo(() => {
    return language === 'bn' && activeGrade.grade_name_bn
      ? activeGrade.grade_name_bn
      : activeGrade.grade_name;
  }, [activeGrade.grade_name, activeGrade.grade_name_bn, language]);

  const designationLabel = useMemo(
    () => resolveDesignationLabel(profile.designation, profile.grade_id, language),
    [language, profile.designation, profile.grade_id]
  );

  const slipByMonth = useMemo(() => {
    const map = new Map<string, (typeof paySlips)[number]>();
    for (const s of paySlips) {
      if (!belongsToOwner(s.user_id, activeUserId)) continue;
      map.set(s.month_year, s);
    }
    return map;
  }, [activeUserId, paySlips]);

  const activeMonthHasLogs = useMemo(() => {
    if (!activeMonthYear) return false;
    return (
      attendance.some(
        (a) => belongsToOwner(a.user_id, activeUserId) && a.date.startsWith(activeMonthYear)
      ) ||
      overtime.some(
        (o) => belongsToOwner(o.user_id, activeUserId) && o.date.startsWith(activeMonthYear)
      )
    );
  }, [activeMonthYear, activeUserId, attendance, overtime]);

  // Reset manual inputs cleanly whenever opening another month
  useEffect(() => {
    if (!activeMonthYear) return;
    const existing = slipByMonth.get(activeMonthYear);
    if (existing) {
      setTargetBonusInput(String(existing.target_bonus ?? 0));
      setAdvanceInput(String(existing.advance_deduction ?? 0));
      setOtherDeductionInput(String(existing.other_deduction ?? 0));
      setIncludeFestivalBonus((existing.festival_bonus ?? 0) > 0);
    } else {
      setTargetBonusInput(activeMonthHasLogs ? String(profile.target_bonus ?? 0) : '0');
      setAdvanceInput('0');
      setOtherDeductionInput('0');
      setIncludeFestivalBonus(false);
    }
  }, [activeMonthHasLogs, activeMonthYear, profile.target_bonus, slipByMonth]);

  // Build 12 months for selectedYear (ordered newest-first so current & recent months appear first)
  const monthRows = useMemo(() => {
    return buildPaySlipMonthSummaries({
      userId: activeUserId,
      selectedYear,
      currentMonthYear,
      profile,
      grade: activeGrade,
      attendance,
      overtime,
      leaves,
      holidayEvents,
      weeklyOffDay: leavePolicy.weekly_off_day,
      paySlips,
    });
  }, [
    activeGrade,
    activeUserId,
    attendance,
    currentMonthYear,
    holidayEvents,
    leavePolicy.weekly_off_day,
    leaves,
    overtime,
    paySlips,
    profile,
    selectedYear,
  ]);

  // Build detailed data for <PaySlipView /> when a month is selected
  const activeSlipData = useMemo<PaySlipDisplayData | null>(() => {
    if (!activeMonthYear) return null;
    const [yr, mo] = activeMonthYear.split('-').map(Number);
    const saved = slipByMonth.get(activeMonthYear);

    if (saved && saved.locked !== false) {
      const targetBonus = saved.target_bonus ?? 0;
      const oth = saved.other_deduction ?? 0;
      const adv =
        saved.advance_deduction ?? Math.max(0, roundCurrency((saved.deductions ?? 0) - oth));
      const grossEarnings =
        saved.basic_salary +
        saved.ot_amount +
        saved.allowances +
        saved.attendance_bonus +
        targetBonus +
        saved.festival_bonus;

      return {
        monthYear: activeMonthYear,
        monthNumber: mo,
        yearNumber: yr,
        companyName: saved.company_name ?? companyName,
        branchName: profile.branch,
        workerName: saved.worker_name ?? profile.full_name,
        workerId: saved.worker_id ?? profile.worker_id,
        gradeName: saved.designation
          ? `${saved.designation} · ${saved.grade_name ?? gradeName}`
          : (saved.grade_name ?? gradeName),
        joinDate: saved.join_date ?? profile.join_date,
        baseSalary: saved.basic_salary,
        otHours: saved.ot_hours ?? 0,
        otAmount: saved.ot_amount,
        allowances: saved.allowances,
        attendanceBonus: saved.attendance_bonus,
        targetBonus,
        festivalBonus: saved.festival_bonus,
        advanceDeduction: adv,
        otherDeduction: oth,
        totalDeductions: saved.deductions,
        grossEarnings,
        netPay: saved.net_salary,
        isLocked: true,
        isCurrentMonth: activeMonthYear === currentMonthYear,
        presentDays: saved.present_days ?? 26,
        absentDays: saved.absent_days ?? 0,
      };
    }

    const calc = calculateMonthSalary(activeUserId, mo, yr, {
      profile,
      grade: activeGrade,
      attendance,
      overtime,
      leaves,
      holidayEvents,
      weeklyOffDay: leavePolicy.weekly_off_day,
      manualTargetBonus: Math.max(0, Number(targetBonusInput) || 0),
      advanceDeduction: Math.max(0, Number(advanceInput) || 0),
      otherDeduction: Math.max(0, Number(otherDeductionInput) || 0),
      includeFestivalBonus,
    });

    return {
      monthYear: activeMonthYear,
      monthNumber: mo,
      yearNumber: yr,
      companyName,
      branchName: profile.branch,
      workerName: profile.full_name,
      workerId: profile.worker_id,
      gradeName: `${designationLabel} · ${gradeName}`,
      joinDate: profile.join_date,
      baseSalary: calc.baseSalary,
      otHours: calc.otHours,
      otAmount: calc.otAmount,
      allowances: calc.allowances,
      holidayDutyBonus: calc.holidayDutyBonus ?? 0,
      attendanceBonus: calc.attendanceBonus,
      targetBonus: calc.targetBonus,
      festivalBonus: calc.festivalBonus,
      advanceDeduction: calc.advanceDeduction,
      otherDeduction: calc.otherDeduction,
      totalDeductions: calc.deductions,
      grossEarnings: calc.grossEarnings,
      netPay: calc.netPay,
      isLocked: false,
      isCurrentMonth: activeMonthYear === currentMonthYear,
      presentDays: calc.presentDays,
      absentDays: calc.absentDays,
    };
  }, [
    activeGrade,
    activeMonthYear,
    activeUserId,
    advanceInput,
    attendance,
    companyName,
    currentMonthYear,
    designationLabel,
    gradeName,
    holidayEvents,
    includeFestivalBonus,
    leavePolicy.weekly_off_day,
    leaves,
    otherDeductionInput,
    overtime,
    profile,
    slipByMonth,
    targetBonusInput,
  ]);

  const handleGenerateAndLock = async () => {
    if (!activeSlipData) return;
    await savePaySlip({
      month_year: activeSlipData.monthYear,
      basic_salary: activeSlipData.baseSalary,
      ot_amount: activeSlipData.otAmount,
      allowances: roundCurrency(activeSlipData.allowances + (activeSlipData.holidayDutyBonus ?? 0)),
      festival_bonus: activeSlipData.festivalBonus,
      attendance_bonus: activeSlipData.attendanceBonus,
      target_bonus: activeSlipData.targetBonus,
      advance_deduction: activeSlipData.advanceDeduction,
      other_deduction: activeSlipData.otherDeduction,
      deductions: activeSlipData.totalDeductions,
      net_salary: activeSlipData.netPay,
      ot_hours: activeSlipData.otHours,
      present_days: activeSlipData.presentDays,
      absent_days: activeSlipData.absentDays,
      company_name: activeSlipData.companyName,
      worker_name: activeSlipData.workerName,
      worker_id: activeSlipData.workerId,
      grade_name: gradeName,
      designation: designationLabel,
      join_date: activeSlipData.joinDate,
      locked: true,
      generated_at: new Date().toISOString(),
    });
  };

  if (authLoading) {
    return <SkeletonLoader variant="payslip" />;
  }

  if (activeSlipData) {
    const isEmptyMonthPreview = !activeSlipData.isLocked && !activeMonthHasLogs;
    const monthLabelLocalized = formatMonthYearLocalized(activeSlipData.monthYear, language);

    return (
      <div className="space-y-4">
        <div className="px-1">
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--text-primary)] leading-tight">
            {monthLabelLocalized}
          </h1>
          <p className="text-xs sm:text-[13px] font-medium text-[var(--text-muted)] mt-0.5 leading-relaxed">
            {t('salary.subtitle')}
          </p>
        </div>

        {isEmptyMonthPreview && (
          <div className="rounded-2xl glossy-card border-[#75E900]/35 dark:border-[#B8FF35]/30 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <Info className="w-4 h-4 text-accent-neon shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-xs font-medium text-[var(--text-secondary)] leading-relaxed">
                {t('salary.emptyMonthNotice', { monthYear: monthLabelLocalized })}
              </p>
            </div>
            <Link
              to="/history"
              className="min-h-[36px] px-3 rounded-xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/35 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shrink-0 hover:border-[#B8FF35] transition-colors"
            >
              <CalendarPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('salary.logAttendanceLink')}</span>
            </Link>
          </div>
        )}

        <PaySlipView
          data={activeSlipData}
          language={language}
          targetBonusInput={targetBonusInput}
          advanceInput={advanceInput}
          otherDeductionInput={otherDeductionInput}
          includeFestivalBonus={includeFestivalBonus}
          festivalBonusPreview={profile.festival_bonus}
          onTargetBonusChange={setTargetBonusInput}
          onAdvanceChange={setAdvanceInput}
          onOtherDeductionChange={setOtherDeductionInput}
          onIncludeFestivalChange={setIncludeFestivalBonus}
          onGenerateAndLock={handleGenerateAndLock}
          onBack={handleCloseMonth}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header + Year Switcher */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--text-primary)] leading-tight">
              {t('salary.title')}
            </h1>
            <InfoHintButton
              title={t('salary.slipInfoTitle')}
              body={t('salary.slipInfoBody')}
              ariaLabel={t('salary.slipInfoTitle')}
            />
          </div>
          <p className="text-xs sm:text-[13px] font-medium text-[var(--text-muted)] mt-0.5 leading-relaxed">
            {t('salary.subtitle')}
          </p>
        </div>

        <div className="flex items-center gap-0.5 rounded-2xl glossy-card p-1 shrink-0">
          <button
            type="button"
            onClick={() => setSelectedYear((y) => y - 1)}
            aria-label="Previous year"
            className="min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-surface-2)] active:scale-95 transition-transform"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-1.5 text-xs font-extrabold text-[var(--text-primary)] tabular-nums">
            {language === 'bn' ? toBengaliDigits(selectedYear) : String(selectedYear)}
          </span>
          <button
            type="button"
            onClick={() => setSelectedYear((y) => y + 1)}
            aria-label="Next year"
            className="min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-surface-2)] active:scale-95 transition-transform"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Shortcuts to OT Calculator & Yearly Financial Reports */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <Link
          to="/calculator"
          className="w-full min-h-[48px] rounded-2xl glossy-card px-4 py-2.5 flex items-center justify-between gap-3 hover:border-[#75E900]/50 active:scale-[0.99] transition-all"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <span className="h-8 w-8 rounded-xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30 flex items-center justify-center shrink-0">
              <Calculator className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="text-[13px] sm:text-sm font-extrabold text-[var(--text-primary)] truncate">
              {t('salary.openEstimatorBtn')}
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
        </Link>

        <Link
          to="/reports"
          className="w-full min-h-[48px] rounded-2xl glossy-card px-4 py-2.5 flex items-center justify-between gap-3 hover:border-[#75E900]/50 active:scale-[0.99] transition-all"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <span className="h-8 w-8 rounded-xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30 flex items-center justify-center shrink-0">
              <BarChart3 className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="text-[13px] sm:text-sm font-extrabold text-[var(--text-primary)] truncate">
              {t('profile.reportsLink')}
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
        </Link>
      </div>

      {/* Annual Months Pay Slip Grid */}
      <motion.div
        initial="hidden"
        animate="visible"
        variants={{ visible: { transition: { staggerChildren: 0.03 } } }}
        className="space-y-3"
      >
        {monthRows
          .filter((row) => !row.isFuture)
          .map((row) => {
            const monthLabel = formatMonthYearLocalized(row.monthYear, language);

            if (row.isCurrent) {
              const hasNet = row.estimatedNet !== null;

              return (
                <motion.button
                  key={row.monthYear}
                  type="button"
                  variants={{ hidden: { opacity: 0, y: 6 }, visible: { opacity: 1, y: 0 } }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => handleOpenMonth(row.monthYear)}
                  className="w-full rounded-3xl glossy-hero p-5 text-left"
                >
                  <div className="relative z-10 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#B8FF35]">
                        <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {row.isLocked
                            ? t('salary.lockedSlipBadge')
                            : hasNet
                              ? t('salary.estimatedSalaryBadge')
                              : t('salary.noDataCurrentTitle')}
                        </span>
                      </span>
                      <h2 className="mt-1 text-lg font-extrabold text-white">{monthLabel}</h2>
                      <p className="mt-0.5 text-xs text-white/70 tabular-nums">
                        {hasNet ? (
                          <>
                            {formatNumberLocalized(row.otHours, language, 1)}{' '}
                            {t('attendance.hoursSuffix')} {t('dashboard.otShort')}
                          </>
                        ) : (
                          t('salary.noDataCurrentDesc')
                        )}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      {hasNet ? (
                        <p className="text-2xl font-extrabold text-[#B8FF35] tabular-nums">
                          {formatCurrencyBDT(row.estimatedNet!, language, 2)}
                        </p>
                      ) : (
                        <p className="text-base sm:text-lg font-extrabold text-white/75">
                          {t('salary.noDataBadge')}
                        </p>
                      )}
                      <p className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-white/90">
                        <Wallet className="w-3.5 h-3.5 text-[#B8FF35]" aria-hidden="true" />
                        <span>{t('nav.payslip')}</span>
                      </p>
                    </div>
                  </div>
                </motion.button>
              );
            }

            const hasNet = row.estimatedNet !== null;

            return (
              <motion.button
                key={row.monthYear}
                type="button"
                variants={{ hidden: { opacity: 0, y: 6 }, visible: { opacity: 1, y: 0 } }}
                whileTap={{ scale: 0.98 }}
                onClick={() => handleOpenMonth(row.monthYear)}
                className="w-full rounded-3xl glossy-card p-4 text-left hover:border-[#75E900]/45 transition-all flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`h-10 w-10 rounded-2xl flex items-center justify-center shrink-0 ${
                      row.isLocked || hasNet
                        ? 'bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30'
                        : 'bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {row.isLocked ? (
                      <Lock className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <FileText className="w-4 h-4" aria-hidden="true" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[var(--text-primary)] truncate">{monthLabel}</p>
                    <p className="text-xs text-[var(--text-muted)] truncate">
                      {row.isLocked
                        ? t('salary.lockedSlipBadge')
                        : hasNet
                          ? t('salary.notGeneratedBadge')
                          : t('salary.noLogsHint')}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {hasNet ? (
                    <span
                      className={`text-sm font-extrabold tabular-nums ${
                        row.isLocked ? 'text-accent-neon' : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {formatCurrencyBDT(row.estimatedNet!, language, 2)}
                    </span>
                  ) : (
                    <span className="text-xs font-bold text-[var(--text-secondary)]">
                      {t('salary.noDataBadge')}
                    </span>
                  )}
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
                </div>
              </motion.button>
            );
          })}
      </motion.div>

      <NativeAdBanner placement="payslip" />
    </div>
  );
};
