import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  Calculator,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Coffee,
  Flame,
  Gift,
  Moon,
  Scale,
  Sparkles,
  Wallet,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { InfoHintButton } from '../components/InfoHintButton';
import { ModernSelect, type ModernSelectOption } from '../components/ModernSelect';
import { useApp } from '../context/AppContext';
import {
  WAGE_SCHEDULES_METADATA,
  getGradesForSchedule,
  isCustomGradeId,
} from '../data/rmgReference';
import type { AttendanceStatus, WageScheduleId } from '../types/rmg';
import { classifySupabaseError } from '../utils/supabaseMutationHelpers';
import {
  DEFAULT_NIGHT_BILL_BDT,
  DEFAULT_SNACK_BILL_BDT,
  RMG_MONTHLY_OT_DIVISOR,
  calculateDailyOtAmount,
  calculateGrossFromGrade,
  calculateHourlyOtRate,
  getSmartAllowancesForOt,
  roundCurrency,
  sanitizeNonNegativeNumber,
} from '../utils/calculations';
import {
  formatCurrencyBDT,
  formatNumberLocalized,
  formatShiftTimeLabel,
  getTodayIsoDate,
  toBengaliDigits,
} from '../utils/dateHelpers';
import { getWageGradeRankTheme } from '../utils/wageGradeRank';

type CalcMode = 'daily' | 'monthly';

const QUICK_OT_HOURS = [0, 1, 2, 3, 4, 5, 6, 7, 8];

