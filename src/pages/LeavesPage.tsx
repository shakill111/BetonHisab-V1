import React, { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Edit3,
  FileText,
  Layers,
  Link2,
  Plus,
  Scale,
  ShieldAlert,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { BottomSheet } from '../components/BottomSheet';
import { InfoHintButton } from '../components/InfoHintButton';
import { ModernSelect } from '../components/ModernSelect';
import { useApp } from '../context/AppContext';
import { classifySupabaseError } from '../utils/supabaseMutationHelpers';
import type {
  EstablishmentType,
  HolidayEvent,
  HolidayEventStatus,
  HolidayEventType,
  LeaveAccrualMethod,
  LeaveBalanceAdjustmentType,
  LeaveCategoryRule,
  LeaveDayPortion,
  LeaveRequest,
  LeaveStatus,
  LeaveType,
  WorkerAgeCategory,
} from '../types/rmg';
import {
  countInclusiveDays,
  formatDateLocalized,
  formatNumberLocalized,
  getTodayIsoDate,
  toBengaliDigits,
} from '../utils/dateHelpers';
import { belongsToOwner, buildAlternativeHolidayLinks } from '../utils/fridayDutyEngine';
import {
  calculateAuthoritativeEarnedLeave,
  calculateSegmentedEarnedLeaveAccrual,
  collectEligibleWorkedDatesForEarnedLeave,
  computeAllLeaveBalances,
  computeCarryForwardPlan,
  countLeaveDaysInYear,
  doesLeaveOverlapYear,
  evaluateMaternityEligibility,
  getDefaultAccrualDivisorForEstablishment,
  getHolidayEventTypeBadgeColor,
  getLeaveRecordDayCount,
  getLeaveRecordYear,
  getLeaveRecordYears,
  getStatutoryEarnedLeaveCapOrNull,
  getTodayYearSafe,
  hasLegacyAdultFactoryElDivisorMismatch,
  isStatutoryEarnedLeaveCapDefined,
  resolveEarnedLeaveCapDraftForPolicy,
  resolveEarnedLeaveCapForSave,
  resolveEffectiveLeaveRules,
  validateHolidayEvent,
  validateLeaveApplication,
} from '../utils/leaveHolidayEngine';
import type { CarryForwardPlan } from '../utils/leaveHolidayEngine';
import { getLeaveCategoryTheme } from '../utils/leaveTheme';

type ActiveTab = 'leaves' | 'holidays' | 'rules';

const ALL_LEAVE_STATUSES: LeaveStatus[] = [
  'draft',
  'pending',
  'approved',
  'taken',
  'partially_taken',
  'rejected',
  'cancelled',
];

const HOLIDAY_EVENT_TYPES: HolidayEventType[] = [
  'government_holiday',
  'festival_holiday',
  'factory_declared_holiday',
  'weekly_off_override',
  'compensatory_weekly_holiday',
  'alternative_holiday',
];

const ESTABLISHMENT_TYPES: EstablishmentType[] = [
  'factory',
  'commercial_industrial',
  'shop',
  'road_transport',
  'tea_plantation',
  'newspaper',
  'custom',
];

const ADJUSTMENT_TYPES: LeaveBalanceAdjustmentType[] = [
  'opening_balance',
  'carry_forward',
  'manual_adjustment',
  'refused_leave_adjustment',
  'encashment',
];

const ACCRUAL_METHODS: LeaveAccrualMethod[] = [
  'fixed_annual',
  'per_workday',
  'per_service_period',
  'manual',
  'company_defined',
];

function getStatusPillClass(status: LeaveStatus): string {
  switch (status) {
    case 'approved':
    case 'taken':
      return 'border-[#B8FF35]/45 bg-[#090D0A] text-[#B8FF35] dark:border-[#B8FF35]/65 dark:bg-[#B8FF35]/18';
    case 'partially_taken':
      return 'border-[#0EA5E9]/55 bg-[#0EA5E9]/15 text-[#0369A1] dark:text-[#7DD3FC]';
    case 'pending':
      return 'border-[#FF8A24]/60 bg-[#FF8A24]/15 text-[#C85A00] dark:text-[#FF8A24]';
    case 'rejected':
      return 'border-[#FF4545]/60 bg-[#FF4545]/14 text-[#FF4545]';
    case 'cancelled':
      return 'border-[var(--border-strong)] bg-[var(--bg-surface-2)] text-[var(--text-muted)] line-through';
    case 'draft':
    default:
      return 'border-[var(--border-strong)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]';
  }
}

function getStatusFilterButtonClass(
  status: 'all' | LeaveStatus,
  isActive: boolean
): string {
  if (!isActive) {
    return 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]';
  }
  switch (status) {
    case 'all':
      return 'border-[#090D0A] bg-[#090D0A] text-[#B8FF35] dark:border-[#B8FF35] dark:bg-[#B8FF35] dark:text-[#090D0A] shadow-sm';
    case 'draft':
      return 'border-[#475569] bg-[#475569] text-white dark:border-[#94A3B8] dark:bg-[#64748B] dark:text-white shadow-sm';
    case 'pending':
      return 'border-[#EA580C] bg-[#F97316] text-white shadow-sm';
    case 'approved':
      return 'border-[#059669] bg-[#10B981] text-white shadow-sm';
    case 'taken':
      return 'border-[#0D9488] bg-[#14B8A6] text-white shadow-sm';
    case 'partially_taken':
      return 'border-[#0284C7] bg-[#0EA5E9] text-white shadow-sm';
    case 'rejected':
      return 'border-[#DC2626] bg-[#EF4444] text-white shadow-sm';
    case 'cancelled':
      return 'border-[#7C3AED] bg-[#8B5CF6] text-white shadow-sm';
  }
}

