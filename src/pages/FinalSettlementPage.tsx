import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import toast from 'react-hot-toast';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  Banknote,
  Briefcase,
  Building2,
  Calculator,
  CalendarCheck,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  FileCheck2,
  LogOut,
  PhoneCall,
  RotateCcw,
  Scale,
  ShieldAlert,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { BrandLogo } from '../components/BrandLogo';
import { InfoHintButton } from '../components/InfoHintButton';
import { SettlementResultCard } from '../components/SettlementResultCard';
import { SmartDateInput } from '../components/SmartDateInput';
import { useApp } from '../context/AppContext';
import { resolveDesignationLabel } from '../data/rmgReference';
import { isDemoUserId } from '../utils/authSessionHelpers';
import {
  calculateGrossFromGrade,
  calculateHourlyOtRate,
} from '../utils/calculations';
import {
  formatCurrencyBDT,
  formatMonthYearLocalized,
  formatNumberLocalized,
  formatServiceTenure,
  getTodayIsoDate,
  parseIsoDateParts,
  toBengaliDigits,
} from '../utils/dateHelpers';
import {
  calculateEarnedLeaveFromAttendance,
  calculateFinalSettlement,
  formatSettlementShareText,
  getDefaultEarnedLeaveDivisor,
  isTemporaryWorkerCategory,
  parsePersistedSettlementPrefs,
  reconcileAppDataForSettlement,
  resolveInitialSettlementLeaveCap,
  resolveRequiredNoticeDays,
  resolveSettlementEarnedLeaveCapFromPolicy,
  type EarnedLeaveDivisor,
  type EarnedLeaveSourceMode,
  type GratuityPolicy,
  type PersistedSettlementPrefs,
  type SeparationReason,
  type SettlementCapSource,
  type SettlementWageBase,
  type WorkerCategory,
} from '../utils/finalSettlementEngine';
import type { HiddenSettlementFields } from '../utils/settlementCardExport';

const REASON_OPTIONS: Array<{
  key: SeparationReason;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'resignation', icon: LogOut },
  { key: 'retrenchment', icon: Building2 },
  { key: 'termination', icon: ShieldAlert },
  { key: 'retirement', icon: UserCheck },
];

const POLICY_OPTIONS: GratuityPolicy[] = ['statutory', 'gratuity_auto', 'gratuity_30'];
const WORKER_CATEGORY_OPTIONS: WorkerCategory[] = [
  'permanent_monthly',
  'permanent_other',
  'temporary_monthly',
  'temporary_other',
];

function getSettlementPrefsKey(userId?: string): string {
  return `bh_settlement_prefs_v1_${userId || 'guest'}`;
}

function getSettlementPrefsStorage(userId?: string): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return isDemoUserId(userId) ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

function readSettlementPrefs(userId?: string): PersistedSettlementPrefs {
  try {
    const store = getSettlementPrefsStorage(userId);
    if (!store) return {};
    const raw = store.getItem(getSettlementPrefsKey(userId));
    if (!raw) return {};
    return parsePersistedSettlementPrefs(JSON.parse(raw));
  } catch {
    return {};
  }
}

