import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Bell,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronRight,
  Cloud,
  Download,
  Droplets,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  Pencil,
  Scale,
  ShieldCheck,
  UserPlus,
  UserRound,
  XCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { BottomSheet } from '../components/BottomSheet';
import { DigitalIdCard } from '../components/DigitalIdCard';
import { FemaleIcon, GenderSelector, MaleIcon } from '../components/GenderSelector';
import { InfoHintButton } from '../components/InfoHintButton';
import { ModernSelect, type ModernSelectOption } from '../components/ModernSelect';
import { PasswordStrengthMeter } from '../components/PasswordStrengthMeter';
import { SmartDateInput } from '../components/SmartDateInput';
import { useApp } from '../context/AppContext';
import { useOverlayHistory } from '../context/OverlayHistoryContext';
import { classifySupabaseError } from '../utils/supabaseMutationHelpers';
import {
  BLOOD_GROUPS,
  RMG_DESIGNATIONS,
  WAGE_SCHEDULES_METADATA,
  buildCustomWageGrade,
  createCustomGradeId,
  extractCustomGradeName,
  getDefaultDesignationIdForGrade,
  getGradesForSchedule,
  isCustomGradeId,
  resolveDesignationLabel,
} from '../data/rmgReference';
import type { BloodGroup, Gender, WageScheduleId } from '../types/rmg';
import {
  DEFAULT_NIGHT_BILL_BDT,
  DEFAULT_SNACK_BILL_BDT,
  calculateGrossFromGrade,
  calculateHourlyOtRate,
} from '../utils/calculations';
import {
  formatCurrencyBDT,
  formatDateLocalized,
  formatNumberLocalized,
  formatServiceTenure,
  getTodayIsoDate,
  toBengaliDigits,
} from '../utils/dateHelpers';
import {
  buildAccountBackupPayload,
  formatBackupFilename,
} from '../utils/accountSecurityHelpers';
import {
  getPasswordMatchState,
  isValidEmailAddress,
} from '../utils/passwordStrength';
import { getWageGradeRankTheme } from '../utils/wageGradeRank';
import { isValidPublicUserId } from '../utils/publicUserId';



const OptionalBadge: React.FC<{ label: string }> = ({ label }) => (
  <span className="inline-flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-1 py-[1px] text-[9px] font-semibold text-[var(--text-muted)] leading-none shrink-0">
    {label}
  </span>
);

const FilledCheckBadge: React.FC<{ positionClass?: string }> = ({
  positionClass = 'top-1/2 -translate-y-1/2 right-2.5',
}) => (
  <span
    className={`pointer-events-none absolute ${positionClass} flex h-4 w-4 items-center justify-center rounded-full bg-[#75E900] dark:bg-[#B8FF35] text-[#090D0A]`}
    aria-hidden="true"
  >
    <Check className="h-2.5 w-2.5 stroke-[3]" />
  </span>
);

const ProfileSkeleton: React.FC = () => (
  <div className="space-y-4 animate-pulse" aria-hidden="true">
    <div className="h-56 rounded-3xl bg-[var(--bg-surface-2)]" />
    <div className="h-44 rounded-3xl bg-[var(--bg-surface-2)]" />
    <div className="h-52 rounded-3xl bg-[var(--bg-surface-2)]" />
  </div>
);