export const LeavesPage: React.FC = () => {
  const { t } = useTranslation();
  const {
    user,
    language,
    profile,
    attendance,
    overtime,
    leaves,
    holidayEvents,
    leaveRules,
    leaveAdjustments,
    leavePolicy,
    submitLeaveRequest,
    updateLeaveRecord,
    cancelLeaveRequest,
    deleteLeaveRecord,
    updateLeaveStatus,
    upsertHolidayEvent,
    deleteHolidayEvent,
    saveLeaveRule,
    deleteLeaveRule,
    addLeaveAdjustment,
    deleteLeaveAdjustment,
    updateLeavePolicy,
  } = useApp();

  const todayIso = getTodayIsoDate();
  const currentYear = getTodayYearSafe();
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [activeTab, setActiveTab] = useState<ActiveTab>('leaves');
  const [statusFilter, setStatusFilter] = useState<'all' | LeaveStatus>('all');
  const [busy, setBusy] = useState(false);

  // Leave form sheet state
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingLeave, setEditingLeave] = useState<LeaveRequest | null>(null);
  const [leaveType, setLeaveType] = useState<LeaveType>('casual');
  const [customCategoryId, setCustomCategoryId] = useState<string | null>(null);
  const [startDate, setStartDate] = useState(todayIso);
  const [endDate, setEndDate] = useState(todayIso);
  const [dayPortion, setDayPortion] = useState<LeaveDayPortion>('full_day');
  const [leaveStatus, setLeaveStatus] = useState<LeaveStatus>('pending');
  const [supportingDocRef, setSupportingDocRef] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [warningNotice, setWarningNotice] = useState('');

  // Holiday form sheet state
  const [holidaySheetOpen, setHolidaySheetOpen] = useState(false);
  const [editingHoliday, setEditingHoliday] = useState<HolidayEvent | null>(null);
  const [holidayDate, setHolidayDate] = useState(todayIso);
  const [holidayNameEn, setHolidayNameEn] = useState('');
  const [holidayNameBn, setHolidayNameBn] = useState('');
  const [holidayType, setHolidayType] = useState<HolidayEventType>('government_holiday');
  const [holidayIsPaid, setHolidayIsPaid] = useState(true);
  const [holidaySourceRef, setHolidaySourceRef] = useState('');
  const [holidayNote, setHolidayNote] = useState('');
  const [holidayLinkedDate, setHolidayLinkedDate] = useState('');
  const [holidayStatus, setHolidayStatus] = useState<HolidayEventStatus>('active');
  const [holidayError, setHolidayError] = useState('');

  // Adjustment sheet state
  const [adjSheetOpen, setAdjSheetOpen] = useState(false);
  const [adjLeaveType, setAdjLeaveType] = useState<LeaveType>('annual');
  const [adjCustomCatId, setAdjCustomCatId] = useState<string | null>(null);
  const [adjType, setAdjType] = useState<LeaveBalanceAdjustmentType>('opening_balance');
  const [adjDays, setAdjDays] = useState('0');
  const [adjReason, setAdjReason] = useState('');
  const [adjEffectiveDate, setAdjEffectiveDate] = useState(todayIso);
  const [adjError, setAdjError] = useState('');

  // Rule editor sheet state
  const [ruleSheetOpen, setRuleSheetOpen] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [ruleLeaveType, setRuleLeaveType] = useState<LeaveType>('custom');
  const [ruleLabelEn, setRuleLabelEn] = useState('');
  const [ruleLabelBn, setRuleLabelBn] = useState('');
  const [ruleIsPaid, setRuleIsPaid] = useState(true);
  const [ruleEntitlement, setRuleEntitlement] = useState('5');
  const [ruleAccrualMethod, setRuleAccrualMethod] = useState<LeaveAccrualMethod>('fixed_annual');
  const [ruleAccrualRate, setRuleAccrualRate] = useState('5');
  const [ruleMinMonths, setRuleMinMonths] = useState('0');
  const [ruleCarryForward, setRuleCarryForward] = useState(false);
  const [ruleMaxAccum, setRuleMaxAccum] = useState('10');
  const [ruleEncashable, setRuleEncashable] = useState(false);
  const [ruleMedicalDoc, setRuleMedicalDoc] = useState(false);
  const [rulePartialDay, setRulePartialDay] = useState(true);
  const [ruleEffectiveFrom, setRuleEffectiveFrom] = useState(`${selectedYear}-01-01`);
  const [ruleActive, setRuleActive] = useState(true);
  const [ruleError, setRuleError] = useState('');

  // Policy draft state
  const initialAgeCategory: WorkerAgeCategory =
    leavePolicy.worker_age_category === 'adolescent' ? 'adolescent' : 'adult';
  const initialCapDraft = resolveEarnedLeaveCapDraftForPolicy({
    establishmentType: leavePolicy.establishment_type,
    ageCategory: initialAgeCategory,
    currentCapInput: leavePolicy.earned_leave_max_cap,
    currentCapIsCustom: leavePolicy.earned_leave_max_cap_is_custom,
    mode: 'hydrate',
  });
  const [policyEst, setPolicyEst] = useState<EstablishmentType>(leavePolicy.establishment_type);
  const [policyAgeCategory, setPolicyAgeCategory] = useState<WorkerAgeCategory>(initialAgeCategory);
  const [policyWeeklyOff, setPolicyWeeklyOff] = useState<number>(leavePolicy.weekly_off_day);
  const [policyDivisor, setPolicyDivisor] = useState<string>(String(leavePolicy.earned_leave_divisor));
  const [policyCap, setPolicyCap] = useState<string>(initialCapDraft.capInput);
  const [policyDivisorIsCustom, setPolicyDivisorIsCustom] = useState<boolean | null | undefined>(
    leavePolicy.earned_leave_divisor_is_custom
  );
  const [policyCapIsCustom, setPolicyCapIsCustom] = useState<boolean | null | undefined>(
    initialCapDraft.capIsCustom
  );
  const [policyMaternityDays, setPolicyMaternityDays] = useState<string>(
    String(leavePolicy.maternity_entitlement_days)
  );
  const [policyFestivalDays, setPolicyFestivalDays] = useState<string>(
    String(leavePolicy.festival_holiday_entitlement_days)
  );
  const [policyReservePending, setPolicyReservePending] = useState<boolean>(
    leavePolicy.reserve_pending_balance
  );
  const [policyAllowOverlap, setPolicyAllowOverlap] = useState<boolean>(
    leavePolicy.allow_intentional_overlap
  );

  // Keep policy draft form synced when persisted leavePolicy hydrates or switches account
  React.useEffect(() => {
    const nextAge: WorkerAgeCategory =
      leavePolicy.worker_age_category === 'adolescent' ? 'adolescent' : 'adult';
    const hydratedCap = resolveEarnedLeaveCapDraftForPolicy({
      establishmentType: leavePolicy.establishment_type,
      ageCategory: nextAge,
      currentCapInput: leavePolicy.earned_leave_max_cap,
      currentCapIsCustom: leavePolicy.earned_leave_max_cap_is_custom,
      mode: 'hydrate',
    });
    setPolicyEst(leavePolicy.establishment_type);
    setPolicyAgeCategory(
      leavePolicy.worker_age_category === 'adolescent' ? 'adolescent' : 'adult'
    );
    setPolicyWeeklyOff(leavePolicy.weekly_off_day);
    setPolicyDivisor(String(leavePolicy.earned_leave_divisor));
    setPolicyCap(hydratedCap.capInput);
    setPolicyDivisorIsCustom(leavePolicy.earned_leave_divisor_is_custom);
    setPolicyCapIsCustom(hydratedCap.capIsCustom);
    setPolicyMaternityDays(String(leavePolicy.maternity_entitlement_days));
    setPolicyFestivalDays(String(leavePolicy.festival_holiday_entitlement_days));
    setPolicyReservePending(leavePolicy.reserve_pending_balance);
    setPolicyAllowOverlap(leavePolicy.allow_intentional_overlap);
  }, [leavePolicy]);

  const ownerUserId = user?.id ?? profile.id;

  const ruleReferenceDateForYear = useMemo(
    () => (selectedYear === currentYear ? todayIso : `${selectedYear}-12-31`),
    [currentYear, selectedYear, todayIso]
  );

  // Never count unworked future dates when browsing a future calendar year.
  const attendanceAsOfDateForYear = useMemo(
    () => (selectedYear < currentYear ? `${selectedYear}-12-31` : todayIso),
    [currentYear, selectedYear, todayIso]
  );

  const effectiveRules = useMemo(
    () =>
      resolveEffectiveLeaveRules({
        year: selectedYear,
        policy: leavePolicy,
        customRules: leaveRules,
        referenceDateIso: ruleReferenceDateForYear,
      }),
    [selectedYear, leavePolicy, leaveRules, ruleReferenceDateForYear]
  );

  const balances = useMemo(
    () =>
      computeAllLeaveBalances({
        rules: effectiveRules,
        year: selectedYear,
        leaves,
        adjustments: leaveAdjustments,
        attendance,
        overtime,
        holidayEvents,
        policy: leavePolicy,
        joinDate: profile.join_date,
        asOfDate: attendanceAsOfDateForYear,
        ownerUserId,
      }),
    [
      effectiveRules,
      selectedYear,
      leaves,
      leaveAdjustments,
      attendance,
      overtime,
      holidayEvents,
      leavePolicy,
      profile.join_date,
      attendanceAsOfDateForYear,
      ownerUserId,
    ]
  );

  const eligibleWorkedDates = useMemo(
    () =>
      collectEligibleWorkedDatesForEarnedLeave({
        attendance,
        overtime,
        leaves,
        holidayEvents,
        joinDate: profile.join_date,
        asOfDate: attendanceAsOfDateForYear,
        weeklyOffDay: leavePolicy.weekly_off_day,
        ownerUserId,
      }),
    [
      attendance,
      overtime,
      leaves,
      holidayEvents,
      profile.join_date,
      attendanceAsOfDateForYear,
      leavePolicy.weekly_off_day,
      ownerUserId,
    ]
  );

  const eligibleWorkedDays = eligibleWorkedDates.length;

  const annualRule = useMemo(
    () => effectiveRules.find((r) => r.leave_type === 'annual') ?? null,
    [effectiveRules]
  );

  const annualBalance = useMemo(
    () => balances.find((b) => b.leave_type === 'annual') ?? null,
    [balances]
  );

  const authoritativeEl = useMemo(() => {
    const annualAdjs = leaveAdjustments.filter(
      (a) =>
        belongsToOwner(a.user_id, ownerUserId) &&
        a.leave_year === selectedYear &&
        a.leave_type === 'annual'
    );
    const estType = leavePolicy.establishment_type ?? 'factory';
    const ageCat = leavePolicy.worker_age_category ?? 'adult';
    const isCustomDivisor = leavePolicy.earned_leave_divisor_is_custom === true;
    const isLegacyDivisor =
      (leavePolicy.earned_leave_divisor_is_custom === null ||
        leavePolicy.earned_leave_divisor_is_custom === undefined) &&
      typeof leavePolicy.earned_leave_divisor === 'number' &&
      leavePolicy.earned_leave_divisor > 0;
    const customDivisorOverride =
      isCustomDivisor || isLegacyDivisor
        ? leavePolicy.earned_leave_divisor
        : null;
    const segmentedAccrual = calculateSegmentedEarnedLeaveAccrual({
      eligibleWorkedDates,
      establishmentType: estType,
      ageCategory: ageCat,
      customDivisor: customDivisorOverride,
    });
    const resolvedCap: number | null =
      leavePolicy.earned_leave_max_cap_is_custom === false
        ? getStatutoryEarnedLeaveCapOrNull(estType, ageCat)
        : annualRule?.max_accumulation && annualRule.max_accumulation > 0
          ? annualRule.max_accumulation
          : leavePolicy.earned_leave_max_cap && leavePolicy.earned_leave_max_cap > 0
            ? leavePolicy.earned_leave_max_cap
            : getStatutoryEarnedLeaveCapOrNull(estType, ageCat);

    return calculateAuthoritativeEarnedLeave({
      joinDate: profile.join_date,
      asOfDate: attendanceAsOfDateForYear,
      eligibleWorkedDays,
      divisor: annualRule?.accrual_rate || leavePolicy.earned_leave_divisor || 18,
      maxAccumulationCap: resolvedCap,
      minServiceMonths: annualRule?.min_service_months ?? 12,
      openingBalance: annualAdjs
        .filter((a) => a.adjustment_type === 'opening_balance')
        .reduce((s, a) => s + a.days, 0),
      carryForwardDays: annualAdjs
        .filter((a) => a.adjustment_type === 'carry_forward')
        .reduce((s, a) => s + a.days, 0),
      manualAdjustments: annualAdjs
        .filter((a) => a.adjustment_type === 'manual_adjustment')
        .reduce((s, a) => s + a.days, 0),
      refusedLeaveAdjustments: annualAdjs
        .filter((a) => a.adjustment_type === 'refused_leave_adjustment')
        .reduce((s, a) => s + Math.max(0, a.days), 0),
      usedDays: (annualBalance?.used_leave ?? 0) + (annualBalance?.reserved_pending_leave ?? 0),
      encashedDays: annualBalance?.encashment ?? 0,
      encashmentEligible: annualRule?.encashment_eligible ?? true,
      grossAccruedDaysOverride: segmentedAccrual.grossAccruedDays,
      segmentedAccrual,
    });
  }, [
    leaveAdjustments,
    ownerUserId,
    selectedYear,
    profile.join_date,
    attendanceAsOfDateForYear,
    eligibleWorkedDates,
    eligibleWorkedDays,
    annualRule,
    leavePolicy.establishment_type,
    leavePolicy.worker_age_category,
    leavePolicy.earned_leave_divisor,
    leavePolicy.earned_leave_divisor_is_custom,
    leavePolicy.earned_leave_max_cap,
    leavePolicy.earned_leave_max_cap_is_custom,
    annualBalance,
  ]);

  const maternityCheck = useMemo(
    () =>
      evaluateMaternityEligibility({
        joinDate: profile.join_date,
        referenceDate: startDate || todayIso,
        gender: profile.gender,
        minServiceMonths: 6,
      }),
    [profile.join_date, profile.gender, startDate, todayIso]
  );

  const ownedAttendance = useMemo(
    () => attendance.filter((a) => belongsToOwner(a.user_id, ownerUserId)),
    [attendance, ownerUserId]
  );

  const altHolidayLinks = useMemo(
    () => buildAlternativeHolidayLinks(ownedAttendance, todayIso),
    [ownedAttendance, todayIso]
  );

  const yearLeaves = useMemo(
    () =>
      leaves
        .filter((lv) => belongsToOwner(lv.user_id, ownerUserId))
        .filter((lv) => doesLeaveOverlapYear(lv, selectedYear))
        .filter((lv) => statusFilter === 'all' || lv.status === statusFilter),
    [leaves, ownerUserId, selectedYear, statusFilter]
  );

  const yearHolidays = useMemo(
    () =>
      holidayEvents
        .filter((h) => belongsToOwner(h.user_id, ownerUserId))
        .filter((h) => h.effective_year === selectedYear || h.date.startsWith(String(selectedYear)))
        .sort((a, b) => a.date.localeCompare(b.date)),
    [holidayEvents, ownerUserId, selectedYear]
  );

  const yearAdjustments = useMemo(
    () =>
      leaveAdjustments.filter(
        (a) => belongsToOwner(a.user_id, ownerUserId) && a.leave_year === selectedYear
      ),
    [leaveAdjustments, ownerUserId, selectedYear]
  );

  const carryForwardPlans = useMemo(
    () =>
      effectiveRules
        .map((rule) => {
          const snap = balances.find((b) =>
            rule.leave_type === 'custom'
              ? b.custom_category_id === rule.id
              : b.leave_type === rule.leave_type
          );
          if (!snap || !rule.carry_forward_allowed) return null;
          const plan = computeCarryForwardPlan({
            rule,
            fromYearSnapshot: snap,
            existingAdjustments: leaveAdjustments,
            ownerUserId,
          });
          if (!plan.eligible || plan.totalCarryForward <= 0) return null;
          return { rule, plan };
        })
        .filter((item): item is { rule: LeaveCategoryRule; plan: CarryForwardPlan } => item !== null),
    [effectiveRules, balances, leaveAdjustments, ownerUserId]
  );

  const yearOptions = useMemo(() => {
    const years = new Set<number>([currentYear - 1, currentYear, currentYear + 1]);
    for (const lv of leaves) {
      if (belongsToOwner(lv.user_id, ownerUserId)) {
        for (const y of getLeaveRecordYears(lv)) years.add(y);
      }
    }
    for (const h of holidayEvents) {
      if (belongsToOwner(h.user_id, ownerUserId)) years.add(h.effective_year);
    }
    for (const adj of leaveAdjustments) {
      if (belongsToOwner(adj.user_id, ownerUserId) && Number.isInteger(adj.leave_year)) {
        years.add(adj.leave_year);
      }
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [currentYear, leaves, holidayEvents, leaveAdjustments, ownerUserId]);

  const getRuleLabel = (rule: { leave_type: LeaveType; label_en: string; label_bn: string }) =>
    language === 'bn' ? rule.label_bn || rule.label_en : rule.label_en || rule.label_bn;

  const getLeaveDisplayName = (lv: Pick<LeaveRequest, 'leave_type' | 'custom_category_id'>) => {
    const found =
      lv.leave_type === 'custom' && lv.custom_category_id
        ? effectiveRules.find((r) => r.id === lv.custom_category_id)
        : effectiveRules.find((r) => r.leave_type === lv.leave_type);
    if (found) return getRuleLabel(found);
    return t(`leaves.${lv.leave_type}`);
  };

  const weekdayName = (day: number) => t(`leaves.weekday_${day}`);

  const openNewLeaveSheet = () => {
    setEditingLeave(null);
    setLeaveType('casual');
    setCustomCategoryId(null);
    setStartDate(todayIso);
    setEndDate(todayIso);
    setDayPortion('full_day');
    setLeaveStatus('pending');
    setSupportingDocRef('');
    setReason('');
    setError('');
    setWarningNotice('');
    setSheetOpen(true);
  };

  const openEditLeaveSheet = (lv: LeaveRequest) => {
    setEditingLeave(lv);
    setLeaveType(lv.leave_type);
    setCustomCategoryId(lv.custom_category_id ?? null);
    setStartDate(lv.start_date);
    setEndDate(lv.end_date);
    setDayPortion(lv.day_portion ?? 'full_day');
    setLeaveStatus(lv.status);
    setSupportingDocRef(lv.supporting_doc_ref ?? '');
    setReason(lv.reason);
    setError('');
    setWarningNotice('');
    setSheetOpen(true);
  };

  const handleApplyOrUpdateLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setWarningNotice('');

    const effectiveDayPortion: LeaveDayPortion = singleDaySelected ? dayPortion : 'full_day';

    const validation = validateLeaveApplication({
      editingId: editingLeave?.id ?? null,
      leaveType,
      customCategoryId,
      startDate,
      endDate,
      dayPortion: effectiveDayPortion,
      status: leaveStatus,
      reason,
      rules: effectiveRules,
      balances,
      existingLeaves: leaves,
      attendance,
      allowIntentionalOverlap: leavePolicy.allow_intentional_overlap,
      reservePendingBalance: leavePolicy.reserve_pending_balance,
      ownerUserId,
    });

    if (!validation.valid) {
      setError(t(`leaves.err_${validation.errors[0]}`));
      return;
    }
    const warningText =
      validation.warnings.length > 0
        ? validation.warnings.map((w) => t(`leaves.warn_${w}`)).join(' · ')
        : '';
    if (warningText) {
      setWarningNotice(warningText);
    }

    if (busy) return;
    setBusy(true);
    try {
      if (editingLeave) {
        await updateLeaveRecord(editingLeave.id, {
          leaveType,
          customCategoryId,
          startDate,
          endDate,
          dayPortion: effectiveDayPortion,
          status: leaveStatus,
          supportingDocRef,
          reason,
        });
        toast.success(t('leaves.updatedToast'));
      } else {
        await submitLeaveRequest({
          leaveType,
          customCategoryId,
          startDate,
          endDate,
          dayPortion: effectiveDayPortion,
          status: leaveStatus,
          supportingDocRef,
          reason,
          leaveYear: getLeaveRecordYear({ start_date: startDate }),
        });
        toast.success(t('leaves.submittedToast'));
      }
      if (warningText) {
        toast(warningText, { id: 'leave-validation-warning', duration: 5000 });
      }
      setSheetOpen(false);
      setEditingLeave(null);
    } catch (err) {
      const classified = classifySupabaseError(err, 'Save failed', 'leaves.saveFailedToast');
      setError(t(classified.i18nKey));
      toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
    } finally {
      setBusy(false);
    }
  };

  const handleApplyCarryForward = async (plan: CarryForwardPlan) => {
    if (busy || !plan.eligible || plan.alreadyCarriedForward) return;
    if (plan.deltaCarryForward <= 0 && plan.deltaRefusedLeave <= 0) return;
    setBusy(true);
    try {
      const effectiveDate = `${plan.toYear}-01-01`;
      if (plan.deltaCarryForward > 0) {
        await addLeaveAdjustment({
          leave_type: plan.leaveType,
          custom_category_id: plan.customCategoryId,
          leave_year: plan.toYear,
          adjustment_type: 'carry_forward',
          days: plan.deltaCarryForward,
          reason: `Carry-forward from ${plan.fromYear} to ${plan.toYear}`,
          effective_date: effectiveDate,
        });
      }
      if (plan.deltaRefusedLeave > 0) {
        await addLeaveAdjustment({
          leave_type: plan.leaveType,
          custom_category_id: plan.customCategoryId,
          leave_year: plan.toYear,
          adjustment_type: 'refused_leave_adjustment',
          days: plan.deltaRefusedLeave,
          reason: `BLA Sec. 117(7) protected refused leave carried from ${plan.fromYear}`,
          effective_date: effectiveDate,
        });
      }
      toast.success(
        t('leaves.carryForwardAppliedToast', {
          nextYear: language === 'bn' ? toBengaliDigits(String(plan.toYear)) : String(plan.toYear),
        })
      );
    } catch (err) {
      const classified = classifySupabaseError(err, 'Save failed', 'leaves.saveFailedToast');
      toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (lv: LeaveRequest, nextStatus: LeaveStatus) => {
    if (busy || lv.status === nextStatus) return;
    setBusy(true);
    try {
      await updateLeaveStatus(lv.id, nextStatus);
      toast.success(t('leaves.statusUpdatedToast'));
    } catch (err) {
      const classified = classifySupabaseError(err, 'Save failed', 'leaves.saveFailedToast');
      toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
    } finally {
      setBusy(false);
    }
  };

  const handleSoftCancel = async (lv: LeaveRequest) => {
    if (busy) return;
    setBusy(true);
    try {
      await cancelLeaveRequest(lv.id);
      toast.success(t('leaves.cancelledToast'));
    } catch (err) {
      const classified = classifySupabaseError(err, 'Save failed', 'leaves.saveFailedToast');
      toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
    } finally {
      setBusy(false);
    }
  };

  const handleHardDeleteLeave = async (lv: LeaveRequest) => {
    if (busy) return;
    setBusy(true);
    try {
      await deleteLeaveRecord(lv.id);
      toast.success(t('leaves.deletedToast'));
    } catch (err) {
      const classified = classifySupabaseError(err, 'Delete failed', 'common.deleteFailed');
      toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
    } finally {
      setBusy(false);
    }
  };

  const openNewHolidaySheet = () => {
    setEditingHoliday(null);
    setHolidayDate(todayIso);
    setHolidayNameEn('');
    setHolidayNameBn('');
    setHolidayType('government_holiday');
    setHolidayIsPaid(true);
    setHolidaySourceRef('');
    setHolidayNote('');
    setHolidayLinkedDate('');
    setHolidayStatus('active');
    setHolidayError('');
    setHolidaySheetOpen(true);
  };

  const openEditHolidaySheet = (h: HolidayEvent) => {
    setEditingHoliday(h);
    setHolidayDate(h.date);
    setHolidayNameEn(h.name_en);
    setHolidayNameBn(h.name_bn);
    setHolidayType(h.event_type);
    setHolidayIsPaid(h.is_paid);
    setHolidaySourceRef(h.source_ref ?? '');
    setHolidayNote(h.note ?? '');
    setHolidayLinkedDate(h.linked_duty_date ?? '');
    setHolidayStatus(h.status);
    setHolidayError('');
    setHolidaySheetOpen(true);
  };

  const handleSaveHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    setHolidayError('');
    const eventYear = Number(holidayDate.slice(0, 4)) || selectedYear;
    const candidate = {
      date: holidayDate,
      name_en: holidayNameEn.trim(),
      name_bn: holidayNameBn.trim(),
      event_type: holidayType,
      is_paid: holidayIsPaid,
      source_ref: holidaySourceRef.trim(),
      effective_year: eventYear,
      note: holidayNote.trim(),
      linked_duty_date:
        holidayType === 'compensatory_weekly_holiday' && holidayLinkedDate
          ? holidayLinkedDate
          : null,
      status: holidayStatus,
    };
    const check = validateHolidayEvent({
      editingId: editingHoliday?.id ?? null,
      event: candidate,
      existingEvents: holidayEvents,
      ownerUserId,
    });
    if (!check.valid) {
      setHolidayError(t(`leaves.holidayErr_${check.error}`));
      return;
    }

    if (busy) return;
    setBusy(true);
    try {
      await upsertHolidayEvent({
        ...candidate,
        ...(editingHoliday ? { id: editingHoliday.id } : {}),
      });
      toast.success(t('leaves.holidaySavedToast'));
      setHolidaySheetOpen(false);
    } catch (err) {
      const classified = classifySupabaseError(err, 'Save failed', 'leaves.saveFailedToast');
      setHolidayError(t(classified.i18nKey));
      toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteHoliday = async (eventId: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await deleteHolidayEvent(eventId);
      toast.success(t('leaves.holidayDeletedToast'));
    } catch (err) {
      const classified = classifySupabaseError(err, 'Delete failed', 'common.deleteFailed');
      toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
    } finally {
      setBusy(false);
    }
  };

  const handleSavePolicy = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const resolvedCapSave = resolveEarnedLeaveCapForSave({
        establishmentType: policyEst,
        ageCategory: policyAgeCategory,
        capInput: policyCap,
        capIsCustom: policyCapIsCustom,
        existingStoredCap: leavePolicy.earned_leave_max_cap,
      });
      await updateLeavePolicy({
        establishment_type: policyEst,
        worker_age_category: policyAgeCategory,
        weekly_off_day: policyWeeklyOff,
        earned_leave_divisor: Math.max(1, Number(policyDivisor) || 18),
        earned_leave_max_cap: resolvedCapSave.dbMaxCap,
        earned_leave_divisor_is_custom: policyDivisorIsCustom,
        earned_leave_max_cap_is_custom: resolvedCapSave.capIsCustom,
        maternity_entitlement_days: Math.max(1, Number(policyMaternityDays) || 120),
        festival_holiday_entitlement_days: Math.max(0, Number(policyFestivalDays) || 13),
        reserve_pending_balance: policyReservePending,
        allow_intentional_overlap: policyAllowOverlap,
      });
      toast.success(t('leaves.policySavedToast'));
    } catch (err) {
      const classified = classifySupabaseError(err, 'Save failed', 'leaves.saveFailedToast');
      toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
    } finally {
      setBusy(false);
    }
  };

  const handleAddAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setAdjError('');
    const daysNum = Number(adjDays);
    if (!Number.isFinite(daysNum) || daysNum === 0) {
      setAdjError(t('leaves.adjDaysInvalid'));
      return;
    }
    if (!adjReason.trim()) {
      setAdjError(t('leaves.reasonRequired'));
      return;
    }
    setBusy(true);
    try {
      await addLeaveAdjustment({
        leave_type: adjLeaveType,
        custom_category_id: adjLeaveType === 'custom' ? adjCustomCatId : null,
        leave_year: selectedYear,
        adjustment_type: adjType,
        days: Math.round(daysNum * 100) / 100,
        reason: adjReason.trim(),
        effective_date: adjEffectiveDate,
      });
      toast.success(t('leaves.adjSavedToast'));
      setAdjReason('');
      setAdjDays('0');
      setAdjSheetOpen(false);
    } catch (err) {
      const classified = classifySupabaseError(err, 'Save failed', 'leaves.saveFailedToast');
      setAdjError(t(classified.i18nKey));
      toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
    } finally {
      setBusy(false);
    }
  };

  const openNewCustomRuleSheet = () => {
    setEditingRuleId(null);
    setRuleLeaveType('custom');
    setRuleLabelEn('');
    setRuleLabelBn('');
    setRuleIsPaid(true);
    setRuleEntitlement('5');
    setRuleAccrualMethod('fixed_annual');
    setRuleAccrualRate('5');
    setRuleMinMonths('0');
    setRuleCarryForward(false);
    setRuleMaxAccum('10');
    setRuleEncashable(false);
    setRuleMedicalDoc(false);
    setRulePartialDay(true);
    setRuleEffectiveFrom(`${selectedYear}-01-01`);
    setRuleActive(true);
    setRuleError('');
    setRuleSheetOpen(true);
  };

  const openEditRuleSheet = (r: LeaveCategoryRule) => {
    setEditingRuleId(r.id);
    setRuleLeaveType(r.leave_type);
    setRuleLabelEn(r.label_en);
    setRuleLabelBn(r.label_bn);
    setRuleIsPaid(r.is_paid);
    setRuleEntitlement(String(r.annual_entitlement));
    setRuleAccrualMethod(r.accrual_method);
    setRuleAccrualRate(String(r.accrual_rate));
    setRuleMinMonths(String(r.min_service_months));
    setRuleCarryForward(r.carry_forward_allowed);
    setRuleMaxAccum(String(r.max_accumulation));
    setRuleEncashable(r.encashment_eligible);
    setRuleMedicalDoc(r.requires_medical_doc);
    setRulePartialDay(r.partial_day_allowed);
    setRuleEffectiveFrom(r.effective_from);
    setRuleActive(r.is_active);
    setRuleError('');
    setRuleSheetOpen(true);
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setRuleError('');
    if (!ruleLabelEn.trim() && !ruleLabelBn.trim()) {
      setRuleError(t('leaves.ruleNameRequired'));
      return;
    }
    const id = editingRuleId ?? `custom-${Date.now()}`;
    const existing = leaveRules.find((r) => r.id === id);
    const rule: LeaveCategoryRule = {
      id,
      leave_type: ruleLeaveType,
      label_en: ruleLabelEn.trim() || ruleLabelBn.trim(),
      label_bn: ruleLabelBn.trim() || ruleLabelEn.trim(),
      source_type: existing?.source_type ?? 'company_policy',
      is_paid: ruleIsPaid,
      annual_entitlement: Math.max(0, Number(ruleEntitlement) || 0),
      accrual_method: ruleAccrualMethod,
      accrual_rate: Math.max(0, Number(ruleAccrualRate) || 0),
      min_service_months: Math.max(0, Number(ruleMinMonths) || 0),
      carry_forward_allowed: ruleCarryForward,
      max_accumulation: Math.max(0, Number(ruleMaxAccum) || 0),
      encashment_eligible: ruleEncashable,
      requires_medical_doc: ruleMedicalDoc,
      partial_day_allowed: rulePartialDay,
      effective_from: ruleEffectiveFrom || `${selectedYear}-01-01`,
      effective_to: null,
      is_active: ruleActive,
      establishment_types: [leavePolicy.establishment_type],
      legal_source: existing?.legal_source ?? 'Company Policy',
      legal_section: existing?.legal_section ?? 'N/A',
      verification_status: existing?.verification_status ?? 'company_policy',
      verification_note_en: existing?.verification_note_en ?? '',
      verification_note_bn: existing?.verification_note_bn ?? '',
    };

    if (busy) return;
    setBusy(true);
    try {
      await saveLeaveRule(rule);
      toast.success(t('leaves.ruleSavedToast'));
      setRuleSheetOpen(false);
    } catch (err) {
      const classified = classifySupabaseError(err, 'Save failed', 'leaves.saveFailedToast');
      setRuleError(t(classified.i18nKey));
      toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
    } finally {
      setBusy(false);
    }
  };

  const singleDaySelected = startDate && endDate && startDate === endDate;

  const balanceCards = useMemo(() => {
    const primaryOrder: LeaveType[] = [
      'casual',
      'sick',
      'annual',
      'maternity',
      'festival_holiday',
      'compensatory_weekly_holiday',
      'unpaid',
      'custom',
    ];
    return [...effectiveRules]
      .sort((a, b) => primaryOrder.indexOf(a.leave_type) - primaryOrder.indexOf(b.leave_type))
      .map((rule) => ({
        rule,
        snapshot: balances.find((b) => b.rule_id === rule.id),
      }));
  }, [effectiveRules, balances]);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 px-1">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--text-primary)] leading-tight">
              {t('leaves.title')}
            </h1>
            <InfoHintButton
              title={t('leaves.quotaInfoTitle')}
              body={t('leaves.quotaInfoBody')}
              ariaLabel={t('leaves.quotaInfoTitle')}
            />
          </div>
          <p className="text-xs sm:text-[13px] font-medium text-[var(--text-muted)] mt-0.5 leading-relaxed">
            {t('leaves.subtitle')}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <ModernSelect
            ariaLabel={t('leaves.selectYear')}
            value={String(selectedYear)}
            onChange={(val) => setSelectedYear(Number(val))}
            options={yearOptions.map((yr) => ({
              value: String(yr),
              label: language === 'bn' ? toBengaliDigits(String(yr)) : String(yr),
            }))}
            menuMinWidth={112}
            className="min-w-[100px] min-h-[44px] rounded-2xl text-sm font-extrabold tabular-nums"
          />

          {activeTab === 'leaves' && (
            <button
              type="button"
              onClick={openNewLeaveSheet}
              className="min-h-[44px] px-4 rounded-2xl liquid-neon-btn text-sm font-extrabold flex items-center gap-1.5 shrink-0"
            >
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">{t('leaves.requestLeave')}</span>
            </button>
          )}
          {activeTab === 'holidays' && (
            <button
              type="button"
              onClick={openNewHolidaySheet}
              className="min-h-[44px] px-4 rounded-2xl liquid-neon-btn text-sm font-extrabold flex items-center gap-1.5 shrink-0"
            >
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">{t('leaves.addHoliday')}</span>
            </button>
          )}
          {activeTab === 'rules' && (
            <button
              type="button"
              onClick={openNewCustomRuleSheet}
              className="min-h-[44px] px-4 rounded-2xl liquid-neon-btn text-sm font-extrabold flex items-center gap-1.5 shrink-0"
            >
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">{t('leaves.addCustomRule')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Segmented Navigation Tabs */}
      <div
        role="tablist"
        aria-label={t('leaves.title')}
        className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[var(--bg-surface-2)] p-1.5 border border-[var(--border-subtle)]"
      >
        {(
          [
            { id: 'leaves', label: t('leaves.tabLeaves'), icon: FileText },
            { id: 'holidays', label: t('leaves.tabHolidays'), icon: CalendarDays },
            { id: 'rules', label: t('leaves.tabRules'), icon: Scale },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(id)}
              className={`min-h-[42px] rounded-xl px-2 py-2 text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all ${
                isActive
                  ? 'liquid-neon-btn shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: LEAVES */}
      {activeTab === 'leaves' && (
        <div className="space-y-4">
          {/* Dynamic Leave Balance Cards (Unified Category Colors matching Home) */}
          <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {balanceCards.map(({ rule, snapshot }) => {
              const isUnpaid = rule.leave_type === 'unpaid';
              const theme = getLeaveCategoryTheme(rule.leave_type);
              const used = snapshot?.used_leave ?? 0;
              const remaining = snapshot?.remaining_balance ?? 0;
              const encashment = snapshot?.encashment ?? 0;
              const total = isUnpaid ? 0 : Math.max(0, remaining + used + encashment);
              const barPct = isUnpaid
                ? used > 0
                  ? 100
                  : 0
                : total > 0
                  ? Math.min(100, Math.max(0, Math.round((remaining / total) * 100)))
                  : 0;
              const shortCode = t(`dashboard.leaveCode_${rule.leave_type}`);

              return (
                <div
                  key={rule.id}
                  className={`rounded-3xl p-4 space-y-2.5 transition-all ${theme.cardClass}`}
                >
                  <div className="flex items-start justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`h-2.5 w-2.5 rounded-full shrink-0 ${theme.cardDotClass}`}
                        aria-hidden="true"
                      />
                      <p className="text-xs font-extrabold text-[var(--text-primary)] leading-snug truncate">
                        {getRuleLabel(rule)}
                      </p>
                    </div>
                    <InfoHintButton
                      title={`${getRuleLabel(rule)} · ${rule.legal_section}`}
                      body={
                        language === 'bn'
                          ? rule.verification_note_bn || rule.verification_note_en
                          : rule.verification_note_en || rule.verification_note_bn
                      }
                      ariaLabel={getRuleLabel(rule)}
                    />
                  </div>

                  <div className="flex items-baseline justify-between gap-1.5">
                    <div className="flex items-baseline gap-1.5 min-w-0">
                      <p className={`text-2xl font-black tabular-nums leading-none ${theme.cardValueClass}`}>
                        {isUnpaid
                          ? formatNumberLocalized(used, language)
                          : formatNumberLocalized(remaining, language)}
                      </p>
                      <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                        {isUnpaid ? t('leaves.usedLabel') : t('leaves.daysRemaining')}
                      </span>
                    </div>
                    <span className={`text-[10px] font-extrabold tracking-tight shrink-0 ${theme.cardCodeClass}`}>
                      {shortCode}
                    </span>
                  </div>

                  <div
                    className={`h-1.5 w-full rounded-full overflow-hidden ${theme.cardBarTrackClass}`}
                    aria-hidden="true"
                  >
                    <motion.div
                      className={`h-full rounded-full ${theme.barClass}`}
                      initial={{ width: 0 }}
                      animate={{ width: `${barPct}%` }}
                      transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-1 text-[10px] font-bold text-[var(--text-muted)] pt-1 border-t border-[var(--border-subtle)] tabular-nums">
                    <div>
                      <span className="block">{t('leaves.usedLabel')}</span>
                      <span className="text-[var(--text-primary)]">
                        {formatNumberLocalized(used, language)}
                      </span>
                    </div>
                    <div>
                      <span className="block">{t('leaves.pending')}</span>
                      <span className="text-[#C85A00] dark:text-[#FF8A24]">
                        {formatNumberLocalized(snapshot?.pending_leave ?? 0, language)}
                      </span>
                    </div>
                    <div>
                      <span className="block">{t('leaves.carryShort')}</span>
                      <span className="text-[var(--text-primary)]">
                        {formatNumberLocalized(snapshot?.carry_forward ?? 0, language)}
                      </span>
                    </div>
                  </div>

                  {(snapshot?.refused_leave_protected ?? 0) > 0 && (
                    <p className="text-[10px] font-bold text-[#0F766E] dark:text-[#5EEAD4] truncate">
                      {t('leaves.refusedProtectedBadge', {
                        days: formatNumberLocalized(snapshot?.refused_leave_protected ?? 0, language),
                      })}
                    </p>
                  )}
                  {(snapshot?.reserved_pending_leave ?? 0) > 0 && (
                    <p className="text-[10px] font-bold text-[#C85A00] dark:text-[#FF8A24] truncate">
                      {t('leaves.reservedPendingBadge', {
                        days: formatNumberLocalized(snapshot?.reserved_pending_leave ?? 0, language),
                      })}
                    </p>
                  )}

                  <p className="text-[10px] font-semibold text-[var(--text-muted)] truncate">
                    {rule.verification_status === 'unverified'
                      ? t('leaves.verifyBadge_unverified')
                      : rule.verification_status === 'secondary_verified_pending_gazette'
                        ? t('leaves.verifyBadge_secondary')
                        : rule.verification_status === 'verified_gazetted'
                          ? t('leaves.verifyBadge_gazetted')
                          : t('leaves.verifyBadge_company')}
                  </p>
                </div>
              );
            })}
          </section>

          {/* Leave History & Status Filter */}
          <section className="rounded-3xl glossy-card p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)]">
                  {t('leaves.recordsTitle')} ({language === 'bn' ? toBengaliDigits(String(selectedYear)) : String(selectedYear)})
                </h2>
                <p className="text-xs font-medium text-[var(--text-muted)] mt-0.5">
                  {t('leaves.statusTrackerHint')}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(['all', ...ALL_LEAVE_STATUSES] as const).map((st) => {
                const isActive = statusFilter === st;
                return (
                  <button
                    key={st}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setStatusFilter(st)}
                    className={`min-h-[32px] rounded-xl border px-2.5 text-[11px] font-extrabold transition-all active:scale-95 ${getStatusFilterButtonClass(
                      st,
                      isActive
                    )}`}
                  >
                    {st === 'all' ? t('leaves.filterAll') : t(`leaves.status_${st}`)}
                  </button>
                );
              })}
            </div>

            {yearLeaves.length === 0 ? (
              <p className="text-xs font-medium text-[var(--text-muted)] py-4">{t('leaves.emptyHistory')}</p>
            ) : (
              <motion.ul
                initial="hidden"
                animate="visible"
                variants={{ visible: { transition: { staggerChildren: 0.03 } } }}
                className="divide-y divide-[var(--border-subtle)]"
              >
                {yearLeaves.map((lv) => {
                  const dayCount = getLeaveRecordDayCount(lv);
                  const daysInSelectedYear = countLeaveDaysInYear(lv, selectedYear);
                  const isCrossYear = daysInSelectedYear > 0 && daysInSelectedYear < dayCount;
                  const portionLabel =
                    lv.day_portion && lv.day_portion !== 'full_day'
                      ? t(`leaves.portion_${lv.day_portion}`)
                      : null;

                  return (
                    <motion.li
                      key={lv.id}
                      variants={{ hidden: { opacity: 0, y: 6 }, visible: { opacity: 1, y: 0 } }}
                      className="py-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
                            <span
                              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-extrabold ${getStatusPillClass(
                                lv.status
                              )}`}
                            >
                              {(lv.status === 'approved' || lv.status === 'taken') && (
                                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                              )}
                              {lv.status === 'pending' && <Clock className="w-3 h-3" aria-hidden="true" />}
                              {(lv.status === 'rejected' || lv.status === 'cancelled') && (
                                <XCircle className="w-3 h-3" aria-hidden="true" />
                              )}
                              {t(`leaves.status_${lv.status}`)}
                            </span>
                            <span className="inline-flex items-center gap-1.5 text-[var(--text-primary)] font-extrabold">
                              <span
                                className={`h-2 w-2 rounded-full shrink-0 ${getLeaveCategoryTheme(lv.leave_type).cardDotClass}`}
                                aria-hidden="true"
                              />
                              <span>{getLeaveDisplayName(lv)}</span>
                            </span>
                            {portionLabel && (
                              <span className="text-[10px] font-bold text-[#0369A1] dark:text-[#7DD3FC]">
                                · {portionLabel}
                              </span>
                            )}
                          </div>

                          <p className="text-sm font-extrabold text-[var(--text-primary)] tabular-nums">
                            {formatDateLocalized(lv.start_date, language)}
                            {lv.end_date !== lv.start_date
                              ? ` – ${formatDateLocalized(lv.end_date, language)}`
                              : ''}{' '}
                            <span className="text-xs font-semibold text-[var(--text-muted)] tabular-nums">
                              (
                              {isCrossYear
                                ? t('leaves.crossYearDaysLabel', {
                                    daysInYear: formatNumberLocalized(daysInSelectedYear, language),
                                    year:
                                      language === 'bn'
                                        ? toBengaliDigits(String(selectedYear))
                                        : String(selectedYear),
                                    totalDays: formatNumberLocalized(dayCount, language),
                                  })
                                : `${formatNumberLocalized(dayCount, language)}d`}
                              )
                            </span>
                          </p>
                          <p className="text-xs font-medium text-[var(--text-muted)]">{lv.reason}</p>
                          {lv.supporting_doc_ref && (
                            <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
                              {t('leaves.docRefLabel')}: {lv.supporting_doc_ref}
                            </p>
                          )}
                          {lv.status_history && lv.status_history.length > 0 && (
                            <p className="text-[10px] font-medium text-[var(--text-muted)]">
                              {t('leaves.historyCountLabel', {
                                count: formatNumberLocalized(lv.status_history.length, language),
                              })}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => openEditLeaveSheet(lv)}
                            aria-label={t('leaves.editLeave')}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)] active:scale-95"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          {lv.status !== 'cancelled' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleSoftCancel(lv)}
                              aria-label={t('leaves.softCancelLeave')}
                              title={t('leaves.softCancelLeave')}
                              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[#C85A00] dark:text-[#FF8A24] hover:bg-[#FF8A24]/12 active:scale-95"
                            >
                              <XCircle className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleHardDeleteLeave(lv)}
                            aria-label={t('leaves.deleteLeave')}
                            title={t('leaves.deleteLeave')}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[#FF4545]/12 hover:text-[#FF4545] active:scale-95"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* 1-tap Status Transitions */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {ALL_LEAVE_STATUSES.map((st) => {
                          const isCurrent = lv.status === st;
                          return (
                            <button
                              key={st}
                              type="button"
                              disabled={busy}
                              onClick={() => handleStatusChange(lv, st)}
                              aria-pressed={isCurrent}
                              className={`min-h-[32px] rounded-xl border px-2 py-1 text-[11px] font-extrabold transition-all active:scale-95 ${
                                isCurrent
                                  ? getStatusPillClass(st)
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {t(`leaves.status_${st}`)}
                            </button>
                          );
                        })}
                      </div>
                    </motion.li>
                  );
                })}
              </motion.ul>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: HOLIDAYS */}
      {activeTab === 'holidays' && (
        <div className="space-y-4">
          <section className="rounded-3xl glossy-card p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-extrabold text-[var(--text-primary)]">
                  {t('leaves.holidaysTitle')} ({language === 'bn' ? toBengaliDigits(String(selectedYear)) : String(selectedYear)})
                </h2>
                <p className="text-xs font-medium text-[var(--text-muted)] mt-0.5">
                  {t('leaves.holidaysSubtitle')}
                </p>
              </div>
              <InfoHintButton
                title={t('leaves.holidayDistinctionTitle')}
                body={t('leaves.holidayDistinctionBody')}
                ariaLabel={t('leaves.holidayDistinctionTitle')}
              />
            </div>

            {yearHolidays.length === 0 ? (
              <p className="text-xs font-medium text-[var(--text-muted)] py-4">
                {t('leaves.emptyHolidays')}
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {yearHolidays.map((h) => (
                  <li key={h.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: getHolidayEventTypeBadgeColor(h.event_type) }}
                          aria-hidden="true"
                        />
                        <span className="text-xs font-extrabold text-[var(--text-secondary)]">
                          {t(`leaves.holidayType.${h.event_type}`)}
                        </span>
                        <span className="text-[10px] font-bold text-[var(--text-muted)]">
                          · {h.is_paid ? t('leaves.paidLabel') : t('leaves.unpaidLabel')}
                        </span>
                      </div>
                      <p className="text-sm font-extrabold text-[var(--text-primary)]">
                        {language === 'bn' ? h.name_bn || h.name_en : h.name_en || h.name_bn}
                      </p>
                      <p className="text-xs font-bold text-[var(--text-secondary)] tabular-nums">
                        {formatDateLocalized(h.date, language)}
                      </p>
                      {h.linked_duty_date && (
                        <p className="text-[11px] font-semibold text-[#0E7490] dark:text-[#67E8F9] flex items-center gap-1">
                          <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                          {t('leaves.cwhLinkedFromDate', {
                            date: formatDateLocalized(h.linked_duty_date, language),
                          })}
                        </p>
                      )}
                      {h.note && <p className="text-[11px] text-[var(--text-muted)]">{h.note}</p>}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openEditHolidaySheet(h)}
                        aria-label={t('leaves.editHoliday')}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)]"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDeleteHoliday(h.id)}
                        aria-label={t('leaves.deleteHoliday')}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[#FF4545]/12 hover:text-[#FF4545]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Existing Friday General Duty Alternative Holiday Links (Read-only mirror) */}
          <section className="rounded-3xl glossy-card p-5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-[var(--text-primary)] flex items-center gap-1.5">
                <Link2 className="w-4 h-4 text-[#A855F7]" aria-hidden="true" />
                {t('leaves.generalDutyAltLinksTitle')}
              </h2>
              <span className="text-[11px] font-bold text-[var(--text-muted)] tabular-nums">
                {formatNumberLocalized(altHolidayLinks.links.length, language)}
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)]">{t('leaves.generalDutyAltLinksHint')}</p>
            {altHolidayLinks.links.length === 0 ? (
              <p className="text-xs font-medium text-[var(--text-muted)] py-2">
                {t('leaves.emptyAltLinks')}
              </p>
            ) : (
              <ul className="space-y-2">
                {altHolidayLinks.links.map((lk) => (
                  <li
                    key={lk.workDate}
                    className="rounded-2xl border border-[#A855F7]/30 bg-[#A855F7]/10 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="font-bold text-[var(--text-primary)] tabular-nums">
                      <span>{formatDateLocalized(lk.workDate, language)}</span>
                      <span className="mx-1.5 text-[#A855F7]">→</span>
                      <span>{formatDateLocalized(lk.holidayDate, language)}</span>
                    </div>
                    <span className="text-[10px] font-extrabold text-[#7E22CE] dark:text-[#D8B4FE]">
                      {lk.status === 'scheduled'
                        ? t('fridayDuty.statusScheduled')
                        : t('fridayDuty.statusTaken')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: BALANCES & RULES */}
      {activeTab === 'rules' && (
        <div className="space-y-4">
          {/* Authoritative Earned Leave Summary */}
          <section className="rounded-3xl glossy-card p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-extrabold text-[var(--text-primary)]">
                  {t('leaves.elEngineTitle')}
                </h2>
                <p className="text-xs text-[var(--text-muted)]">{t('leaves.elEngineSubtitle')}</p>
              </div>
              <span className="text-[10px] font-extrabold text-[#C85A00] dark:text-[#FCD34D]">
                {t('leaves.verifyBadge_unverified')}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs tabular-nums">
              <div className="rounded-2xl bg-[var(--bg-surface-2)] p-3">
                <p className="text-[var(--text-muted)] font-semibold">{t('leaves.elWorkedDays')}</p>
                <p className="text-lg font-extrabold text-[var(--text-primary)] mt-0.5">
                  {formatNumberLocalized(authoritativeEl.eligibleWorkedDays, language)}
                </p>
              </div>
              <div className="rounded-2xl bg-[var(--bg-surface-2)] p-3">
                <p className="text-[var(--text-muted)] font-semibold">{t('leaves.elDivisor')}</p>
                <p className="text-lg font-extrabold text-[var(--text-primary)] mt-0.5">
                  1:{formatNumberLocalized(authoritativeEl.divisor, language)}
                </p>
              </div>
              <div className="rounded-2xl bg-[var(--bg-surface-2)] p-3">
                <p className="text-[var(--text-muted)] font-semibold">{t('leaves.elAccrued')}</p>
                <p className="text-lg font-extrabold text-accent-neon mt-0.5">
                  {formatNumberLocalized(authoritativeEl.grossAccruedDays, language)}
                </p>
              </div>
              <div className="rounded-2xl bg-[var(--bg-surface-2)] p-3">
                <p className="text-[var(--text-muted)] font-semibold">{t('leaves.elRemainingCap')}</p>
                <p className="text-lg font-extrabold text-[var(--text-primary)] mt-0.5">
                  {formatNumberLocalized(authoritativeEl.remainingDays, language)} /{' '}
                  {authoritativeEl.maxAccumulationCap !== null
                    ? formatNumberLocalized(authoritativeEl.maxAccumulationCap, language)
                    : '∞'}
                </p>
              </div>
            </div>
            {(authoritativeEl.refusedLeaveProtectedDays ?? 0) > 0 && (
              <p className="text-[11px] font-bold text-[#0F766E] dark:text-[#5EEAD4]">
                {t('leaves.refusedProtectedBadge', {
                  days: formatNumberLocalized(authoritativeEl.refusedLeaveProtectedDays ?? 0, language),
                })}
              </p>
            )}
            {(annualBalance?.reserved_pending_leave ?? 0) > 0 && (
              <p className="text-[11px] font-bold text-[#C85A00] dark:text-[#FF8A24]">
                {t('leaves.reservedPendingBadge', {
                  days: formatNumberLocalized(annualBalance?.reserved_pending_leave ?? 0, language),
                })}
              </p>
            )}
            {!authoritativeEl.eligibleServiceCompleted && (
              <p className="text-xs font-semibold text-[#C85A00] dark:text-[#FCD34D] flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                {t('leaves.elTenurePending')}
              </p>
            )}
          </section>

          {/* Leave & Holiday Policy Settings */}
          <section className="rounded-3xl glossy-card p-5 space-y-4">
            <h2 className="text-sm sm:text-base font-extrabold text-[var(--text-primary)]">
              {t('leaves.policySettingsTitle')}
            </h2>

            {hasLegacyAdultFactoryElDivisorMismatch(leavePolicy) && (
              <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-[11px] font-semibold leading-snug text-amber-800 dark:text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{t('leaves.legacyElDefaultNotice')}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
              <div className="min-w-0 flex flex-col justify-end">
                <label className="block text-[11px] sm:text-xs font-bold leading-snug text-[var(--text-secondary)] mb-1">
                  {t('leaves.establishmentType')}
                </label>
                <ModernSelect
                  ariaLabel={t('leaves.establishmentType')}
                  value={policyEst}
                  onChange={(val) => {
                    const est = val as EstablishmentType;
                    setPolicyEst(est);
                    setPolicyDivisor(
                      String(
                        getDefaultAccrualDivisorForEstablishment(
                          est,
                          policyAgeCategory,
                          ruleReferenceDateForYear
                        )
                      )
                    );
                    setPolicyDivisorIsCustom(false);
                    const nextCap = resolveEarnedLeaveCapDraftForPolicy({
                      establishmentType: est,
                      ageCategory: policyAgeCategory,
                      currentCapInput: policyCap,
                      currentCapIsCustom: policyCapIsCustom,
                      mode: 'transition',
                    });
                    setPolicyCap(nextCap.capInput);
                    setPolicyCapIsCustom(nextCap.capIsCustom);
                  }}
                  options={ESTABLISHMENT_TYPES.map((est) => ({
                    value: est,
                    label: t(`leaves.est_${est}`),
                  }))}
                  menuMinWidth={220}
                  className="w-full min-w-0 text-xs sm:text-sm"
                />
              </div>
              <div className="min-w-0 flex flex-col justify-end">
                <label className="block text-[11px] sm:text-xs font-bold leading-snug text-[var(--text-secondary)] mb-1">
                  {t('leaves.workerAgeCategory')}
                </label>
                <ModernSelect
                  ariaLabel={t('leaves.workerAgeCategory')}
                  value={policyAgeCategory}
                  onChange={(val) => {
                    const nextAge: WorkerAgeCategory =
                      val === 'adolescent' ? 'adolescent' : 'adult';
                    setPolicyAgeCategory(nextAge);
                    setPolicyDivisor(
                      String(
                        getDefaultAccrualDivisorForEstablishment(
                          policyEst,
                          nextAge,
                          ruleReferenceDateForYear
                        )
                      )
                    );
                    setPolicyDivisorIsCustom(false);
                    const nextCap = resolveEarnedLeaveCapDraftForPolicy({
                      establishmentType: policyEst,
                      ageCategory: nextAge,
                      currentCapInput: policyCap,
                      currentCapIsCustom: policyCapIsCustom,
                      mode: 'transition',
                    });
                    setPolicyCap(nextCap.capInput);
                    setPolicyCapIsCustom(nextCap.capIsCustom);
                  }}
                  options={[
                    { value: 'adult', label: t('leaves.age_adult') },
                    { value: 'adolescent', label: t('leaves.age_adolescent') },
                  ]}
                  menuMinWidth={190}
                  className="w-full min-w-0 text-xs sm:text-sm"
                />
              </div>
              <div className="min-w-0 flex flex-col justify-end">
                <label className="block text-[11px] sm:text-xs font-bold leading-snug text-[var(--text-secondary)] mb-1">
                  {t('leaves.weeklyOffDay')}
                </label>
                <ModernSelect
                  ariaLabel={t('leaves.weeklyOffDay')}
                  value={String(policyWeeklyOff)}
                  onChange={(val) => setPolicyWeeklyOff(Number(val))}
                  options={[0, 1, 2, 3, 4, 5, 6].map((d) => ({
                    value: String(d),
                    label: weekdayName(d),
                  }))}
                  menuMinWidth={168}
                  className="w-full min-w-0 text-xs sm:text-sm"
                />
              </div>
              <div className="min-w-0 flex flex-col justify-end">
                <label className="block text-[11px] sm:text-xs font-bold leading-snug text-[var(--text-secondary)] mb-1">
                  {t('leaves.elDivisorLabel')}
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={policyDivisor}
                  onChange={(e) => {
                    setPolicyDivisor(e.target.value);
                    setPolicyDivisorIsCustom(true);
                  }}
                  className="app-input w-full min-w-0 text-xs sm:text-sm tabular-nums"
                />
              </div>
              <div className="min-w-0 flex flex-col justify-end">
                <label className="block text-[11px] sm:text-xs font-bold leading-snug text-[var(--text-secondary)] mb-1">
                  {t('leaves.elCapLabel')}
                </label>
                <input
                  type="number"
                  min={1}
                  max={366}
                  value={policyCap}
                  placeholder={
                    getStatutoryEarnedLeaveCapOrNull(policyEst, policyAgeCategory) !== null
                      ? String(getStatutoryEarnedLeaveCapOrNull(policyEst, policyAgeCategory))
                      : '∞'
                  }
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setPolicyCap(nextVal);
                    setPolicyCapIsCustom(nextVal.trim() !== '');
                  }}
                  className="app-input w-full min-w-0 text-xs sm:text-sm tabular-nums"
                />
                {!isStatutoryEarnedLeaveCapDefined(policyEst, policyAgeCategory) && (
                  <p className="mt-1 text-[10px] font-medium text-[var(--text-muted)]">
                    {t('leaves.capConfigurableNote')}
                  </p>
                )}
              </div>
              <div className="min-w-0 flex flex-col justify-end">
                <label className="block text-[11px] sm:text-xs font-bold leading-snug text-[var(--text-secondary)] mb-1">
                  {t('leaves.maternityDaysLabel')}
                </label>
                <input
                  type="number"
                  min={1}
                  max={366}
                  value={policyMaternityDays}
                  onChange={(e) => setPolicyMaternityDays(e.target.value)}
                  className="app-input w-full min-w-0 text-xs sm:text-sm tabular-nums"
                />
              </div>
              <div className="min-w-0 flex flex-col justify-end">
                <label className="block text-[11px] sm:text-xs font-bold leading-snug text-[var(--text-secondary)] mb-1">
                  {t('leaves.festivalDaysLabel')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={policyFestivalDays}
                  onChange={(e) => setPolicyFestivalDays(e.target.value)}
                  className="app-input w-full min-w-0 text-xs sm:text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 text-xs font-bold text-[var(--text-primary)]">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policyReservePending}
                  onChange={(e) => setPolicyReservePending(e.target.checked)}
                  className="rounded accent-[#75E900]"
                />
                <span>{t('leaves.reservePendingLabel')}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policyAllowOverlap}
                  onChange={(e) => setPolicyAllowOverlap(e.target.checked)}
                  className="rounded accent-[#75E900]"
                />
                <span>{t('leaves.allowOverlapLabel')}</span>
              </label>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleSavePolicy}
              className="min-h-[44px] px-5 rounded-2xl liquid-neon-btn text-sm font-extrabold"
            >
              {t('leaves.savePolicyBtn')}
            </button>
          </section>

          {/* Balance Ledger Adjustments */}
          <section className="rounded-3xl glossy-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm sm:text-base font-extrabold text-[var(--text-primary)]">
                {t('leaves.ledgerTitle')} ({language === 'bn' ? toBengaliDigits(String(selectedYear)) : String(selectedYear)})
              </h2>
              <button
                type="button"
                onClick={() => {
                  setAdjError('');
                  setAdjSheetOpen(true);
                }}
                className="min-h-[38px] px-3 rounded-xl liquid-neon-btn text-xs font-extrabold inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                {t('leaves.addAdjustment')}
              </button>
            </div>

            {yearAdjustments.length === 0 ? (
              <p className="text-xs font-medium text-[var(--text-muted)] py-2">
                {t('leaves.emptyAdjustments')}
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)] text-xs">
                {yearAdjustments.map((adj) => (
                  <li key={adj.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-extrabold text-[var(--text-primary)]">
                        {t(`leaves.adjType_${adj.adjustment_type}`)} · {t(`leaves.${adj.leave_type}`)}
                      </p>
                      <p className="text-[var(--text-muted)]">
                        {formatDateLocalized(adj.effective_date, language)} · {adj.reason}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-extrabold tabular-nums text-[var(--text-primary)]">
                        {adj.days > 0 ? '+' : ''}
                        {formatNumberLocalized(adj.days, language)}d
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          try {
                            await deleteLeaveAdjustment(adj.id);
                            toast.success(t('leaves.deletedToast'));
                          } catch (err) {
                            const classified = classifySupabaseError(
                              err,
                              'Delete failed',
                              'common.deleteFailed'
                            );
                            toast.error(t(classified.i18nKey), {
                              id: `mutation-error-${classified.kind}`,
                            });
                          }
                        }}
                        aria-label={t('leaves.deleteLeave')}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[#FF4545]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {/* Manual Idempotent Carry-Forward Preview & Apply */}
            <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
              <div>
                <h3 className="text-xs font-extrabold text-[var(--text-primary)]">
                  {t('leaves.carryForwardTitle', {
                    nextYear:
                      language === 'bn'
                        ? toBengaliDigits(String(selectedYear + 1))
                        : String(selectedYear + 1),
                  })}
                </h3>
                <p className="text-[11px] font-medium text-[var(--text-muted)] mt-0.5">
                  {t('leaves.carryForwardHint')}
                </p>
              </div>
              {carryForwardPlans.length === 0 ? (
                <p className="text-[11px] font-medium text-[var(--text-muted)]">
                  {t('leaves.carryForwardNoneEligible', {
                    year:
                      language === 'bn'
                        ? toBengaliDigits(String(selectedYear))
                        : String(selectedYear),
                  })}
                </p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {carryForwardPlans.map(({ rule, plan }) => {
                    const pendingDelta = Math.round((plan.deltaCarryForward + plan.deltaRefusedLeave) * 100) / 100;
                    return (
                      <li
                        key={rule.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="font-extrabold text-[var(--text-primary)]">{getRuleLabel(rule)}</p>
                          <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                            {t('leaves.carryForwardOrdinaryLabel')}:{' '}
                            {formatNumberLocalized(plan.ordinaryCarryForward, language)}d
                            {plan.refusedLeaveProtected > 0 &&
                              ` · ${t('leaves.carryForwardRefusedLabel')}: ${formatNumberLocalized(
                                plan.refusedLeaveProtected,
                                language
                              )}d`}
                            {!plan.alreadyCarriedForward &&
                              pendingDelta > 0 &&
                              ` · ${t('leaves.carryForwardPendingAdd', {
                                days: formatNumberLocalized(pendingDelta, language),
                              })}`}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busy || plan.alreadyCarriedForward || pendingDelta <= 0}
                          onClick={() => handleApplyCarryForward(plan)}
                          className={`min-h-[34px] px-3 rounded-xl text-[11px] font-extrabold shrink-0 ${
                            plan.alreadyCarriedForward
                              ? 'border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] text-[var(--text-muted)] cursor-default'
                              : 'liquid-neon-btn disabled:opacity-50'
                          }`}
                        >
                          {plan.alreadyCarriedForward
                            ? t('leaves.carryForwardAlreadyDone')
                            : t('leaves.carryForwardApplyBtn')}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>

          {/* Active Leave Rules Table */}
          <section className="rounded-3xl glossy-card p-5 space-y-3">
            <h2 className="text-sm sm:text-base font-extrabold text-[var(--text-primary)] flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-accent-neon" aria-hidden="true" />
              {t('leaves.activeRulesTitle')}
            </h2>
            <ul className="divide-y divide-[var(--border-subtle)] text-xs">
              {effectiveRules.map((r) => {
                const isUserCustom = leaveRules.some((cr) => cr.id === r.id);
                return (
                  <li key={r.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-extrabold text-[var(--text-primary)]">{getRuleLabel(r)}</p>
                      <p className="text-[var(--text-muted)]">
                        {r.legal_source} ({r.legal_section}) ·{' '}
                        {r.is_paid ? t('leaves.paidLabel') : t('leaves.unpaidLabel')} ·{' '}
                        {t(`leaves.accrual_${r.accrual_method}`)}
                      </p>
                      <p className="text-[11px] font-semibold text-[#C85A00] dark:text-[#FCD34D]">
                        {r.verification_status === 'unverified'
                          ? t('leaves.verifyBadge_unverified')
                          : r.verification_status === 'secondary_verified_pending_gazette'
                            ? t('leaves.verifyBadge_secondary')
                            : r.verification_status === 'verified_gazetted'
                              ? t('leaves.verifyBadge_gazetted')
                              : t('leaves.verifyBadge_company')}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditRuleSheet(r)}
                        aria-label={t('leaves.editRule')}
                        className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)]"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {isUserCustom && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            if (busy) return;
                            setBusy(true);
                            try {
                              await deleteLeaveRule(r.id);
                              toast.success(t('leaves.deletedToast'));
                            } catch (err) {
                              const classified = classifySupabaseError(err, 'Delete failed', 'common.deleteFailed');
                              toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
                            } finally {
                              setBusy(false);
                            }
                          }}
                          aria-label={t('leaves.deleteLeave')}
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[#FF4545] disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}

      {/* APPLY / EDIT LEAVE SHEET */}
      <BottomSheet
        isOpen={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={editingLeave ? t('leaves.editLeave') : t('leaves.requestLeave')}
        historyId="leaves-request-sheet"
        onRestore={() => setSheetOpen(true)}
      >
        <form onSubmit={handleApplyOrUpdateLeave} className="space-y-4">
          <div>
            <div className="flex items-center gap-1.5 mb-2">
              <span className="text-xs font-bold text-[var(--text-secondary)]">
                {t('leaves.categoryLabel')}
              </span>
              <InfoHintButton
                title={t('leaves.annualRuleInfoTitle')}
                body={t('leaves.annualRuleInfoBody')}
                ariaLabel={t('leaves.annualRuleInfoTitle')}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              {effectiveRules.map((rule) => {
                const selected =
                  rule.leave_type === 'custom'
                    ? leaveType === 'custom' && customCategoryId === rule.id
                    : leaveType === rule.leave_type;
                return (
                  <button
                    key={rule.id}
                    type="button"
                    onClick={() => {
                      setLeaveType(rule.leave_type);
                      setCustomCategoryId(rule.leave_type === 'custom' ? rule.id : null);
                    }}
                    className={`min-h-[42px] px-3 rounded-2xl border text-xs font-extrabold text-left active:scale-95 transition-all ${
                      selected
                        ? 'liquid-neon-btn'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-primary)]'
                    }`}
                  >
                    {getRuleLabel(rule)}
                  </button>
                );
              })}
            </div>
          </div>

          {leaveType === 'maternity' && (
            <div className="rounded-2xl border border-[#D97706]/40 bg-[#D97706]/10 p-3 text-xs font-semibold text-[#92400E] dark:text-[#FCD34D] flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                {!maternityCheck.serviceEligible
                  ? t('leaves.maternityTenureWarn')
                  : maternityCheck.genderNote === 'female_only_notice'
                    ? t('leaves.maternityGenderNotice')
                    : t('leaves.maternityEligibleHint')}
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="leave-start" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                {t('leaves.startDate')}
              </label>
              <input
                id="leave-start"
                type="date"
                value={startDate}
                onChange={(e) => {
                  const next = e.target.value;
                  setStartDate(next);
                  if (next !== endDate && dayPortion !== 'full_day') {
                    setDayPortion('full_day');
                  }
                }}
                className="app-input tabular-nums dark:[color-scheme:dark]"
              />
            </div>
            <div>
              <label htmlFor="leave-end" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                {t('leaves.endDate')}
              </label>
              <input
                id="leave-end"
                type="date"
                value={endDate}
                onChange={(e) => {
                  const next = e.target.value;
                  setEndDate(next);
                  if (startDate !== next && dayPortion !== 'full_day') {
                    setDayPortion('full_day');
                  }
                }}
                className="app-input tabular-nums dark:[color-scheme:dark]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                {t('leaves.dayPortionLabel')}
              </label>
              <ModernSelect
                ariaLabel={t('leaves.dayPortionLabel')}
                value={singleDaySelected ? dayPortion : 'full_day'}
                disabled={!singleDaySelected}
                onChange={(val) => setDayPortion(val as LeaveDayPortion)}
                options={[
                  { value: 'full_day', label: t('leaves.portion_full_day') },
                  { value: 'first_half', label: t('leaves.portion_first_half') },
                  { value: 'second_half', label: t('leaves.portion_second_half') },
                ]}
                menuMinWidth={180}
                className="w-full min-w-0 text-xs sm:text-sm"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                {t('leaves.statusLabel')}
              </label>
              <ModernSelect
                ariaLabel={t('leaves.statusLabel')}
                value={leaveStatus}
                onChange={(val) => setLeaveStatus(val as LeaveStatus)}
                options={ALL_LEAVE_STATUSES.map((st) => ({
                  value: st,
                  label: t(`leaves.status_${st}`),
                }))}
                menuMinWidth={180}
                className="w-full min-w-0 text-xs sm:text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="leave-doc" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
              {t('leaves.docRefLabel')}
            </label>
            <input
              id="leave-doc"
              type="text"
              value={supportingDocRef}
              onChange={(e) => setSupportingDocRef(e.target.value)}
              placeholder={t('leaves.docRefPlaceholder')}
              className="app-input"
            />
          </div>

          <div>
            <label htmlFor="leave-reason" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
              {t('leaves.reason')}
            </label>
            <textarea
              id="leave-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('leaves.reasonPlaceholder')}
              className="app-input min-h-[84px] py-2.5"
            />
          </div>

          {countInclusiveDays(startDate, endDate) > 0 && (
            <p className="text-xs font-bold text-[var(--text-secondary)] tabular-nums">
              {t('leaves.requestedDaysLabel', {
                days: formatNumberLocalized(
                  getLeaveRecordDayCount({
                    start_date: startDate,
                    end_date: endDate,
                    day_portion: singleDaySelected ? dayPortion : 'full_day',
                  }),
                  language
                ),
              })}
            </p>
          )}

          {warningNotice && (
            <p className="text-xs font-semibold text-[#C85A00] dark:text-[#FCD34D]">{warningNotice}</p>
          )}
          {error && (
            <p role="alert" className="text-xs font-semibold text-[#FF4545]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[48px] rounded-2xl liquid-neon-btn px-4 py-3 text-[15px] font-extrabold"
          >
            {editingLeave ? t('leaves.updateLeaveBtn') : t('leaves.submitRequest')}
          </button>
        </form>
      </BottomSheet>

      {/* HOLIDAY EVENT SHEET */}
      <BottomSheet
        isOpen={holidaySheetOpen}
        onClose={() => setHolidaySheetOpen(false)}
        title={editingHoliday ? t('leaves.editHoliday') : t('leaves.addHoliday')}
        historyId="leaves-holiday-sheet"
        onRestore={() => setHolidaySheetOpen(true)}
      >
        <form onSubmit={handleSaveHoliday} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                {t('leaves.holidayDateLabel')}
              </label>
              <input
                type="date"
                value={holidayDate}
                onChange={(e) => setHolidayDate(e.target.value)}
                className="app-input tabular-nums dark:[color-scheme:dark]"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                {t('leaves.holidayTypeLabel')}
              </label>
              <ModernSelect
                ariaLabel={t('leaves.holidayTypeLabel')}
                value={holidayType}
                onChange={(val) => setHolidayType(val as HolidayEventType)}
                options={HOLIDAY_EVENT_TYPES.map((ht) => ({
                  value: ht,
                  label: t(`leaves.holidayType.${ht}`),
                }))}
                menuMinWidth={220}
                className="w-full min-w-0 text-xs sm:text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                {t('leaves.holidayNameEn')}
              </label>
              <input
                type="text"
                value={holidayNameEn}
                onChange={(e) => setHolidayNameEn(e.target.value)}
                className="app-input"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                {t('leaves.holidayNameBn')}
              </label>
              <input
                type="text"
                value={holidayNameBn}
                onChange={(e) => setHolidayNameBn(e.target.value)}
                className="app-input"
              />
            </div>
          </div>

          {holidayType === 'compensatory_weekly_holiday' && (
            <div>
              <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                {t('leaves.linkedWeeklyOffDate')}
              </label>
              <input
                type="date"
                value={holidayLinkedDate}
                onChange={(e) => setHolidayLinkedDate(e.target.value)}
                className="app-input tabular-nums dark:[color-scheme:dark]"
              />
              <p className="text-[11px] text-[var(--text-muted)] mt-1">
                {t('leaves.cwhDistinctHint')}
              </p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                {t('leaves.sourceRefLabel')}
              </label>
              <input
                type="text"
                value={holidaySourceRef}
                onChange={(e) => setHolidaySourceRef(e.target.value)}
                className="app-input"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                {t('leaves.statusLabel')}
              </label>
              <ModernSelect
                ariaLabel={t('leaves.statusLabel')}
                value={holidayStatus}
                onChange={(val) => setHolidayStatus(val as HolidayEventStatus)}
                options={[
                  { value: 'active', label: t('leaves.holidayStatus_active') },
                  { value: 'scheduled', label: t('leaves.holidayStatus_scheduled') },
                  { value: 'taken', label: t('leaves.holidayStatus_taken') },
                  { value: 'cancelled', label: t('leaves.holidayStatus_cancelled') },
                ]}
                menuMinWidth={170}
                className="w-full min-w-0 text-xs sm:text-sm"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)] cursor-pointer">
            <input
              type="checkbox"
              checked={holidayIsPaid}
              onChange={(e) => setHolidayIsPaid(e.target.checked)}
              className="rounded accent-[#75E900]"
            />
            <span>{t('leaves.paidLabel')}</span>
          </label>

          <div>
            <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
              {t('leaves.noteLabel')}
            </label>
            <textarea
              rows={2}
              value={holidayNote}
              onChange={(e) => setHolidayNote(e.target.value)}
              className="app-input min-h-[70px] py-2"
            />
          </div>

          {holidayError && (
            <p role="alert" className="text-xs font-semibold text-[#FF4545]">
              {holidayError}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[48px] rounded-2xl liquid-neon-btn text-sm font-extrabold"
          >
            {t('leaves.saveHolidayBtn')}
          </button>
        </form>
      </BottomSheet>

      {/* BALANCE ADJUSTMENT SHEET */}
      <BottomSheet
        isOpen={adjSheetOpen}
        onClose={() => setAdjSheetOpen(false)}
        title={t('leaves.addAdjustment')}
        historyId="leaves-adj-sheet"
        onRestore={() => setAdjSheetOpen(true)}
      >
        <form onSubmit={handleAddAdjustment} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                {t('leaves.categoryLabel')}
              </label>
              <ModernSelect
                ariaLabel={t('leaves.categoryLabel')}
                value={adjLeaveType === 'custom' && adjCustomCatId ? `custom:${adjCustomCatId}` : adjLeaveType}
                onChange={(val) => {
                  if (val.startsWith('custom:')) {
                    setAdjLeaveType('custom');
                    setAdjCustomCatId(val.slice(7));
                  } else {
                    setAdjLeaveType(val as LeaveType);
                    setAdjCustomCatId(null);
                  }
                }}
                options={effectiveRules.map((r) => ({
                  value: r.leave_type === 'custom' ? `custom:${r.id}` : r.leave_type,
                  label: getRuleLabel(r),
                }))}
                menuMinWidth={210}
                className="w-full min-w-0 text-xs sm:text-sm"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                {t('leaves.adjustmentTypeLabel')}
              </label>
              <ModernSelect
                ariaLabel={t('leaves.adjustmentTypeLabel')}
                value={adjType}
                onChange={(val) => setAdjType(val as LeaveBalanceAdjustmentType)}
                options={ADJUSTMENT_TYPES.map((at) => ({
                  value: at,
                  label: t(`leaves.adjType_${at}`),
                }))}
                menuMinWidth={210}
                className="w-full min-w-0 text-xs sm:text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                {t('leaves.daysLabel')}
              </label>
              <input
                type="number"
                step="0.5"
                value={adjDays}
                onChange={(e) => setAdjDays(e.target.value)}
                className="app-input tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                {t('leaves.effectiveDateLabel')}
              </label>
              <input
                type="date"
                value={adjEffectiveDate}
                onChange={(e) => setAdjEffectiveDate(e.target.value)}
                className="app-input tabular-nums dark:[color-scheme:dark]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
              {t('leaves.reason')}
            </label>
            <input
              type="text"
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              className="app-input"
            />
          </div>

          {adjError && (
            <p role="alert" className="text-xs font-semibold text-[#FF4545]">
              {adjError}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[46px] rounded-2xl liquid-neon-btn text-sm font-extrabold"
          >
            {t('leaves.saveAdjustmentBtn')}
          </button>
        </form>
      </BottomSheet>

      {/* RULE EDITOR SHEET */}
      <BottomSheet
        isOpen={ruleSheetOpen}
        onClose={() => setRuleSheetOpen(false)}
        title={editingRuleId ? t('leaves.editRule') : t('leaves.addCustomRule')}
        historyId="leaves-rule-sheet"
        onRestore={() => setRuleSheetOpen(true)}
      >
        <form onSubmit={handleSaveRule} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                {t('leaves.holidayNameEn')}
              </label>
              <input
                type="text"
                value={ruleLabelEn}
                onChange={(e) => setRuleLabelEn(e.target.value)}
                className="app-input"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                {t('leaves.holidayNameBn')}
              </label>
              <input
                type="text"
                value={ruleLabelBn}
                onChange={(e) => setRuleLabelBn(e.target.value)}
                className="app-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                {t('leaves.accrualMethodLabel')}
              </label>
              <ModernSelect
                ariaLabel={t('leaves.accrualMethodLabel')}
                value={ruleAccrualMethod}
                onChange={(val) => setRuleAccrualMethod(val as LeaveAccrualMethod)}
                options={ACCRUAL_METHODS.map((m) => ({
                  value: m,
                  label: t(`leaves.accrual_${m}`),
                }))}
                menuMinWidth={210}
                className="w-full min-w-0 text-xs sm:text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                {t('leaves.entitlementDaysLabel')}
              </label>
              <input
                type="number"
                min={0}
                max={366}
                value={ruleEntitlement}
                onChange={(e) => setRuleEntitlement(e.target.value)}
                className="app-input tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                {t('leaves.accrualRateLabel')}
              </label>
              <input
                type="number"
                min={0}
                value={ruleAccrualRate}
                onChange={(e) => setRuleAccrualRate(e.target.value)}
                className="app-input tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                {t('leaves.minMonthsLabel')}
              </label>
              <input
                type="number"
                min={0}
                value={ruleMinMonths}
                onChange={(e) => setRuleMinMonths(e.target.value)}
                className="app-input tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                {t('leaves.maxCapShortLabel')}
              </label>
              <input
                type="number"
                min={0}
                value={ruleMaxAccum}
                onChange={(e) => setRuleMaxAccum(e.target.value)}
                className="app-input tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs font-bold text-[var(--text-primary)]">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={ruleIsPaid}
                onChange={(e) => setRuleIsPaid(e.target.checked)}
                className="accent-[#75E900]"
              />
              <span>{t('leaves.paidLabel')}</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={ruleCarryForward}
                onChange={(e) => setRuleCarryForward(e.target.checked)}
                className="accent-[#75E900]"
              />
              <span>{t('leaves.carryForwardLabel')}</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={ruleEncashable}
                onChange={(e) => setRuleEncashable(e.target.checked)}
                className="accent-[#75E900]"
              />
              <span>{t('leaves.encashmentLabel')}</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={rulePartialDay}
                onChange={(e) => setRulePartialDay(e.target.checked)}
                className="accent-[#75E900]"
              />
              <span>{t('leaves.partialDayLabel')}</span>
            </label>
          </div>

          {ruleError && (
            <p role="alert" className="text-xs font-semibold text-[#FF4545]">
              {ruleError}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[46px] rounded-2xl liquid-neon-btn text-sm font-extrabold"
          >
            {t('leaves.saveRuleBtn')}
          </button>
        </form>
      </BottomSheet>
    </div>
  );
};