export const FinalSettlementPage: React.FC = () => {
  const { t } = useTranslation();
  const {
    user,
    language,
    profile,
    activeGrade,
    companies,
    attendance,
    overtime,
    leaves,
    holidayEvents,
    leaveAdjustments,
    leavePolicy,
    paySlips,
  } = useApp();

  const ownerUserId = user?.id ?? profile.id;

  const today = getTodayIsoDate();
  const defaultGross = useMemo(
    () =>
      profile.base_salary > 0
        ? profile.base_salary
        : calculateGrossFromGrade(activeGrade),
    [activeGrade, profile.base_salary]
  );

  const initialPrefs = useMemo(() => readSettlementPrefs(user?.id), [user?.id]);
  const prefsHydratedUserRef = useRef<string | undefined>(user?.id);

  const initialJoinDate = profile.join_date || '2024-02-01';
  const [joinDate, setJoinDate] = useState<string>(initialJoinDate);
  const [separationDate, setSeparationDate] = useState<string>(today);
  const [reason, setReason] = useState<SeparationReason>('resignation');
  const [workerCategory, setWorkerCategory] = useState<WorkerCategory>(
    () => initialPrefs.workerCategory ?? 'permanent_monthly'
  );
  const [noticeServedOrGiven, setNoticeServedOrGiven] = useState<boolean>(true);
  const [noticeServedDaysInput, setNoticeServedDaysInput] = useState<string>('0');
  const [noticePayWageBase, setNoticePayWageBase] = useState<SettlementWageBase>(
    () => initialPrefs.noticePayWageBase ?? 'basic_da'
  );
  const [leaveEncashmentWageBase, setLeaveEncashmentWageBase] = useState<SettlementWageBase>(
    () => initialPrefs.leaveEncashmentWageBase ?? 'gross'
  );
  const [gratuityPolicy, setGratuityPolicy] = useState<GratuityPolicy>(
    () => initialPrefs.gratuityPolicy ?? 'statutory'
  );
  const [isReconciliationExpanded, setIsReconciliationExpanded] = useState<boolean>(false);

  const [basicWageInput, setBasicWageInput] = useState<string>(String(activeGrade.basic_wage));
  const [dearnessAllowanceInput, setDearnessAllowanceInput] = useState<string>(
    String(profile.dearness_allowance ?? 0)
  );
  const [grossSalaryInput, setGrossSalaryInput] = useState<string>(String(defaultGross));

  const prefersReducedMotion = useReducedMotion();
  const [activeStep, setActiveStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [syncSpinCount, setSyncSpinCount] = useState<number>(0);
  const [isSyncingVisual, setIsSyncingVisual] = useState<boolean>(false);
  const syncFeedbackTimeoutRef = useRef<number | null>(null);

  type CalcPhase = 'idle' | 'calculating' | 'ready';
  const [calcPhase, setCalcPhase] = useState<CalcPhase>('idle');
  const [calcStageIndex, setCalcStageIndex] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [committedSnapshot, setCommittedSnapshot] = useState<{
    signature: string;
    result: ReturnType<typeof calculateFinalSettlement>;
    joinDate: string;
    separationDate: string;
    reason: SeparationReason;
    tenureText: string;
    lifetimeStats: ReturnType<typeof reconcileAppDataForSettlement>['lifetimeStats'];
  } | null>(null);
  const calcTimersRef = useRef<number[]>([]);

  const hasManualDateEditRef = useRef<boolean>(false);
  const hasManualWageEditRef = useRef<boolean>(false);
  const hasManualDuesEditRef = useRef<boolean>(false);
  const hasManualTakenLeaveEditRef = useRef<boolean>(false);

  const clearCalcTimers = () => {
    calcTimersRef.current.forEach((id) => window.clearTimeout(id));
    calcTimersRef.current = [];
  };

  useEffect(() => {
    return () => {
      if (syncFeedbackTimeoutRef.current !== null) {
        window.clearTimeout(syncFeedbackTimeoutRef.current);
      }
      clearCalcTimers();
    };
  }, []);

  const goToStep = (stepNum: 1 | 2 | 3 | 4 | 5) => {
    setActiveStep(stepNum);
    const targetId = stepNum === 5 ? 'settlement-result' : `settlement-step-${stepNum}`;
    const targetEl = document.getElementById(targetId);
    if (targetEl) {
      targetEl.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  };

  const markStepInteracted = (stepNum: 1 | 2 | 3 | 4) => {
    setActiveStep(stepNum);
  };

  const appReconciliation = useMemo(
    () =>
      reconcileAppDataForSettlement({
        userId: ownerUserId,
        joinDate,
        separationDate,
        profile,
        grade: activeGrade,
        attendance,
        overtime,
        leaves,
        paySlips,
        holidayEvents,
        leaveAdjustments,
        establishmentType: leavePolicy.establishment_type,
        ageCategory: leavePolicy.worker_age_category,
        customElDivisor:
          leavePolicy.earned_leave_divisor_is_custom !== false &&
          leavePolicy.earned_leave_divisor > 0
            ? leavePolicy.earned_leave_divisor
            : null,
        weeklyOffDay: leavePolicy.weekly_off_day,
      }),
    [
      activeGrade,
      attendance,
      holidayEvents,
      joinDate,
      leaveAdjustments,
      leavePolicy.earned_leave_divisor,
      leavePolicy.earned_leave_divisor_is_custom,
      leavePolicy.establishment_type,
      leavePolicy.weekly_off_day,
      leavePolicy.worker_age_category,
      leaves,
      overtime,
      ownerUserId,
      paySlips,
      profile,
      separationDate,
    ]
  );

  const policyCapResolution = useMemo(
    () => resolveSettlementEarnedLeaveCapFromPolicy(leavePolicy),
    [
      leavePolicy.earned_leave_max_cap,
      leavePolicy.earned_leave_max_cap_is_custom,
      leavePolicy.establishment_type,
      leavePolicy.worker_age_category,
    ]
  );

  const initialCapResolution = useMemo(
    () => resolveInitialSettlementLeaveCap(initialPrefs, leavePolicy),
    // Initial snapshot only; subsequent user/policy transitions handled via effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Earned Leave Auto-Calculator State (Establishment + age + date-aware BLA Sec. 117 defaults)
  const [leaveDivisor, setLeaveDivisor] = useState<EarnedLeaveDivisor>(
    () =>
      initialPrefs.leaveDivisor ??
      getDefaultEarnedLeaveDivisor(
        leavePolicy.worker_age_category,
        separationDate,
        leavePolicy.establishment_type
      )
  );
  const [leaveMaxCap, setLeaveMaxCap] = useState<number | null>(
    () => initialCapResolution.capDays
  );
  const [leaveMaxCapIsExplicit, setLeaveMaxCapIsExplicit] = useState<boolean>(
    () => initialCapResolution.isExplicitUiOverride
  );
  const [leaveMaxCapSource, setLeaveMaxCapSource] = useState<SettlementCapSource>(
    () => initialCapResolution.source
  );
  const [leaveSourceMode, setLeaveSourceMode] = useState<EarnedLeaveSourceMode>('hybrid');
  const [autoSyncLeaveFromTenure, setAutoSyncLeaveFromTenure] = useState<boolean>(true);
  const [workedDaysForLeaveInput, setWorkedDaysForLeaveInput] = useState<string>(
    String(appReconciliation.earnedLeave.hybridWorkedDays)
  );
  const [takenAnnualLeaveInput, setTakenAnnualLeaveInput] = useState<string>(
    String(appReconciliation.earnedLeave.approvedAnnualLeaveTakenDays)
  );
  const [earnedLeaveDaysInput, setEarnedLeaveDaysInput] = useState<string>(() => {
    const initCalc = calculateEarnedLeaveFromAttendance({
      presentDays: appReconciliation.earnedLeave.hybridWorkedDays,
      takenAnnualLeaveDays: appReconciliation.earnedLeave.approvedAnnualLeaveTakenDays,
      divisor:
        initialPrefs.leaveDivisor ??
        getDefaultEarnedLeaveDivisor(
          leavePolicy.worker_age_category,
          separationDate,
          leavePolicy.establishment_type
        ),
      maxCapDays: initialCapResolution.capDays,
      establishmentType: leavePolicy.establishment_type,
      ageCategory: leavePolicy.worker_age_category,
      referenceDateIso: separationDate,
      refusedLeaveDays: appReconciliation.earnedLeave.refusedLeaveDays,
    });
    return String(initCalc.remainingDays);
  });

  // Re-hydrate preferences cleanly on account switch so User A prefs never leak into User B
  useEffect(() => {
    if (prefsHydratedUserRef.current === user?.id) return;
    const nextPrefs = readSettlementPrefs(user?.id);
    const nextCap = resolveInitialSettlementLeaveCap(nextPrefs, leavePolicy);
    setWorkerCategory(nextPrefs.workerCategory ?? 'permanent_monthly');
    setGratuityPolicy(nextPrefs.gratuityPolicy ?? 'statutory');
    setNoticePayWageBase(nextPrefs.noticePayWageBase ?? 'basic_da');
    setLeaveEncashmentWageBase(nextPrefs.leaveEncashmentWageBase ?? 'gross');
    setLeaveDivisor(
      nextPrefs.leaveDivisor ??
        getDefaultEarnedLeaveDivisor(
          leavePolicy.worker_age_category,
          separationDate,
          leavePolicy.establishment_type
        )
    );
    setLeaveMaxCap(nextCap.capDays);
    setLeaveMaxCapIsExplicit(nextCap.isExplicitUiOverride);
    setLeaveMaxCapSource(nextCap.source);
    prefsHydratedUserRef.current = user?.id;
  }, [leavePolicy, separationDate, user?.id]);

  // Keep Final Settlement cap synced with policy hydration unless user explicitly overrode it in UI
  useEffect(() => {
    if (leaveMaxCapIsExplicit) {
      setLeaveMaxCapSource(
        leaveMaxCap === policyCapResolution.statutoryCap && policyCapResolution.statutoryCap !== null
          ? 'statutory'
          : leaveMaxCap === null && policyCapResolution.statutoryCap === null
            ? 'undefined'
            : 'custom'
      );
      return;
    }
    setLeaveMaxCap(policyCapResolution.capDays);
    setLeaveMaxCapSource(policyCapResolution.source);
  }, [
    leaveMaxCap,
    leaveMaxCapIsExplicit,
    policyCapResolution.capDays,
    policyCapResolution.source,
    policyCapResolution.statutoryCap,
  ]);

  // Persist user's policy & employment category choices per account (sessionStorage in Demo Mode)
  useEffect(() => {
    if (prefsHydratedUserRef.current !== user?.id) return;
    try {
      if (typeof window === 'undefined') return;
      const payload: PersistedSettlementPrefs = {
        workerCategory,
        gratuityPolicy,
        noticePayWageBase,
        leaveEncashmentWageBase,
        leaveDivisor,
        ...(leaveMaxCapIsExplicit
          ? {
              leaveMaxCap: leaveMaxCap === null ? 'uncapped' : leaveMaxCap,
              leaveMaxCapIsExplicit: true,
            }
          : {}),
      };
      getSettlementPrefsStorage(user?.id)?.setItem(
        getSettlementPrefsKey(user?.id),
        JSON.stringify(payload)
      );
    } catch {
      // Ignore storage quota/private mode errors safely
    }
  }, [
    gratuityPolicy,
    leaveDivisor,
    leaveEncashmentWageBase,
    leaveMaxCap,
    leaveMaxCapIsExplicit,
    noticePayWageBase,
    user?.id,
    workerCategory,
  ]);

  const [pendingDaysInput, setPendingDaysInput] = useState<string>(
    String(appReconciliation.unpaid.pendingWorkedDays)
  );
  const [pendingOtInput, setPendingOtInput] = useState<string>(
    String(appReconciliation.unpaid.pendingOtHours)
  );
  const [pendingBonusInput, setPendingBonusInput] = useState<string>(
    String(Math.round(appReconciliation.unpaid.pendingAllowances))
  );
  const [festivalBonusInput, setFestivalBonusInput] = useState<string>(
    String(Math.round(appReconciliation.unpaid.pendingFestivalBonus))
  );
  const [providentFundInput, setProvidentFundInput] = useState<string>('0');
  const [advanceInput, setAdvanceInput] = useState<string>(
    String(Math.round(appReconciliation.unpaid.pendingAdvanceDeduction))
  );
  const [otherDeductionInput, setOtherDeductionInput] = useState<string>(
    String(Math.round(appReconciliation.unpaid.pendingOtherDeduction))
  );

  const getWorkedDaysForMode = (mode: EarnedLeaveSourceMode): number => {
    if (mode === 'tenure') return appReconciliation.earnedLeave.tenureEstimatedWorkedDays;
    if (mode === 'logs') return appReconciliation.earnedLeave.appLoggedWorkedDays;
    return appReconciliation.earnedLeave.hybridWorkedDays;
  };

  // Automatically reflect profile join_date (including async Supabase hydration or Profile page edits)
  useEffect(() => {
    if (hasManualDateEditRef.current) return;
    if (!profile.join_date || !parseIsoDateParts(profile.join_date)) return;
    setJoinDate(profile.join_date);
  }, [profile.join_date]);

  // Keep Approved Annual Leave Taken synced with app leaves until manually overridden
  useEffect(() => {
    if (hasManualTakenLeaveEditRef.current) return;
    setTakenAnnualLeaveInput(String(appReconciliation.earnedLeave.approvedAnnualLeaveTakenDays));
  }, [appReconciliation.earnedLeave.approvedAnnualLeaveTakenDays]);

  // Keep Earned Leave days synced with chosen source mode, divisor, and cap until manually overridden
  useEffect(() => {
    if (!autoSyncLeaveFromTenure) return;
    const worked =
      leaveSourceMode === 'tenure'
        ? appReconciliation.earnedLeave.tenureEstimatedWorkedDays
        : leaveSourceMode === 'logs'
          ? appReconciliation.earnedLeave.appLoggedWorkedDays
          : appReconciliation.earnedLeave.hybridWorkedDays;
    setWorkedDaysForLeaveInput(String(worked));
    const defaultPolicyDiv = getDefaultEarnedLeaveDivisor(
      leavePolicy.worker_age_category,
      separationDate,
      leavePolicy.establishment_type
    );
    const segAccrual =
      leaveSourceMode === 'logs' &&
      leaveDivisor === defaultPolicyDiv &&
      leavePolicy.earned_leave_divisor_is_custom === false
        ? appReconciliation.earnedLeave.segmentedAccrual
        : null;
    const calc = calculateEarnedLeaveFromAttendance({
      presentDays: worked,
      takenAnnualLeaveDays: Math.max(0, Number(takenAnnualLeaveInput) || 0),
      divisor: leaveDivisor,
      maxCapDays: leaveMaxCap,
      establishmentType: leavePolicy.establishment_type,
      ageCategory: leavePolicy.worker_age_category,
      referenceDateIso: separationDate,
      refusedLeaveDays: appReconciliation.earnedLeave.refusedLeaveDays,
      ...(segAccrual
        ? {
            grossEarnedDaysOverride: segAccrual.grossAccruedDays,
            segmentedAccrual: segAccrual,
          }
        : {}),
    });
    setEarnedLeaveDaysInput(String(calc.remainingDays));
  }, [
    appReconciliation.earnedLeave.appLoggedWorkedDays,
    appReconciliation.earnedLeave.hybridWorkedDays,
    appReconciliation.earnedLeave.refusedLeaveDays,
    appReconciliation.earnedLeave.segmentedAccrual,
    appReconciliation.earnedLeave.tenureEstimatedWorkedDays,
    autoSyncLeaveFromTenure,
    leaveDivisor,
    leaveMaxCap,
    leavePolicy.earned_leave_divisor_is_custom,
    leavePolicy.establishment_type,
    leavePolicy.worker_age_category,
    leaveSourceMode,
    separationDate,
    takenAnnualLeaveInput,
  ]);

  // Keep Basic, Dearness Allowance & Gross synced with profile/grade updates until manually edited
  useEffect(() => {
    if (hasManualWageEditRef.current) return;
    setBasicWageInput(String(activeGrade.basic_wage));
    setDearnessAllowanceInput(String(profile.dearness_allowance ?? 0));
    setGrossSalaryInput(String(defaultGross));
  }, [activeGrade.basic_wage, defaultGross, profile.dearness_allowance]);

  // Keep unpaid arrears synced with full-app reconciliation until user edits Step 4 dues manually
  useEffect(() => {
    if (hasManualDuesEditRef.current) return;
    setPendingDaysInput(String(appReconciliation.unpaid.pendingWorkedDays));
    setPendingOtInput(String(appReconciliation.unpaid.pendingOtHours));
    setPendingBonusInput(String(Math.round(appReconciliation.unpaid.pendingAllowances)));
    setFestivalBonusInput(String(Math.round(appReconciliation.unpaid.pendingFestivalBonus)));
    setAdvanceInput(String(Math.round(appReconciliation.unpaid.pendingAdvanceDeduction)));
    setOtherDeductionInput(String(Math.round(appReconciliation.unpaid.pendingOtherDeduction)));
  }, [
    appReconciliation.unpaid.pendingAdvanceDeduction,
    appReconciliation.unpaid.pendingAllowances,
    appReconciliation.unpaid.pendingFestivalBonus,
    appReconciliation.unpaid.pendingOtHours,
    appReconciliation.unpaid.pendingOtherDeduction,
    appReconciliation.unpaid.pendingWorkedDays,
  ]);

  const numericBasic = Math.max(0, Number(basicWageInput) || 0);
  const numericDearness = Math.max(0, Number(dearnessAllowanceInput) || 0);
  const numericGross = Math.max(0, Number(grossSalaryInput) || 0);
  const effectiveOtRate = useMemo(() => {
    const custom =
      typeof profile.custom_ot_rate === 'number' && profile.custom_ot_rate > 0
        ? profile.custom_ot_rate
        : null;
    return calculateHourlyOtRate(numericBasic, custom, numericDearness);
  }, [numericBasic, numericDearness, profile.custom_ot_rate]);

  const earnedLeavePreview = useMemo(() => {
    const defaultPolicyDiv = getDefaultEarnedLeaveDivisor(
      leavePolicy.worker_age_category,
      separationDate,
      leavePolicy.establishment_type
    );
    const segAccrual =
      autoSyncLeaveFromTenure &&
      leaveSourceMode === 'logs' &&
      leaveDivisor === defaultPolicyDiv &&
      leavePolicy.earned_leave_divisor_is_custom === false
        ? appReconciliation.earnedLeave.segmentedAccrual
        : null;
    return calculateEarnedLeaveFromAttendance({
      presentDays: Math.max(0, Number(workedDaysForLeaveInput) || 0),
      takenAnnualLeaveDays: Math.max(0, Number(takenAnnualLeaveInput) || 0),
      divisor: leaveDivisor,
      maxCapDays: leaveMaxCap,
      establishmentType: leavePolicy.establishment_type,
      ageCategory: leavePolicy.worker_age_category,
      referenceDateIso: separationDate,
      refusedLeaveDays: appReconciliation.earnedLeave.refusedLeaveDays,
      ...(segAccrual
        ? {
            grossEarnedDaysOverride: segAccrual.grossAccruedDays,
            segmentedAccrual: segAccrual,
          }
        : {}),
    });
  }, [
    appReconciliation.earnedLeave.refusedLeaveDays,
    appReconciliation.earnedLeave.segmentedAccrual,
    autoSyncLeaveFromTenure,
    leaveDivisor,
    leaveMaxCap,
    leavePolicy.earned_leave_divisor_is_custom,
    leavePolicy.establishment_type,
    leavePolicy.worker_age_category,
    leaveSourceMode,
    separationDate,
    takenAnnualLeaveInput,
    workedDaysForLeaveInput,
  ]);

  const syncEarnedLeaveFromInputs = (
    nextWorked: string,
    nextTaken: string,
    nextDivisor: EarnedLeaveDivisor,
    nextCap: number | null = leaveMaxCap
  ) => {
    const defaultPolicyDiv = getDefaultEarnedLeaveDivisor(
      leavePolicy.worker_age_category,
      separationDate,
      leavePolicy.establishment_type
    );
    const segAccrual =
      autoSyncLeaveFromTenure &&
      leaveSourceMode === 'logs' &&
      nextDivisor === defaultPolicyDiv &&
      Number(nextWorked) === appReconciliation.earnedLeave.appLoggedWorkedDays &&
      leavePolicy.earned_leave_divisor_is_custom === false
        ? appReconciliation.earnedLeave.segmentedAccrual
        : null;
    const calc = calculateEarnedLeaveFromAttendance({
      presentDays: Math.max(0, Number(nextWorked) || 0),
      takenAnnualLeaveDays: Math.max(0, Number(nextTaken) || 0),
      divisor: nextDivisor,
      maxCapDays: nextCap,
      establishmentType: leavePolicy.establishment_type,
      ageCategory: leavePolicy.worker_age_category,
      referenceDateIso: separationDate,
      refusedLeaveDays: appReconciliation.earnedLeave.refusedLeaveDays,
      ...(segAccrual
        ? {
            grossEarnedDaysOverride: segAccrual.grossAccruedDays,
            segmentedAccrual: segAccrual,
          }
        : {}),
    });
    setEarnedLeaveDaysInput(String(calc.remainingDays));
  };

  const handleDateRangeChange = (nextJoinDate: string, nextSeparationDate: string) => {
    hasManualDateEditRef.current = true;
    setJoinDate(nextJoinDate);
    setSeparationDate(nextSeparationDate);
  };

  const handleSelectEarnedLeaveSource = (mode: EarnedLeaveSourceMode) => {
    const days = getWorkedDaysForMode(mode);
    const daysStr = String(days);
    setLeaveSourceMode(mode);
    setAutoSyncLeaveFromTenure(true);
    setWorkedDaysForLeaveInput(daysStr);
    syncEarnedLeaveFromInputs(daysStr, takenAnnualLeaveInput, leaveDivisor, leaveMaxCap);
    const toastKey =
      mode === 'tenure'
        ? 'settlement.estimatedWorkedDaysToast'
        : mode === 'logs'
          ? 'settlement.loggedWorkedDaysToast'
          : 'settlement.hybridWorkedDaysToast';
    toast.success(
      t(toastKey, {
        days: formatNumberLocalized(days, language),
      })
    );
  };

  const requiredNoticeDays = useMemo(
    () => resolveRequiredNoticeDays(reason, workerCategory),
    [reason, workerCategory]
  );

  const numericPendingOt = Math.max(0, Number(pendingOtInput) || 0);
  const activePendingOtAmountOverride =
    !hasManualDuesEditRef.current &&
    appReconciliation.unpaid.hasHistoricalOtSnapshot &&
    numericPendingOt === appReconciliation.unpaid.pendingOtHours
      ? appReconciliation.unpaid.pendingOtPurePay
      : null;

  const result = useMemo(
    () =>
      calculateFinalSettlement({
        joinDate,
        separationDate,
        basicWage: numericBasic,
        dearnessAllowance: numericDearness,
        grossSalary: numericGross,
        hourlyOtRate: effectiveOtRate,
        separationReason: reason,
        workerCategory,
        noticeServedOrGiven,
        noticeServedDays: Math.max(0, Number(noticeServedDaysInput) || 0),
        noticePayWageBase,
        leaveEncashmentWageBase,
        gratuityPolicy,
        unavailedEarnedLeaveDays: Math.max(0, Number(earnedLeaveDaysInput) || 0),
        pendingWorkedDays: Math.max(0, Number(pendingDaysInput) || 0),
        pendingOtHours: numericPendingOt,
        pendingOtAmountOverride: activePendingOtAmountOverride,
        pendingAllowances: Math.max(0, Number(pendingBonusInput) || 0),
        festivalBonusDue: Math.max(0, Number(festivalBonusInput) || 0),
        providentFundDue: Math.max(0, Number(providentFundInput) || 0),
        advanceDeduction: Math.max(0, Number(advanceInput) || 0),
        otherDeduction: Math.max(0, Number(otherDeductionInput) || 0),
      }),
    [
      activePendingOtAmountOverride,
      advanceInput,
      earnedLeaveDaysInput,
      effectiveOtRate,
      festivalBonusInput,
      gratuityPolicy,
      joinDate,
      leaveEncashmentWageBase,
      noticePayWageBase,
      noticeServedDaysInput,
      noticeServedOrGiven,
      numericBasic,
      numericDearness,
      numericGross,
      numericPendingOt,
      otherDeductionInput,
      pendingBonusInput,
      pendingDaysInput,
      providentFundInput,
      reason,
      separationDate,
      workerCategory,
    ]
  );

  const tenureText = useMemo(
    () => formatServiceTenure(joinDate, language, separationDate),
    [joinDate, language, separationDate]
  );

  const currentInputSignature = useMemo(
    () =>
      JSON.stringify([
        joinDate,
        separationDate,
        numericBasic,
        numericDearness,
        numericGross,
        effectiveOtRate,
        reason,
        workerCategory,
        noticeServedOrGiven,
        noticeServedDaysInput,
        noticePayWageBase,
        leaveEncashmentWageBase,
        gratuityPolicy,
        leaveDivisor,
        leaveMaxCap,
        earnedLeaveDaysInput,
        pendingDaysInput,
        pendingOtInput,
        activePendingOtAmountOverride,
        pendingBonusInput,
        festivalBonusInput,
        providentFundInput,
        advanceInput,
        otherDeductionInput,
      ]),
    [
      activePendingOtAmountOverride,
      advanceInput,
      earnedLeaveDaysInput,
      effectiveOtRate,
      festivalBonusInput,
      gratuityPolicy,
      joinDate,
      leaveDivisor,
      leaveEncashmentWageBase,
      leaveMaxCap,
      noticePayWageBase,
      noticeServedDaysInput,
      noticeServedOrGiven,
      numericBasic,
      numericDearness,
      numericGross,
      otherDeductionInput,
      pendingBonusInput,
      pendingDaysInput,
      pendingOtInput,
      providentFundInput,
      reason,
      separationDate,
      workerCategory,
    ]
  );

  const isDirtyAfterCalc =
    committedSnapshot !== null && committedSnapshot.signature !== currentInputSignature;
  const isResultReadyAndFresh =
    calcPhase === 'ready' && committedSnapshot !== null && !isDirtyAfterCalc;
  const displayResult = committedSnapshot?.result ?? result;

  const handleCalculateSettlement = () => {
    if (calcPhase === 'calculating') return;
    if (isResultReadyAndFresh) {
      goToStep(5);
      return;
    }
    if (!result.isValidRange) {
      toast.error(t('settlement.invalidRangeToast'));
      goToStep(1);
      return;
    }

    clearCalcTimers();
    setCalcPhase('calculating');
    setCalcStageIndex(1);

    const snapshotToCommit = {
      signature: currentInputSignature,
      result,
      joinDate,
      separationDate,
      reason,
      tenureText,
      lifetimeStats,
    };

    const durationMs = prefersReducedMotion ? 600 : 6000;
    const t1 = window.setTimeout(() => setCalcStageIndex(2), Math.round(durationMs * 0.2));
    const t2 = window.setTimeout(() => setCalcStageIndex(3), Math.round(durationMs * 0.4));
    const t3 = window.setTimeout(() => setCalcStageIndex(4), Math.round(durationMs * 0.6));
    const t4 = window.setTimeout(() => setCalcStageIndex(5), Math.round(durationMs * 0.8));
    const t5 = window.setTimeout(() => {
      setCommittedSnapshot(snapshotToCommit);
      setCalcPhase('ready');
      toast.success(t('settlement.calcSuccessToast'));
      const tScroll = window.setTimeout(
        () => {
          goToStep(5);
        },
        prefersReducedMotion ? 80 : 450
      );
      calcTimersRef.current.push(tScroll);
    }, durationMs);

    calcTimersRef.current.push(t1, t2, t3, t4, t5);
  };

  const companyName = useMemo(
    () =>
      companies.find((c) => c.id === profile.company_id)?.name ??
      profile.custom_company_name ??
      'RMG Factory',
    [companies, profile.company_id, profile.custom_company_name]
  );

  const designationLabel = useMemo(
    () => resolveDesignationLabel(profile.designation, profile.grade_id, language),
    [language, profile.designation, profile.grade_id]
  );

  const lifetimeStats = appReconciliation.lifetimeStats;

  const handleResetWageFromProfile = () => {
    setSyncSpinCount((prev) => prev + 1);
    setIsSyncingVisual(true);
    if (syncFeedbackTimeoutRef.current !== null) {
      window.clearTimeout(syncFeedbackTimeoutRef.current);
    }
    syncFeedbackTimeoutRef.current = window.setTimeout(() => {
      setIsSyncingVisual(false);
      syncFeedbackTimeoutRef.current = null;
    }, 900);

    hasManualDateEditRef.current = false;
    hasManualWageEditRef.current = false;
    hasManualTakenLeaveEditRef.current = false;
    const nextJoin = profile.join_date || '2024-02-01';
    setJoinDate(nextJoin);
    setBasicWageInput(String(activeGrade.basic_wage));
    setDearnessAllowanceInput(String(profile.dearness_allowance ?? 0));
    setGrossSalaryInput(String(defaultGross));
    setLeaveSourceMode('hybrid');
    setAutoSyncLeaveFromTenure(true);
    toast.success(t('settlement.resetToast'));
  };

  const handleFillFromUnpaidReconciliation = () => {
    hasManualDuesEditRef.current = false;
    setPendingDaysInput(String(appReconciliation.unpaid.pendingWorkedDays));
    setPendingOtInput(String(appReconciliation.unpaid.pendingOtHours));
    setPendingBonusInput(String(Math.round(appReconciliation.unpaid.pendingAllowances)));
    setFestivalBonusInput(String(Math.round(appReconciliation.unpaid.pendingFestivalBonus)));
    setAdvanceInput(String(Math.round(appReconciliation.unpaid.pendingAdvanceDeduction)));
    setOtherDeductionInput(String(Math.round(appReconciliation.unpaid.pendingOtherDeduction)));
    toast.success(
      t('settlement.filledFromUnpaidToast', {
        months: formatNumberLocalized(appReconciliation.unpaid.unpaidMonthCount, language),
        days: formatNumberLocalized(appReconciliation.unpaid.pendingWorkedDays, language),
      })
    );
  };

  const handleCopySummary = async (hiddenFields: HiddenSettlementFields = {}) => {
    const activeSnap = committedSnapshot;
    const genderLabel =
      profile.gender === 'male'
        ? t('profile.genderMale')
        : profile.gender === 'female'
          ? t('profile.genderFemale')
          : t('profile.notSet');

    const shareText = formatSettlementShareText({
      workerName: profile.full_name || (language === 'bn' ? 'কর্মী' : 'Worker'),
      workerId: profile.worker_id || t('profile.notSet'),
      companyName: profile.branch ? `${companyName} · ${profile.branch}` : companyName,
      roleLabel: designationLabel,
      genderLabel,
      bloodGroup: profile.blood_group || t('profile.notSet'),
      joinDate: activeSnap?.joinDate ?? joinDate,
      separationDate: activeSnap?.separationDate ?? separationDate,
      reasonLabel: t(`settlement.reasons.${activeSnap?.reason ?? reason}`),
      result: activeSnap?.result ?? result,
      language,
      hiddenFields,
      lifetimeStats: activeSnap?.lifetimeStats ?? lifetimeStats,
    });

    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(shareText);
        toast.success(t('settlement.copiedToast'));
        return;
      }
    } catch {
      // Fallback below
    }

    try {
      const textarea = document.createElement('textarea');
      textarea.value = shareText;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      if (copied) {
        toast.success(t('settlement.copiedToast'));
      }
    } catch {
      toast.error(t('settlement.copyFailedToast'));
    }
  };

  const showNoticeToggle = reason !== 'retirement' && requiredNoticeDays > 0;
  const noticeServedNum = Math.max(
    0,
    Math.min(requiredNoticeDays, Math.round(Number(noticeServedDaysInput) || 0))
  );
  const noticeShortfallNum = noticeServedOrGiven
    ? 0
    : Math.max(0, requiredNoticeDays - noticeServedNum);

  return (
    <div className="space-y-4 pb-6">
      {/* Header */}
      <header className="flex flex-col gap-2 px-1 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30 shadow-xs"
            aria-hidden="true"
          >
            <Scale className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--text-primary)] leading-tight">
                {t('settlement.title')}
              </h1>
              <InfoHintButton
                title={t('settlement.guideInfoTitle')}
                body={t('settlement.guideInfoBody')}
                ariaLabel={t('settlement.guideInfoTitle')}
              />
            </div>
            <p className="mt-0.5 text-xs sm:text-[13px] font-medium text-[var(--text-muted)] leading-relaxed">
              {t('settlement.subtitle')}
            </p>
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-xl border border-[#B8FF35]/35 bg-[#090D0A] dark:bg-[#B8FF35]/12 px-3 py-1.5 text-[11px] font-extrabold text-[#B8FF35] shrink-0">
          <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{t('settlement.lawTag')}</span>
        </span>
      </header>

      {/* Step-by-Step Guided Progress Bar */}
      <nav
        aria-label={t('settlement.title')}
        className="rounded-3xl glossy-card p-3.5 sm:p-4 space-y-3 print:hidden"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11.5px] sm:text-xs font-semibold text-[var(--text-muted)] leading-snug">
            {t('settlement.flowGuidePrompt')}
          </p>
          <span className="text-[11px] font-extrabold text-accent-neon whitespace-nowrap shrink-0 tabular-nums">
            {activeStep <= 4
              ? t('settlement.stepCounter', {
                  current: formatNumberLocalized(activeStep, language),
                  total: formatNumberLocalized(4, language),
                })
              : t('settlement.stepFinalBadge')}
          </span>
        </div>

        <div className="relative grid grid-cols-5 gap-1 sm:gap-2">
          {/* Connecting Progress Rail */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-[18px] left-[10%] right-[10%] h-[2px] rounded-full bg-[var(--border-subtle)]"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#75E900] to-[#B8FF35] transition-all duration-300"
              style={{ width: `${((activeStep - 1) / 4) * 100}%` }}
            />
          </div>

          {([1, 2, 3, 4, 5] as const).map((stepNum) => {
            const isCurrent = activeStep === stepNum;
            const isPast = stepNum < activeStep;
            const isResultNode = stepNum === 5;
            const labelKey = isResultNode
              ? 'settlement.steps.result.short'
              : `settlement.steps.${stepNum}.short`;

            return (
              <button
                key={stepNum}
                type="button"
                onClick={() => goToStep(stepNum)}
                aria-current={isCurrent ? 'step' : undefined}
                className="relative z-10 flex flex-col items-center justify-start gap-1.5 min-h-[48px] px-0.5 py-0.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8FF35]/70 group"
              >
                <span
                  className={`flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl text-xs font-extrabold tabular-nums transition-all ${
                    isCurrent
                      ? 'bg-[#090D0A] text-[#B8FF35] dark:bg-[#B8FF35] dark:text-[#090D0A] border border-[#B8FF35]/70 shadow-[0_6px_16px_-6px_rgba(117,233,0,0.55)] scale-105'
                      : isPast
                        ? 'bg-[var(--bg-surface)] text-accent-neon border border-[#75E900]/55'
                        : 'bg-[var(--bg-surface-2)] text-[var(--text-muted)] border border-[var(--border-subtle)] group-hover:border-[#75E900]/45'
                  }`}
                >
                  {isPast ? (
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : isResultNode ? (
                    <Banknote className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    formatNumberLocalized(stepNum, language)
                  )}
                </span>
                <span
                  className={`max-w-full truncate text-[10px] sm:text-[11px] font-bold leading-tight ${
                    isCurrent
                      ? 'text-[var(--text-primary)]'
                      : isPast
                        ? 'text-accent-neon'
                        : 'text-[var(--text-muted)]'
                  }`}
                >
                  {t(labelKey)}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Main Responsive 12-Col Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Connected 4-Step Input Flow */}
        <div className="lg:col-span-7 space-y-2.5">
          {/* 1. Service Tenure & Dates */}
          <section
            id="settlement-step-1"
            onClick={() => markStepInteracted(1)}
            onFocusCapture={() => markStepInteracted(1)}
            className={`scroll-mt-20 rounded-3xl glossy-card p-5 space-y-3.5 transition-colors ${
              activeStep === 1 ? 'border-[#75E900]/55 dark:border-[#B8FF35]/45' : ''
            }`}
          >
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold tabular-nums ${
                      activeStep === 1
                        ? 'bg-[#090D0A] text-[#B8FF35] dark:bg-[#B8FF35] dark:text-[#090D0A]'
                        : 'bg-[var(--bg-surface-2)] text-accent-neon border border-[var(--border-subtle)]'
                    }`}
                    aria-hidden="true"
                  >
                    {formatNumberLocalized(1, language)}
                  </span>
                  <CalendarDays className="w-4 h-4 text-accent-neon shrink-0" aria-hidden="true" />
                  <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)]">
                    {t('settlement.tenureHeading')}
                  </h2>
                  <InfoHintButton
                    title={t('settlement.sixMonthRuleTitle')}
                    body={t('settlement.sixMonthRuleBody')}
                    ariaLabel={t('settlement.sixMonthRuleTitle')}
                  />
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleResetWageFromProfile();
                  }}
                  data-syncing={isSyncingVisual ? 'true' : 'false'}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-extrabold whitespace-nowrap shrink-0 active:scale-95 transition-all ${
                    isSyncingVisual
                      ? 'border-[#75E900] bg-[#B8FF35]/18 text-[var(--text-primary)] shadow-[0_0_0_2px_rgba(184,255,53,0.22)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:border-[#75E900]/50'
                  }`}
                >
                  <motion.span
                    data-spin-count={syncSpinCount}
                    animate={
                      prefersReducedMotion
                        ? undefined
                        : {
                            rotate: -syncSpinCount * 360,
                            scale: isSyncingVisual ? [1, 1.18, 1] : 1,
                          }
                    }
                    transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                    className="inline-flex items-center justify-center shrink-0"
                    aria-hidden="true"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-accent-neon" />
                  </motion.span>
                  <span>{t('settlement.syncProfileBtn')}</span>
                </button>
              </div>
              <p className="text-[11.5px] font-medium text-[var(--text-muted)] leading-snug">
                {t('settlement.steps.1.desc')}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="settlement-join-date"
                  className="block text-xs font-bold text-[var(--text-secondary)] mb-1"
                >
                  {t('settlement.joinDateLabel')}
                </label>
                <SmartDateInput
                  id="settlement-join-date"
                  value={joinDate}
                  onChange={(nextJoin) => handleDateRangeChange(nextJoin, separationDate)}
                  maxDate={separationDate || today}
                  language={language}
                  ariaLabel={t('settlement.joinDateLabel')}
                />
              </div>
              <div>
                <label
                  htmlFor="settlement-exit-date"
                  className="block text-xs font-bold text-[var(--text-secondary)] mb-1"
                >
                  {t('settlement.separationDateLabel')}
                </label>
                <SmartDateInput
                  id="settlement-exit-date"
                  value={separationDate}
                  onChange={(nextExit) => handleDateRangeChange(joinDate, nextExit)}
                  maxDate="2035-12-31"
                  language={language}
                  ariaLabel={t('settlement.separationDateLabel')}
                />
              </div>
            </div>

            {!result.isValidRange ? (
              <div
                role="alert"
                className="rounded-2xl border border-[#FF4545]/45 bg-[#FF4545]/10 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-[#FF4545]"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t('settlement.invalidDateRange')}</span>
              </div>
            ) : (
              <div className="rounded-2xl glossy-subcard px-3.5 py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold text-[var(--text-muted)]">
                    {t('settlement.exactTenureLabel')}
                  </p>
                  <p className="text-sm font-extrabold text-[var(--text-primary)] tabular-nums">
                    {tenureText || (language === 'bn' ? '০ দিন' : '0 days')}
                  </p>
                </div>

                <div className="text-right">
                  <p className="text-[11px] font-bold text-[var(--text-muted)]">
                    {t('settlement.countedYearsLabel')}
                  </p>
                  <p className="text-sm font-extrabold text-accent-neon tabular-nums">
                    {result.serviceBenefitEligible
                      ? t('settlement.yearsValue', {
                          years: formatNumberLocalized(result.statutoryCompletedYears, language),
                        })
                      : t('settlement.notEligibleYetShort')}
                  </p>
                </div>

                {result.roundedUpBySixMonthRule && (
                  <p className="w-full text-[11px] font-semibold text-accent-neon pt-1.5 border-t border-[var(--border-subtle)]">
                    {t('settlement.sixMonthRoundedNotice')}
                  </p>
                )}
              </div>
            )}
            <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 print:hidden">
              <div className="min-w-0">
                <p className="text-[10.5px] font-bold text-[var(--text-muted)] truncate">
                  {t('settlement.nextStepBtn')}
                </p>
                <p className="text-xs font-extrabold text-[var(--text-primary)] truncate">
                  {t('settlement.steps.1.nextLabel')}
                </p>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goToStep(2);
                }}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl liquid-neon-btn px-4 py-2 text-xs font-extrabold whitespace-nowrap shrink-0"
              >
                <span>{t('settlement.nextStepBtn')}</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
            </div>
          </section>

          {/* Step 1 -> Step 2 Connector */}
          <div className="flex justify-center py-0.5 print:hidden" aria-hidden="true">
            <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-accent-neon shadow-xs">
              <ArrowDown className="w-3.5 h-3.5" />
            </span>
          </div>

          {/* 2. Separation Reason & Notice Status */}
          <section
            id="settlement-step-2"
            onClick={() => markStepInteracted(2)}
            onFocusCapture={() => markStepInteracted(2)}
            className={`scroll-mt-20 rounded-3xl glossy-card p-5 space-y-3.5 transition-colors ${
              activeStep === 2 ? 'border-[#75E900]/55 dark:border-[#B8FF35]/45' : ''
            }`}
          >
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold tabular-nums ${
                    activeStep === 2
                      ? 'bg-[#090D0A] text-[#B8FF35] dark:bg-[#B8FF35] dark:text-[#090D0A]'
                      : 'bg-[var(--bg-surface-2)] text-accent-neon border border-[var(--border-subtle)]'
                  }`}
                  aria-hidden="true"
                >
                  {formatNumberLocalized(2, language)}
                </span>
                <Briefcase className="w-4 h-4 text-accent-neon shrink-0" aria-hidden="true" />
                <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)]">
                  {t('settlement.reasonHeading')}
                </h2>
                <InfoHintButton
                  title={t('settlement.reasonInfoTitle')}
                  body={t('settlement.reasonInfoBody')}
                  ariaLabel={t('settlement.reasonInfoTitle')}
                />
              </div>
              <p className="text-[11.5px] font-medium text-[var(--text-muted)] leading-snug">
                {t('settlement.steps.2.desc')}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
              {REASON_OPTIONS.map(({ key, icon: Icon }) => {
                const selected = reason === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setReason(key)}
                    aria-pressed={selected}
                    className={`min-h-[54px] rounded-2xl border px-2.5 sm:px-3.5 py-2 sm:py-2.5 text-left transition-all active:scale-[0.98] flex items-center gap-2 sm:gap-3 ${
                      selected
                        ? 'liquid-neon-btn'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-primary)] hover:border-[#75E900]/50'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        selected ? 'text-[#090D0A]' : 'text-accent-neon'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11.5px] sm:text-[13px] font-extrabold leading-tight">
                        {t(`settlement.reasons.${key}`)}
                      </p>
                      <p
                        className={`mt-0.5 text-[10px] sm:text-[11px] font-semibold leading-tight ${
                          selected ? 'text-[#090D0A]/75' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {t(`settlement.reasonLaw.${key}`)}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Worker Category Selector (BLA Sec. 4, 20, 26, 27) */}
            <div className="rounded-2xl glossy-subcard p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-[var(--text-primary)]">
                  {t('settlement.workerCategoryLabel')}
                </span>
                <InfoHintButton
                  title={t('settlement.workerCategoryInfoTitle')}
                  body={t('settlement.workerCategoryInfoBody')}
                  ariaLabel={t('settlement.workerCategoryInfoTitle')}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                {WORKER_CATEGORY_OPTIONS.map((cat) => {
                  const selected = workerCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setWorkerCategory(cat)}
                      aria-pressed={selected}
                      className={`min-h-[46px] rounded-xl border px-2.5 py-2 text-left transition-all active:scale-95 ${
                        selected
                          ? 'border-[#B8FF35]/45 bg-[#090D0A] text-[#B8FF35] dark:border-[#B8FF35]/65 dark:bg-[#B8FF35]/18'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                      }`}
                    >
                      <span className="block text-[11px] font-extrabold leading-tight">
                        {t(`settlement.workerCategories.${cat}`)}
                      </span>
                      <span className="block mt-0.5 text-[10px] font-semibold opacity-75 leading-tight">
                        {t(`settlement.workerCategoryHints.${cat}`)}
                      </span>
                    </button>
                  );
                })}
              </div>
              {isTemporaryWorkerCategory(workerCategory) && result.tenure.years >= 1 && (
                <p className="text-[11px] font-semibold text-[#C85A00] dark:text-[#FFB36B] leading-relaxed pt-1 border-t border-[var(--border-subtle)]">
                  {t('settlement.temporaryServiceNote')}
                </p>
              )}
            </div>

            {showNoticeToggle && (
              <div className="rounded-2xl glossy-subcard p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="text-xs font-extrabold text-[var(--text-primary)]">
                        {t(`settlement.noticeQuestion.${reason}`, {
                          days: formatNumberLocalized(requiredNoticeDays, language),
                        })}
                      </p>
                      <InfoHintButton
                        title={t('settlement.noticeInfoTitle')}
                        body={t(`settlement.noticeInfoBody.${reason}`)}
                        ariaLabel={t('settlement.noticeInfoTitle')}
                      />
                    </div>
                    <p className="mt-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                      {t(`settlement.noticeHint.${reason}`, {
                        days: formatNumberLocalized(requiredNoticeDays, language),
                      })}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setNoticeServedOrGiven(true)}
                    className={`min-h-[42px] rounded-xl border px-3 text-xs font-extrabold transition-all active:scale-95 ${
                      noticeServedOrGiven
                        ? 'border-[#B8FF35]/45 bg-[#090D0A] text-[#B8FF35] dark:border-[#B8FF35]/65 dark:bg-[#B8FF35]/18'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                    }`}
                  >
                    {t('settlement.noticeYes')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setNoticeServedOrGiven(false)}
                    className={`min-h-[42px] rounded-xl border px-3 text-xs font-extrabold transition-all active:scale-95 ${
                      !noticeServedOrGiven
                        ? 'border-[#FF8A24]/65 bg-[#FF8A24]/16 text-[#C85A00] dark:text-[#FF8A24]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                    }`}
                  >
                    {t('settlement.noticeNo')}
                  </button>
                </div>

                {!noticeServedOrGiven && (
                  <div className="pt-2 border-t border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                    <div>
                      <label
                        htmlFor="settlement-notice-served-days"
                        className="block text-[11px] font-bold text-[var(--text-secondary)] mb-1 leading-snug"
                      >
                        {t('settlement.noticeServedDaysLabel', {
                          max: formatNumberLocalized(requiredNoticeDays, language),
                        })}
                      </label>
                      <input
                        id="settlement-notice-served-days"
                        type="number"
                        min="0"
                        max={requiredNoticeDays}
                        value={noticeServedDaysInput}
                        onChange={(e) => setNoticeServedDaysInput(e.target.value)}
                        className="app-input font-extrabold tabular-nums"
                      />
                    </div>
                    <p className="text-[11px] font-bold text-[#C85A00] dark:text-[#FFB36B] leading-snug pb-2 tabular-nums">
                      {t('settlement.noticeShortfallPreview', {
                        shortfall: formatNumberLocalized(noticeShortfallNum, language),
                        required: formatNumberLocalized(requiredNoticeDays, language),
                      })}
                    </p>
                  </div>
                )}
              </div>
            )}
            <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 print:hidden">
              <div className="min-w-0">
                <p className="text-[10.5px] font-bold text-[var(--text-muted)] truncate">
                  {t('settlement.nextStepBtn')}
                </p>
                <p className="text-xs font-extrabold text-[var(--text-primary)] truncate">
                  {t('settlement.steps.2.nextLabel')}
                </p>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goToStep(3);
                }}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl liquid-neon-btn px-4 py-2 text-xs font-extrabold whitespace-nowrap shrink-0"
              >
                <span>{t('settlement.nextStepBtn')}</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
            </div>
          </section>

          {/* Step 2 -> Step 3 Connector */}
          <div className="flex justify-center py-0.5 print:hidden" aria-hidden="true">
            <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-accent-neon shadow-xs">
              <ArrowDown className="w-3.5 h-3.5" />
            </span>
          </div>

          {/* 3. Wage Base & Gratuity Policy */}
          <section
            id="settlement-step-3"
            onClick={() => markStepInteracted(3)}
            onFocusCapture={() => markStepInteracted(3)}
            className={`scroll-mt-20 rounded-3xl glossy-card p-5 space-y-3.5 transition-colors ${
              activeStep === 3 ? 'border-[#75E900]/55 dark:border-[#B8FF35]/45' : ''
            }`}
          >
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold tabular-nums ${
                    activeStep === 3
                      ? 'bg-[#090D0A] text-[#B8FF35] dark:bg-[#B8FF35] dark:text-[#090D0A]'
                      : 'bg-[var(--bg-surface-2)] text-accent-neon border border-[var(--border-subtle)]'
                  }`}
                  aria-hidden="true"
                >
                  {formatNumberLocalized(3, language)}
                </span>
                <Banknote className="w-4 h-4 text-accent-neon shrink-0" aria-hidden="true" />
                <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)]">
                  {t('settlement.wageHeading')}
                </h2>
                <InfoHintButton
                  title={t('calculator.basicInfoTitle')}
                  body={t('calculator.basicInfoBody')}
                  ariaLabel={t('calculator.basicInfoTitle')}
                />
              </div>
              <p className="text-[11.5px] font-medium text-[var(--text-muted)] leading-snug">
                {t('settlement.steps.3.desc')}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col justify-between">
                <label
                  htmlFor="settlement-basic"
                  className="block text-[11px] sm:text-xs font-bold text-[var(--text-secondary)] mb-1 leading-snug"
                >
                  {t('calculator.basicWageLabel')}
                </label>
                <input
                  id="settlement-basic"
                  type="number"
                  min="0"
                  value={basicWageInput}
                  onChange={(e) => {
                    hasManualWageEditRef.current = true;
                    setBasicWageInput(e.target.value);
                  }}
                  className="app-input font-extrabold tabular-nums"
                />
              </div>

              <div className="flex flex-col justify-between">
                <label
                  htmlFor="settlement-gross"
                  className="block text-[11px] sm:text-xs font-bold text-[var(--text-secondary)] mb-1 leading-snug"
                >
                  {t('calculator.grossSalaryLabel')}
                </label>
                <input
                  id="settlement-gross"
                  type="number"
                  min="0"
                  value={grossSalaryInput}
                  onChange={(e) => {
                    hasManualWageEditRef.current = true;
                    setGrossSalaryInput(e.target.value);
                  }}
                  className="app-input font-extrabold tabular-nums"
                />
              </div>

              <div className="flex flex-col justify-between">
                <label
                  htmlFor="settlement-dearness"
                  className="block text-[11px] sm:text-xs font-bold text-[var(--text-secondary)] mb-1 leading-snug"
                >
                  {t('settlement.dearnessAllowanceLabel')}
                </label>
                <input
                  id="settlement-dearness"
                  type="number"
                  min="0"
                  value={dearnessAllowanceInput}
                  onChange={(e) => {
                    hasManualWageEditRef.current = true;
                    setDearnessAllowanceInput(e.target.value);
                  }}
                  className="app-input font-extrabold tabular-nums"
                />
              </div>

              <div className="rounded-xl glossy-subcard px-3 py-2 flex flex-col justify-center">
                <span className="text-[10.5px] font-bold text-[var(--text-muted)] leading-tight">
                  {t('settlement.statutoryWageSummaryLabel')}
                </span>
                <span className="mt-0.5 text-xs font-extrabold text-[var(--text-primary)] tabular-nums">
                  {formatCurrencyBDT(numericBasic + numericDearness, language, 0)} · OT{' '}
                  <span className="text-accent-neon">
                    {formatCurrencyBDT(effectiveOtRate, language, 2)}/h
                  </span>
                </span>
              </div>
            </div>

            <div>
              <div className="flex items-center gap-1.5 mb-1.5">
                <span className="text-xs font-bold text-[var(--text-secondary)]">
                  {t('settlement.gratuityPolicyLabel')}
                </span>
                <InfoHintButton
                  title={t('settlement.gratuityPolicyInfoTitle')}
                  body={t('settlement.gratuityPolicyInfoBody')}
                  ariaLabel={t('settlement.gratuityPolicyInfoTitle')}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {POLICY_OPTIONS.map((policy) => {
                  const active = gratuityPolicy === policy;
                  return (
                    <button
                      key={policy}
                      type="button"
                      onClick={() => setGratuityPolicy(policy)}
                      aria-pressed={active}
                      className={`min-h-[46px] rounded-xl border px-3 py-2 text-left sm:text-center transition-all active:scale-95 ${
                        active
                          ? 'bg-[#090D0A] text-[#B8FF35] dark:bg-[#B8FF35] dark:text-[#090D0A] border-transparent shadow-xs'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="block text-xs font-extrabold">
                        {t(`settlement.policies.${policy}`)}
                      </span>
                      <span
                        className={`block mt-0.5 text-[10.5px] font-semibold ${
                          active ? 'opacity-80' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {t(`settlement.policyHints.${policy}`)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Legal vs Factory Policy Wage Base Options (BLA Sec. 2(45), 20, 26, 119) */}
            <div className="rounded-2xl glossy-subcard p-3.5 space-y-3">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-[11.5px] font-extrabold text-[var(--text-primary)]">
                    {t('settlement.leaveWageBaseLabel')}
                  </span>
                  <span className="text-[10px] font-bold text-accent-neon">
                    {t('settlement.sec119Tag')}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(['gross', 'basic_da'] as SettlementWageBase[]).map((base) => {
                    const active = leaveEncashmentWageBase === base;
                    return (
                      <button
                        key={base}
                        type="button"
                        onClick={() => setLeaveEncashmentWageBase(base)}
                        aria-pressed={active}
                        className={`min-h-[38px] rounded-xl border px-2.5 py-1.5 text-[11px] font-extrabold transition-all active:scale-95 ${
                          active
                            ? 'border-[#B8FF35]/45 bg-[#090D0A] text-[#B8FF35] dark:border-[#B8FF35]/65 dark:bg-[#B8FF35]/18'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                        }`}
                      >
                        {t(`settlement.leaveWageBases.${base}`)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {(reason === 'retrenchment' || reason === 'termination') && (
                <div className="pt-2.5 border-t border-[var(--border-subtle)]">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[11.5px] font-extrabold text-[var(--text-primary)]">
                      {t('settlement.noticeWageBaseLabel')}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(['basic_da', 'gross'] as SettlementWageBase[]).map((base) => {
                      const active = noticePayWageBase === base;
                      return (
                        <button
                          key={base}
                          type="button"
                          onClick={() => setNoticePayWageBase(base)}
                          aria-pressed={active}
                          className={`min-h-[38px] rounded-xl border px-2.5 py-1.5 text-[11px] font-extrabold transition-all active:scale-95 ${
                            active
                              ? 'border-[#B8FF35]/45 bg-[#090D0A] text-[#B8FF35] dark:border-[#B8FF35]/65 dark:bg-[#B8FF35]/18'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                          }`}
                        >
                          {t(`settlement.noticeWageBases.${base}`)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 print:hidden">
              <div className="min-w-0">
                <p className="text-[10.5px] font-bold text-[var(--text-muted)] truncate">
                  {t('settlement.nextStepBtn')}
                </p>
                <p className="text-xs font-extrabold text-[var(--text-primary)] truncate">
                  {t('settlement.steps.3.nextLabel')}
                </p>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goToStep(4);
                }}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl liquid-neon-btn px-4 py-2 text-xs font-extrabold whitespace-nowrap shrink-0"
              >
                <span>{t('settlement.nextStepBtn')}</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
            </div>
          </section>

          {/* Step 3 -> Step 4 Connector */}
          <div className="flex justify-center py-0.5 print:hidden" aria-hidden="true">
            <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-accent-neon shadow-xs">
              <ArrowDown className="w-3.5 h-3.5" />
            </span>
          </div>

          {/* 4. Earned Leave Auto-Calculator (18-day / 14-day rule), Pending Dues & Deductions */}
          <section
            id="settlement-step-4"
            onClick={() => markStepInteracted(4)}
            onFocusCapture={() => markStepInteracted(4)}
            className={`scroll-mt-20 rounded-3xl glossy-card p-5 space-y-4 transition-colors ${
              activeStep === 4 ? 'border-[#75E900]/55 dark:border-[#B8FF35]/45' : ''
            }`}
          >
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold tabular-nums ${
                      activeStep === 4
                        ? 'bg-[#090D0A] text-[#B8FF35] dark:bg-[#B8FF35] dark:text-[#090D0A]'
                        : 'bg-[var(--bg-surface-2)] text-accent-neon border border-[var(--border-subtle)]'
                    }`}
                    aria-hidden="true"
                  >
                    {formatNumberLocalized(4, language)}
                  </span>
                  <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)]">
                    {t('settlement.duesHeading')}
                  </h2>
                  <InfoHintButton
                    title={t('settlement.earnedLeaveInfoTitle')}
                    body={t('settlement.earnedLeaveInfoBody')}
                    ariaLabel={t('settlement.earnedLeaveInfoTitle')}
                  />
                </div>

                <button
                  type="button"
                  onClick={handleFillFromUnpaidReconciliation}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-[#B8FF35]/35 bg-[#090D0A] dark:border-[#75E900]/40 dark:bg-[#B8FF35]/12 px-2.5 py-1 text-[11px] font-extrabold text-[#B8FF35] active:scale-95 transition-transform"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('settlement.fillMonthLogBtn')}</span>
                </button>
              </div>
              <p className="text-[11.5px] font-medium text-[var(--text-muted)] leading-snug">
                {t('settlement.steps.4.desc')}
              </p>

              {/* App Data & PaySlip Reconciliation Status Strip */}
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-[11px] leading-relaxed space-y-1.5">
                {appReconciliation.unpaid.unpaidMonthCount > 0 ? (
                  <>
                    <p className="font-semibold text-[var(--text-secondary)] tabular-nums">
                      {t('settlement.reconciliationSummary', {
                        months: formatNumberLocalized(
                          appReconciliation.unpaid.unpaidMonthCount,
                          language
                        ),
                        days: formatNumberLocalized(
                          appReconciliation.unpaid.pendingWorkedDays,
                          language
                        ),
                        fridays: formatNumberLocalized(
                          appReconciliation.unpaid.pendingPaidFridaysIncluded,
                          language
                        ),
                        ot: formatNumberLocalized(
                          appReconciliation.unpaid.pendingOtHours,
                          language,
                          1
                        ),
                        paid: formatNumberLocalized(
                          appReconciliation.unpaid.paidMonthsExcludedCount,
                          language
                        ),
                      })}
                    </p>
                    <button
                      type="button"
                      onClick={() => setIsReconciliationExpanded((prev) => !prev)}
                      aria-expanded={isReconciliationExpanded}
                      className="inline-flex items-center gap-1 text-[11px] font-extrabold text-accent-neon hover:underline"
                    >
                      <span>
                        {isReconciliationExpanded
                          ? t('settlement.hideMonthlyBreakdownBtn')
                          : t('settlement.showMonthlyBreakdownBtn')}
                      </span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${
                          isReconciliationExpanded ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    {isReconciliationExpanded && (
                      <div className="pt-1.5 border-t border-[var(--border-subtle)] space-y-1.5 tabular-nums">
                        {appReconciliation.unpaid.unpaidMonths.map((u) => {
                          const extras = Math.round(
                            u.snackNightPay +
                              u.holidayDutyBonus +
                              u.attendanceBonus +
                              u.targetBonus
                          );
                          return (
                            <div
                              key={u.monthYear}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-surface)] px-2.5 py-1.5 text-[10.5px]"
                            >
                              <span className="font-extrabold text-[var(--text-primary)]">
                                {formatMonthYearLocalized(u.monthYear, language)}
                              </span>
                              <span className="font-semibold text-[var(--text-secondary)]">
                                {formatNumberLocalized(u.payableDays, language)}{' '}
                                {language === 'bn' ? 'দিন' : 'd'} ·{' '}
                                {formatNumberLocalized(u.otHours, language, 1)}{' '}
                                {language === 'bn' ? 'ঘণ্টা ওটি' : 'h OT'}
                                {extras > 0
                                  ? ` · +${formatCurrencyBDT(extras, language, 0)}`
                                  : ''}
                                {u.festivalBonus > 0
                                  ? ` · +${formatCurrencyBDT(u.festivalBonus, language, 0)} ${
                                      language === 'bn' ? 'উৎসব' : 'Eid'
                                    }`
                                  : ''}
                                {u.deductions > 0
                                  ? ` · -${formatCurrencyBDT(u.deductions, language, 0)}`
                                  : ''}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="font-semibold text-[var(--text-muted)] tabular-nums">
                    {t('settlement.reconciliationEmptyNote', {
                      paid: formatNumberLocalized(
                        appReconciliation.unpaid.paidMonthsExcludedCount,
                        language
                      ),
                    })}
                  </p>
                )}

                {appReconciliation.unpaid.separationMonthLocked && (
                  <p className="font-bold text-[#C85A00] dark:text-[#FFB36B]">
                    {t('settlement.separationMonthPaidNote')}
                  </p>
                )}
              </div>
            </div>

            {/* Auto Earned Leave Sub-Calculator (14-day / 18-day rule & 40d/60d cap) */}
            <div className="rounded-2xl glossy-subcard p-3.5 space-y-3">
              <div className="flex items-center gap-1.5 min-w-0">
                <CalendarCheck className="w-4 h-4 text-accent-neon shrink-0" aria-hidden="true" />
                <p className="text-xs font-extrabold text-[var(--text-primary)]">
                  {t('settlement.earnedLeaveAutoTitle')}
                </p>
              </div>

              {/* Worked Days Source (3-column segmented control) */}
              <div className="space-y-1.5">
                <span className="block text-[10.5px] font-bold text-[var(--text-muted)]">
                  {t('settlement.leaveSourceLabel')}
                </span>
                <div className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
                  {(
                    [
                      ['hybrid', 'settlement.hybridWorkedBtn'],
                      ['tenure', 'settlement.estimateByTenureBtn'],
                      ['logs', 'settlement.useLoggedAttendanceBtn'],
                    ] as const
                  ).map(([mode, labelKey]) => {
                    const isActiveSource = autoSyncLeaveFromTenure && leaveSourceMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => handleSelectEarnedLeaveSource(mode)}
                        aria-pressed={isActiveSource}
                        className={`min-h-[38px] rounded-lg px-2 py-1.5 text-[11px] font-extrabold leading-tight text-center flex items-center justify-center transition-all active:scale-95 ${
                          isActiveSource
                            ? 'bg-[#090D0A] text-[#B8FF35] dark:bg-[#B8FF35] dark:text-[#090D0A] shadow-xs'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {t(labelKey)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Accrual Rate (18 adult default vs date-aware adolescent 15/14) */}
              <div className="space-y-1.5">
                <span className="block text-[10.5px] font-bold text-[var(--text-muted)]">
                  {t('settlement.leaveDivisorLabel')}
                </span>
                {(() => {
                  const adolescentDivisorForDate = getDefaultEarnedLeaveDivisor(
                    'adolescent',
                    separationDate,
                    'factory'
                  );
                  const divisorOptions = Array.from(
                    new Set<EarnedLeaveDivisor>([18, adolescentDivisorForDate, leaveDivisor])
                  );
                  return (
                    <div
                      className={`grid gap-2 ${
                        divisorOptions.length >= 3 ? 'grid-cols-3' : 'grid-cols-2'
                      }`}
                    >
                      {divisorOptions.map((div) => {
                        const selected = leaveDivisor === div;
                        return (
                          <button
                            key={div}
                            type="button"
                            onClick={() => {
                              setLeaveDivisor(div);
                              syncEarnedLeaveFromInputs(
                                workedDaysForLeaveInput,
                                takenAnnualLeaveInput,
                                div,
                                leaveMaxCap
                              );
                            }}
                            aria-pressed={selected}
                            className={`min-h-[46px] h-full flex items-center justify-center rounded-xl border px-3 py-2 text-[11px] font-extrabold leading-snug text-center transition-all active:scale-95 ${
                              selected
                                ? 'bg-[#090D0A] text-[#B8FF35] dark:bg-[#B8FF35] dark:text-[#090D0A] border-transparent shadow-xs'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[#75E900]/50 hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {t(`settlement.leaveDivisor.${div}`)}
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              {/* Max Carry-Forward Limit (Statutory 40/60/80, Custom/Legacy policy, or Uncapped when undefined) */}
              <div className="space-y-1.5">
                <span className="block text-[10.5px] font-bold text-[var(--text-muted)]">
                  {t('settlement.leaveCapLabel')}
                </span>
                {(() => {
                  const numericSet = new Set<number>([40, 60]);
                  if (policyCapResolution.statutoryCap !== null) {
                    numericSet.add(policyCapResolution.statutoryCap);
                  }
                  if (policyCapResolution.capDays !== null) {
                    numericSet.add(policyCapResolution.capDays);
                  }
                  if (leaveMaxCap !== null) {
                    numericSet.add(leaveMaxCap);
                  }
                  const capOptions: Array<number | null> = Array.from(numericSet).sort(
                    (a, b) => a - b
                  );
                  if (policyCapResolution.statutoryCap === null || leaveMaxCap === null) {
                    capOptions.push(null);
                  }
                  const gridColsClass =
                    capOptions.length >= 4
                      ? 'grid-cols-2 sm:grid-cols-4'
                      : capOptions.length === 3
                        ? 'grid-cols-3'
                        : 'grid-cols-2';
                  return (
                    <>
                      <div className={`grid gap-2 ${gridColsClass}`}>
                        {capOptions.map((cap) => {
                          const selected = leaveMaxCap === cap;
                          const label =
                            cap === null
                              ? t('settlement.leaveCap.uncapped')
                              : cap === 40 || cap === 60 || cap === 80
                                ? t(`settlement.leaveCap.${cap}`)
                                : t('settlement.leaveCap.custom', {
                                    cap: formatNumberLocalized(cap, language),
                                  });
                          return (
                            <button
                              key={cap === null ? 'uncapped' : String(cap)}
                              type="button"
                              onClick={() => {
                                setLeaveMaxCap(cap);
                                setLeaveMaxCapIsExplicit(true);
                                setLeaveMaxCapSource(
                                  cap === policyCapResolution.statutoryCap && cap !== null
                                    ? 'statutory'
                                    : cap === null && policyCapResolution.statutoryCap === null
                                      ? 'undefined'
                                      : 'custom'
                                );
                                syncEarnedLeaveFromInputs(
                                  workedDaysForLeaveInput,
                                  takenAnnualLeaveInput,
                                  leaveDivisor,
                                  cap
                                );
                              }}
                              aria-pressed={selected}
                              className={`min-h-[46px] h-full flex items-center justify-center rounded-xl border px-3 py-2 text-[11px] font-extrabold leading-snug text-center transition-all active:scale-95 ${
                                selected
                                  ? 'bg-[#090D0A] text-[#B8FF35] dark:bg-[#B8FF35] dark:text-[#090D0A] border-transparent shadow-xs'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[#75E900]/50 hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-[10.5px] font-semibold text-[var(--text-muted)] leading-snug">
                        {leaveMaxCapSource === 'undefined' || leaveMaxCap === null
                          ? t('settlement.leaveCapSourceUndefined')
                          : leaveMaxCapSource === 'custom'
                            ? t('settlement.leaveCapSourceCustom', {
                                cap: formatNumberLocalized(leaveMaxCap, language),
                              })
                            : leaveMaxCapSource === 'legacy'
                              ? t('settlement.leaveCapSourceLegacy', {
                                  cap: formatNumberLocalized(leaveMaxCap, language),
                                })
                              : t('settlement.leaveCapSourceStatutory')}
                      </p>
                    </>
                  );
                })()}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="flex flex-col justify-between">
                  <label
                    htmlFor="settlement-worked-days-total"
                    className="block text-[11px] font-bold text-[var(--text-secondary)] mb-1 leading-snug"
                  >
                    {t('settlement.totalWorkedDaysLabel')}
                  </label>
                  <input
                    id="settlement-worked-days-total"
                    type="number"
                    min="0"
                    value={workedDaysForLeaveInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setAutoSyncLeaveFromTenure(false);
                      setWorkedDaysForLeaveInput(val);
                      syncEarnedLeaveFromInputs(val, takenAnnualLeaveInput, leaveDivisor, leaveMaxCap);
                    }}
                    className="app-input font-extrabold tabular-nums"
                  />
                </div>
                <div className="flex flex-col justify-between">
                  <label
                    htmlFor="settlement-taken-leave-days"
                    className="block text-[11px] font-bold text-[var(--text-secondary)] mb-1 leading-snug"
                  >
                    {t('settlement.takenEarnedLeaveLabel')}
                  </label>
                  <input
                    id="settlement-taken-leave-days"
                    type="number"
                    min="0"
                    step="0.5"
                    value={takenAnnualLeaveInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      hasManualTakenLeaveEditRef.current = true;
                      setTakenAnnualLeaveInput(val);
                      syncEarnedLeaveFromInputs(
                        workedDaysForLeaveInput,
                        val,
                        leaveDivisor,
                        leaveMaxCap
                      );
                    }}
                    className="app-input font-extrabold tabular-nums"
                  />
                </div>
              </div>

              <p className="text-[11px] font-semibold text-[var(--text-muted)] tabular-nums leading-relaxed">
                {t('settlement.earnedLeaveBreakdownNote', {
                  worked: formatNumberLocalized(earnedLeavePreview.presentDays, language),
                  divisor: formatNumberLocalized(earnedLeavePreview.divisor, language),
                  earned: formatNumberLocalized(earnedLeavePreview.grossEarnedDays, language),
                  taken: formatNumberLocalized(earnedLeavePreview.takenDays, language, 1),
                  remaining: formatNumberLocalized(earnedLeavePreview.remainingDays, language, 1),
                })}
                {earnedLeavePreview.cappedAtLimit && earnedLeavePreview.maxCapDays !== null
                  ? ` · ${t('settlement.earnedLeaveCapNote', {
                      cap: formatNumberLocalized(earnedLeavePreview.maxCapDays, language),
                    })}`
                  : earnedLeavePreview.maxCapDays === null
                    ? ` · ${t('settlement.earnedLeaveUncappedNote')}`
                    : ''}
              </p>

              <p className="text-[10.5px] font-semibold text-[var(--text-muted)] leading-snug">
                {autoSyncLeaveFromTenure
                  ? t('settlement.earnedLeaveSourceAutoNote')
                  : t('settlement.earnedLeaveManualOverrideNote', {
                      auto: formatNumberLocalized(earnedLeavePreview.remainingDays, language, 1),
                    })}
              </p>

              {appReconciliation.earnedLeave.refusedLeaveDays > 0 && (
                <p className="text-[11px] font-semibold text-accent-neon leading-relaxed">
                  {t('settlement.earnedLeaveRefusedProtectedNote', {
                    days: formatNumberLocalized(appReconciliation.earnedLeave.refusedLeaveDays, language, 1),
                  })}
                </p>
              )}

              {appReconciliation.earnedLeave.pendingAnnualLeaveDays > 0 && (
                <p className="text-[11px] font-semibold text-[var(--text-secondary)] leading-relaxed">
                  {t('settlement.earnedLeavePendingExcludedNote', {
                    days: formatNumberLocalized(appReconciliation.earnedLeave.pendingAnnualLeaveDays, language, 1),
                  })}
                </p>
              )}

              {result.isValidRange && result.tenure.years < 1 && (
                <p className="text-[11px] font-semibold text-[#C85A00] dark:text-[#FFB36B] leading-relaxed pt-1 border-t border-[var(--border-subtle)]">
                  {t('settlement.earnedLeaveUnder1YearNote')}
                </p>
              )}

              {leaveMaxCap !== null && (Number(earnedLeaveDaysInput) || 0) > leaveMaxCap && (
                <p className="text-[11px] font-semibold text-[var(--text-secondary)] leading-relaxed pt-1 border-t border-[var(--border-subtle)]">
                  {t('settlement.earnedLeaveRefusedOverrideNote', {
                    cap: formatNumberLocalized(leaveMaxCap, language),
                  })}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col justify-between">
                <label
                  htmlFor="settlement-earned-leave"
                  className="block text-[11px] sm:text-xs font-bold text-[var(--text-secondary)] mb-1 leading-snug"
                >
                  {t('settlement.earnedLeaveDaysLabel')}
                </label>
                <input
                  id="settlement-earned-leave"
                  type="number"
                  min="0"
                  step="0.5"
                  value={earnedLeaveDaysInput}
                  onChange={(e) => {
                    setAutoSyncLeaveFromTenure(false);
                    setEarnedLeaveDaysInput(e.target.value);
                  }}
                  className="app-input font-extrabold tabular-nums"
                />
              </div>

              <div className="flex flex-col justify-between">
                <label
                  htmlFor="settlement-pending-days"
                  className="block text-[11px] sm:text-xs font-bold text-[var(--text-secondary)] mb-1 leading-snug"
                >
                  {t('settlement.pendingDaysLabel')}
                </label>
                <input
                  id="settlement-pending-days"
                  type="number"
                  min="0"
                  max="365"
                  step="0.5"
                  value={pendingDaysInput}
                  onChange={(e) => {
                    hasManualDuesEditRef.current = true;
                    setPendingDaysInput(e.target.value);
                  }}
                  className="app-input font-extrabold tabular-nums"
                />
              </div>

              <div className="flex flex-col justify-between">
                <label
                  htmlFor="settlement-pending-ot"
                  className="block text-[11px] sm:text-xs font-bold text-[var(--text-secondary)] mb-1 leading-snug"
                >
                  {t('settlement.pendingOtLabel', {
                    rate: formatCurrencyBDT(effectiveOtRate, language, 2),
                  })}
                </label>
                <input
                  id="settlement-pending-ot"
                  type="number"
                  min="0"
                  step="0.5"
                  value={pendingOtInput}
                  onChange={(e) => {
                    hasManualDuesEditRef.current = true;
                    setPendingOtInput(e.target.value);
                  }}
                  className="app-input font-extrabold tabular-nums"
                />
              </div>

              <div className="flex flex-col justify-between">
                <label
                  htmlFor="settlement-pending-bonus"
                  className="block text-[11px] sm:text-xs font-bold text-[var(--text-secondary)] mb-1 leading-snug"
                >
                  {t('settlement.pendingBonusLabel')}
                </label>
                <input
                  id="settlement-pending-bonus"
                  type="number"
                  min="0"
                  value={pendingBonusInput}
                  onChange={(e) => {
                    hasManualDuesEditRef.current = true;
                    setPendingBonusInput(e.target.value);
                  }}
                  className="app-input font-extrabold tabular-nums"
                />
              </div>

              <div className="flex flex-col justify-between">
                <label
                  htmlFor="settlement-festival-bonus"
                  className="block text-[11px] sm:text-xs font-bold text-[var(--text-secondary)] mb-1 leading-snug"
                >
                  {t('settlement.festivalBonusLabel')}
                </label>
                <input
                  id="settlement-festival-bonus"
                  type="number"
                  min="0"
                  value={festivalBonusInput}
                  onChange={(e) => {
                    hasManualDuesEditRef.current = true;
                    setFestivalBonusInput(e.target.value);
                  }}
                  className="app-input font-extrabold tabular-nums"
                />
              </div>

              <div className="flex flex-col justify-between">
                <label
                  htmlFor="settlement-provident-fund"
                  className="block text-[11px] sm:text-xs font-bold text-[var(--text-secondary)] mb-1 leading-snug"
                >
                  {t('settlement.providentFundLabel')}
                </label>
                <input
                  id="settlement-provident-fund"
                  type="number"
                  min="0"
                  value={providentFundInput}
                  onChange={(e) => {
                    hasManualDuesEditRef.current = true;
                    setProvidentFundInput(e.target.value);
                  }}
                  className="app-input font-extrabold tabular-nums"
                />
              </div>

              <div className="flex flex-col justify-between">
                <label
                  htmlFor="settlement-advance"
                  className="block text-[11px] sm:text-xs font-bold text-[var(--text-secondary)] mb-1 leading-snug"
                >
                  {t('settlement.advanceDeductionLabel')}
                </label>
                <input
                  id="settlement-advance"
                  type="number"
                  min="0"
                  value={advanceInput}
                  onChange={(e) => {
                    hasManualDuesEditRef.current = true;
                    setAdvanceInput(e.target.value);
                  }}
                  className="app-input font-extrabold tabular-nums"
                />
              </div>

              <div className="flex flex-col justify-between">
                <label
                  htmlFor="settlement-other-deduction"
                  className="block text-[11px] sm:text-xs font-bold text-[var(--text-secondary)] mb-1 leading-snug"
                >
                  {t('settlement.otherDeductionLabel')}
                </label>
                <input
                  id="settlement-other-deduction"
                  type="number"
                  min="0"
                  value={otherDeductionInput}
                  onChange={(e) => {
                    hasManualDuesEditRef.current = true;
                    setOtherDeductionInput(e.target.value);
                  }}
                  className="app-input font-extrabold tabular-nums"
                />
              </div>
            </div>
            <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 print:hidden">
              <div className="min-w-0">
                <p className="text-[10.5px] font-bold text-[var(--text-muted)]">
                  {t('settlement.stepFinalBadge')}
                </p>
                <p className="text-xs font-extrabold text-[var(--text-primary)] truncate">
                  {calcPhase === 'calculating' ? (
                    t('settlement.calcInProgressNote')
                  ) : isResultReadyAndFresh ? (
                    <>
                      {t('settlement.calcVerifiedSummary')} ·{' '}
                      <span className="text-accent-neon tabular-nums">
                        {formatCurrencyBDT(displayResult.netSettlement, language, 0)}
                      </span>
                    </>
                  ) : isDirtyAfterCalc ? (
                    t('settlement.inputsModifiedNote')
                  ) : (
                    t('settlement.readyToCalculateTitle')
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={calcPhase === 'calculating'}
                data-calc-phase={isDirtyAfterCalc && calcPhase === 'ready' ? 'dirty' : calcPhase}
                onClick={(e) => {
                  e.stopPropagation();
                  handleCalculateSettlement();
                }}
                className={`relative overflow-hidden inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold whitespace-nowrap shrink-0 transition-all ${
                  calcPhase === 'calculating'
                    ? 'bg-[#090D0A] text-white border border-[#B8FF35]/70 shadow-[0_0_24px_-4px_rgba(184,255,53,0.45)] cursor-wait'
                    : isResultReadyAndFresh
                      ? 'liquid-neon-btn ring-2 ring-[#B8FF35]/45'
                      : 'liquid-neon-btn'
                }`}
              >
                {calcPhase === 'calculating' && (
                  <motion.span
                    key="calc-progress-sweep"
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{
                      duration: prefersReducedMotion ? 0.6 : 6,
                      ease: 'linear',
                    }}
                    className="pointer-events-none absolute inset-0 origin-left bg-gradient-to-r from-[#75E900]/25 via-[#B8FF35]/35 to-[#B8FF35]/20"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10 inline-flex items-center justify-center gap-2">
                  {calcPhase === 'calculating' ? (
                    <>
                      <span
                        className="relative flex h-5 w-5 items-center justify-center shrink-0"
                        aria-hidden="true"
                      >
                        <span className="bh-orbit-ring absolute inset-0 rounded-full border-2 border-transparent border-t-[#B8FF35] border-r-[#75E900]" />
                        <BrandLogo size={12} />
                      </span>
                      <span>{t(`settlement.calculatingStep${calcStageIndex}`)}</span>
                    </>
                  ) : isResultReadyAndFresh ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{t('settlement.calcSuccessBtn')}</span>
                      <ArrowDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    </>
                  ) : (
                    <>
                      <Calculator className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>
                        {committedSnapshot !== null
                          ? t('settlement.recalculateBtn')
                          : t('settlement.calculateBtn')}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    </>
                  )}
                </span>
              </button>
            </div>
          </section>

          {/* Mobile Step 4 -> Final Result Connector */}
          <div className="flex lg:hidden justify-center py-0.5 print:hidden" aria-hidden="true">
            <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[#75E900]/45 bg-[#090D0A] text-[#B8FF35] shadow-xs">
              <ArrowDown className="w-3.5 h-3.5" />
            </span>
          </div>
        </div>

        {/* Right: Live Settlement Hero Result & Legal Safeguard */}
        <div
          id="settlement-result"
          className="scroll-mt-20 lg:col-span-5 space-y-4 lg:sticky lg:top-6 print:static"
        >
          <motion.section
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
            data-result-state={
              calcPhase === 'calculating'
                ? 'calculating'
                : isResultReadyAndFresh
                  ? 'ready'
                  : isDirtyAfterCalc
                    ? 'dirty'
                    : 'idle'
            }
            className={`rounded-3xl glossy-hero text-white [-webkit-print-color-adjust:exact] [print-color-adjust:exact] print:shadow-none ${
              calcPhase === 'calculating' || !isResultReadyAndFresh ? 'p-5 space-y-4' : ''
            } ${activeStep === 5 || isResultReadyAndFresh ? 'ring-2 ring-[#B8FF35]/55' : ''}`}
          >
            <div className="hidden print:block border-b border-white/20 px-5 pt-4 pb-2 text-[11px] text-white/85">
              <p className="font-extrabold text-white">
                {profile.full_name} ({profile.worker_id}) · {companyName}
              </p>
              <p className="mt-0.5 tabular-nums">
                {committedSnapshot?.joinDate ?? joinDate} →{' '}
                {committedSnapshot?.separationDate ?? separationDate} (
                {committedSnapshot?.tenureText ?? tenureText}) ·{' '}
                {t(`settlement.reasons.${committedSnapshot?.reason ?? reason}`)}
              </p>
            </div>

            {calcPhase === 'calculating' ? (
              <div
                role="status"
                aria-live="polite"
                className="relative z-10 py-8 flex flex-col items-center justify-center text-center space-y-4"
              >
                <div className="relative flex h-20 w-20 items-center justify-center">
                  <span
                    className="absolute inset-2 rounded-full bg-[#B8FF35]/25 blur-lg"
                    aria-hidden="true"
                  />
                  <span
                    className="bh-orbit-ring absolute inset-0 rounded-full border-[2.5px] border-transparent border-t-[#B8FF35] border-r-[#75E900]"
                    aria-hidden="true"
                  />
                  <span
                    className="bh-orbit-ring-reverse absolute inset-2 rounded-full border-[1.5px] border-transparent border-b-[#B8FF35]/55 border-l-[#75E900]/40"
                    aria-hidden="true"
                  />
                  <div className="bh-logo-breathe relative z-10 flex items-center justify-center">
                    <BrandLogo size={42} glow />
                  </div>
                </div>

                <div className="space-y-1.5 max-w-xs">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#B8FF35]">
                    {t('settlement.resultHeading')}
                  </p>
                  <p className="text-[11px] font-extrabold text-white/75 tabular-nums">
                    {t('settlement.calcStageProgress', {
                      current: formatNumberLocalized(calcStageIndex, language),
                      total: formatNumberLocalized(5, language),
                    })}
                  </p>
                  <p className="text-sm font-extrabold text-white">
                    {t(`settlement.calculatingStep${calcStageIndex}`)}
                  </p>
                  <p className="text-[11.5px] text-white/70 leading-relaxed">
                    {t('settlement.calcInProgressNote')}
                  </p>
                </div>

                <div
                  className="h-1.5 w-44 overflow-hidden rounded-full bg-white/15"
                  aria-hidden="true"
                >
                  <motion.div
                    key="hero-calc-bar"
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{
                      duration: prefersReducedMotion ? 0.6 : 6,
                      ease: 'linear',
                    }}
                    className="h-full origin-left rounded-full bg-gradient-to-r from-[#75E900] to-[#B8FF35]"
                  />
                </div>
              </div>
            ) : !isResultReadyAndFresh ? (
              <div className="relative z-10 py-3 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#B8FF35]">
                    {t('settlement.resultHeading')}
                  </p>
                  <span className="text-[11px] font-bold text-white/70">
                    {t('settlement.awaitingBadge')}
                  </span>
                </div>

                <div className="flex items-center gap-3.5 pt-1">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#B8FF35]/30 bg-white/5">
                    <BrandLogo size={30} glow />
                  </div>
                  <div className="min-w-0">
                    <p className="text-2xl sm:text-3xl font-extrabold text-white/85 tabular-nums">
                      ৳ — —
                    </p>
                    <p className="text-xs font-semibold text-white/65">
                      {isDirtyAfterCalc
                        ? t('settlement.inputsModifiedNote')
                        : t('settlement.awaitingAmountPlaceholder')}
                    </p>
                  </div>
                </div>

                <p className="rounded-xl border border-white/15 bg-white/8 px-3.5 py-2.5 text-[11.5px] font-medium text-white/80 leading-relaxed">
                  {isDirtyAfterCalc
                    ? t('settlement.staleResultHint')
                    : t('settlement.awaitingHint')}
                </p>

                <button
                  type="button"
                  onClick={() => goToStep(4)}
                  className="w-full min-h-[44px] rounded-2xl border border-[#B8FF35]/45 bg-[#B8FF35]/14 hover:bg-[#B8FF35]/22 px-4 py-2.5 text-xs font-extrabold text-[#B8FF35] flex items-center justify-center gap-2 transition-colors"
                >
                  <Calculator className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t('settlement.goToCalculateBtn')}</span>
                </button>
              </div>
            ) : (
              <SettlementResultCard
                signatureKey={committedSnapshot.signature}
                result={displayResult}
                profile={profile}
                companyName={companyName}
                designationLabel={designationLabel}
                joinDate={committedSnapshot.joinDate}
                separationDate={committedSnapshot.separationDate}
                tenureText={formatServiceTenure(
                  committedSnapshot.joinDate,
                  language,
                  committedSnapshot.separationDate
                )}
                reason={committedSnapshot.reason}
                reasonLabel={t(`settlement.reasons.${committedSnapshot.reason}`)}
                lifetimeStats={committedSnapshot.lifetimeStats}
                language={language}
                onCopySummary={(hidden) => handleCopySummary(hidden)}
                onPrint={() => window.print()}
              />
            )}
          </motion.section>

          {/* 30-Working-Day Legal Payment Deadline & Helpline Safeguard */}
          <section className="rounded-3xl glossy-card p-5 space-y-3 print:hidden">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30">
                <FileCheck2 className="w-4 h-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
                  {t('settlement.deadlineTitle', {
                    days: language === 'bn' ? toBengaliDigits(30) : '30',
                  })}
                </h2>
                <p className="mt-1 text-xs font-medium text-[var(--text-muted)] leading-relaxed">
                  {t('settlement.deadlineBody')}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <Link
                to="/info?tab=helplines"
                className="min-h-[42px] rounded-2xl glossy-subcard px-3 py-2 text-xs font-extrabold text-[var(--text-primary)] hover:border-[#75E900]/50 flex items-center justify-center gap-1.5 transition-colors"
              >
                <PhoneCall className="w-3.5 h-3.5 text-accent-neon shrink-0" aria-hidden="true" />
                <span className="truncate">{t('settlement.difeHelplineBtn')}</span>
              </Link>

              <Link
                to="/info?tab=laws"
                className="min-h-[42px] rounded-2xl glossy-subcard px-3 py-2 text-xs font-extrabold text-[var(--text-primary)] hover:border-[#75E900]/50 flex items-center justify-center gap-1.5 transition-colors"
              >
                <Scale className="w-3.5 h-3.5 text-accent-neon shrink-0" aria-hidden="true" />
                <span className="truncate">{t('settlement.readLawBtn')}</span>
              </Link>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