export const ProfilePage: React.FC = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const overlayHistory = useOverlayHistory();
  const {
    user,
    isDemoAccount,
    isSupabaseReady,
    hasAccountPassword,
    language,
    profile,
    activeGrade,
    companies,
    attendance,
    overtime,
    leaves,
    paySlips,
    holidayCompensationTarget,
    notificationPrefs,
    setNotificationPrefs,
    requestPushPermission,
    addCustomCompany,
    addCompanyBranch,
    updateProfile,
    changeEmail,
    changePassword,
    requestPasswordReset,
    signOut,
  } = useApp();

  const [personalEditOpen, setPersonalEditOpen] = useState(false);
  const [jobEditOpen, setJobEditOpen] = useState(false);
  const [emailSheetOpen, setEmailSheetOpen] = useState(false);
  const [passwordSheetOpen, setPasswordSheetOpen] = useState(false);
  const [remindersSheetOpen, setRemindersSheetOpen] = useState(false);
  const [logoutSheetOpen, setLogoutSheetOpen] = useState(false);
  const [securityHighlighted, setSecurityHighlighted] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);

  // Account & Security forms state
  const [newEmail, setNewEmail] = useState('');
  const [confirmNewEmail, setConfirmNewEmail] = useState('');
  const [emailCurrentPassword, setEmailCurrentPassword] = useState('');
  const [showEmailPassword, setShowEmailPassword] = useState(false);
  const [isUpdatingEmail, setIsUpdatingEmail] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [isSendingReset, setIsSendingReset] = useState(false);

  const securitySectionRef = useRef<HTMLElement | null>(null);
  const newEmailInputRef = useRef<HTMLInputElement | null>(null);
  const confirmEmailInputRef = useRef<HTMLInputElement | null>(null);
  const emailPassInputRef = useRef<HTMLInputElement | null>(null);
  const currPassInputRef = useRef<HTMLInputElement | null>(null);
  const newPassInputRef = useRef<HTMLInputElement | null>(null);
  const confirmNewPassInputRef = useRef<HTMLInputElement | null>(null);

  // Personal Details form state
  const [fullName, setFullName] = useState(profile.full_name);
  const [gender, setGender] = useState<Gender | ''>(profile.gender ?? '');
  const [bloodGroup, setBloodGroup] = useState<string>(profile.blood_group ?? '');
  const [height, setHeight] = useState(profile.height ?? '');
  const [weight, setWeight] = useState(profile.weight != null ? String(profile.weight) : '');
  const [address, setAddress] = useState(profile.address ?? '');
  const [emergencyName, setEmergencyName] = useState(profile.emergency_contact_name ?? '');
  const [emergencyPhone, setEmergencyPhone] = useState(profile.emergency_contact_phone ?? '');

  // Job Details form state
  const [workerId, setWorkerId] = useState(profile.worker_id);
  const [joinDate, setJoinDate] = useState(profile.join_date);
  const [companyId, setCompanyId] = useState(profile.company_id ?? '');
  const [branch, setBranch] = useState(profile.branch);
  const [wageScheduleId, setWageScheduleId] = useState<WageScheduleId>(
    profile.wage_schedule_id ?? 'rmg-2026'
  );
  const [gradeId, setGradeId] = useState(profile.grade_id ?? activeGrade.id);
  const [customAddedGrades, setCustomAddedGrades] = useState<string[]>(() =>
    isCustomGradeId(profile.grade_id) && profile.grade_id ? [profile.grade_id] : []
  );
  const [designationChoice, setDesignationChoice] = useState<string>(
    () => profile.designation?.trim() || getDefaultDesignationIdForGrade(profile.grade_id)
  );
  const [customAddedDesignations, setCustomAddedDesignations] = useState<string[]>(() => {
    const raw = profile.designation?.trim() ?? '';
    return raw && !RMG_DESIGNATIONS.some((d) => d.id === raw) ? [raw] : [];
  });
  const [baseSalary, setBaseSalary] = useState(String(profile.base_salary));
  const [customOtRate, setCustomOtRate] = useState(
    profile.custom_ot_rate != null ? String(profile.custom_ot_rate) : ''
  );
  const [snackBillRate, setSnackBillRate] = useState(
    String(profile.snack_bill_rate ?? DEFAULT_SNACK_BILL_BDT)
  );
  const [nightBillRate, setNightBillRate] = useState(
    String(profile.night_bill_rate ?? DEFAULT_NIGHT_BILL_BDT)
  );
  const [targetBonus, setTargetBonus] = useState(String(profile.target_bonus));
  const [attendanceBonus, setAttendanceBonus] = useState(String(profile.attendance_bonus));
  const [savingPersonal, setSavingPersonal] = useState(false);
  const [savingJob, setSavingJob] = useState(false);

  const selectedCompany = useMemo(
    () =>
      companies.find((c) => c.id === profile.company_id) ??
      (profile.custom_company_name
        ? {
            id: profile.company_id ?? 'custom-company',
            name: profile.custom_company_name,
            branches: profile.branch ? [profile.branch] : [],
            min_wage_grade: 'Grade 4',
          }
        : companies[0]),
    [companies, profile.branch, profile.company_id, profile.custom_company_name]
  );

  const formCompany = useMemo(
    () => companies.find((c) => c.id === companyId) ?? null,
    [companies, companyId]
  );

  const formGrades = useMemo(
    () => getGradesForSchedule(wageScheduleId),
    [wageScheduleId]
  );

  const gradeName =
    language === 'bn' && activeGrade.grade_name_bn
      ? activeGrade.grade_name_bn
      : activeGrade.grade_name;
  const activeGradeRank = useMemo(
    () => getWageGradeRankTheme(activeGrade.id, language),
    [activeGrade.id, language]
  );

  const designationDisplay = useMemo(
    () => resolveDesignationLabel(profile.designation, profile.grade_id, language),
    [language, profile.designation, profile.grade_id]
  );

  const activeScheduleMeta =
    WAGE_SCHEDULES_METADATA[profile.wage_schedule_id === 'rmg-2023' ? 'rmg-2023' : 'rmg-2026'];
  const formScheduleMeta = WAGE_SCHEDULES_METADATA[wageScheduleId];

  const effectiveOtRate = useMemo(
    () =>
      calculateHourlyOtRate(
        activeGrade.basic_wage,
        profile.custom_ot_rate,
        profile.dearness_allowance ?? 0
      ),
    [activeGrade.basic_wage, profile.custom_ot_rate, profile.dearness_allowance]
  );

  const openPersonalEditSheet = () => {
    setFullName(profile.full_name);
    setGender(profile.gender ?? '');
    setBloodGroup(profile.blood_group ?? '');
    setHeight(profile.height ?? '');
    setWeight(profile.weight != null ? String(profile.weight) : '');
    setAddress(profile.address ?? '');
    setEmergencyName(profile.emergency_contact_name ?? '');
    setEmergencyPhone(profile.emergency_contact_phone ?? '');
    setPersonalEditOpen(true);
  };

  const openJobEditSheet = () => {
    const curSchedule: WageScheduleId =
      profile.wage_schedule_id === 'rmg-2023' ? 'rmg-2023' : 'rmg-2026';
    const available2026Grades = getGradesForSchedule(curSchedule);
    const isCustomGrade = isCustomGradeId(profile.grade_id);
    const resolvedGradeId =
      isCustomGrade && profile.grade_id
        ? profile.grade_id
        : available2026Grades.some((g) => g.id === profile.grade_id)
          ? (profile.grade_id as string)
          : available2026Grades[available2026Grades.length - 1]?.id ?? activeGrade.id;
    const rawDesig = profile.designation?.trim() || getDefaultDesignationIdForGrade(resolvedGradeId);
    const isPreset = RMG_DESIGNATIONS.some((d) => d.id === rawDesig);

    setWorkerId(profile.worker_id);
    setJoinDate(profile.join_date || getTodayIsoDate());
    setCompanyId(profile.company_id ?? companies[0]?.id ?? '');
    setBranch(profile.branch);
    setWageScheduleId(curSchedule);
    setGradeId(resolvedGradeId);
    if (isCustomGrade && resolvedGradeId) {
      setCustomAddedGrades((prev) =>
        prev.includes(resolvedGradeId) ? prev : [resolvedGradeId, ...prev]
      );
    }
    setDesignationChoice(rawDesig);
    if (!isPreset && rawDesig) {
      setCustomAddedDesignations((prev) => (prev.includes(rawDesig) ? prev : [rawDesig, ...prev]));
    }
    setBaseSalary(String(profile.base_salary));
    setCustomOtRate(profile.custom_ot_rate != null ? String(profile.custom_ot_rate) : '');
    setSnackBillRate(String(profile.snack_bill_rate ?? DEFAULT_SNACK_BILL_BDT));
    setNightBillRate(String(profile.night_bill_rate ?? DEFAULT_NIGHT_BILL_BDT));
    setTargetBonus(String(profile.target_bonus));
    setAttendanceBonus(String(profile.attendance_bonus));
    setJobEditOpen(true);
  };

  const handleScheduleChange = (nextSched: string) => {
    const typed: WageScheduleId = nextSched === 'rmg-2023' ? 'rmg-2023' : 'rmg-2026';
    setWageScheduleId(typed);
    if (isCustomGradeId(gradeId)) return;
    const nextGrades = getGradesForSchedule(typed);
    const chosen = nextGrades.find((g) => g.id === gradeId) ?? nextGrades[nextGrades.length - 1];
    if (chosen) {
      setGradeId(chosen.id);
      setBaseSalary(String(calculateGrossFromGrade(chosen)));
    }
  };

  const handleEditGradeChange = (nextGradeId: string) => {
    setGradeId(nextGradeId);
    if (!isCustomGradeId(nextGradeId)) {
      const chosen = formGrades.find((g) => g.id === nextGradeId);
      if (chosen) {
        setBaseSalary(String(calculateGrossFromGrade(chosen)));
      }
      // Auto-select matching default Designation when Grade changes (user can freely override anytime)
      setDesignationChoice(getDefaultDesignationIdForGrade(nextGradeId));
    }
  };

  const handleAddCustomFactory = async (factoryName: string) => {
    const clean = factoryName.trim();
    if (!clean) return;
    try {
      const created = await addCustomCompany({ name: clean, branch: '' });
      setCompanyId(created.id);
      setBranch(created.branches[0] ?? '');
      toast.success(t('profile.customAddedToast', { name: created.name }));
    } catch (err) {
      const classified = classifySupabaseError(err, 'Save failed', 'common.saveFailed');
      toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
    }
  };

  const handleAddCustomBranch = async (branchName: string) => {
    const clean = branchName.trim();
    if (!clean) return;
    try {
      if (companyId) {
        await addCompanyBranch(companyId, clean);
      }
      setBranch(clean);
      toast.success(t('profile.customAddedToast', { name: clean }));
    } catch (err) {
      const classified = classifySupabaseError(err, 'Save failed', 'common.saveFailed');
      toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
    }
  };

  const handleAddCustomGrade = (gradeLabel: string) => {
    const clean = gradeLabel.trim();
    if (!clean) return;
    const nextId = createCustomGradeId(clean);
    setCustomAddedGrades((prev) => (prev.includes(nextId) ? prev : [nextId, ...prev]));
    setGradeId(nextId);
    toast.success(t('profile.customAddedToast', { name: clean }));
  };

  const handleAddCustomDesignation = (roleName: string) => {
    const clean = roleName.trim();
    if (!clean) return;
    const matchedPreset = RMG_DESIGNATIONS.find(
      (d) =>
        d.label_en.toLowerCase() === clean.toLowerCase() ||
        d.label_bn.toLowerCase() === clean.toLowerCase()
    );
    if (matchedPreset) {
      setDesignationChoice(matchedPreset.id);
      toast.success(
        t('profile.customAddedToast', {
          name: language === 'bn' ? matchedPreset.label_bn : matchedPreset.label_en,
        })
      );
      return;
    }
    setCustomAddedDesignations((prev) => (prev.includes(clean) ? prev : [clean, ...prev]));
    setDesignationChoice(clean);
    toast.success(t('profile.customAddedToast', { name: clean }));
  };

  const handleSavePersonalDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPersonal || !fullName.trim()) return;

    const trimmedWeight = weight.trim();
    const numericWeight = trimmedWeight === '' ? null : Number(trimmedWeight);
    const parsedWeight =
      numericWeight != null && Number.isFinite(numericWeight) && numericWeight > 0
        ? Math.round(numericWeight * 10) / 10
        : null;

    setSavingPersonal(true);
    try {
      await updateProfile({
        full_name: fullName.trim(),
        gender,
        blood_group: (bloodGroup as BloodGroup | '') || '',
        height: height.trim(),
        weight: parsedWeight,
        address: address.trim(),
        emergency_contact_name: emergencyName.trim(),
        emergency_contact_phone: emergencyPhone.trim(),
      });

      toast.success(t('profile.savedToast'));
      setPersonalEditOpen(false);
    } catch (err) {
      const classified = classifySupabaseError(err, 'Save failed', 'common.saveFailed');
      toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
    } finally {
      setSavingPersonal(false);
    }
  };

  const handleSaveJobDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingJob) return;

    const parsedOt = customOtRate.trim() === '' ? null : Math.max(0, Number(customOtRate) || 0);
    const finalDesignation = designationChoice.trim() || getDefaultDesignationIdForGrade(gradeId);
    const cleanBranch = branch.trim();

    setSavingJob(true);
    try {
      if (companyId && cleanBranch) {
        await addCompanyBranch(companyId, cleanBranch);
      }

      await updateProfile({
        worker_id: workerId.trim() || profile.worker_id,
        join_date: joinDate || profile.join_date,
        company_id: companyId || null,
        branch: cleanBranch,
        wage_schedule_id: wageScheduleId,
        grade_id: gradeId || null,
        designation: finalDesignation,
        base_salary: Math.max(0, Number(baseSalary) || profile.base_salary),
        custom_ot_rate: parsedOt,
        snack_bill_rate: Math.max(0, Number(snackBillRate) || 0),
        night_bill_rate: Math.max(0, Number(nightBillRate) || 0),
        target_bonus: Math.max(0, Number(targetBonus) || 0),
        attendance_bonus: Math.max(0, Number(attendanceBonus) || 0),
      });

      toast.success(t('profile.savedToast'));
      setJobEditOpen(false);
    } catch (err) {
      const classified = classifySupabaseError(err, 'Save failed', 'common.saveFailed');
      toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
    } finally {
      setSavingJob(false);
    }
  };

  // Scroll to & briefly highlight Account & Security when navigated from Sidebar
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const routeState = location.state as { focusSecurity?: boolean; ts?: number } | null;
    const shouldFocusSecurity =
      params.get('section') === 'security' ||
      location.hash === '#account-security' ||
      Boolean(routeState?.focusSecurity);

    if (!shouldFocusSecurity) return;

    const scrollTimer = window.setTimeout(() => {
      securitySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setSecurityHighlighted(true);
    }, 100);

    const clearTimer = window.setTimeout(() => {
      setSecurityHighlighted(false);
    }, 2400);

    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [location.hash, location.key, location.search, location.state]);

  const emailMatchState = useMemo(() => {
    const trimmedConfirm = confirmNewEmail.trim().toLowerCase();
    if (!trimmedConfirm) return 'idle' as const;
    return newEmail.trim().toLowerCase() === trimmedConfirm ? ('match' as const) : ('mismatch' as const);
  }, [confirmNewEmail, newEmail]);

  const passwordMatchState = getPasswordMatchState(newPassword, confirmPassword);

  const activeReminderCount = useMemo(
    () =>
      [
        notificationPrefs.pushEnabled,
        notificationPrefs.dailyLogReminder,
        notificationPrefs.paydayAlert,
        notificationPrefs.holidayCompAlert,
      ].filter(Boolean).length,
    [notificationPrefs]
  );

  const openChangeEmailSheet = () => {
    if (isDemoAccount) return;
    setNewEmail('');
    setConfirmNewEmail('');
    setEmailCurrentPassword('');
    setShowEmailPassword(false);
    setEmailSheetOpen(true);
  };

  const openChangePasswordSheet = () => {
    if (isDemoAccount) return;
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setShowPasswords(false);
    setPasswordSheetOpen(true);
  };

  const handleUpdateEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = newEmail.trim().toLowerCase();
    const trimmedConfirm = confirmNewEmail.trim().toLowerCase();

    if (!isValidEmailAddress(trimmedEmail)) {
      toast.error(t('auth.invalidEmailError'));
      newEmailInputRef.current?.focus();
      return;
    }
    if (user?.email && trimmedEmail === user.email.trim().toLowerCase()) {
      toast.error(t('profile.sameEmailError'));
      newEmailInputRef.current?.focus();
      return;
    }
    if (trimmedEmail !== trimmedConfirm) {
      toast.error(t('profile.emailsDoNotMatch'));
      confirmEmailInputRef.current?.focus();
      return;
    }
    if (hasAccountPassword && !emailCurrentPassword) {
      toast.error(t('profile.wrongCurrentPass'));
      emailPassInputRef.current?.focus();
      return;
    }

    setIsUpdatingEmail(true);
    try {
      const result = await changeEmail({
        currentPassword: emailCurrentPassword,
        newEmail: trimmedEmail,
      });

      if (result.needsEmailConfirmation) {
        setPendingEmail(result.pendingEmail);
        toast.success(
          t('profile.emailConfirmationSentToast', { email: result.pendingEmail ?? trimmedEmail }),
          { duration: 5500 }
        );
      } else {
        setPendingEmail(null);
        toast.success(t('profile.emailChangedToast'));
      }

      setNewEmail('');
      setConfirmNewEmail('');
      setEmailCurrentPassword('');
      setEmailSheetOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'INVALID_EMAIL') {
        toast.error(t('auth.invalidEmailError'));
      } else if (msg === 'SAME_EMAIL') {
        toast.error(t('profile.sameEmailError'));
      } else if (msg === 'WRONG_CURRENT_PASSWORD') {
        toast.error(t('profile.wrongCurrentPass'));
      } else if (msg === 'EMAIL_ALREADY_EXISTS') {
        toast.error(t('profile.emailAlreadyExistsError'));
      } else if (msg === 'DEMO_ACCOUNT_IMMUTABLE') {
        toast.error(t('profile.demoSecurityNotice'));
      } else if (msg === 'AUTH_PROVIDER_REQUIRED') {
        toast.error(t('auth.authProviderRequired'), { duration: 5500 });
      } else {
        toast.error(msg || t('profile.wrongCurrentPass'));
      }
    } finally {
      setIsUpdatingEmail(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      toast.error(t('auth.shortPasswordError'));
      newPassInputRef.current?.focus();
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error(t('auth.passwordMismatch'));
      confirmNewPassInputRef.current?.focus();
      return;
    }
    if (hasAccountPassword && !currentPassword) {
      toast.error(t('profile.wrongCurrentPass'));
      currPassInputRef.current?.focus();
      return;
    }

    setIsUpdatingPassword(true);
    try {
      await changePassword({ currentPassword, newPassword });
      toast.success(t('profile.passwordChangedToast'));
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSheetOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'WRONG_CURRENT_PASSWORD') {
        toast.error(t('profile.wrongCurrentPass'));
      } else if (msg === 'PASSWORD_TOO_SHORT') {
        toast.error(t('auth.shortPasswordError'));
      } else if (msg === 'DEMO_ACCOUNT_IMMUTABLE') {
        toast.error(t('profile.demoSecurityNotice'));
      } else if (msg === 'AUTH_PROVIDER_REQUIRED') {
        toast.error(t('auth.authProviderRequired'), { duration: 5500 });
      } else {
        toast.error(msg || t('profile.wrongCurrentPass'));
      }
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const handleSendResetEmail = async () => {
    if (!user?.email || isDemoAccount) return;
    if (!isSupabaseReady) {
      toast(t('profile.resetEmailLocalNotice'));
      return;
    }
    setIsSendingReset(true);
    try {
      await requestPasswordReset(user.email);
      toast.success(t('auth.resetSent'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.networkError'));
    } finally {
      setIsSendingReset(false);
    }
  };

  const handleTogglePush = async (next: boolean) => {
    if (!next) {
      setNotificationPrefs({ pushEnabled: false });
      return;
    }
    const result = await requestPushPermission();
    if (result.granted) {
      toast.success(t('profile.pushEnabledToast'));
    } else if (result.status === 'unsupported') {
      toast(t('profile.pushUnsupportedToast'));
    } else {
      toast.error(t('profile.pushPermissionDeniedToast'));
    }
  };

  const handleExportBackup = () => {
    const today = getTodayIsoDate();
    const filename = formatBackupFilename(today);
    const payload = buildAccountBackupPayload({
      userId: user?.id ?? profile.id,
      email: user?.email ?? '',
      profile,
      attendance,
      overtime,
      leaves,
      paySlips,
      holidayCompensationTarget,
      notificationPrefs,
    });

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    try {
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      toast.success(t('profile.backupExportedToast', { filename }));
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };

  const handleSwitchAccount = async () => {
    overlayHistory?.prepareRouteExit();
    if (user) {
      await signOut();
    }
    navigate('/login', { replace: true });
  };

  const handleCreateRealAccount = async () => {
    overlayHistory?.prepareRouteExit();
    if (user) {
      await signOut();
    }
    navigate('/login?mode=signup', { replace: true });
  };

  const companyOptions = useMemo<ModernSelectOption[]>(
    () =>
      companies.map((c) => ({
        value: c.id,
        label: c.name,
        subtitle: c.branches.join(' · '),
      })),
    [companies]
  );

  const branchOptions = useMemo<ModernSelectOption[]>(
    () =>
      (formCompany?.branches ?? []).map((b) => ({
        value: b,
        label: b,
      })),
    [formCompany]
  );

  const scheduleOptions = useMemo<ModernSelectOption[]>(
    () => [
      {
        value: 'rmg-2026',
        label:
          language === 'bn'
            ? WAGE_SCHEDULES_METADATA['rmg-2026'].label_bn
            : WAGE_SCHEDULES_METADATA['rmg-2026'].label_en,
        subtitle:
          language === 'bn'
            ? 'কার্যকর: ১ ডিসেম্বর ২০২৬'
            : 'Effective: Dec 1, 2026',
        badge: '2026',
      },
    ],
    [language]
  );

  const gradeOptions = useMemo<ModernSelectOption[]>(() => {
    const customGradeIds = new Set(customAddedGrades);
    if (isCustomGradeId(gradeId) && gradeId) {
      customGradeIds.add(gradeId);
    }
    const numericBase = Math.max(0, Number(baseSalary) || profile.base_salary || 17000);
    const customOpts: ModernSelectOption[] = Array.from(customGradeIds).map((cid) => {
      const built = buildCustomWageGrade(cid, numericBase);
      return {
        value: cid,
        label: extractCustomGradeName(cid),
        badge: t('profile.customTag'),
        subtitle: `${t('salary.basicWage')}: ${formatCurrencyBDT(built.basic_wage, language)} · ${t('salary.grossBase')}: ${formatCurrencyBDT(numericBase, language)}`,
        accent: getWageGradeRankTheme(cid, language),
      };
    });
    const presetOpts: ModernSelectOption[] = formGrades.map((g) => ({
      value: g.id,
      label: language === 'bn' && g.grade_name_bn ? g.grade_name_bn : g.grade_name,
      badge: formatCurrencyBDT(calculateGrossFromGrade(g), language),
      subtitle: `${t('salary.basicWage')}: ${formatCurrencyBDT(g.basic_wage, language)}`,
      accent: getWageGradeRankTheme(g.id, language),
    }));
    return [...customOpts, ...presetOpts];
  }, [baseSalary, customAddedGrades, formGrades, gradeId, language, profile.base_salary, t]);

  const designationOptions = useMemo<ModernSelectOption[]>(() => {
    const customSet = new Set(
      customAddedDesignations.filter((d) => !RMG_DESIGNATIONS.some((p) => p.id === d))
    );
    if (
      designationChoice &&
      !RMG_DESIGNATIONS.some((p) => p.id === designationChoice)
    ) {
      customSet.add(designationChoice);
    }
    const customOpts: ModernSelectOption[] = Array.from(customSet).map((label) => ({
      value: label,
      label,
      badge: t('profile.customTag'),
    }));
    const presetOpts: ModernSelectOption[] = RMG_DESIGNATIONS.map((d) => ({
      value: d.id,
      label: language === 'bn' ? d.label_bn : d.label_en,
      subtitle: language === 'bn' ? d.category_bn : d.category_en,
    }));
    return [...customOpts, ...presetOpts];
  }, [customAddedDesignations, designationChoice, language, t]);

  const bloodGroupOptions = useMemo<ModernSelectOption[]>(
    () => [
      { value: '', label: t('profile.bloodGroupUnset') },
      ...BLOOD_GROUPS.map((bg) => ({
        value: bg,
        label: bg,
      })),
    ],
    [t]
  );

  const serviceTenureText = useMemo(
    () => formatServiceTenure(profile.join_date, language),
    [language, profile.join_date]
  );

  if (!profile.id) {
    return <ProfileSkeleton />;
  }

  const displayWorkerId = profile.worker_id
    ? language === 'bn'
      ? toBengaliDigits(profile.worker_id)
      : profile.worker_id
    : '';

  const displayEmergencyPhone = profile.emergency_contact_phone
    ? language === 'bn'
      ? toBengaliDigits(profile.emergency_contact_phone)
      : profile.emergency_contact_phone
    : '';

  const displayHeight = profile.height?.trim()
    ? language === 'bn'
      ? toBengaliDigits(profile.height.trim())
      : profile.height.trim()
    : '';

  const displayWeight =
    typeof profile.weight === 'number' && Number.isFinite(profile.weight) && profile.weight > 0
      ? `${formatNumberLocalized(profile.weight, language, profile.weight % 1 !== 0 ? 1 : 0)} ${t('profile.weightUnit')}`
      : '';

  const configuredSnack = profile.snack_bill_rate ?? DEFAULT_SNACK_BILL_BDT;
  const configuredNight = profile.night_bill_rate ?? DEFAULT_NIGHT_BILL_BDT;

  return (
    <div className="space-y-4 pb-4">
      <div className="px-1">
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--text-primary)] leading-tight">
          {t('profile.title')}
        </h1>
      </div>

      {!profile.worker_id?.trim() && (
        <div className="rounded-3xl border border-[#75E900]/45 dark:border-[#B8FF35]/40 bg-[#B8FF35]/10 px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-extrabold text-[var(--text-primary)]">
              {t('profile.incompleteBannerTitle')}
            </p>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)] leading-relaxed">
              {t('profile.incompleteBannerDesc')}
            </p>
          </div>
          <button
            type="button"
            onClick={openJobEditSheet}
            className="min-h-[42px] shrink-0 rounded-2xl liquid-neon-btn px-3.5 py-2 text-xs font-extrabold whitespace-nowrap"
          >
            {t('profile.completeProfileBtn')}
          </button>
        </div>
      )}

      <div className="space-y-4 xl:grid xl:grid-cols-12 xl:gap-5 xl:items-start xl:space-y-0">
        <div className="space-y-4 xl:col-span-5">
          {/* 1. Digital ID Card Hero */}
          <DigitalIdCard
            profile={profile}
            companyName={selectedCompany?.name ?? 'RMG Factory'}
            gradeName={gradeName}
            language={language}
            isDemo={isDemoAccount}
            publicUserId={!isDemoAccount ? user?.public_user_id ?? null : null}
            onUpdatePhoto={async (photoUrl) => {
              try {
                await updateProfile({ photo_url: photoUrl });
              } catch (err) {
                const classified = classifySupabaseError(err, 'Save failed', 'common.saveFailed');
                toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
              }
            }}
          />

          {/* 2. Personal Details Section */}
          <motion.section
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, delay: 0.03 }}
            className="rounded-3xl glossy-card p-5"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
              <div className="flex items-center gap-2 min-w-0">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30">
                  <UserRound className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="flex items-center gap-1.5 min-w-0">
                  <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)] truncate">
                    {t('profile.personalDetailsHeading')}
                  </h2>
                  <InfoHintButton
                    title={t('profile.personalInfoTitle')}
                    body={t('profile.personalInfoBody')}
                    ariaLabel={t('profile.personalInfoTitle')}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={openPersonalEditSheet}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-2xl glossy-subcard px-3.5 py-1.5 text-[13px] font-extrabold text-[var(--text-primary)] hover:border-[#75E900]/50 active:scale-95 transition-all"
              >
                <Pencil className="h-3.5 w-3.5 text-accent-neon" aria-hidden="true" />
                <span>{t('profile.editDetailsBtn')}</span>
              </button>
            </div>

            <dl className="divide-y divide-[var(--border-subtle)] text-sm">
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-xs font-bold text-[var(--text-muted)]">{t('profile.fullNameLabel')}</dt>
                <dd className="text-right font-bold text-[var(--text-primary)]">{profile.full_name}</dd>
              </div>

              {!isDemoAccount && isValidPublicUserId(user?.public_user_id) && (
                <div className="flex items-center justify-between gap-4 py-2.5">
                  <dt className="text-xs font-bold text-[var(--text-muted)]">
                    {t('profile.betonHisabIdLabel')}
                  </dt>
                  <dd className="text-right text-xs font-extrabold tracking-wider text-accent-neon tabular-nums">
                    {user.public_user_id}
                  </dd>
                </div>
              )}

              {user?.email && (
                <div className="flex items-center justify-between gap-4 py-2.5">
                  <dt className="text-xs font-bold text-[var(--text-muted)]">{t('auth.emailLabel')}</dt>
                  <dd className="text-right text-xs font-bold text-[var(--text-secondary)] break-all">
                    {user.email}
                  </dd>
                </div>
              )}

              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-xs font-bold text-[var(--text-muted)]">{t('profile.genderLabel')}</dt>
                <dd className="text-right text-xs font-bold text-[var(--text-primary)]">
                  {profile.gender === 'male' ? (
                    <span className="inline-flex items-center gap-1.5 font-extrabold">
                      <MaleIcon className="h-4 w-4 text-accent-neon shrink-0" />
                      <span>{t('profile.genderMale')}</span>
                    </span>
                  ) : profile.gender === 'female' ? (
                    <span className="inline-flex items-center gap-1.5 font-extrabold">
                      <FemaleIcon className="h-4 w-4 text-accent-neon shrink-0" />
                      <span>{t('profile.genderFemale')}</span>
                    </span>
                  ) : (
                    <span className="text-[var(--text-muted)]">{t('profile.notSet')}</span>
                  )}
                </dd>
              </div>

              <div className="grid grid-cols-3 gap-2 py-2.5">
                <div className="min-w-0">
                  <dt className="text-[11px] sm:text-xs font-bold text-[var(--text-muted)] truncate">
                    {t('profile.bloodGroupLabel')}
                  </dt>
                  <dd className="mt-1 text-xs font-bold text-[var(--text-primary)] truncate">
                    {profile.blood_group ? (
                      <span className="inline-flex items-center gap-1 text-[#C81E1E] dark:text-[#FF6060] font-extrabold">
                        <Droplets className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{profile.blood_group}</span>
                      </span>
                    ) : (
                      <span className="text-[var(--text-muted)]">{t('profile.notSet')}</span>
                    )}
                  </dd>
                </div>

                <div className="min-w-0 text-center">
                  <dt className="text-[11px] sm:text-xs font-bold text-[var(--text-muted)] truncate">
                    {t('profile.heightLabel')}
                  </dt>
                  <dd className="mt-1 text-xs font-bold text-[var(--text-primary)] tabular-nums truncate">
                    {displayHeight ? (
                      <span>{displayHeight}</span>
                    ) : (
                      <span className="text-[var(--text-muted)]">{t('profile.notSet')}</span>
                    )}
                  </dd>
                </div>

                <div className="min-w-0 text-right">
                  <dt className="text-[11px] sm:text-xs font-bold text-[var(--text-muted)] truncate">
                    {t('profile.weightLabel')}
                  </dt>
                  <dd className="mt-1 text-xs font-bold text-[var(--text-primary)] tabular-nums truncate">
                    {displayWeight ? (
                      <span>{displayWeight}</span>
                    ) : (
                      <span className="text-[var(--text-muted)]">{t('profile.notSet')}</span>
                    )}
                  </dd>
                </div>
              </div>

              <div className="flex items-start justify-between gap-4 py-2.5">
                <dt className="text-xs font-bold text-[var(--text-muted)] shrink-0 pt-0.5">
                  {t('profile.addressLabel')}
                </dt>
                <dd className="text-right text-xs font-bold text-[var(--text-primary)] break-words max-w-[65%]">
                  {profile.address?.trim() ? (
                    <span>{profile.address.trim()}</span>
                  ) : (
                    <span className="text-[var(--text-muted)]">{t('profile.notSet')}</span>
                  )}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-xs font-bold text-[var(--text-muted)]">{t('profile.emergencyNameLabel')}</dt>
                <dd className="text-right text-xs font-bold text-[var(--text-primary)]">
                  {profile.emergency_contact_name ? (
                    <span>{profile.emergency_contact_name}</span>
                  ) : (
                    <span className="text-[var(--text-muted)]">{t('profile.notSet')}</span>
                  )}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-4 pt-2.5">
                <dt className="text-xs font-bold text-[var(--text-muted)]">{t('profile.emergencyPhoneLabel')}</dt>
                <dd className="text-right text-xs font-bold text-[var(--text-primary)] tabular-nums">
                  {displayEmergencyPhone ? (
                    <span>{displayEmergencyPhone}</span>
                  ) : (
                    <span className="text-[var(--text-muted)]">{t('profile.notSet')}</span>
                  )}
                </dd>
              </div>
            </dl>
          </motion.section>
        </div>

        <div className="space-y-4 xl:col-span-7">
          {/* 3. Job Details Section */}
          <motion.section
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, delay: 0.06 }}
            className="rounded-3xl glossy-card p-5"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
              <div className="flex items-center gap-2 min-w-0">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30">
                  <Briefcase className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="flex items-center gap-1.5 min-w-0">
                  <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)] truncate">
                    {t('profile.jobDetailsHeading')}
                  </h2>
                  <InfoHintButton
                    title={t('profile.jobInfoTitle')}
                    body={t('profile.jobInfoBody')}
                    ariaLabel={t('profile.jobInfoTitle')}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={openJobEditSheet}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-2xl glossy-subcard px-3.5 py-1.5 text-[13px] font-extrabold text-[var(--text-primary)] hover:border-[#75E900]/50 active:scale-95 transition-all"
              >
                <Pencil className="h-3.5 w-3.5 text-accent-neon" aria-hidden="true" />
                <span>{t('profile.editDetailsBtn')}</span>
              </button>
            </div>

            <dl className="divide-y divide-[var(--border-subtle)] text-sm">
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-xs font-bold text-[var(--text-muted)]">{t('profile.workerId')}</dt>
                <dd className="text-right font-bold text-[var(--text-primary)] tabular-nums">
                  {displayWorkerId || <span className="text-[var(--text-muted)]">{t('profile.notSet')}</span>}
                </dd>
              </div>

              <div className="flex items-start justify-between gap-4 py-2.5">
                <dt className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-muted)] pt-0.5">
                  <span>{t('profile.joinDate')}</span>
                  <InfoHintButton
                    title={t('profile.joinDateInfoTitle')}
                    body={t('profile.joinDateInfoBody')}
                    ariaLabel={t('profile.joinDateInfoTitle')}
                  />
                </dt>
                <dd className="text-right">
                  <div className="font-bold text-[var(--text-primary)] tabular-nums">
                    {formatDateLocalized(profile.join_date, language)}
                  </div>
                  {serviceTenureText && (
                    <div className="mt-0.5 text-[11px] font-semibold text-accent-neon tabular-nums">
                      {t('profile.serviceTenureLabel')}: {serviceTenureText}
                    </div>
                  )}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-xs font-bold text-[var(--text-muted)]">{t('profile.designationLabel')}</dt>
                <dd className="text-right font-bold text-accent-neon">{designationDisplay}</dd>
              </div>

              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-xs font-bold text-[var(--text-muted)]">{t('profile.factory')}</dt>
                <dd className="text-right font-bold text-[var(--text-primary)]">
                  {profile.branch ? `${selectedCompany?.name ?? ''} · ${profile.branch}` : (selectedCompany?.name ?? t('profile.notSet'))}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-xs font-bold text-[var(--text-muted)]">{t('profile.wageSchedule')}</dt>
                <dd className="text-right text-xs font-bold text-[var(--text-primary)]">
                  {language === 'bn' ? activeScheduleMeta.label_bn : activeScheduleMeta.label_en}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-xs font-bold text-[var(--text-muted)] shrink-0">{t('profile.grade')}</dt>
                <dd className="flex items-center justify-end gap-2 min-w-0 text-right">
                  <span
                    className={`h-6 min-w-[26px] px-1.5 rounded-lg inline-flex items-center justify-center text-[10px] font-black tracking-tight shrink-0 tabular-nums ${activeGradeRank.chipClass}`}
                    aria-hidden="true"
                  >
                    {activeGradeRank.chipText}
                  </span>
                  <span className={`font-extrabold truncate ${activeGradeRank.textClass}`}>
                    {gradeName}
                  </span>
                </dd>
              </div>

              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-xs font-bold text-[var(--text-muted)]">{t('profile.baseSalaryField')}</dt>
                <dd className="text-right font-extrabold text-[var(--text-primary)] tabular-nums">
                  {formatCurrencyBDT(profile.base_salary, language)}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-xs font-bold text-[var(--text-muted)]">{t('profile.customOtField')}</dt>
                <dd className="text-right font-bold text-accent-neon tabular-nums">
                  {formatCurrencyBDT(effectiveOtRate, language, 2)}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-xs font-bold text-[var(--text-muted)]">
                  {t('profile.factoryPolicyHeading')}
                </dt>
                <dd className="text-right text-xs font-bold text-[var(--text-primary)] tabular-nums">
                  {formatCurrencyBDT(configuredSnack, language)} / {formatCurrencyBDT(configuredNight, language)}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-xs font-bold text-[var(--text-muted)]">
                  {t('profile.attendanceBonusLabel')}
                </dt>
                <dd className="text-right font-bold text-[var(--text-primary)] tabular-nums">
                  {formatCurrencyBDT(profile.attendance_bonus, language)}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-4 pt-2.5">
                <dt className="text-xs font-bold text-[var(--text-muted)]">{t('profile.targetBonusField')}</dt>
                <dd className="text-right font-bold text-[var(--text-primary)] tabular-nums">
                  {formatCurrencyBDT(profile.target_bonus, language)}
                </dd>
              </div>
            </dl>

            <div className="mt-4 pt-3 border-t border-[var(--border-subtle)]">
              <Link
                to="/settlement"
                className="w-full min-h-[46px] rounded-2xl glossy-subcard px-3.5 py-2.5 flex items-center justify-between gap-2.5 hover:border-[#75E900]/50 active:scale-[0.99] transition-all"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30">
                    <Scale className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <span className="text-xs sm:text-[13px] font-extrabold text-[var(--text-primary)] truncate">
                    {t('settlement.openFromProfileBtn')}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
              </Link>
            </div>
          </motion.section>

          {/* 4. Account & Security Section */}
          <motion.section
            id="account-security"
            ref={securitySectionRef}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, delay: 0.09 }}
            className={`scroll-mt-20 rounded-3xl glossy-card p-5 transition-all duration-300 ${
              securityHighlighted
                ? 'ring-2 ring-[#75E900] dark:ring-[#B8FF35] shadow-[0_0_28px_rgba(117,233,0,0.24)]'
                : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
              <div className="flex items-center gap-2 min-w-0">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="flex items-center gap-1.5 min-w-0">
                  <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)] truncate">
                    {t('profile.accountSecurityHeading')}
                  </h2>
                  <InfoHintButton
                    title={t('profile.accountSecurityInfoTitle')}
                    body={t('profile.accountSecurityInfoBody')}
                    ariaLabel={t('profile.accountSecurityInfoTitle')}
                  />
                </div>
              </div>

              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[var(--text-secondary)] shrink-0">
                {isSupabaseReady ? (
                  <Cloud className="h-3.5 w-3.5 text-accent-neon shrink-0" aria-hidden="true" />
                ) : (
                  <HardDrive className="h-3.5 w-3.5 text-accent-neon shrink-0" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">
                  {isSupabaseReady ? t('profile.syncModeCloud') : t('profile.syncModeLocal')}
                </span>
              </span>
            </div>

            {isDemoAccount && (
              <div className="mt-3 rounded-2xl border border-[#FFB86C]/45 bg-[#FF8A24]/10 p-3.5 space-y-3">
                <p className="text-xs font-bold leading-relaxed text-[#9A4200] dark:text-[#FFCA95]">
                  {t('profile.demoSecurityNotice')}
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleCreateRealAccount()}
                    className="min-h-[42px] rounded-2xl liquid-neon-btn px-3 py-2 text-xs font-extrabold flex items-center justify-center gap-1.5"
                  >
                    <UserPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t('auth.signupTab')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSwitchAccount()}
                    className="min-h-[42px] rounded-2xl glossy-subcard px-3 py-2 text-xs font-extrabold text-[var(--text-primary)] flex items-center justify-center gap-1.5 hover:border-[#75E900]/50 active:scale-95 transition-all"
                  >
                    <LogIn className="h-3.5 w-3.5 text-accent-neon shrink-0" aria-hidden="true" />
                    <span className="truncate">{t('auth.loginTab')}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="divide-y divide-[var(--border-subtle)] text-sm">
              {/* Row 1: Login Email + Change Email */}
              <div className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-[var(--text-muted)]">
                    {t('profile.loginEmailLabel')}
                  </p>
                  <p className="mt-0.5 text-xs sm:text-[13px] font-extrabold text-[var(--text-primary)] [overflow-wrap:anywhere]">
                    {user?.email || t('profile.notSet')}
                  </p>
                  {pendingEmail && (
                    <p className="mt-1 text-[11px] font-bold text-[#B84E00] dark:text-[#FFA754] break-all">
                      {t('profile.emailConfirmationPendingNote', { email: pendingEmail })}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={openChangeEmailSheet}
                  disabled={isDemoAccount}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-2xl glossy-subcard px-3.5 py-1.5 text-[13px] font-extrabold text-[var(--text-primary)] hover:border-[#75E900]/50 active:scale-95 transition-all disabled:opacity-45 disabled:pointer-events-none"
                >
                  <Mail className="h-3.5 w-3.5 text-accent-neon" aria-hidden="true" />
                  <span>{t('profile.changeEmailBtn')}</span>
                </button>
              </div>

              {/* Row 2: Password + Change Password */}
              <div className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-[var(--text-muted)]">
                    {t('profile.passwordSecurityLabel')}
                  </p>
                  <p className="mt-0.5 text-xs font-bold text-[var(--text-secondary)]">
                    {hasAccountPassword || isDemoAccount
                      ? t('profile.passwordProtectedHint')
                      : t('profile.passwordUnsetHint')}
                  </p>
                  {isSupabaseReady && !isDemoAccount && user?.email && (
                    <button
                      type="button"
                      onClick={() => void handleSendResetEmail()}
                      disabled={isSendingReset}
                      className="mt-1 inline-flex items-center text-[11px] font-extrabold text-accent-neon hover:underline disabled:opacity-50"
                    >
                      {t('profile.sendResetEmailBtn')}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={openChangePasswordSheet}
                  disabled={isDemoAccount}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-2xl glossy-subcard px-3.5 py-1.5 text-[13px] font-extrabold text-[var(--text-primary)] hover:border-[#75E900]/50 active:scale-95 transition-all disabled:opacity-45 disabled:pointer-events-none"
                >
                  <KeyRound className="h-3.5 w-3.5 text-accent-neon" aria-hidden="true" />
                  <span>
                    {hasAccountPassword || isDemoAccount
                      ? t('profile.changePasswordBtn')
                      : t('profile.setPasswordBtn')}
                  </span>
                </button>
              </div>

              {/* Row 3: Reminders & Push Alerts */}
              <div className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-[var(--text-muted)]">
                    {t('profile.remindersManageBtn')}
                  </p>
                  <p className="mt-0.5 text-xs font-bold text-accent-neon tabular-nums">
                    {t('profile.remindersActiveCount', {
                      active: formatNumberLocalized(activeReminderCount, language),
                    })}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRemindersSheetOpen(true)}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-2xl glossy-subcard px-3.5 py-1.5 text-[13px] font-extrabold text-[var(--text-primary)] hover:border-[#75E900]/50 active:scale-95 transition-all"
                >
                  <Bell className="h-3.5 w-3.5 text-accent-neon" aria-hidden="true" />
                  <span>{t('profile.editDetailsBtn')}</span>
                </button>
              </div>
            </div>

            {/* Row 4: Data Backup Export & Account Switch / Sign Out */}
            <div className="mt-3 pt-3 border-t border-[var(--border-subtle)] grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleExportBackup}
                className="min-h-[44px] rounded-2xl glossy-subcard px-3 py-2 text-xs sm:text-[13px] font-extrabold text-[var(--text-primary)] flex items-center justify-center gap-1.5 hover:border-[#75E900]/50 active:scale-95 transition-all"
              >
                <Download className="h-4 w-4 text-accent-neon shrink-0" aria-hidden="true" />
                <span className="truncate">{t('profile.exportBackupBtn')}</span>
              </button>

              <button
                type="button"
                onClick={() => setLogoutSheetOpen(true)}
                className="min-h-[44px] rounded-2xl glossy-subcard px-3 py-2 text-xs sm:text-[13px] font-extrabold text-[#C81E1E] dark:text-[#FF7070] flex items-center justify-center gap-1.5 hover:border-[#FF4545]/50 active:scale-95 transition-all"
              >
                <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{t('profile.switchOrSignOutBtn')}</span>
              </button>
            </div>
          </motion.section>
        </div>
      </div>

      {/* BottomSheet: Edit Personal Details */}
      <BottomSheet
        isOpen={personalEditOpen}
        onClose={() => setPersonalEditOpen(false)}
        title={t('profile.editPersonalTitle')}
        titleExtra={
          <InfoHintButton
            title={t('profile.personalInfoTitle')}
            body={t('profile.personalInfoBody')}
            ariaLabel={t('profile.personalInfoTitle')}
          />
        }
        historyId="profile-personal-edit"
        onRestore={() => {
          if (!personalEditOpen) openPersonalEditSheet();
        }}
      >
        <form onSubmit={handleSavePersonalDetails} className="space-y-3.5">
          <div>
            <label htmlFor="edit-name" className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
              {t('profile.fullNameLabel')}
            </label>
            <div className="relative">
              <input
                id="edit-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                className="app-input pr-9"
              />
              {fullName.trim().length > 0 && <FilledCheckBadge />}
            </div>
          </div>

          <div>
            <span className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
              {t('profile.genderLabel')}
            </span>
            <GenderSelector value={gender} onChange={setGender} />
          </div>

          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <div className="flex flex-col justify-between min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                <label
                  htmlFor="edit-blood-group"
                  className="text-[11px] sm:text-xs font-bold text-[var(--text-secondary)] leading-tight"
                >
                  {t('profile.bloodGroupLabel')}
                </label>
                <OptionalBadge label={t('profile.optionalTag')} />
              </div>
              <ModernSelect
                id="edit-blood-group"
                value={bloodGroup}
                onChange={setBloodGroup}
                options={bloodGroupOptions}
                ariaLabel={t('profile.bloodGroupLabel')}
                showSelectedCheck
              />
            </div>

            <div className="flex flex-col justify-between min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                <label
                  htmlFor="edit-height"
                  className="text-[11px] sm:text-xs font-bold text-[var(--text-secondary)] leading-tight"
                >
                  {t('profile.heightLabel')}
                </label>
                <OptionalBadge label={t('profile.optionalTag')} />
              </div>
              <div className="relative">
                <input
                  id="edit-height"
                  type="text"
                  value={height}
                  onChange={(e) => setHeight(e.target.value)}
                  placeholder={t('profile.heightPlaceholder')}
                  className="app-input pr-8"
                />
                {height.trim().length > 0 && <FilledCheckBadge />}
              </div>
            </div>

            <div className="flex flex-col justify-between min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                <label
                  htmlFor="edit-weight"
                  className="text-[11px] sm:text-xs font-bold text-[var(--text-secondary)] leading-tight"
                >
                  {t('profile.weightLabel')}
                </label>
                <OptionalBadge label={t('profile.optionalTag')} />
              </div>
              <div className="relative">
                <input
                  id="edit-weight"
                  type="number"
                  min="1"
                  max="300"
                  step="0.5"
                  value={weight}
                  onChange={(e) => setWeight(e.target.value)}
                  placeholder={t('profile.weightPlaceholder')}
                  className="app-input pr-8 tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                {weight.trim() !== '' && Number(weight) > 0 && <FilledCheckBadge />}
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label htmlFor="edit-address" className="text-xs font-bold text-[var(--text-secondary)]">
                {t('profile.addressLabel')}
              </label>
              <OptionalBadge label={t('profile.optionalTag')} />
            </div>
            <div className="relative">
              <textarea
                id="edit-address"
                rows={2}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder={t('profile.addressPlaceholder')}
                className="app-input min-h-[72px] resize-none pr-9"
              />
              {address.trim().length > 0 && <FilledCheckBadge positionClass="top-3 right-2.5" />}
            </div>
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-3">
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">
              {t('profile.emergencyHeading')}
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label
                    htmlFor="edit-emergency-name"
                    className="text-xs font-bold text-[var(--text-secondary)]"
                  >
                    {t('profile.emergencyNameLabel')}
                  </label>
                  <OptionalBadge label={t('profile.optionalTag')} />
                </div>
                <div className="relative">
                  <input
                    id="edit-emergency-name"
                    type="text"
                    value={emergencyName}
                    onChange={(e) => setEmergencyName(e.target.value)}
                    className="app-input pr-9"
                  />
                  {emergencyName.trim().length > 0 && <FilledCheckBadge />}
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label
                    htmlFor="edit-emergency-phone"
                    className="text-xs font-bold text-[var(--text-secondary)]"
                  >
                    {t('profile.emergencyPhoneLabel')}
                  </label>
                  <OptionalBadge label={t('profile.optionalTag')} />
                </div>
                <div className="relative">
                  <input
                    id="edit-emergency-phone"
                    type="tel"
                    value={emergencyPhone}
                    onChange={(e) => setEmergencyPhone(e.target.value)}
                    placeholder="017XX-XXXXXX"
                    className="app-input pr-9 tabular-nums"
                  />
                  {emergencyPhone.trim().length > 0 && <FilledCheckBadge />}
                </div>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={savingPersonal}
            className="w-full min-h-[48px] rounded-2xl liquid-neon-btn px-4 py-3 text-sm font-extrabold disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {t('profile.saveProfile')}
          </button>
        </form>
      </BottomSheet>

      {/* BottomSheet: Edit Job Details */}
      <BottomSheet
        isOpen={jobEditOpen}
        onClose={() => setJobEditOpen(false)}
        title={t('profile.editJobTitle')}
        titleExtra={
          <InfoHintButton
            title={t('profile.jobInfoTitle')}
            body={t('profile.jobInfoBody')}
            ariaLabel={t('profile.jobInfoTitle')}
          />
        }
        historyId="profile-job-edit"
        onRestore={() => {
          if (!jobEditOpen) openJobEditSheet();
        }}
      >
        <form onSubmit={handleSaveJobDetails} className="space-y-3.5">
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label
                htmlFor="edit-worker-id"
                className="text-xs font-bold text-[var(--text-secondary)]"
              >
                {t('profile.workerId')}
              </label>
              <OptionalBadge label={t('profile.optionalTag')} />
            </div>
            <div className="relative">
              <input
                id="edit-worker-id"
                type="text"
                value={workerId}
                onChange={(e) => setWorkerId(e.target.value)}
                placeholder={t('onboarding.workerIdPlaceholder')}
                className="app-input pr-9 tabular-nums"
              />
              {workerId.trim().length > 0 && <FilledCheckBadge />}
            </div>
          </div>

          <div>
            <label
              htmlFor="edit-join-date"
              className="block text-xs font-bold text-[var(--text-secondary)] mb-1"
            >
              {t('profile.joinDate')}
            </label>
            <SmartDateInput
              id="edit-join-date"
              value={joinDate}
              onChange={setJoinDate}
              language={language}
              maxDate={getTodayIsoDate()}
              ariaLabel={t('profile.joinDate')}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="edit-factory"
                className="block text-xs font-bold text-[var(--text-secondary)] mb-1"
              >
                {t('profile.factory')}
              </label>
              <ModernSelect
                id="edit-factory"
                value={companyId}
                onChange={(nextId) => {
                  setCompanyId(nextId);
                  const comp = companies.find((c) => c.id === nextId);
                  setBranch(comp?.branches[0] ?? '');
                }}
                options={companyOptions}
                searchable
                searchPlaceholder={t('onboarding.searchCompanyPlaceholder')}
                emptyText={t('onboarding.noCompanyFound')}
                ariaLabel={t('profile.factory')}
                showSelectedCheck
                onAddCustom={handleAddCustomFactory}
                customAddLabel={t('profile.addCustomBtn')}
                customAddInputPlaceholder={t('profile.customFactoryPlaceholder')}
                customAddConfirmLabel={t('profile.addBtn')}
              />
            </div>

            <div>
              <label
                htmlFor="edit-branch"
                className="block text-xs font-bold text-[var(--text-secondary)] mb-1"
              >
                {t('profile.branch')}
              </label>
              {branchOptions.length > 0 ? (
                <ModernSelect
                  id="edit-branch"
                  value={branch}
                  onChange={setBranch}
                  options={branchOptions}
                  placeholder={t('onboarding.branchPlaceholder')}
                  searchable
                  searchPlaceholder={t('profile.searchBranchPlaceholder')}
                  ariaLabel={t('profile.branch')}
                  showSelectedCheck
                  onAddCustom={handleAddCustomBranch}
                  customAddLabel={t('profile.addCustomBtn')}
                  customAddInputPlaceholder={t('profile.customBranchPlaceholder')}
                  customAddConfirmLabel={t('profile.addBtn')}
                />
              ) : (
                <input
                  id="edit-branch"
                  type="text"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder={t('onboarding.branchPlaceholder')}
                  className="app-input"
                />
              )}
            </div>
          </div>

          {/* Wage Schedule Switcher */}
          <div>
            <label
              htmlFor="edit-schedule"
              className="block text-xs font-bold text-[var(--text-secondary)] mb-1"
            >
              {t('profile.wageSchedule')}
            </label>
            <ModernSelect
              id="edit-schedule"
              value={wageScheduleId}
              onChange={handleScheduleChange}
              options={scheduleOptions}
              ariaLabel={t('profile.wageSchedule')}
              showSelectedCheck
            />
            <p className="mt-1 text-[11px] font-medium text-[var(--text-muted)] leading-snug">
              {language === 'bn' ? formScheduleMeta.source_bn : formScheduleMeta.source_en}
            </p>
          </div>

          {/* Separate Wage Grade & Designation with Auto-Sync + (i) Info Buttons */}
          <div className="grid grid-cols-1 gap-3">
            <div>
              <div className="flex items-center gap-1.5 mb-1">
                <label
                  htmlFor="edit-grade"
                  className="text-xs font-bold text-[var(--text-secondary)]"
                >
                  {t('profile.grade')}
                </label>
                <InfoHintButton
                  title={t('profile.gradeInfoTitle')}
                  body={t('profile.gradeInfoBody')}
                  ariaLabel={t('profile.gradeInfoTitle')}
                />
              </div>
              <ModernSelect
                id="edit-grade"
                value={gradeId}
                onChange={handleEditGradeChange}
                options={gradeOptions}
                searchable
                searchPlaceholder={t('profile.searchGradePlaceholder')}
                ariaLabel={t('profile.grade')}
                showSelectedCheck
                onAddCustom={handleAddCustomGrade}
                customAddLabel={t('profile.addCustomBtn')}
                customAddInputPlaceholder={t('profile.customGradePlaceholder')}
                customAddConfirmLabel={t('profile.addBtn')}
              />
            </div>

            <div>
              <div className="flex items-center gap-1.5 mb-1">
                <label
                  htmlFor="edit-designation"
                  className="text-xs font-bold text-[var(--text-secondary)]"
                >
                  {t('profile.designationLabel')}
                </label>
                <InfoHintButton
                  title={t('profile.designationInfoTitle')}
                  body={t('profile.designationInfoBody')}
                  ariaLabel={t('profile.designationInfoTitle')}
                />
              </div>
              <ModernSelect
                id="edit-designation"
                value={designationChoice}
                onChange={setDesignationChoice}
                options={designationOptions}
                searchable
                searchPlaceholder={t('profile.searchRolePlaceholder')}
                ariaLabel={t('profile.designationLabel')}
                showSelectedCheck
                onAddCustom={handleAddCustomDesignation}
                customAddLabel={t('profile.addCustomBtn')}
                customAddInputPlaceholder={t('profile.customDesignationPlaceholder')}
                customAddConfirmLabel={t('profile.addBtn')}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col justify-between">
              <div className="flex items-center gap-1.5 mb-1">
                <label
                  htmlFor="edit-base-salary"
                  className="text-xs font-bold text-[var(--text-secondary)]"
                >
                  {t('profile.baseSalaryField')}
                </label>
                <InfoHintButton
                  title={t('profile.baseSalaryInfoTitle')}
                  body={t('profile.baseSalaryInfoBody')}
                  ariaLabel={t('profile.baseSalaryInfoTitle')}
                />
              </div>
              <div className="relative">
                <input
                  id="edit-base-salary"
                  type="number"
                  min="0"
                  value={baseSalary}
                  onChange={(e) => setBaseSalary(e.target.value)}
                  className="app-input pr-9 font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                {baseSalary.trim() !== '' && <FilledCheckBadge />}
              </div>
            </div>

            <div className="flex flex-col justify-between">
              <div className="flex items-center gap-1.5 mb-1">
                <label
                  htmlFor="edit-custom-ot"
                  className="text-xs font-bold text-[var(--text-secondary)]"
                >
                  {t('profile.customOtField')}
                </label>
                <InfoHintButton
                  title={t('profile.customOtInfoTitle')}
                  body={t('profile.customOtInfoBody')}
                  ariaLabel={t('profile.customOtInfoTitle')}
                />
              </div>
              <div className="relative">
                <input
                  id="edit-custom-ot"
                  type="number"
                  min="0"
                  step="0.5"
                  placeholder={String(
                    calculateHourlyOtRate(
                      isCustomGradeId(gradeId)
                        ? buildCustomWageGrade(gradeId, Number(baseSalary) || 17000).basic_wage
                        : formGrades.find((g) => g.id === gradeId)?.basic_wage ??
                            activeGrade.basic_wage,
                      null,
                      profile.dearness_allowance ?? 0
                    )
                  )}
                  value={customOtRate}
                  onChange={(e) => setCustomOtRate(e.target.value)}
                  className="app-input pr-9 font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                {customOtRate.trim() !== '' && <FilledCheckBadge />}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col justify-between">
              <div className="flex items-center gap-1.5 mb-1">
                <label
                  htmlFor="edit-att-bonus"
                  className="text-xs font-bold text-[var(--text-secondary)]"
                >
                  {t('profile.attendanceBonusLabel')}
                </label>
                <InfoHintButton
                  title={t('profile.attendanceBonusInfoTitle')}
                  body={t('profile.attendanceBonusInfoBody')}
                  ariaLabel={t('profile.attendanceBonusInfoTitle')}
                />
              </div>
              <div className="relative">
                <input
                  id="edit-att-bonus"
                  type="number"
                  min="0"
                  value={attendanceBonus}
                  onChange={(e) => setAttendanceBonus(e.target.value)}
                  className="app-input pr-9 font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                {attendanceBonus.trim() !== '' && <FilledCheckBadge />}
              </div>
            </div>

            <div className="flex flex-col justify-between">
              <label
                htmlFor="edit-target-bonus"
                className="block text-xs font-bold text-[var(--text-secondary)] mb-1"
              >
                {t('profile.targetBonusField')}
              </label>
              <div className="relative">
                <input
                  id="edit-target-bonus"
                  type="number"
                  min="0"
                  value={targetBonus}
                  onChange={(e) => setTargetBonus(e.target.value)}
                  className="app-input pr-9 font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                {targetBonus.trim() !== '' && <FilledCheckBadge />}
              </div>
            </div>
          </div>

          {/* Factory Policy Allowance Rates (Configurable) */}
          <div className="border-t border-[var(--border-subtle)] pt-3 space-y-2">
            <div>
              <div className="flex items-center gap-1.5">
                <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  {t('profile.factoryPolicyHeading')}
                </p>
                <InfoHintButton
                  title={t('profile.factoryPolicyInfoTitle')}
                  body={t('profile.factoryPolicyInfoBody')}
                  ariaLabel={t('profile.factoryPolicyInfoTitle')}
                />
              </div>
              <p className="mt-0.5 text-[11px] font-medium text-[var(--text-muted)] leading-snug">
                {t('profile.factoryPolicyHint')}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col justify-between">
                <label
                  htmlFor="edit-snack-rate"
                  className="block text-xs font-bold text-[var(--text-secondary)] mb-1"
                >
                  {t('profile.snackBillRateLabel')}
                </label>
                <div className="relative">
                  <input
                    id="edit-snack-rate"
                    type="number"
                    min="0"
                    value={snackBillRate}
                    onChange={(e) => setSnackBillRate(e.target.value)}
                    className="app-input pr-9 font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  />
                  {snackBillRate.trim() !== '' && <FilledCheckBadge />}
                </div>
              </div>
              <div className="flex flex-col justify-between">
                <label
                  htmlFor="edit-night-rate"
                  className="block text-xs font-bold text-[var(--text-secondary)] mb-1"
                >
                  {t('profile.nightBillRateLabel')}
                </label>
                <div className="relative">
                  <input
                    id="edit-night-rate"
                    type="number"
                    min="0"
                    value={nightBillRate}
                    onChange={(e) => setNightBillRate(e.target.value)}
                    className="app-input pr-9 font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  />
                  {nightBillRate.trim() !== '' && <FilledCheckBadge />}
                </div>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={savingJob}
            className="w-full min-h-[48px] rounded-2xl liquid-neon-btn px-4 py-3 text-sm font-extrabold disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {t('profile.saveProfile')}
          </button>
        </form>
      </BottomSheet>

      {/* BottomSheet: Change Login Email */}
      <BottomSheet
        isOpen={emailSheetOpen}
        onClose={() => setEmailSheetOpen(false)}
        title={t('profile.editEmailTitle')}
        titleExtra={
          <InfoHintButton
            title={t('profile.changeEmailInfoTitle')}
            body={t('profile.changeEmailInfoBody')}
            ariaLabel={t('profile.changeEmailInfoTitle')}
          />
        }
        historyId="profile-change-email"
        onRestore={() => setEmailSheetOpen(true)}
      >
        <form onSubmit={handleUpdateEmail} className="space-y-3.5">
          <div className="rounded-2xl glossy-subcard px-3.5 py-2.5">
            <p className="text-[11px] font-bold text-[var(--text-muted)]">
              {t('profile.currentEmailLabel')}
            </p>
            <p className="mt-0.5 text-xs font-extrabold text-[var(--text-primary)] break-all">
              {user?.email || t('profile.notSet')}
            </p>
          </div>

          <div>
            <label htmlFor="profile-new-email" className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
              {t('profile.newEmailLabel')}
            </label>
            <input
              ref={newEmailInputRef}
              id="profile-new-email"
              type="email"
              autoComplete="email"
              enterKeyHint="next"
              placeholder="name@example.com"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  confirmEmailInputRef.current?.focus();
                }
              }}
              required
              className="app-input"
            />
          </div>

          <div>
            <label htmlFor="profile-confirm-email" className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
              {t('profile.confirmNewEmailLabel')}
            </label>
            <div className="relative">
              <input
                ref={confirmEmailInputRef}
                id="profile-confirm-email"
                type="email"
                autoComplete="email"
                enterKeyHint={hasAccountPassword ? 'next' : 'done'}
                placeholder="name@example.com"
                value={confirmNewEmail}
                onChange={(e) => setConfirmNewEmail(e.target.value)}
                onKeyDown={(e) => {
                  if (hasAccountPassword && e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    emailPassInputRef.current?.focus();
                  }
                }}
                required
                className={`app-input ${emailMatchState !== 'idle' ? 'pr-10' : ''} ${
                  emailMatchState === 'match'
                    ? '!border-[#75E900] dark:!border-[#B8FF35] ring-2 ring-[#75E900]/20 dark:ring-[#B8FF35]/20'
                    : emailMatchState === 'mismatch'
                      ? '!border-[#FF4545] ring-2 ring-[#FF4545]/20'
                      : ''
                }`}
              />
              {emailMatchState === 'match' && (
                <CheckCircle2
                  className="w-4 h-4 text-accent-neon absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
              )}
              {emailMatchState === 'mismatch' && (
                <XCircle
                  className="w-4 h-4 text-[#FF4545] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
              )}
            </div>
            {emailMatchState !== 'idle' && (
              <p
                aria-live="polite"
                className={`mt-1.5 flex items-center gap-1 text-[11px] font-extrabold ${
                  emailMatchState === 'match'
                    ? 'text-accent-neon'
                    : 'text-[#FF4545]'
                }`}
              >
                {emailMatchState === 'match' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {emailMatchState === 'match'
                    ? t('profile.emailsMatch')
                    : t('profile.emailsDoNotMatch')}
                </span>
              </p>
            )}
          </div>

          {hasAccountPassword && (
            <div>
              <label htmlFor="profile-email-curr-pass" className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                {t('profile.currentPasswordLabel')}
              </label>
              <div className="relative">
                <input
                  ref={emailPassInputRef}
                  id="profile-email-curr-pass"
                  type={showEmailPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  enterKeyHint="done"
                  value={emailCurrentPassword}
                  onChange={(e) => setEmailCurrentPassword(e.target.value)}
                  required
                  className="app-input pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowEmailPassword((v) => !v)}
                  aria-label={showEmailPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                >
                  {showEmailPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={isUpdatingEmail}
            className="w-full min-h-[48px] rounded-2xl liquid-neon-btn px-4 py-3 text-sm font-extrabold disabled:opacity-60"
          >
            {t('profile.changeEmailBtn')}
          </button>
        </form>
      </BottomSheet>

      {/* BottomSheet: Change / Set Password */}
      <BottomSheet
        isOpen={passwordSheetOpen}
        onClose={() => setPasswordSheetOpen(false)}
        title={hasAccountPassword ? t('profile.changePasswordBtn') : t('profile.setPasswordBtn')}
        titleExtra={
          <InfoHintButton
            title={t('profile.changePasswordInfoTitle')}
            body={t('profile.changePasswordInfoBody')}
            ariaLabel={t('profile.changePasswordInfoTitle')}
          />
        }
        historyId="profile-change-password"
        onRestore={() => setPasswordSheetOpen(true)}
      >
        <form onSubmit={handleUpdatePassword} className="space-y-3.5">
          {hasAccountPassword && (
            <div>
              <label htmlFor="profile-curr-pass" className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                {t('profile.currentPasswordLabel')}
              </label>
              <div className="relative">
                <input
                  ref={currPassInputRef}
                  id="profile-curr-pass"
                  type={showPasswords ? 'text' : 'password'}
                  autoComplete="current-password"
                  enterKeyHint="next"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      newPassInputRef.current?.focus();
                    }
                  }}
                  required
                  className="app-input pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowPasswords((v) => !v)}
                  aria-label={showPasswords ? t('auth.hidePassword') : t('auth.showPassword')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                >
                  {showPasswords ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          )}

          <div>
            <label htmlFor="profile-new-pass" className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
              {t('profile.newPasswordLabel')}
            </label>
            <div className="relative">
              <input
                ref={newPassInputRef}
                id="profile-new-pass"
                type={showPasswords ? 'text' : 'password'}
                autoComplete="new-password"
                enterKeyHint="next"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    confirmNewPassInputRef.current?.focus();
                  }
                }}
                minLength={6}
                required
                className={`app-input ${!hasAccountPassword ? 'pr-11' : ''}`}
              />
              {!hasAccountPassword && (
                <button
                  type="button"
                  onClick={() => setShowPasswords((v) => !v)}
                  aria-label={showPasswords ? t('auth.hidePassword') : t('auth.showPassword')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                >
                  {showPasswords ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              )}
            </div>
            <PasswordStrengthMeter password={newPassword} />
          </div>

          <div>
            <label
              htmlFor="profile-confirm-new-pass"
              className="block text-xs font-bold text-[var(--text-secondary)] mb-1"
            >
              {t('profile.confirmNewPasswordLabel')}
            </label>
            <div className="relative">
              <input
                ref={confirmNewPassInputRef}
                id="profile-confirm-new-pass"
                type={showPasswords ? 'text' : 'password'}
                autoComplete="new-password"
                enterKeyHint="done"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={6}
                required
                className={`app-input ${passwordMatchState !== 'idle' ? 'pr-10' : ''} ${
                  passwordMatchState === 'match'
                    ? '!border-[#75E900] dark:!border-[#B8FF35] ring-2 ring-[#75E900]/20 dark:ring-[#B8FF35]/20'
                    : passwordMatchState === 'mismatch'
                      ? '!border-[#FF4545] ring-2 ring-[#FF4545]/20'
                      : ''
                }`}
              />
              {passwordMatchState === 'match' && (
                <CheckCircle2
                  className="w-4 h-4 text-accent-neon absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
              )}
              {passwordMatchState === 'mismatch' && (
                <XCircle
                  className="w-4 h-4 text-[#FF4545] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
              )}
            </div>
            {passwordMatchState !== 'idle' && (
              <p
                aria-live="polite"
                className={`mt-1.5 flex items-center gap-1 text-[11px] font-extrabold ${
                  passwordMatchState === 'match'
                    ? 'text-accent-neon'
                    : 'text-[#FF4545]'
                }`}
              >
                {passwordMatchState === 'match' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {passwordMatchState === 'match'
                    ? t('auth.passwordsMatch')
                    : t('auth.passwordsDoNotMatch')}
                </span>
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={isUpdatingPassword}
            className="w-full min-h-[48px] rounded-2xl liquid-neon-btn px-4 py-3 text-sm font-extrabold disabled:opacity-60"
          >
            {hasAccountPassword ? t('profile.changePasswordBtn') : t('profile.setPasswordBtn')}
          </button>
        </form>
      </BottomSheet>

      {/* BottomSheet: Reminders & Push Alerts */}
      <BottomSheet
        isOpen={remindersSheetOpen}
        onClose={() => setRemindersSheetOpen(false)}
        title={t('profile.notificationsHeading')}
        titleExtra={
          <InfoHintButton
            title={t('profile.remindersInfoTitle')}
            body={t('profile.remindersInfoBody')}
            ariaLabel={t('profile.remindersInfoTitle')}
          />
        }
        historyId="profile-reminders"
        onRestore={() => setRemindersSheetOpen(true)}
      >
        <div className="divide-y divide-[var(--border-subtle)]">
          {[
            {
              id: 'profile-pref-push',
              label: t('profile.pushNotificationsLabel'),
              description: t('profile.pushNotificationsDesc'),
              checked: notificationPrefs.pushEnabled,
              onChange: (val: boolean) => {
                void handleTogglePush(val);
              },
            },
            {
              id: 'profile-pref-daily',
              label: t('profile.dailyLogReminder'),
              description: t('profile.dailyLogReminderDesc'),
              checked: notificationPrefs.dailyLogReminder,
              onChange: (val: boolean) => setNotificationPrefs({ dailyLogReminder: val }),
            },
            {
              id: 'profile-pref-payday',
              label: t('profile.paydayAlert'),
              description: t('profile.paydayAlertDesc'),
              checked: notificationPrefs.paydayAlert,
              onChange: (val: boolean) => setNotificationPrefs({ paydayAlert: val }),
            },
            {
              id: 'profile-pref-holiday',
              label: t('profile.holidayAlert'),
              description: t('profile.holidayAlertDesc'),
              checked: notificationPrefs.holidayCompAlert,
              onChange: (val: boolean) => setNotificationPrefs({ holidayCompAlert: val }),
            },
          ].map((item) => (
            <div key={item.id} className="flex min-h-[56px] items-center justify-between gap-3 py-2.5">
              <label htmlFor={item.id} className="min-w-0 flex-1 cursor-pointer">
                <p className="text-sm font-semibold text-[var(--text-primary)]">{item.label}</p>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">{item.description}</p>
              </label>
              <button
                id={item.id}
                type="button"
                role="switch"
                aria-checked={item.checked}
                onClick={() => item.onChange(!item.checked)}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus:outline-none ${
                  item.checked ? 'bg-[#75E900] dark:bg-[#B8FF35]' : 'bg-[var(--border-strong)]'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full shadow-sm transition-transform ${
                    item.checked ? 'translate-x-6 bg-white dark:bg-[#090D0A]' : 'translate-x-1 bg-white'
                  }`}
                />
              </button>
            </div>
          ))}
        </div>
      </BottomSheet>

      {/* BottomSheet: Switch Account / Sign Out Confirmation */}
      <BottomSheet
        isOpen={logoutSheetOpen}
        onClose={() => setLogoutSheetOpen(false)}
        title={t('profile.logoutConfirmTitle')}
        subtitle={t('profile.logoutConfirmDesc')}
        historyId="profile-logout"
        onRestore={() => setLogoutSheetOpen(true)}
      >
        <div className="grid grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            onClick={() => setLogoutSheetOpen(false)}
            className="min-h-[48px] rounded-2xl glossy-subcard px-4 text-sm font-extrabold text-[var(--text-primary)] active:scale-95 transition-transform"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            onClick={async () => {
              setLogoutSheetOpen(false);
              await handleSwitchAccount();
            }}
            className="min-h-[48px] rounded-2xl liquid-red-btn px-4 text-sm font-extrabold"
          >
            {t('profile.confirmLogoutBtn')}
          </button>
        </div>
      </BottomSheet>
    </div>
  );
};