export const CalculatorPage: React.FC = () => {
  const { t } = useTranslation();
  const {
    language,
    profile,
    activeGrade,
    upsertAttendanceAndOt,
  } = useApp();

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
  const dearnessAllowance =
    typeof profile.dearness_allowance === 'number' &&
    Number.isFinite(profile.dearness_allowance) &&
    profile.dearness_allowance > 0
      ? profile.dearness_allowance
      : 0;
  const profileFestivalBonus =
    typeof profile.festival_bonus === 'number' &&
    Number.isFinite(profile.festival_bonus) &&
    profile.festival_bonus > 0
      ? profile.festival_bonus
      : 0;

  const [searchParams, setSearchParams] = useSearchParams();
  const modeParam = searchParams.get('mode');
  const mode: CalcMode = modeParam === 'monthly' ? 'monthly' : 'daily';

  const handleSelectMode = (nextMode: CalcMode) => {
    if (nextMode === mode) return;
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('mode', nextMode);
      return next;
    });
  };

  const scheduleId: WageScheduleId =
    profile.wage_schedule_id === 'rmg-2023' ? 'rmg-2023' : 'rmg-2026';
  const scheduleGrades = useMemo(() => {
    const baseGrades = getGradesForSchedule(scheduleId);
    if (isCustomGradeId(activeGrade.id)) {
      return [activeGrade, ...baseGrades];
    }
    return baseGrades;
  }, [activeGrade, scheduleId]);

  const [gradeId, setGradeId] = useState<string>(() =>
    scheduleGrades.some((g) => g.id === activeGrade.id)
      ? activeGrade.id
      : scheduleGrades[scheduleGrades.length - 1]?.id ?? activeGrade.id
  );
  const resolvedDefaultBasic =
    scheduleGrades.find((g) => g.id === gradeId)?.basic_wage ?? activeGrade.basic_wage;
  const [basicWageInput, setBasicWageInput] = useState<string>(String(resolvedDefaultBasic));
  const [useCustomOtRate, setUseCustomOtRate] = useState<boolean>(
    typeof profile.custom_ot_rate === 'number' && profile.custom_ot_rate > 0
  );
  const [customOtInput, setCustomOtInput] = useState<string>(
    profile.custom_ot_rate != null
      ? String(profile.custom_ot_rate)
      : String(calculateHourlyOtRate(activeGrade.basic_wage, null, dearnessAllowance))
  );

  // Daily mode state
  const [dutyType, setDutyType] = useState<Exclude<AttendanceStatus, 'absent'>>('present');
  const [dailyOtHours, setDailyOtHours] = useState<string>('2');
  const [dailySnackBill, setDailySnackBill] = useState<boolean>(false);
  const [dailyNightBill, setDailyNightBill] = useState<boolean>(false);
  const [savingToday, setSavingToday] = useState<boolean>(false);

  // Monthly mode state
  const [workDaysInput, setWorkDaysInput] = useState<string>('26');
  const [absentDaysInput, setAbsentDaysInput] = useState<string>('0');
  const [fridayDaysInput, setFridayDaysInput] = useState<string>('0');
  const [monthlyOtInput, setMonthlyOtInput] = useState<string>('52');
  const [snackCountInput, setSnackCountInput] = useState<string>('10');
  const [nightCountInput, setNightCountInput] = useState<string>('0');
  const [extraBonusInput, setExtraBonusInput] = useState<string>(String(profile.target_bonus ?? 0));
  const [includeFestivalBonus, setIncludeFestivalBonus] = useState<boolean>(false);
  const [advanceInput, setAdvanceInput] = useState<string>('0');

  const selectedGrade = useMemo(
    () => scheduleGrades.find((g) => g.id === gradeId) ?? scheduleGrades[scheduleGrades.length - 1] ?? activeGrade,
    [activeGrade, gradeId, scheduleGrades]
  );

  useEffect(() => {
    setBasicWageInput(String(selectedGrade.basic_wage));
    if (!useCustomOtRate) {
      setCustomOtInput(
        String(calculateHourlyOtRate(selectedGrade.basic_wage, null, dearnessAllowance))
      );
    }
  }, [dearnessAllowance, selectedGrade, useCustomOtRate]);

  const gradeOptions = useMemo<ModernSelectOption[]>(
    () =>
      scheduleGrades.map((g) => ({
        value: g.id,
        label: language === 'bn' && g.grade_name_bn ? g.grade_name_bn : g.grade_name,
        badge: isCustomGradeId(g.id)
          ? t('profile.customTag')
          : formatCurrencyBDT(calculateGrossFromGrade(g), language),
        hint: `${t('infoHub.wageColumns.basic')}: ${formatCurrencyBDT(g.basic_wage, language)}`,
        accent: getWageGradeRankTheme(g.id, language),
      })),
    [language, scheduleGrades, t]
  );

  const numericBasicWage = sanitizeNonNegativeNumber(Number(basicWageInput), 0);
  const numericGrossSalary = useMemo(() => {
    const nonBasic =
      selectedGrade.house_rent +
      selectedGrade.medical +
      selectedGrade.conveyance +
      selectedGrade.food;
    return roundCurrency(numericBasicWage + nonBasic);
  }, [numericBasicWage, selectedGrade]);

  const effectiveHourlyOtRate = useMemo(() => {
    const customVal = useCustomOtRate ? sanitizeNonNegativeNumber(Number(customOtInput), 0) : null;
    return calculateHourlyOtRate(numericBasicWage, customVal, dearnessAllowance);
  }, [customOtInput, dearnessAllowance, numericBasicWage, useCustomOtRate]);

  const handleDailyHoursChange = (nextHoursStr: string) => {
    setDailyOtHours(nextHoursStr);
    const hrs = Math.max(0, Number(nextHoursStr) || 0);
    const smart = getSmartAllowancesForOt({ mode: 'hours', hours: hrs });
    setDailySnackBill(smart.snackBill);
    setDailyNightBill(smart.nightBill);
  };

  const dailySummary = useMemo(() => {
    const hrs = Math.max(0, Math.min(16, Number(dailyOtHours) || 0));
    const otCalc = calculateDailyOtAmount({
      hours: hrs,
      hourlyOtRate: effectiveHourlyOtRate,
      snackBill: dailySnackBill,
      nightBill: dailyNightBill,
      snackAmount: snackRate,
      nightAmount: nightRate,
    });
    const holidayShare =
      dutyType === 'friday_duty' || dutyType === 'holiday_duty'
        ? roundCurrency((numericBasicWage + dearnessAllowance) / 30)
        : 0;
    const totalExtra = roundCurrency(otCalc.total + holidayShare);
    const shiftEndTimeLabel = formatShiftTimeLabel(17 * 60 + hrs * 60, language);
    return {
      hours: hrs,
      otPay: otCalc.otPay,
      allowancePay: otCalc.allowancePay,
      holidayShare,
      totalExtra,
      shiftEndTimeLabel,
      isAutoSnack: hrs >= 3 && dailySnackBill,
      isAutoNight: hrs >= 7 && dailyNightBill,
    };
  }, [
    dailyNightBill,
    dailyOtHours,
    dailySnackBill,
    dearnessAllowance,
    dutyType,
    effectiveHourlyOtRate,
    language,
    nightRate,
    numericBasicWage,
    snackRate,
  ]);

  const monthlySummary = useMemo(() => {
    const presentDays = Math.min(31, Math.round(sanitizeNonNegativeNumber(Number(workDaysInput), 0)));
    const absentDays = Math.min(31, Math.round(sanitizeNonNegativeNumber(Number(absentDaysInput), 0)));
    const fridayDays = Math.min(10, Math.round(sanitizeNonNegativeNumber(Number(fridayDaysInput), 0)));
    const totalOtHours = sanitizeNonNegativeNumber(Number(monthlyOtInput), 0);
    const snackCount = Math.round(sanitizeNonNegativeNumber(Number(snackCountInput), 0));
    const nightCount = Math.round(sanitizeNonNegativeNumber(Number(nightCountInput), 0));
    const extraBonus = sanitizeNonNegativeNumber(Number(extraBonusInput), 0);
    const festivalBonus = includeFestivalBonus ? profileFestivalBonus : 0;
    const advanceDeduction = sanitizeNonNegativeNumber(Number(advanceInput), 0);

    const otPay = roundCurrency(totalOtHours * effectiveHourlyOtRate);
    const snackNightPay = roundCurrency(snackCount * snackRate + nightCount * nightRate);
    const holidayDutyPay = roundCurrency(((numericBasicWage + dearnessAllowance) / 30) * fridayDays);
    const totalAllowances = roundCurrency(snackNightPay + holidayDutyPay);

    const attendanceBonus =
      absentDays === 0 && presentDays >= 26 ? Math.max(0, profile.attendance_bonus) : 0;
    const absenceDeduction = roundCurrency((numericBasicWage / 30) * absentDays);
    const totalDeductions = roundCurrency(absenceDeduction + advanceDeduction);

    const netSalary = roundCurrency(
      Math.max(
        0,
        numericGrossSalary +
          otPay +
          totalAllowances +
          attendanceBonus +
          extraBonus +
          festivalBonus -
          totalDeductions
      )
    );

    return {
      presentDays,
      absentDays,
      otPay,
      snackNightPay,
      holidayDutyPay,
      totalAllowances,
      attendanceBonus,
      extraBonus,
      festivalBonus,
      totalDeductions,
      netSalary,
    };
  }, [
    absentDaysInput,
    advanceInput,
    dearnessAllowance,
    effectiveHourlyOtRate,
    extraBonusInput,
    fridayDaysInput,
    includeFestivalBonus,
    monthlyOtInput,
    nightCountInput,
    nightRate,
    numericBasicWage,
    numericGrossSalary,
    profile.attendance_bonus,
    profileFestivalBonus,
    snackCountInput,
    snackRate,
    workDaysInput,
  ]);

  const handleSaveToday = async () => {
    if (savingToday) return;
    setSavingToday(true);
    try {
      await upsertAttendanceAndOt({
        date: getTodayIsoDate(),
        status: dutyType,
        note: '',
        isHolidayAdjustment: false,
        dutyType: dutyType === 'holiday_duty' ? 'holiday_duty' : 'normal',
        otHours: dailySummary.hours,
        snackBill: dailySnackBill,
        nightBill: dailyNightBill,
        overtimeDutyType: dailySummary.hours > 0 ? 'regular_ot' : undefined,
        overtimeEntryMethod: dailySummary.hours > 0 ? 'hours' : undefined,
      });
      toast.success(t('calculator.savedTodayToast'));
    } catch (err) {
      const classified = classifySupabaseError(err, 'Save failed', 'common.saveFailed');
      toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
    } finally {
      setSavingToday(false);
    }
  };

  const activeScheduleMeta = WAGE_SCHEDULES_METADATA[scheduleId];

  return (
    <div className="space-y-4 pb-4">
      {/* Header */}
      <header className="flex flex-col gap-2 px-1 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30 shadow-xs"
            aria-hidden="true"
          >
            <Calculator className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--text-primary)] leading-tight">
                {t('calculator.title')}
              </h1>
              <InfoHintButton
                title={t('calculator.guideInfoTitle')}
                body={t('calculator.guideInfoBody')}
                ariaLabel={t('calculator.guideInfoTitle')}
              />
            </div>
            <p className="mt-0.5 text-xs sm:text-[13px] font-medium text-[var(--text-muted)] leading-relaxed">
              {t('calculator.subtitle')}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-xl border border-[#B8FF35]/35 bg-[#090D0A] dark:bg-[#B8FF35]/12 px-3 py-1.5 text-[11px] font-extrabold text-[#B8FF35] shrink-0">
          <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{t('calculator.ruleBadge')}</span>
        </span>
      </header>

      {/* Mode Switcher */}
      <div
        role="tablist"
        aria-label={t('calculator.title')}
        className="grid grid-cols-2 gap-1 rounded-2xl glossy-subcard p-1"
      >
        {(['daily', 'monthly'] as CalcMode[]).map((item) => {
          const active = mode === item;
          return (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleSelectMode(item)}
              className={`relative min-h-[44px] rounded-xl px-3 py-2 text-[13px] sm:text-sm font-extrabold transition-colors flex items-center justify-center gap-2 ${
                active
                  ? 'text-[#B8FF35] dark:text-[#090D0A]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="calculator-mode-tab"
                  transition={{ type: 'spring', stiffness: 620, damping: 38, mass: 0.7 }}
                  className="absolute inset-0 rounded-xl bg-[#090D0A] dark:bg-[#B8FF35] shadow-sm"
                  aria-hidden="true"
                />
              )}
              {item === 'daily' ? (
                <Clock className="relative z-10 w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <Wallet className="relative z-10 w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span className="relative z-10 truncate">
                {item === 'daily' ? t('calculator.dailyMode') : t('calculator.monthlyMode')}
              </span>
            </button>
          );
        })}
      </div>

      {/* Main Responsive Calculator Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Wage & Inputs Card */}
        <section className="lg:col-span-7 rounded-3xl glossy-card p-5 space-y-4">
          {/* Active 2026 Wage Board Reference */}
          <div className="rounded-2xl glossy-subcard px-3.5 py-2.5 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                {t('calculator.schedulePreset')}
              </p>
              <p className="mt-0.5 text-xs sm:text-[13px] font-extrabold text-[var(--text-primary)] truncate">
                {language === 'bn' ? activeScheduleMeta.label_bn : activeScheduleMeta.label_en}
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-[var(--text-muted)] leading-snug">
                {language === 'bn' ? activeScheduleMeta.source_bn : activeScheduleMeta.source_en}
              </p>
            </div>
            <span className="shrink-0 rounded-lg border border-[#B8FF35]/35 bg-[#090D0A] dark:bg-[#B8FF35]/14 px-2 py-0.5 text-[11px] font-extrabold text-[#B8FF35] tabular-nums">
              {language === 'bn' ? toBengaliDigits(activeScheduleMeta.year) : String(activeScheduleMeta.year)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="calc-grade"
                className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
              >
                {t('calculator.gradePreset')}
              </label>
              <ModernSelect
                id="calc-grade"
                value={gradeId}
                onChange={setGradeId}
                options={gradeOptions}
                ariaLabel={t('calculator.gradePreset')}
              />
            </div>

            <div>
              <div className="flex items-center gap-1.5 mb-1.5">
                <label
                  htmlFor="calc-basic"
                  className="text-xs font-bold text-[var(--text-secondary)]"
                >
                  {t('calculator.basicWageLabel')}
                </label>
                <InfoHintButton
                  title={t('calculator.basicInfoTitle')}
                  body={t('calculator.basicInfoBody')}
                  ariaLabel={t('calculator.basicInfoTitle')}
                />
              </div>
              <input
                id="calc-basic"
                type="number"
                min="0"
                value={basicWageInput}
                onChange={(e) => setBasicWageInput(e.target.value)}
                className="app-input font-extrabold tabular-nums"
              />
            </div>
          </div>

          {/* Hourly OT Rate Bar */}
          <div className="rounded-2xl glossy-subcard p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <p className="text-xs font-bold text-[var(--text-secondary)]">
                    {t('calculator.otRateLabel')}
                  </p>
                  <InfoHintButton
                    title={t('calculator.otFormulaInfoTitle')}
                    body={t('calculator.otFormulaInfoBody')}
                    ariaLabel={t('calculator.otFormulaInfoTitle')}
                  />
                </div>
                <p className="text-base font-extrabold text-accent-neon tabular-nums">
                  {formatCurrencyBDT(effectiveHourlyOtRate, language, 2)}/{t('attendance.hoursSuffix')}
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-bold text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={useCustomOtRate}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    if (checked) {
                      setCustomOtInput(
                        String(calculateHourlyOtRate(numericBasicWage, null, dearnessAllowance))
                      );
                    }
                    setUseCustomOtRate(checked);
                  }}
                  className="h-4 w-4 accent-[#75E900] rounded"
                />
                <span>{t('calculator.customRateToggle')}</span>
              </label>
            </div>

            {useCustomOtRate ? (
              <input
                type="number"
                step="0.5"
                min="0"
                aria-label={t('calculator.otRateLabel')}
                value={customOtInput}
                onChange={(e) => setCustomOtInput(e.target.value)}
                className="app-input font-extrabold tabular-nums"
              />
            ) : (
              <p className="text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
                ({formatCurrencyBDT(numericBasicWage + dearnessAllowance, language)} ÷{' '}
                {formatNumberLocalized(RMG_MONTHLY_OT_DIVISOR, language)}) ×{' '}
                {formatNumberLocalized(2, language)} · {t('calculator.grossSalaryLabel')}:{' '}
                <span className="font-extrabold text-[var(--text-primary)]">
                  {formatCurrencyBDT(numericGrossSalary, language)}
                </span>
              </p>
            )}
          </div>

          {mode === 'daily' ? (
            <div className="space-y-4">
              {/* Duty Type Selector — Category-distinct BetonHisab design tokens */}
              <div>
                <span className="block text-xs font-bold text-[var(--text-secondary)] mb-2">
                  {t('calculator.dutyTypeLabel')}
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(['present', 'friday_duty', 'holiday_duty'] as const).map((dt) => {
                    const selected = dutyType === dt;
                    const activeClass =
                      dt === 'friday_duty'
                        ? 'liquid-orange-btn'
                        : dt === 'holiday_duty'
                          ? 'bg-gradient-to-b from-[#7DD3FC] via-[#38BDF8] to-[#0284C7] text-[#04141D] border-white/40 shadow-[0_8px_20px_-6px_rgba(14,165,233,0.48),inset_0_1.5px_0_rgba(255,255,255,0.55)]'
                          : 'liquid-neon-btn';
                    const idleClass =
                      dt === 'friday_duty'
                        ? 'border-[#FF8A24]/30 bg-[#FF8A24]/8 text-[#B45309] dark:text-[#FFA754] hover:border-[#FF8A24]/60'
                        : dt === 'holiday_duty'
                          ? 'border-[#0EA5E9]/30 bg-[#0EA5E9]/8 text-[#0369A1] dark:text-[#38BDF8] hover:border-[#38BDF8]/60'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-primary)] hover:border-[#75E900]/50';
                    return (
                      <button
                        key={dt}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setDutyType(dt)}
                        className={`min-h-[44px] rounded-2xl border px-2 py-2 text-xs sm:text-[13px] font-extrabold leading-tight transition-all active:scale-95 ${
                          selected ? activeClass : idleClass
                        }`}
                      >
                        {t(`attendance.${dt}`)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* OT Hours Quick Chips + Input (matches DailyLogBottomSheet 5+ Flame ramp) */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label
                    htmlFor="calc-daily-ot"
                    className="text-xs font-bold text-[var(--text-secondary)]"
                  >
                    {t('calculator.otHoursLabel')}
                  </label>
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-extrabold tabular-nums ${
                      dailySummary.hours >= 5
                        ? 'text-[#C85A00] dark:text-[#FF9E44]'
                        : 'text-accent-neon'
                    }`}
                  >
                    {dailySummary.hours >= 5 && (
                      <Flame className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {formatNumberLocalized(dailySummary.hours, language, 1)}{' '}
                      {t('attendance.hoursSuffix')}
                    </span>
                  </span>
                </div>

                <div className="grid grid-cols-5 sm:grid-cols-9 gap-1.5 mb-2.5">
                  {QUICK_OT_HOURS.map((hr) => {
                    const isActive = Math.abs(dailySummary.hours - hr) < 0.01;
                    const isHighOt = hr >= 5;
                    return (
                      <button
                        key={hr}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => handleDailyHoursChange(String(hr))}
                        className={`min-h-[40px] rounded-xl border text-xs sm:text-[13px] font-extrabold tabular-nums transition-all active:scale-95 inline-flex items-center justify-center gap-0.5 ${
                          isActive
                            ? isHighOt
                              ? 'border-[#FF6A1A] bg-gradient-to-b from-[#FF9F38] via-[#FF7A1C] to-[#FF4D1A] text-white shadow-[0_6px_18px_rgba(255,106,26,0.38)]'
                              : 'liquid-neon-btn'
                            : isHighOt
                              ? 'border-[#FF8A24]/40 bg-[#FF8A24]/10 text-[#C85A00] dark:text-[#FF9E44] hover:border-[#FF8A24]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {isHighOt && (
                          <Flame className="w-3 h-3 shrink-0" aria-hidden="true" />
                        )}
                        <span>{language === 'bn' ? toBengaliDigits(hr) : hr}</span>
                      </button>
                    );
                  })}
                </div>

                <input
                  id="calc-daily-ot"
                  type="number"
                  step="0.5"
                  min="0"
                  max="16"
                  value={dailyOtHours}
                  onChange={(e) => handleDailyHoursChange(e.target.value)}
                  className="app-input font-extrabold tabular-nums"
                />

                {/* Duty window readout synced with Daily Log */}
                <div className="mt-2 rounded-xl border border-[#75E900]/30 dark:border-[#B8FF35]/25 bg-[#75E900]/8 dark:bg-[#B8FF35]/8 px-3 py-1.5 flex items-center gap-2 text-[11px] font-semibold text-[var(--text-primary)] tabular-nums">
                  <Clock className="w-3.5 h-3.5 text-accent-neon shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {t('dailyLog.shiftScheduleLine', { endTime: dailySummary.shiftEndTimeLabel })}
                  </span>
                </div>
              </div>

              {/* Snack & Night Bill Toggles — Always side-by-side on the same row with distinct category colors */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={dailySnackBill}
                  onClick={() => setDailySnackBill((v) => !v)}
                  className={`min-h-[58px] rounded-2xl border px-2.5 sm:px-3.5 py-2 text-left flex items-center justify-between gap-2 transition-all active:scale-[0.98] ${
                    dailySnackBill
                      ? 'border-[#75E900] dark:border-[#B8FF35] bg-gradient-to-r from-[#CCFF66]/32 via-[#B8FF35]/14 to-[var(--bg-surface)] dark:from-[#B8FF35]/20 dark:via-[#172613] dark:to-[#101812] text-[var(--text-primary)] shadow-[0_8px_20px_-8px_rgba(117,233,0,0.42)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:border-[#75E900]/45'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className={`h-8 w-8 rounded-xl border flex items-center justify-center shrink-0 transition-all ${
                        dailySnackBill
                          ? 'bg-[#090D0A] text-[#B8FF35] border-[#B8FF35]/40 shadow-xs'
                          : 'bg-[#090D0A]/8 dark:bg-[#B8FF35]/10 text-[#52C400] dark:text-[#B8FF35] border-[#75E900]/20'
                      }`}
                    >
                      <Coffee className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-1 min-w-0">
                        <span className="text-[11.5px] sm:text-xs font-extrabold truncate text-[var(--text-primary)]">
                          {t('calculator.snackShortLabel')}
                        </span>
                      </span>
                      <span className="flex items-center gap-1 text-[10.5px] sm:text-[11px] font-bold text-accent-neon tabular-nums">
                        <span>{formatCurrencyBDT(snackRate, language)}</span>
                        {dailySummary.isAutoSnack && (
                          <span className="px-1 py-[1px] rounded bg-[#090D0A] dark:bg-[#B8FF35]/20 text-[#B8FF35] text-[9px] font-extrabold leading-none uppercase">
                            {t('dailyLog.autoBadge')}
                          </span>
                        )}
                      </span>
                    </span>
                  </span>
                  <span
                    className={`h-5 w-5 rounded-full flex items-center justify-center shrink-0 transition-all ${
                      dailySnackBill
                        ? 'bg-[#75E900] dark:bg-[#B8FF35] text-[#090D0A] shadow-[0_2px_8px_rgba(117,233,0,0.45)]'
                        : 'border border-[var(--border-strong)] bg-transparent'
                    }`}
                    aria-hidden="true"
                  >
                    {dailySnackBill && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                </button>

                <button
                  type="button"
                  aria-pressed={dailyNightBill}
                  onClick={() => setDailyNightBill((v) => !v)}
                  className={`min-h-[58px] rounded-2xl border px-2.5 sm:px-3.5 py-2 text-left flex items-center justify-between gap-2 transition-all active:scale-[0.98] ${
                    dailyNightBill
                      ? 'border-[#FF8A24] bg-gradient-to-r from-[#FFA754]/28 via-[#FF8A24]/12 to-[var(--bg-surface)] dark:from-[#FF8A24]/22 dark:via-[#22160C] dark:to-[#141A16] text-[var(--text-primary)] shadow-[0_8px_20px_-8px_rgba(255,138,36,0.42)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:border-[#FF8A24]/50'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className={`h-8 w-8 rounded-xl border flex items-center justify-center shrink-0 transition-all ${
                        dailyNightBill
                          ? 'bg-gradient-to-br from-[#FFA754] to-[#FF7A14] text-[#090D0A] border-white/40 shadow-[0_4px_12px_-4px_rgba(255,138,36,0.5)]'
                          : 'bg-[#FF8A24]/12 text-[#C85A00] dark:text-[#FFA754] border-[#FF8A24]/25'
                      }`}
                    >
                      <Moon className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-1 min-w-0">
                        <span className="text-[11.5px] sm:text-xs font-extrabold truncate text-[var(--text-primary)]">
                          {t('calculator.nightShortLabel')}
                        </span>
                      </span>
                      <span className="flex items-center gap-1 text-[10.5px] sm:text-[11px] font-bold text-[#C85A00] dark:text-[#FFA754] tabular-nums">
                        <span>{formatCurrencyBDT(nightRate, language)}</span>
                        {dailySummary.isAutoNight && (
                          <span className="px-1 py-[1px] rounded bg-[#FF8A24]/20 text-[#C85A00] dark:text-[#FF9E44] text-[9px] font-extrabold leading-none uppercase">
                            {t('dailyLog.autoBadge')}
                          </span>
                        )}
                      </span>
                    </span>
                  </span>
                  <span
                    className={`h-5 w-5 rounded-full flex items-center justify-center shrink-0 transition-all ${
                      dailyNightBill
                        ? 'bg-[#FF8A24] text-[#090D0A] shadow-[0_2px_8px_rgba(255,138,36,0.45)]'
                        : 'border border-[var(--border-strong)] bg-transparent'
                    }`}
                    aria-hidden="true"
                  >
                    {dailyNightBill && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="calc-workdays"
                  className="block text-xs font-bold text-[var(--text-secondary)] mb-1"
                >
                  {t('calculator.workDaysLabel')}
                </label>
                <input
                  id="calc-workdays"
                  type="number"
                  min="0"
                  max="31"
                  value={workDaysInput}
                  onChange={(e) => setWorkDaysInput(e.target.value)}
                  className="app-input font-extrabold tabular-nums"
                />
              </div>

              <div>
                <div className="flex items-center gap-1.5 mb-1">
                  <label
                    htmlFor="calc-absentdays"
                    className="text-xs font-bold text-[var(--text-secondary)]"
                  >
                    {t('calculator.absentDaysLabel')}
                  </label>
                  <InfoHintButton
                    title={t('calculator.absentRuleInfoTitle')}
                    body={t('calculator.absentRuleInfoBody')}
                    ariaLabel={t('calculator.absentRuleInfoTitle')}
                  />
                </div>
                <input
                  id="calc-absentdays"
                  type="number"
                  min="0"
                  max="31"
                  value={absentDaysInput}
                  onChange={(e) => setAbsentDaysInput(e.target.value)}
                  className="app-input font-extrabold tabular-nums"
                />
              </div>

              <div>
                <label
                  htmlFor="calc-monthly-ot"
                  className="block text-xs font-bold text-[var(--text-secondary)] mb-1"
                >
                  {t('calculator.totalMonthlyOtLabel')}
                </label>
                <input
                  id="calc-monthly-ot"
                  type="number"
                  min="0"
                  step="0.5"
                  value={monthlyOtInput}
                  onChange={(e) => setMonthlyOtInput(e.target.value)}
                  className="app-input font-extrabold tabular-nums"
                />
              </div>

              <div>
                <div className="flex items-center gap-1.5 mb-1">
                  <label
                    htmlFor="calc-friday-days"
                    className="text-xs font-bold text-[var(--text-secondary)]"
                  >
                    {t('calculator.fridayDaysLabel')}
                  </label>
                  <InfoHintButton
                    title={t('calculator.fridayInfoTitle')}
                    body={t('calculator.fridayInfoBody')}
                    ariaLabel={t('calculator.fridayInfoTitle')}
                  />
                </div>
                <input
                  id="calc-friday-days"
                  type="number"
                  min="0"
                  max="10"
                  value={fridayDaysInput}
                  onChange={(e) => setFridayDaysInput(e.target.value)}
                  className="app-input font-extrabold tabular-nums"
                />
              </div>

              <div>
                <label
                  htmlFor="calc-snack-count"
                  className="block text-xs font-bold text-[var(--text-secondary)] mb-1"
                >
                  {t('calculator.snackCountLabel', {
                    rate: formatCurrencyBDT(snackRate, language),
                  })}
                </label>
                <input
                  id="calc-snack-count"
                  type="number"
                  min="0"
                  max="31"
                  value={snackCountInput}
                  onChange={(e) => setSnackCountInput(e.target.value)}
                  className="app-input font-extrabold tabular-nums"
                />
              </div>

              <div>
                <label
                  htmlFor="calc-night-count"
                  className="block text-xs font-bold text-[var(--text-secondary)] mb-1"
                >
                  {t('calculator.nightCountLabel', {
                    rate: formatCurrencyBDT(nightRate, language),
                  })}
                </label>
                <input
                  id="calc-night-count"
                  type="number"
                  min="0"
                  max="31"
                  value={nightCountInput}
                  onChange={(e) => setNightCountInput(e.target.value)}
                  className="app-input font-extrabold tabular-nums"
                />
              </div>

              <div>
                <label
                  htmlFor="calc-extra-bonus"
                  className="block text-xs font-bold text-[var(--text-secondary)] mb-1"
                >
                  {t('calculator.extraBonusLabel')}
                </label>
                <input
                  id="calc-extra-bonus"
                  type="number"
                  min="0"
                  value={extraBonusInput}
                  onChange={(e) => setExtraBonusInput(e.target.value)}
                  className="app-input font-extrabold tabular-nums"
                />
              </div>

              <div>
                <label
                  htmlFor="calc-advance"
                  className="block text-xs font-bold text-[var(--text-secondary)] mb-1"
                >
                  {t('calculator.advanceLabel')}
                </label>
                <input
                  id="calc-advance"
                  type="number"
                  min="0"
                  value={advanceInput}
                  onChange={(e) => setAdvanceInput(e.target.value)}
                  className="app-input font-extrabold tabular-nums"
                />
              </div>

              {profileFestivalBonus > 0 && (
                <button
                  type="button"
                  aria-pressed={includeFestivalBonus}
                  onClick={() => setIncludeFestivalBonus((prev) => !prev)}
                  className={`col-span-2 min-h-[44px] rounded-2xl border px-3.5 py-2 flex items-center justify-between gap-2 text-xs font-extrabold transition-all active:scale-[0.99] ${
                    includeFestivalBonus
                      ? 'border-[#FF8A24] bg-gradient-to-r from-[#FFA754]/24 via-[#FF8A24]/12 to-[var(--bg-surface)] dark:from-[#FF8A24]/22 dark:via-[#22160C] dark:to-[#141A16] text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:border-[#FF8A24]/50'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Gift
                      className={`w-4 h-4 shrink-0 ${
                        includeFestivalBonus
                          ? 'text-[#C85A00] dark:text-[#FFA754]'
                          : 'text-[var(--text-muted)]'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate tabular-nums">
                      {t('calculator.includeFestivalBonusToggle', {
                        amount: formatCurrencyBDT(profileFestivalBonus, language, 0),
                      })}
                    </span>
                  </span>
                  <span
                    className={`h-5 w-5 rounded-full flex items-center justify-center shrink-0 transition-all ${
                      includeFestivalBonus
                        ? 'bg-[#FF8A24] text-[#090D0A]'
                        : 'border border-[var(--border-strong)] bg-transparent'
                    }`}
                    aria-hidden="true"
                  >
                    {includeFestivalBonus && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                </button>
              )}
            </div>
          )}
        </section>

        {/* Right: Live Result Hero Card */}
        <section className="lg:col-span-5 rounded-3xl glossy-hero text-white p-5 space-y-4">
          {mode === 'daily' ? (
            <>
              <div className="relative z-10">
                <p className="text-xs font-bold uppercase tracking-wider text-[#B8FF35]">
                  {t('calculator.dailyResultTitle')}
                </p>
                <p className="mt-1.5 text-3xl font-extrabold text-white tabular-nums">
                  {formatCurrencyBDT(dailySummary.totalExtra, language, 2)}
                </p>
                <p className="mt-0.5 text-xs font-medium text-white/70">
                  {t('calculator.dailyTotalLabel')}
                </p>
              </div>

              <div className="relative z-10 space-y-2 border-t border-white/15 pt-3 text-xs sm:text-[13px] tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-white/75">{t('calculator.dailyOtEarned')}</span>
                  <span className="font-extrabold text-[#B8FF35]">
                    {formatCurrencyBDT(dailySummary.otPay, language, 2)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-white/75">{t('calculator.dailyAllowances')}</span>
                  <span className="font-bold text-white">
                    {formatCurrencyBDT(dailySummary.allowancePay, language)}
                  </span>
                </div>
                {dailySummary.holidayShare > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-white/75">{t('calculator.dailyHolidayShare')}</span>
                    <span className="font-bold text-[#FFA754]">
                      {formatCurrencyBDT(dailySummary.holidayShare, language, 2)}
                    </span>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={savingToday}
                onClick={handleSaveToday}
                className="relative z-10 w-full min-h-[48px] rounded-2xl liquid-neon-btn px-4 py-3 text-sm font-extrabold flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t('calculator.saveTodayBtn')}</span>
              </button>
            </>
          ) : (
            <>
              <div className="relative z-10">
                <p className="text-xs font-bold uppercase tracking-wider text-[#B8FF35]">
                  {t('calculator.monthlyResultTitle')}
                </p>
                <p className="mt-1.5 text-3xl font-extrabold text-white tabular-nums">
                  {formatCurrencyBDT(monthlySummary.netSalary, language, 0)}
                </p>
                <p className="mt-1 text-[11px] font-medium text-white/75 leading-relaxed">
                  {t('salary.attendanceBonusRule', {
                    present: formatNumberLocalized(monthlySummary.presentDays, language),
                    absent: formatNumberLocalized(monthlySummary.absentDays, language),
                  })}
                </p>
              </div>

              <div className="relative z-10 space-y-2 border-t border-white/15 pt-3 text-xs sm:text-[13px] tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-white/75">{t('calculator.monthlyGrossBase')}</span>
                  <span className="font-bold text-white">
                    {formatCurrencyBDT(numericGrossSalary, language)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-white/75">{t('calculator.monthlyOtPay')}</span>
                  <span className="font-extrabold text-[#B8FF35]">
                    {formatCurrencyBDT(monthlySummary.otPay, language, 0)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-white/75">{t('calculator.monthlySnackNightLine')}</span>
                  <span className="font-bold text-white">
                    {formatCurrencyBDT(monthlySummary.snackNightPay, language, 0)}
                  </span>
                </div>
                {monthlySummary.holidayDutyPay > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-white/75">{t('salary.holidayDutyPay')}</span>
                    <span className="font-bold text-[#38BDF8]">
                      {formatCurrencyBDT(monthlySummary.holidayDutyPay, language, 0)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-white/75">{t('calculator.monthlyAttendanceBonus')}</span>
                  <span className="font-bold text-[#B8FF35]">
                    {formatCurrencyBDT(monthlySummary.attendanceBonus, language)}
                  </span>
                </div>
                {monthlySummary.extraBonus > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-white/75">{t('calculator.extraBonusLabel')}</span>
                    <span className="font-bold text-[#FFA754]">
                      {formatCurrencyBDT(monthlySummary.extraBonus, language)}
                    </span>
                  </div>
                )}
                {monthlySummary.festivalBonus > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-white/75">{t('salary.festivalBonus')}</span>
                    <span className="font-bold text-[#FFA754]">
                      {formatCurrencyBDT(monthlySummary.festivalBonus, language)}
                    </span>
                  </div>
                )}
                {monthlySummary.totalDeductions > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-white/75">{t('calculator.monthlyDeductions')}</span>
                    <span className="font-extrabold text-[#FF7B7B]">
                      -{formatCurrencyBDT(monthlySummary.totalDeductions, language, 0)}
                    </span>
                  </div>
                )}
              </div>

              <Link
                to="/payslip"
                className="relative z-10 w-full min-h-[48px] rounded-2xl border border-[#B8FF35]/45 bg-[#B8FF35]/18 hover:bg-[#B8FF35]/28 px-4 py-3 text-sm font-extrabold text-[#B8FF35] flex items-center justify-center gap-2 transition-colors"
              >
                <Wallet className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t('reports.openPaySlipBtn')}</span>
              </Link>
            </>
          )}
        </section>
      </div>

      {/* Shortcut to Final Settlement & Gratuity Calculator */}
      <Link
        to="/settlement"
        className="w-full min-h-[52px] rounded-2xl glossy-card px-4 py-3 flex items-center justify-between gap-3 hover:border-[#75E900]/50 active:scale-[0.99] transition-all"
      >
        <span className="flex items-center gap-3 min-w-0">
          <span className="h-9 w-9 rounded-xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30 flex items-center justify-center shrink-0">
            <Scale className="w-4 h-4" aria-hidden="true" />
          </span>
          <span className="text-xs sm:text-sm font-extrabold text-[var(--text-primary)] truncate">
            {t('settlement.openFromCalcBtn')}
          </span>
        </span>
        <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
      </Link>
    </div>
  );
};
