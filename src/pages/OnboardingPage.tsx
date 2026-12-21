import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { BrandLogo } from '../components/BrandLogo';
import { GenderSelector } from '../components/GenderSelector';
import { InfoHintButton } from '../components/InfoHintButton';
import { LanguageToggle } from '../components/LanguageToggle';
import { ModernSelect, type ModernSelectOption } from '../components/ModernSelect';
import { SmartDateInput } from '../components/SmartDateInput';
import { ThemeToggle } from '../components/ThemeToggle';
import { useApp } from '../context/AppContext';
import { useOverlayHistory, useOverlayLayer } from '../context/OverlayHistoryContext';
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
import { calculateGrossFromGrade, calculateHourlyOtRate } from '../utils/calculations';
import {
  formatCurrencyBDT,
  formatDateLocalized,
  getTodayIsoDate,
} from '../utils/dateHelpers';
import { getWageGradeRankTheme } from '../utils/wageGradeRank';
import { classifySupabaseError } from '../utils/supabaseMutationHelpers';

export const OnboardingPage: React.FC = () => {
  const { t } = useTranslation();
  const {
    user,
    profile,
    language,
    companies,
    addCustomCompany,
    addCompanyBranch,
    completeOnboarding,
    signOut,
  } = useApp();
  const overlayHistory = useOverlayHistory();
  const navigate = useNavigate();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [submitting, setSubmitting] = useState(false);

  const fullNameRef = useRef<HTMLInputElement | null>(null);
  const workerIdRef = useRef<HTMLInputElement | null>(null);
  const baseSalaryRef = useRef<HTMLInputElement | null>(null);
  const otRateRef = useRef<HTMLInputElement | null>(null);
  const attBonusRef = useRef<HTMLInputElement | null>(null);

  const [fullName, setFullName] = useState('');
  const [workerId, setWorkerId] = useState('');
  const [joinDate, setJoinDate] = useState(getTodayIsoDate());
  const [gender, setGender] = useState<Gender | ''>(profile.gender ?? '');
  const [bloodGroup, setBloodGroup] = useState<string>('O+');

  useEffect(() => {
    if (profile.gender && !gender) {
      setGender(profile.gender);
    }
  }, [profile.gender, gender]);

  const [selectedCompanyId, setSelectedCompanyId] = useState(companies[0]?.id ?? '');
  const [branch, setBranch] = useState(companies[0]?.branches[0] ?? '');

  const [wageScheduleId, setWageScheduleId] = useState<WageScheduleId>('rmg-2026');
  const scheduleGrades = useMemo(() => getGradesForSchedule(wageScheduleId), [wageScheduleId]);
  const [selectedGradeId, setSelectedGradeId] = useState<string>('grade-4');
  const [customAddedGrades, setCustomAddedGrades] = useState<string[]>([]);
  const [designationChoice, setDesignationChoice] = useState<string>(
    getDefaultDesignationIdForGrade('grade-4')
  );
  const [customAddedDesignations, setCustomAddedDesignations] = useState<string[]>([]);

  useOverlayLayer({
    id: 'onboarding:step2',
    isOpen: step >= 2,
    onDismiss: () => setStep((s) => (s >= 2 ? 1 : s)),
    onRestore: () => setStep((s) => (s < 2 ? 2 : s)),
  });

  useOverlayLayer({
    id: 'onboarding:step3',
    isOpen: step >= 3,
    onDismiss: () => setStep((s) => (s >= 3 ? 2 : s)),
    onRestore: () => setStep((s) => (s < 3 ? 3 : s)),
  });

  useOverlayLayer({
    id: 'onboarding:step4',
    isOpen: step >= 4,
    onDismiss: () => setStep((s) => (s >= 4 ? 3 : s)),
    onRestore: () => setStep((s) => (s < 4 ? 4 : s)),
  });

  const presetGrade = useMemo(
    () => scheduleGrades.find((g) => g.id === selectedGradeId) ?? null,
    [scheduleGrades, selectedGradeId]
  );

  const initialDefaultGrade =
    scheduleGrades.find((g) => g.id === 'grade-4') ?? scheduleGrades[scheduleGrades.length - 1];

  const [baseSalary, setBaseSalary] = useState<string>(
    initialDefaultGrade ? String(calculateGrossFromGrade(initialDefaultGrade)) : '17000'
  );
  const [otRate, setOtRate] = useState<string>(
    initialDefaultGrade
      ? String(calculateHourlyOtRate(initialDefaultGrade.basic_wage))
      : '88.27'
  );
  const [otManuallyEdited, setOtManuallyEdited] = useState(false);
  const [attendanceBonus, setAttendanceBonus] = useState<string>('300');

  useEffect(() => {
    if (companies.length === 0) return;
    const exists = companies.some((c) => c.id === selectedCompanyId);
    if (!exists) {
      setSelectedCompanyId(companies[0].id);
      setBranch((prev) => (prev.trim() ? prev : companies[0].branches[0] ?? ''));
    }
  }, [companies, selectedCompanyId]);

  const selectedCompany = useMemo(
    () => companies.find((c) => c.id === selectedCompanyId) ?? null,
    [companies, selectedCompanyId]
  );

  const companyOptions = useMemo<ModernSelectOption[]>(
    () =>
      companies.map((c) => ({
        value: c.id,
        label: c.name,
        subtitle: c.branches.join(' · '),
      })),
    [companies]
  );

  const branchOptions = useMemo<ModernSelectOption[]>(() => {
    const list = selectedCompany?.branches ?? [];
    return list.map((b) => ({ value: b, label: b }));
  }, [selectedCompany]);

  const scheduleOptions = useMemo<ModernSelectOption[]>(
    () => [
      {
        value: 'rmg-2026',
        label: language === 'bn' ? WAGE_SCHEDULES_METADATA['rmg-2026'].label_bn : WAGE_SCHEDULES_METADATA['rmg-2026'].label_en,
        hint: language === 'bn' ? '১ ডিসেম্বর ২০২৬ থেকে কার্যকর' : 'Effective Dec 1, 2026',
        badge: '2026',
      },
    ],
    [language]
  );

  const gradeOptions = useMemo<ModernSelectOption[]>(() => {
    const customIds = new Set(customAddedGrades);
    if (isCustomGradeId(selectedGradeId) && selectedGradeId) {
      customIds.add(selectedGradeId);
    }
    const numericBase = Math.max(0, Number(baseSalary) || 17000);
    const customOpts: ModernSelectOption[] = Array.from(customIds).map((cid) => {
      const built = buildCustomWageGrade(cid, numericBase);
      return {
        value: cid,
        label: extractCustomGradeName(cid),
        badge: t('profile.customTag'),
        subtitle: `${t('infoHub.wageColumns.basic')}: ${formatCurrencyBDT(built.basic_wage, language)}`,
        accent: getWageGradeRankTheme(cid, language),
      };
    });
    const presetOpts: ModernSelectOption[] = scheduleGrades.map((g) => ({
      value: g.id,
      label: language === 'bn' && g.grade_name_bn ? g.grade_name_bn : g.grade_name,
      hint: `${t('infoHub.wageColumns.basic')}: ${formatCurrencyBDT(g.basic_wage, language)}`,
      badge: formatCurrencyBDT(calculateGrossFromGrade(g), language),
      accent: getWageGradeRankTheme(g.id, language),
    }));
    return [...customOpts, ...presetOpts];
  }, [baseSalary, customAddedGrades, language, scheduleGrades, selectedGradeId, t]);

  const designationOptions = useMemo<ModernSelectOption[]>(() => {
    const customSet = new Set(
      customAddedDesignations.filter((d) => !RMG_DESIGNATIONS.some((p) => p.id === d))
    );
    if (designationChoice && !RMG_DESIGNATIONS.some((p) => p.id === designationChoice)) {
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
      hint: language === 'bn' ? d.category_bn : d.category_en,
    }));
    return [...customOpts, ...presetOpts];
  }, [customAddedDesignations, designationChoice, language, t]);

  const bloodGroupOptions = useMemo<ModernSelectOption[]>(
    () => [
      { value: '', label: t('profile.bloodGroupUnset') },
      ...BLOOD_GROUPS.map((bg) => ({ value: bg, label: bg })),
    ],
    [t]
  );

  const resolvedDesignationValue = useMemo(
    () => designationChoice.trim() || getDefaultDesignationIdForGrade(selectedGradeId),
    [designationChoice, selectedGradeId]
  );

  const handleScheduleChange = (_nextSched: string) => {
    const sched: WageScheduleId = 'rmg-2026';
    setWageScheduleId(sched);
    if (isCustomGradeId(selectedGradeId)) return;
    const nextList = getGradesForSchedule(sched);
    const targetGrade = nextList.find((g) => g.id === selectedGradeId) ?? nextList[nextList.length - 1];
    if (targetGrade) {
      setSelectedGradeId(targetGrade.id);
      setBaseSalary(String(calculateGrossFromGrade(targetGrade)));
      if (!otManuallyEdited) {
        setOtRate(String(calculateHourlyOtRate(targetGrade.basic_wage)));
      }
    }
  };

  const handleGradeChange = (nextGradeId: string) => {
    setSelectedGradeId(nextGradeId);
    if (!isCustomGradeId(nextGradeId)) {
      const chosen = scheduleGrades.find((g) => g.id === nextGradeId);
      if (chosen) {
        setBaseSalary(String(calculateGrossFromGrade(chosen)));
        if (!otManuallyEdited) {
          setOtRate(String(calculateHourlyOtRate(chosen.basic_wage)));
        }
      }
      // Smart auto-sync: update Role/Designation to match newly selected grade while staying independently editable
      setDesignationChoice(getDefaultDesignationIdForGrade(nextGradeId));
    }
  };

  const handleAddCustomFactory = async (factoryName: string) => {
    const clean = factoryName.trim();
    if (!clean) return;
    try {
      const created = await addCustomCompany({ name: clean, branch: '' });
      setSelectedCompanyId(created.id);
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
      if (selectedCompanyId) {
        await addCompanyBranch(selectedCompanyId, clean);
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
    setSelectedGradeId(nextId);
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

  const handleNext = () => {
    if (step === 1) {
      if (!fullName.trim()) {
        toast.error(t('onboarding.step1Error'));
        fullNameRef.current?.focus();
        return;
      }
      if (!workerId.trim()) {
        toast.error(t('onboarding.step1Error'));
        workerIdRef.current?.focus();
        return;
      }
      if (!joinDate) {
        toast.error(t('onboarding.step1Error'));
        return;
      }
      setStep(2);
      return;
    }

    if (step === 2) {
      if (!selectedCompanyId || !branch.trim() || !selectedGradeId) {
        toast.error(t('onboarding.step2Error'));
        return;
      }
      setStep(3);
      return;
    }

    if (step === 3) {
      const baseNum = Number(baseSalary);
      const otNum = Number(otRate);
      if (!Number.isFinite(baseNum) || baseNum <= 0) {
        toast.error(t('onboarding.step3Error'));
        baseSalaryRef.current?.focus();
        return;
      }
      if (!Number.isFinite(otNum) || otNum < 0) {
        toast.error(t('onboarding.step3Error'));
        otRateRef.current?.focus();
        return;
      }
      setStep(4);
    }
  };

  const handleBackToLogin = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      overlayHistory?.prepareRouteExit();
      await signOut();
      navigate('/login', { replace: true });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSkip = async () => {
    if (submitting) return;
    const emailPrefix = user?.email?.split('@')[0]?.trim() || '';
    const fallbackName =
      fullName.trim() ||
      emailPrefix ||
      (language === 'bn' ? 'নতুন কর্মী' : 'RMG Worker');
    const fallbackCompanyId = selectedCompanyId || companies[0]?.id || null;
    const fallbackCompany =
      companies.find((c) => c.id === fallbackCompanyId) ?? companies[0] ?? null;
    const fallbackBranch = branch.trim() || fallbackCompany?.branches[0] || '';
    const resolvedGradeId = selectedGradeId || scheduleGrades[scheduleGrades.length - 1]?.id || 'grade-4';
    const baseNum = Number(baseSalary);
    const resolvedBase =
      Number.isFinite(baseNum) && baseNum > 0
        ? baseNum
        : presetGrade
          ? calculateGrossFromGrade(presetGrade)
          : 17000;
    const resolvedGrade =
      presetGrade ?? buildCustomWageGrade(resolvedGradeId, resolvedBase);
    const otNum = Number(otRate);
    const defaultRate = calculateHourlyOtRate(resolvedGrade.basic_wage);
    const hasCustomOt =
      Number.isFinite(otNum) && otNum >= 0 && Math.abs(otNum - defaultRate) > 0.01;
    const bonusNum = Math.max(0, Number(attendanceBonus) || 300);

    setSubmitting(true);
    try {
      overlayHistory?.prepareRouteExit();
      if (fallbackCompanyId && fallbackBranch) {
        await addCompanyBranch(fallbackCompanyId, fallbackBranch);
      }
      await completeOnboarding({
        full_name: fallbackName,
        worker_id: workerId.trim(),
        join_date: joinDate || getTodayIsoDate(),
        company_id: fallbackCompanyId,
        branch: fallbackBranch,
        wage_schedule_id: wageScheduleId,
        grade_id: resolvedGradeId,
        designation: resolvedDesignationValue,
        gender,
        blood_group: (bloodGroup as BloodGroup | '') ?? '',
        base_salary: resolvedBase,
        custom_ot_rate: hasCustomOt ? otNum : null,
        attendance_bonus: bonusNum,
        festival_bonus: resolvedGrade.basic_wage,
        snack_bill_rate: 40,
        night_bill_rate: 100,
        dearness_allowance: 0,
      });
      toast.success(t('onboarding.skippedToast'));
      navigate('/', { replace: true });
    } catch (err) {
      const classified = classifySupabaseError(err, 'Save failed', 'common.saveFailed');
      toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
    } finally {
      setSubmitting(false);
    }
  };

  const handleFinish = async () => {
    if (submitting) return;
    const baseNum = Number(baseSalary);
    const otNum = Number(otRate);
    const bonusNum = Math.max(0, Number(attendanceBonus) || 0);
    const resolvedGrade =
      presetGrade ?? buildCustomWageGrade(selectedGradeId, Math.max(0, baseNum || 17000));
    const defaultRate = calculateHourlyOtRate(resolvedGrade.basic_wage);
    const isCustomOt = Math.abs(otNum - defaultRate) > 0.01;
    const cleanBranch = branch.trim();

    setSubmitting(true);
    try {
      overlayHistory?.prepareRouteExit();
      if (selectedCompanyId && cleanBranch) {
        await addCompanyBranch(selectedCompanyId, cleanBranch);
      }
      await completeOnboarding({
        full_name: fullName.trim(),
        worker_id: workerId.trim(),
        join_date: joinDate,
        company_id: selectedCompanyId,
        branch: cleanBranch,
        wage_schedule_id: wageScheduleId,
        grade_id: selectedGradeId,
        designation: resolvedDesignationValue,
        gender,
        blood_group: (bloodGroup as BloodGroup | '') ?? '',
        base_salary: baseNum,
        custom_ot_rate: isCustomOt ? otNum : null,
        attendance_bonus: bonusNum,
        festival_bonus: resolvedGrade.basic_wage,
        snack_bill_rate: 40,
        night_bill_rate: 100,
        dearness_allowance: 0,
      });
      toast.success(t('onboarding.savedToast'));
      navigate('/', { replace: true });
    } catch (err) {
      const classified = classifySupabaseError(err, 'Save failed', 'common.saveFailed');
      toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
    } finally {
      setSubmitting(false);
    }
  };

  const progressPct = (step / 4) * 100;
  const activeScheduleMeta = WAGE_SCHEDULES_METADATA[wageScheduleId];

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] px-4 py-6 safe-pb">
      <div className="max-w-md mx-auto">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo size={36} />
            <div className="min-w-0">
              <p className="text-xs font-bold text-accent-neon">
                {t('onboarding.stepLabel', { current: step, total: 4 })}
              </p>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--text-primary)] truncate leading-tight">
                {t('onboarding.progressTitle')}
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <ThemeToggle variant="compact" />
            <LanguageToggle />
          </div>
        </div>

        <div className="h-2.5 w-full rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] overflow-hidden mb-5">
          <motion.div
            className="h-full rounded-full bg-gradient-to-r from-[#75E900] to-[#B8FF35] shadow-[0_0_12px_rgba(184,255,53,0.45)]"
            initial={false}
            animate={{ width: `${progressPct}%` }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          />
        </div>

        <div className="rounded-3xl glossy-card p-6">
          <AnimatePresence mode="wait" initial={false}>
            {step === 1 && (
              <motion.div
                key="onboard-step-1"
                initial={{ opacity: 0, x: 18 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -18 }}
                transition={{ duration: 0.18 }}
                className="space-y-4"
              >
                <div>
                  <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-[var(--text-primary)]">
                    {t('onboarding.step1Title')}
                  </h2>
                  <p className="text-xs sm:text-[13px] font-medium text-[var(--text-muted)] mt-0.5 leading-relaxed">
                    {t('onboarding.step1Desc')}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="ob-fullname"
                    className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                  >
                    {t('onboarding.fullName')}
                  </label>
                  <input
                    ref={fullNameRef}
                    id="ob-fullname"
                    type="text"
                    enterKeyHint="next"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        workerIdRef.current?.focus();
                      }
                    }}
                    placeholder={t('onboarding.fullNamePlaceholder')}
                    className="app-input"
                  />
                </div>

                <div>
                  <label
                    htmlFor="ob-workerid"
                    className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                  >
                    {t('onboarding.workerId')}
                  </label>
                  <input
                    ref={workerIdRef}
                    id="ob-workerid"
                    type="text"
                    enterKeyHint="next"
                    value={workerId}
                    onChange={(e) => setWorkerId(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        handleNext();
                      }
                    }}
                    placeholder={t('onboarding.workerIdPlaceholder')}
                    className="app-input"
                  />
                </div>

                <div>
                  <label
                    htmlFor="ob-joindate"
                    className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                  >
                    {t('onboarding.joinDate')}
                  </label>
                  <SmartDateInput
                    id="ob-joindate"
                    value={joinDate}
                    onChange={setJoinDate}
                    language={language}
                    maxDate={getTodayIsoDate()}
                    ariaLabel={t('onboarding.joinDate')}
                  />
                </div>

                <div>
                  <span className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                    {t('profile.genderLabel')}
                  </span>
                  <GenderSelector value={gender} onChange={setGender} />
                </div>

                <div>
                  <label
                    htmlFor="ob-bloodgroup"
                    className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                  >
                    {t('profile.bloodGroupLabel')}
                  </label>
                  <ModernSelect
                    id="ob-bloodgroup"
                    value={bloodGroup}
                    onChange={setBloodGroup}
                    options={bloodGroupOptions}
                    ariaLabel={t('profile.bloodGroupLabel')}
                  />
                </div>
              </motion.div>
            )}

            {step === 2 && (
              <motion.div
                key="onboard-step-2"
                initial={{ opacity: 0, x: 18 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -18 }}
                transition={{ duration: 0.18 }}
                className="space-y-4"
              >
                <div>
                  <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-[var(--text-primary)]">
                    {t('onboarding.step2Title')}
                  </h2>
                  <p className="text-xs sm:text-[13px] font-medium text-[var(--text-muted)] mt-0.5 leading-relaxed">
                    {t('onboarding.step2Desc')}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="ob-company"
                    className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                  >
                    {t('onboarding.companyLabel')}
                  </label>
                  <ModernSelect
                    id="ob-company"
                    value={selectedCompanyId}
                    onChange={(nextId) => {
                      setSelectedCompanyId(nextId);
                      const comp = companies.find((c) => c.id === nextId);
                      setBranch(comp?.branches[0] ?? '');
                    }}
                    options={companyOptions}
                    searchable
                    searchPlaceholder={t('onboarding.searchCompanyPlaceholder')}
                    ariaLabel={t('onboarding.companyLabel')}
                    onAddCustom={handleAddCustomFactory}
                    customAddLabel={t('profile.addCustomBtn')}
                    customAddInputPlaceholder={t('profile.customFactoryPlaceholder')}
                    customAddConfirmLabel={t('profile.addBtn')}
                  />
                </div>

                <div>
                  <label
                    htmlFor="ob-branch"
                    className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                  >
                    {t('onboarding.branchLabel')}
                  </label>
                  {selectedCompany && selectedCompany.branches.length > 0 ? (
                    <ModernSelect
                      id="ob-branch"
                      value={branch}
                      onChange={setBranch}
                      options={branchOptions}
                      searchable
                      searchPlaceholder={t('profile.searchBranchPlaceholder')}
                      ariaLabel={t('onboarding.branchLabel')}
                      onAddCustom={handleAddCustomBranch}
                      customAddLabel={t('profile.addCustomBtn')}
                      customAddInputPlaceholder={t('profile.customBranchPlaceholder')}
                      customAddConfirmLabel={t('profile.addBtn')}
                    />
                  ) : (
                    <input
                      id="ob-branch"
                      type="text"
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      placeholder={t('onboarding.branchPlaceholder')}
                      className="app-input"
                    />
                  )}
                </div>

                <div>
                  <label
                    htmlFor="ob-schedule"
                    className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                  >
                    {t('profile.wageSchedule')}
                  </label>
                  <ModernSelect
                    id="ob-schedule"
                    value={wageScheduleId}
                    onChange={handleScheduleChange}
                    options={scheduleOptions}
                    ariaLabel={t('profile.wageSchedule')}
                  />
                  <p className="mt-1 text-[11px] font-medium text-[var(--text-muted)] leading-snug">
                    {language === 'bn' ? activeScheduleMeta.source_bn : activeScheduleMeta.source_en}
                  </p>
                </div>

                <div>
                  <div className="flex items-center gap-1.5 mb-1.5">
                    <label
                      htmlFor="ob-grade"
                      className="text-xs font-bold text-[var(--text-secondary)]"
                    >
                      {t('onboarding.gradeLabel')}
                    </label>
                    <InfoHintButton
                      title={t('profile.gradeInfoTitle')}
                      body={t('profile.gradeInfoBody')}
                      ariaLabel={t('profile.gradeInfoTitle')}
                    />
                  </div>
                  <ModernSelect
                    id="ob-grade"
                    value={selectedGradeId}
                    onChange={handleGradeChange}
                    options={gradeOptions}
                    searchable
                    searchPlaceholder={t('profile.searchGradePlaceholder')}
                    ariaLabel={t('onboarding.gradeLabel')}
                    onAddCustom={handleAddCustomGrade}
                    customAddLabel={t('profile.addCustomBtn')}
                    customAddInputPlaceholder={t('profile.customGradePlaceholder')}
                    customAddConfirmLabel={t('profile.addBtn')}
                  />
                </div>

                <div>
                  <div className="flex items-center gap-1.5 mb-1.5">
                    <label
                      htmlFor="ob-designation"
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
                    id="ob-designation"
                    value={designationChoice}
                    onChange={setDesignationChoice}
                    options={designationOptions}
                    searchable
                    searchPlaceholder={t('profile.searchRolePlaceholder')}
                    ariaLabel={t('profile.designationLabel')}
                    onAddCustom={handleAddCustomDesignation}
                    customAddLabel={t('profile.addCustomBtn')}
                    customAddInputPlaceholder={t('profile.customDesignationPlaceholder')}
                    customAddConfirmLabel={t('profile.addBtn')}
                  />
                </div>
              </motion.div>
            )}

            {step === 3 && (
              <motion.div
                key="onboard-step-3"
                initial={{ opacity: 0, x: 18 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -18 }}
                transition={{ duration: 0.18 }}
                className="space-y-4"
              >
                <div>
                  <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-[var(--text-primary)]">
                    {t('onboarding.step3Title')}
                  </h2>
                  <p className="text-xs sm:text-[13px] font-medium text-[var(--text-muted)] mt-0.5 leading-relaxed">
                    {t('onboarding.step3Desc')}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="ob-basesalary"
                    className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                  >
                    {t('onboarding.baseSalaryLabel')}
                  </label>
                  <input
                    ref={baseSalaryRef}
                    id="ob-basesalary"
                    type="number"
                    min="0"
                    enterKeyHint="next"
                    value={baseSalary}
                    onChange={(e) => setBaseSalary(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        otRateRef.current?.focus();
                      }
                    }}
                    className="app-input text-base font-bold tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="ob-otrate"
                    className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                  >
                    {t('onboarding.otRateLabel')}
                  </label>
                  <input
                    ref={otRateRef}
                    id="ob-otrate"
                    type="number"
                    step="0.01"
                    min="0"
                    enterKeyHint="next"
                    value={otRate}
                    onChange={(e) => {
                      setOtManuallyEdited(true);
                      setOtRate(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        attBonusRef.current?.focus();
                      }
                    }}
                    className="app-input text-base font-bold tabular-nums"
                  />
                  <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                    {t('onboarding.otRateHint', {
                      rate: formatCurrencyBDT(
                        calculateHourlyOtRate(
                          (
                            presetGrade ??
                            buildCustomWageGrade(
                              selectedGradeId,
                              Math.max(0, Number(baseSalary) || 17000)
                            )
                          ).basic_wage
                        ),
                        language,
                        2
                      ),
                    })}{' '}
                    · {t('onboarding.otOverrideNote')}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="ob-attbonus"
                    className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                  >
                    {t('onboarding.attendanceBonusLabel')}
                  </label>
                  <input
                    ref={attBonusRef}
                    id="ob-attbonus"
                    type="number"
                    min="0"
                    enterKeyHint="done"
                    value={attendanceBonus}
                    onChange={(e) => setAttendanceBonus(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        handleNext();
                      }
                    }}
                    className="app-input text-base font-bold tabular-nums"
                  />
                </div>
              </motion.div>
            )}

            {step === 4 && (
              <motion.div
                key="onboard-step-4"
                initial={{ opacity: 0, x: 18 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -18 }}
                transition={{ duration: 0.18 }}
                className="space-y-4"
              >
                <div>
                  <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-[var(--text-primary)]">
                    {t('onboarding.step4Title')}
                  </h2>
                  <p className="text-xs sm:text-[13px] font-medium text-[var(--text-muted)] mt-0.5 leading-relaxed">
                    {t('onboarding.step4Desc')}
                  </p>
                </div>

                <div className="rounded-2xl glossy-subcard p-4 space-y-2.5 text-sm">
                  <SummaryRow label={t('onboarding.fullName')} value={fullName} />
                  <SummaryRow label={t('onboarding.workerId')} value={workerId} />
                  <SummaryRow
                    label={t('onboarding.joinDate')}
                    value={formatDateLocalized(joinDate, language)}
                  />
                  <SummaryRow
                    label={t('profile.genderLabel')}
                    value={
                      gender === 'male'
                        ? t('profile.genderMale')
                        : gender === 'female'
                          ? t('profile.genderFemale')
                          : t('profile.genderUnset')
                    }
                  />
                  <SummaryRow
                    label={t('profile.bloodGroupLabel')}
                    value={bloodGroup || t('profile.bloodGroupUnset')}
                  />
                  <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2.5">
                    <SummaryRow label={t('onboarding.companyLabel')} value={selectedCompany?.name ?? ''} />
                    <SummaryRow label={t('onboarding.branchLabel')} value={branch} />
                    <SummaryRow
                      label={t('profile.wageSchedule')}
                      value={language === 'bn' ? activeScheduleMeta.label_bn : activeScheduleMeta.label_en}
                    />
                    <SummaryRow
                      label={t('onboarding.gradeLabel')}
                      value={
                        isCustomGradeId(selectedGradeId)
                          ? extractCustomGradeName(selectedGradeId)
                          : presetGrade
                            ? language === 'bn' && presetGrade.grade_name_bn
                              ? presetGrade.grade_name_bn
                              : presetGrade.grade_name
                            : ''
                      }
                    />
                    <SummaryRow
                      label={t('profile.designationLabel')}
                      value={resolveDesignationLabel(resolvedDesignationValue, selectedGradeId, language)}
                    />
                  </div>
                  <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2.5">
                    <SummaryRow
                      label={t('onboarding.baseSalaryLabel')}
                      value={formatCurrencyBDT(Number(baseSalary) || 0, language)}
                    />
                    <SummaryRow
                      label={t('onboarding.otRateLabel')}
                      value={formatCurrencyBDT(Number(otRate) || 0, language, 2)}
                    />
                    <SummaryRow
                      label={t('onboarding.attendanceBonusLabel')}
                      value={formatCurrencyBDT(Number(attendanceBonus) || 0, language)}
                    />
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="mt-6 flex items-center gap-3">
            {step > 1 && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s))}
                className="min-h-[48px] px-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm font-extrabold text-[var(--text-primary)] active:scale-95 transition-transform flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t('onboarding.backBtn')}</span>
              </button>
            )}

            {step < 4 ? (
              <button
                type="button"
                disabled={submitting}
                onClick={handleNext}
                className="flex-1 min-h-[48px] rounded-2xl liquid-neon-btn px-4 py-3 text-sm font-extrabold flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <span>{t('onboarding.nextBtn')}</span>
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={handleFinish}
                className="flex-1 min-h-[48px] rounded-2xl liquid-neon-btn px-4 py-3 text-sm font-extrabold flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t('onboarding.finishBtn')}</span>
              </button>
            )}
          </div>

          <div className="mt-4 pt-3.5 border-t border-[var(--border-subtle)]">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={handleBackToLogin}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl px-2.5 text-xs font-extrabold text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-2)] active:scale-95 transition-all disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('onboarding.backToLoginBtn')}</span>
              </button>

              <button
                type="button"
                disabled={submitting}
                onClick={handleSkip}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold text-accent-neon hover:bg-[#75E900]/12 dark:hover:bg-[#B8FF35]/12 active:scale-95 transition-all disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <span>{t('onboarding.skipBtn')}</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-1 text-center text-[11px] font-medium text-[var(--text-muted)]">
              {t('onboarding.skipHint')}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

const SummaryRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex items-start justify-between gap-4">
    <span className="text-xs text-[var(--text-muted)] shrink-0">{label}</span>
    <span className="text-xs font-bold text-[var(--text-primary)] text-right tabular-nums">{value}</span>
  </div>
);
