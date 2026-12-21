import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import toast from 'react-hot-toast';
import {
  AlertTriangle,
  Award,
  BarChart3,
  CalendarCheck,
  Copy,
  Download,
  Eye,
  EyeOff,
  Flame,
  Globe,
  Loader2,
  Moon,
  Printer,
  Scale,
  Share2,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { BETONHISAB_ICON_SRC, BrandLogo } from './BrandLogo';
import { BottomSheet } from './BottomSheet';
import type { LanguagePref, WorkerProfile } from '../types/rmg';
import {
  formatCurrencyBDT,
  formatDateLocalized,
  formatNumberLocalized,
  toBengaliDigits,
} from '../utils/dateHelpers';
import {
  formatSettlementShareText,
  isTemporaryWorkerCategory,
  type FinalSettlementResult,
  type SeparationReason,
} from '../utils/finalSettlementEngine';
import {
  buildSettlementQrSvgData,
  maskCardValue,
  renderSettlementCardToJpg,
  resolveSettlementShareAppUrl,
  triggerImageBlobDownload,
  type HiddenSettlementFields,
  type SettlementCardFieldKey,
} from '../utils/settlementCardExport';

export interface LifetimeCareerStats {
  presentDays: number;
  totalOtHours: number;
  nightCount: number;
  snackCount: number;
  totalOtAndBillPay: number;
}

export interface SettlementResultCardProps {
  signatureKey: string;
  result: FinalSettlementResult;
  profile: WorkerProfile;
  companyName: string;
  designationLabel: string;
  joinDate: string;
  separationDate: string;
  tenureText: string;
  reason: SeparationReason;
  reasonLabel: string;
  lifetimeStats: LifetimeCareerStats;
  language: LanguagePref;
  onCopySummary: (hiddenFields: HiddenSettlementFields) => void;
  onPrint: () => void;
}

type CategoryIconId = 'present' | 'ot' | 'night' | 'wallet' | 'award' | 'leave' | 'danger';

interface LifetimeStatConfig {
  key: SettlementCardFieldKey;
  label: string;
  value: string;
  iconId: CategoryIconId;
  accentHex: string;
}

interface BreakdownRowConfig {
  label: string;
  value: string;
  iconId: CategoryIconId;
  accentHex: string;
  valueHex: string;
  primary?: boolean;
  danger?: boolean;
  visible: boolean;
}

function renderPosterCategorySvg(iconId: CategoryIconId, color: string, size = 18): React.ReactNode {
  const baseProps = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: color,
    strokeWidth: 2.2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    style: {
      display: 'inline-block',
      verticalAlign: 'middle' as const,
      flexShrink: 0,
    },
    'aria-hidden': true as const,
  };

  switch (iconId) {
    case 'present':
    case 'leave':
      return (
        <svg {...baseProps}>
          <path d="M8 2v4" />
          <path d="M16 2v4" />
          <rect width="18" height="18" x="3" y="4" rx="2" />
          <path d="M3 10h18" />
          <path d="m9 16 2 2 4-4" />
        </svg>
      );
    case 'ot':
      return (
        <svg {...baseProps}>
          <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
        </svg>
      );
    case 'night':
      return (
        <svg {...baseProps}>
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </svg>
      );
    case 'wallet':
      return (
        <svg {...baseProps}>
          <path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" />
          <path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" />
        </svg>
      );
    case 'award':
      return (
        <svg {...baseProps}>
          <path d="m15.477 12.89 1.515 8.526a.5.5 0 0 1-.81.47l-3.58-2.687a1 1 0 0 0-1.197 0l-3.586 2.686a.5.5 0 0 1-.81-.469l1.514-8.526" />
          <circle cx="12" cy="8" r="6" />
        </svg>
      );
    case 'danger':
      return (
        <svg {...baseProps}>
          <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
          <path d="M12 9v4" />
          <path d="M12 17h.01" />
        </svg>
      );
  }
}

function renderScreenCategoryIcon(iconId: CategoryIconId, colorClass: string): React.ReactNode {
  switch (iconId) {
    case 'present':
    case 'leave':
      return <CalendarCheck className={`w-3.5 h-3.5 shrink-0 ${colorClass}`} aria-hidden="true" />;
    case 'ot':
      return <Flame className={`w-3.5 h-3.5 shrink-0 ${colorClass}`} aria-hidden="true" />;
    case 'night':
      return <Moon className={`w-3.5 h-3.5 shrink-0 ${colorClass}`} aria-hidden="true" />;
    case 'wallet':
      return <Wallet className={`w-3.5 h-3.5 shrink-0 ${colorClass}`} aria-hidden="true" />;
    case 'award':
      return <Award className={`w-4 h-4 shrink-0 ${colorClass}`} aria-hidden="true" />;
    case 'danger':
      return <AlertTriangle className={`w-3.5 h-3.5 shrink-0 ${colorClass}`} aria-hidden="true" />;
  }
}

export const SettlementResultCard: React.FC<SettlementResultCardProps> = ({
  signatureKey,
  result,
  profile,
  companyName,
  designationLabel,
  joinDate,
  separationDate,
  tenureText,
  reasonLabel,
  lifetimeStats,
  language,
  onCopySummary,
  onPrint,
}) => {
  const { t } = useTranslation();
  const exportNodeRef = useRef<HTMLDivElement | null>(null);

  const [hiddenFields, setHiddenFields] = useState<HiddenSettlementFields>({});
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isShareSheetOpen, setIsShareSheetOpen] = useState<boolean>(false);
  const [isGeneratingPreview, setIsGeneratingPreview] = useState<boolean>(false);
  const [sharePreviewUrl, setSharePreviewUrl] = useState<string>('');
  const [shareCachedBlob, setShareCachedBlob] = useState<Blob | null>(null);
  const [isSharingNative, setIsSharingNative] = useState<boolean>(false);

  const shareAppUrl = resolveSettlementShareAppUrl(
    typeof window !== 'undefined' ? window.location.origin : ''
  );
  // Display clean domain/URL on the card without query clutter so long hostnames never clip
  const displayShareUrl = shareAppUrl
    .replace(/^https?:\/\//, '')
    .replace(/\/\?source=settlement-card$/, '');

  const qrSvg = useMemo(() => buildSettlementQrSvgData(shareAppUrl), [shareAppUrl]);

  const toggleField = (fieldKey: SettlementCardFieldKey) => {
    setHiddenFields((prev) => ({
      ...prev,
      [fieldKey]: !prev[fieldKey],
    }));
  };

  const renderVersionRef = useRef<number>(0);
  const inFlightRenderRef = useRef<{
    version: number;
    promise: Promise<{ blob: Blob; dataUrl: string; width: number; height: number } | null>;
  } | null>(null);

  const ensureExportAsset = useCallback(async () => {
    const version = renderVersionRef.current;

    if (inFlightRenderRef.current && inFlightRenderRef.current.version === version) {
      return inFlightRenderRef.current.promise;
    }

    const node = exportNodeRef.current;
    if (!node) return null;

    const promise = renderSettlementCardToJpg(node, { size: qrSvg.size, matrix: qrSvg.matrix })
      .then((rendered) => {
        if (renderVersionRef.current === version && rendered) {
          setSharePreviewUrl(rendered.dataUrl);
          setShareCachedBlob(rendered.blob);
          setIsGeneratingPreview(false);
        }
        return rendered;
      })
      .finally(() => {
        if (inFlightRenderRef.current?.version === version) {
          inFlightRenderRef.current = null;
        }
      });

    inFlightRenderRef.current = { version, promise };
    return promise;
  }, [qrSvg]);

  // Silently pre-render JPG in the background whenever result/language/privacy changes
  // so clicking Share & Download Card saves the ready JPG photo instantly without waiting.
  useEffect(() => {
    renderVersionRef.current += 1;
    inFlightRenderRef.current = null;
    setSharePreviewUrl('');
    setShareCachedBlob(null);
    setIsGeneratingPreview(false);
    let cancelled = false;

    const idleTimer = window.setTimeout(async () => {
      try {
        if (!cancelled) {
          await ensureExportAsset();
        }
      } catch {
        // Silent background warmup failure; will retry cleanly if user opens Share sheet or taps Download
      }
    }, 260);

    return () => {
      cancelled = true;
      window.clearTimeout(idleTimer);
    };
  }, [ensureExportAsset, hiddenFields, signatureKey, language]);

  // Re-use or trigger JPG generation if user opens Share sheet before warmup finishes
  useEffect(() => {
    if (!isShareSheetOpen) {
      setIsGeneratingPreview(false);
      return;
    }
    if (sharePreviewUrl && shareCachedBlob) {
      setIsGeneratingPreview(false);
      return;
    }

    let cancelled = false;
    setIsGeneratingPreview(true);

    const timer = window.setTimeout(async () => {
      try {
        await ensureExportAsset();
      } catch {
        if (!cancelled) {
          toast.error(t('settlement.imageExportErrorToast'));
        }
      } finally {
        if (!cancelled) {
          setIsGeneratingPreview(false);
        }
      }
    }, 40);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [ensureExportAsset, isShareSheetOpen, sharePreviewUrl, shareCachedBlob, t]);

  const exportFileName = `BetonHisab_Final_Settlement.jpg`;

  const handleSaveFromShareSheet = async () => {
    if (isExporting) return;

    // Instant photo download when pre-rendered JPG is already cached in memory
    if (shareCachedBlob) {
      triggerImageBlobDownload(shareCachedBlob, exportFileName);
      toast.success(t('settlement.imageSaved4kToast'));
      return;
    }

    setIsExporting(true);
    try {
      const rendered = await ensureExportAsset();
      if (!rendered) {
        toast.error(t('settlement.imageExportErrorToast'));
        return;
      }
      triggerImageBlobDownload(rendered.blob, exportFileName);
      toast.success(t('settlement.imageSaved4kToast'));
    } catch {
      toast.error(t('settlement.imageExportErrorToast'));
    } finally {
      setIsExporting(false);
    }
  };

  const formattedWorkerId = profile.worker_id
    ? language === 'bn'
      ? toBengaliDigits(profile.worker_id)
      : profile.worker_id
    : t('profile.idNotSetShort');

  const factoryDisplay = profile.branch ? `${companyName} · ${profile.branch}` : companyName;

  const genderDisplay =
    profile.gender === 'male'
      ? t('profile.genderMale')
      : profile.gender === 'female'
        ? t('profile.genderFemale')
        : t('profile.notSet');

  const bloodGroupDisplay = profile.blood_group || t('profile.notSet');
  const workerNameDisplay = profile.full_name || (language === 'bn' ? 'কর্মী' : 'Worker');
  const avatarInitial = (workerNameDisplay.trim().charAt(0) || 'W').toUpperCase();
  const joinDateDisplay = formatDateLocalized(joinDate, language);
  const exitDateDisplay = formatDateLocalized(separationDate, language);
  const displayTenure = tenureText || (language === 'bn' ? '০ দিন' : '0 days');

  const profileDetailsGrid: { key: SettlementCardFieldKey; label: string; value: string }[] = [
    { key: 'joinDate', label: t('settlement.cardJoinDate'), value: joinDateDisplay },
    { key: 'separationDate', label: t('settlement.cardExitDate'), value: exitDateDisplay },
    { key: 'gender', label: t('settlement.cardGender'), value: genderDisplay },
    { key: 'bloodGroup', label: t('settlement.cardBloodGroup'), value: bloodGroupDisplay },
  ];

  // Category-coded Lifetime Summary matching BetonHisab's exact Design System palette & icons
  const lifetimeStatsCells: LifetimeStatConfig[] = [
    {
      key: 'lifetimePresent',
      label: t('settlement.cardLifetimePresent'),
      value: t('settlement.cardDaysUnit', {
        count: formatNumberLocalized(lifetimeStats.presentDays, language),
      }),
      iconId: 'present',
      accentHex: '#B8FF35',
    },
    {
      key: 'lifetimeOtHours',
      label: t('settlement.cardLifetimeOt'),
      value: t('settlement.cardHoursUnit', {
        count: formatNumberLocalized(lifetimeStats.totalOtHours, language, 1),
      }),
      iconId: 'ot',
      accentHex: '#FFB703',
    },
    {
      key: 'lifetimeNights',
      label: t('settlement.cardLifetimeNights'),
      value: t('settlement.cardNightsUnit', {
        count: formatNumberLocalized(lifetimeStats.nightCount, language),
      }),
      iconId: 'night',
      accentHex: '#FF8A24',
    },
    {
      key: 'lifetimeOtPay',
      label: t('settlement.cardLifetimeOtPay'),
      value: formatCurrencyBDT(lifetimeStats.totalOtAndBillPay, language, 0),
      iconId: 'wallet',
      accentHex: '#39FF14',
    },
  ];

  const handleNativeShareImage = async () => {
    if (isSharingNative) return;
    setIsSharingNative(true);
    try {
      let blob = shareCachedBlob;
      if (!blob) {
        const rendered = await ensureExportAsset();
        if (rendered) {
          blob = rendered.blob;
        }
      }

      const shareText = formatSettlementShareText({
        workerName: workerNameDisplay,
        workerId: formattedWorkerId,
        companyName: factoryDisplay,
        roleLabel: designationLabel,
        genderLabel: genderDisplay,
        bloodGroup: bloodGroupDisplay,
        joinDate,
        separationDate,
        reasonLabel,
        result,
        language,
        hiddenFields,
        lifetimeStats,
      });

      if (blob && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        const file = new File([blob], exportFileName, { type: 'image/jpeg' });
        const canShareFiles =
          typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });

        if (canShareFiles) {
          try {
            await navigator.share({
              title: `${t('settlement.brandCardFullName')} · ${t('settlement.resultHeading')}`,
              text: shareText,
              files: [file],
            });
            toast.success(t('settlement.imageSharedToast'));
            return;
          } catch (err) {
            if (err instanceof Error && err.name === 'AbortError') {
              return;
            }
          }
        }

        try {
          await navigator.share({
            title: `${t('settlement.brandCardFullName')} · ${t('settlement.resultHeading')}`,
            text: `${shareText}\n\n${shareAppUrl}`,
          });
          toast.success(t('settlement.imageSharedToast'));
          return;
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') {
            return;
          }
        }
      }

      if (blob) {
        triggerImageBlobDownload(blob, exportFileName);
        toast.success(t('settlement.imageSaved4kToast'));
      }
      onCopySummary(hiddenFields);
    } catch {
      toast.error(t('settlement.imageExportErrorToast'));
    } finally {
      setIsSharingNative(false);
    }
  };

  const renderEyeButton = (fieldKey: SettlementCardFieldKey, label: string) => {
    const isHidden = Boolean(hiddenFields[fieldKey]);
    return (
      <button
        type="button"
        data-eye-toggle={fieldKey}
        onClick={() => toggleField(fieldKey)}
        aria-label={
          isHidden
            ? t('settlement.showFieldAria', { label })
            : t('settlement.hideFieldAria', { label })
        }
        aria-pressed={isHidden}
        title={
          isHidden
            ? t('settlement.showFieldAria', { label })
            : t('settlement.hideFieldAria', { label })
        }
        className={`print:hidden inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md transition-colors active:scale-90 ${
          isHidden
            ? 'bg-[#FF8A24]/20 text-[#FFB36B] hover:bg-[#FF8A24]/30'
            : 'text-white/45 hover:bg-white/10 hover:text-[#39FF14]'
        }`}
      >
        {isHidden ? (
          <EyeOff className="w-3 h-3" aria-hidden="true" />
        ) : (
          <Eye className="w-3 h-3" aria-hidden="true" />
        )}
      </button>
    );
  };

  const breakdownRows: BreakdownRowConfig[] = (
    [
      {
        label: t('settlement.serviceBenefitLine', {
          years: formatNumberLocalized(result.statutoryCompletedYears, language),
          days: formatNumberLocalized(result.serviceBenefitDaysPerYear, language),
        }),
        value: formatCurrencyBDT(result.serviceBenefitAmount, language, 0),
        iconId: 'award' as const,
        accentHex: '#B8FF35',
        valueHex: '#B8FF35',
        primary: true,
        visible: true,
      },
      {
        label: t('settlement.noticePayLine', {
          days: formatNumberLocalized(result.noticePayDays, language),
        }),
        value: formatCurrencyBDT(result.noticePayAmount, language, 0),
        iconId: 'award' as const,
        accentHex: '#B8FF35',
        valueHex: '#B8FF35',
        primary: true,
        visible: result.noticePayAmount > 0,
      },
      {
        label: t('settlement.leaveEncashmentLine', {
          days: formatNumberLocalized(result.leaveEncashmentDays, language, 1),
        }),
        value: formatCurrencyBDT(result.leaveEncashmentAmount, language, 0),
        iconId: 'leave' as const,
        accentHex: '#6EE7B7',
        valueHex: '#6EE7B7',
        visible: true,
      },
      {
        label: t('settlement.pendingSalaryLine', {
          days: formatNumberLocalized(result.pendingWorkedDays, language),
        }),
        value: formatCurrencyBDT(result.pendingWagesAmount, language, 0),
        iconId: 'wallet' as const,
        accentHex: '#B8FF35',
        valueHex: '#FFFFFF',
        visible: true,
      },
      {
        label: t('settlement.pendingOtLine', {
          hours: formatNumberLocalized(result.pendingOtHours, language, 1),
        }),
        value: formatCurrencyBDT(result.pendingOtAmount, language, 0),
        iconId: 'ot' as const,
        accentHex: '#FFB703',
        valueHex: '#FFB703',
        visible: true,
      },
      {
        label: t('settlement.pendingBonusLabel'),
        value: formatCurrencyBDT(result.pendingAllowances, language, 0),
        iconId: 'night' as const,
        accentHex: '#FF8A24',
        valueHex: '#FFA754',
        visible: result.pendingAllowances > 0,
      },
      {
        label: t('settlement.festivalBonusLine'),
        value: formatCurrencyBDT(result.festivalBonusDue, language, 0),
        iconId: 'award' as const,
        accentHex: '#B8FF35',
        valueHex: '#B8FF35',
        visible: result.festivalBonusDue > 0,
      },
      {
        label: t('settlement.providentFundLine'),
        value: formatCurrencyBDT(result.providentFundDue, language, 0),
        iconId: 'wallet' as const,
        accentHex: '#6EE7B7',
        valueHex: '#6EE7B7',
        visible: result.providentFundDue > 0,
      },
      {
        label: t('settlement.noticeDeductionLine', {
          days: formatNumberLocalized(result.resignationNoticeDeductionDays, language),
        }),
        value: `-${formatCurrencyBDT(result.resignationNoticeDeduction, language, 0)}`,
        iconId: 'danger' as const,
        accentHex: '#FF4545',
        valueHex: '#FF6B6B',
        danger: true,
        visible: result.resignationNoticeDeduction > 0,
      },
      {
        label: t('settlement.advanceDeductionLabel'),
        value: `-${formatCurrencyBDT(result.advanceDeduction, language, 0)}`,
        iconId: 'danger' as const,
        accentHex: '#FF4545',
        valueHex: '#FF6B6B',
        danger: true,
        visible: result.advanceDeduction > 0,
      },
      {
        label: t('settlement.otherDeductionLine'),
        value: `-${formatCurrencyBDT(result.otherDeduction, language, 0)}`,
        iconId: 'danger' as const,
        accentHex: '#FF4545',
        valueHex: '#FF6B6B',
        danger: true,
        visible: result.otherDeduction > 0,
      },
    ] as BreakdownRowConfig[]
  ).filter((row) => row.visible);

  const formattedNetAmount = formatCurrencyBDT(result.netSettlement, language, 0);
  const netEligibilityMessage = !result.isValidRange
    ? t('settlement.invalidDateRange')
    : isTemporaryWorkerCategory(result.workerCategory)
      ? t('settlement.temporaryWorkerNote')
      : result.serviceBenefitEligible
        ? t('settlement.eligibleSummary', {
            years: formatNumberLocalized(result.statutoryCompletedYears, language),
            days: formatNumberLocalized(result.serviceBenefitDaysPerYear, language),
          })
        : t('settlement.under1YearNote');

  return (
    <>
      <motion.div
        key={signatureKey}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28 }}
        className="relative z-10"
      >
        {/* Main Settlement Card Canvas */}
        <div className="relative overflow-hidden bg-[#0B0D0E] text-white">
          {/* Large Sweeping BetonHisab Logo Watermark at z-10 */}
          <img
            src={BETONHISAB_ICON_SRC}
            alt=""
            aria-hidden="true"
            className="pointer-events-none select-none absolute -right-24 -top-10 z-10 h-[440px] w-[440px] sm:h-[490px] sm:w-[490px] object-contain opacity-[0.11] -rotate-12"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-[#39FF14]/[0.07] blur-3xl"
          />

          <div className="relative p-5 space-y-5">
            {/* 1. TOP SECTION: Dedicated Worker Profile Card */}
            <div
              className="relative overflow-hidden rounded-2xl border border-[#B8FF35]/35 p-4 shadow-[0_14px_34px_-14px_rgba(0,0,0,0.65)]"
              style={{
                background:
                  'radial-gradient(120% 100% at 92% 6%, rgba(184, 255, 53, 0.16) 0%, rgba(117, 233, 0, 0.04) 38%, rgba(9, 13, 10, 0) 68%), linear-gradient(160deg, rgba(22, 31, 24, 0.56) 0%, rgba(9, 13, 10, 0.52) 58%, rgba(12, 18, 14, 0.56) 100%)',
              }}
            >
              {/* Profile Card Top Row */}
              <div className="relative z-20 flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#B8FF35]/40 bg-[#B8FF35]/15 px-2.5 py-1 text-[11px] font-bold text-[#B8FF35]">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('profile.verifiedWorker')}</span>
                </div>

                <span className="text-[11px] font-extrabold text-white/75 tabular-nums">
                  {t('settlement.stepFinalBadge')}
                </span>
              </div>

              {/* Profile Card Middle Row: Squircle Avatar + Bold Larger Name & Identity */}
              <div className="relative z-20 mt-3.5 flex items-center gap-3.5">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-2 border-[#B8FF35] bg-[#141A16] text-2xl font-black text-white shadow-inner">
                  {profile.photo_url && !hiddenFields.name ? (
                    <img
                      src={profile.photo_url}
                      alt={workerNameDisplay}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span>{hiddenFields.name ? '-' : avatarInitial}</span>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5">
                    <h3
                      data-field-value="name"
                      className={`truncate text-xl sm:text-[22px] font-black leading-tight tracking-tight ${
                        hiddenFields.name ? 'tracking-widest text-white/45' : 'text-white'
                      }`}
                    >
                      {maskCardValue(workerNameDisplay, hiddenFields.name)}
                    </h3>
                    {renderEyeButton('name', t('settlement.cardName'))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1 text-xs font-extrabold text-[#B8FF35] tabular-nums">
                    <span
                      data-field-value="role"
                      className={hiddenFields.role ? 'tracking-widest text-white/45' : ''}
                    >
                      {maskCardValue(designationLabel, hiddenFields.role)}
                    </span>
                    {renderEyeButton('role', t('settlement.cardRole'))}
                    <span className="text-white/40" aria-hidden="true">
                      ·
                    </span>
                    <span
                      data-field-value="workerId"
                      className={hiddenFields.workerId ? 'tracking-widest text-white/45' : ''}
                    >
                      {maskCardValue(formattedWorkerId, hiddenFields.workerId)}
                    </span>
                    {renderEyeButton('workerId', t('settlement.cardWorkerId'))}
                  </div>

                  <div className="flex items-start gap-1.5 text-xs font-medium text-white/80">
                    <span
                      data-field-value="factory"
                      className={`leading-snug break-words ${hiddenFields.factory ? 'tracking-widest text-white/45' : ''}`}
                    >
                      {maskCardValue(factoryDisplay, hiddenFields.factory)}
                    </span>
                    {renderEyeButton('factory', t('settlement.cardFactory'))}
                  </div>
                </div>
              </div>

              {/* Profile Card Bottom Details Row */}
              <div className="relative z-20 mt-3.5 grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-white/14 pt-3">
                {profileDetailsGrid.map(({ key, label, value }) => {
                  const isHidden = Boolean(hiddenFields[key]);
                  return (
                    <div key={key} className="min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="truncate text-[10px] font-bold uppercase tracking-wider text-white/60">
                          {label}
                        </span>
                        {renderEyeButton(key, label)}
                      </div>
                      <p
                        data-field-value={key}
                        className={`mt-0.5 truncate text-xs sm:text-[13px] font-bold tabular-nums ${
                          isHidden ? 'tracking-widest text-white/45' : 'text-white'
                        }`}
                      >
                        {maskCardValue(value, isHidden)}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 2. MIDDLE SECTION: Box-Free Lifetime Career Summary + Organized Ledger */}
            <div className="relative z-20 space-y-5 pt-0.5">
              {/* Box-Free Lifetime Career Metrics Strip */}
              <div>
                <div className="mb-2.5 flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-[#B8FF35] shrink-0" aria-hidden="true" />
                  <p className="text-xs sm:text-[13px] font-extrabold tracking-wide text-white/95">
                    {t('settlement.cardLifetimeSection')}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-x-5 gap-y-3 border-y border-white/10 py-3">
                  {lifetimeStatsCells.map((cell) => {
                    const isHidden = Boolean(hiddenFields[cell.key]);
                    const iconColorClass =
                      cell.iconId === 'ot'
                        ? 'text-[#FFB703]'
                        : cell.iconId === 'night'
                          ? 'text-[#FF8A24]'
                          : 'text-[#B8FF35]';

                    return (
                      <div key={cell.key} className="min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {renderScreenCategoryIcon(cell.iconId, iconColorClass)}
                            <span
                              className="truncate text-[11px] font-bold"
                              style={{ color: cell.accentHex }}
                            >
                              {cell.label}
                            </span>
                          </div>
                          {renderEyeButton(cell.key, cell.label)}
                        </div>
                        <p
                          data-field-value={cell.key}
                          className={`mt-1 text-base sm:text-[17px] font-black leading-snug tabular-nums ${
                            isHidden ? 'tracking-widest text-white/45' : ''
                          }`}
                          style={isHidden ? undefined : { color: cell.accentHex }}
                        >
                          {maskCardValue(cell.value, isHidden)}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Clean Structured Settlement Breakdown Ledger */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Scale className="w-4 h-4 text-[#B8FF35] shrink-0" aria-hidden="true" />
                    <span className="text-xs sm:text-[13px] font-extrabold text-white/95 truncate">
                      {t('settlement.lawTag')}
                    </span>
                  </div>
                  {renderEyeButton('breakdown', t('settlement.lawTag'))}
                </div>

                <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.025] divide-y divide-white/[0.07] tabular-nums">
                  {breakdownRows.map((row, idx) => {
                    const iconColorClass =
                      row.iconId === 'ot'
                        ? 'text-[#FFB703]'
                        : row.iconId === 'night'
                          ? 'text-[#FF8A24]'
                          : row.iconId === 'leave'
                            ? 'text-[#6EE7B7]'
                            : row.iconId === 'danger'
                              ? 'text-[#FF4545]'
                              : 'text-[#B8FF35]';

                    return (
                      <div
                        key={idx}
                        className={`flex items-center justify-between gap-3 px-3.5 ${
                          row.primary
                            ? 'py-3 border-l-[3px] border-l-[#39FF14] bg-[#B8FF35]/[0.07]'
                            : 'py-2.5'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {renderScreenCategoryIcon(row.iconId, iconColorClass)}
                          <span
                            className={
                              row.primary
                                ? 'text-[13.5px] sm:text-[14.5px] font-black text-white leading-snug'
                                : row.danger
                                  ? 'text-xs sm:text-[13px] font-bold text-[#FFA754] leading-snug'
                                  : 'text-xs sm:text-[13px] font-bold text-white/85 leading-snug'
                            }
                          >
                            {row.label}
                          </span>
                        </div>
                        <span
                          data-field-value="breakdown"
                          className={`shrink-0 ${
                            row.primary
                              ? 'text-[15px] sm:text-base font-black'
                              : 'text-xs sm:text-[13px] font-extrabold'
                          } ${hiddenFields.breakdown ? 'tracking-widest text-white/45' : ''}`}
                          style={hiddenFields.breakdown ? undefined : { color: row.valueHex }}
                        >
                          {maskCardValue(row.value, hiddenFields.breakdown)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* 3. LOWER-FOCAL PANEL: Balanced Net Final Settlement Summary */}
            <div
              className="relative z-20 rounded-2xl border border-[#39FF14]/35 p-4 space-y-3"
              style={{
                background:
                  'linear-gradient(135deg, rgba(57, 255, 20, 0.10) 0%, rgba(15, 22, 16, 0.90) 55%, rgba(11, 13, 14, 0.96) 100%)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs sm:text-[13px] font-extrabold text-white/95">
                    {t('settlement.resultHeading')}
                  </span>
                  {renderEyeButton('netSettlement', t('settlement.resultHeading'))}
                </div>
                <span className="rounded-lg border border-white/12 bg-white/[0.04] px-2 py-0.5 text-[10.5px] font-bold text-white/70 tabular-nums">
                  {result.legalSectionRef}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
                <p
                  data-field-value="netSettlement"
                  className={`text-3xl sm:text-[38px] font-black leading-none tracking-tight tabular-nums ${
                    hiddenFields.netSettlement ? 'tracking-widest text-white/45' : 'text-[#39FF14]'
                  }`}
                >
                  {maskCardValue(formattedNetAmount, hiddenFields.netSettlement)}
                </p>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 sm:text-right sm:justify-end text-xs font-bold tabular-nums">
                  <span className="text-white/90">{reasonLabel}</span>
                  <span className="text-white/35" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[#B8FF35] font-extrabold">{displayTenure}</span>
                </div>
              </div>

              <p
                className={`border-t border-white/10 pt-2.5 text-[11.5px] font-semibold leading-relaxed ${
                  !result.isValidRange
                    ? 'text-[#FF9E9E]'
                    : result.serviceBenefitEligible
                      ? 'text-[#B8FF35]/90'
                      : 'text-[#FFC98B]'
                }`}
              >
                {netEligibilityMessage}
              </p>
            </div>
          </div>

          {/* 4. BOTTOM DOCK: Larger English-Only BetonHisab Branding + Wrapped Website + QR Code */}
          <div className="relative z-20 border-t border-white/12 bg-[#050706] px-5 py-4 flex items-center justify-between gap-4">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center gap-2.5">
                <BrandLogo size={38} glow />
                <div className="min-w-0">
                  <p className="text-lg sm:text-xl font-black text-white leading-tight tracking-tight">
                    Beton<span className="text-[#B8FF35]">Hisab</span>
                  </p>
                  <p className="mt-0.5 text-[11px] font-bold text-[#B8FF35] leading-snug">
                    {t('settlement.brandCardSlogan')}
                  </p>
                </div>
              </div>
              <p className="text-[10.5px] text-white/65 leading-relaxed">
                {t('settlement.brandCardDesc')}
              </p>
              <div className="flex items-start gap-1.5 text-[10.5px] font-bold min-w-0">
                <Globe className="w-3.5 h-3.5 text-[#B8FF35] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0 break-words">
                  <span className="text-white/70 mr-1">{t('settlement.websitePrefix')}</span>
                  <span className="text-[#B8FF35] break-all">{displayShareUrl}</span>
                </div>
              </div>
            </div>

            <div className="shrink-0 flex flex-col items-center gap-1">
              <div className="rounded-lg bg-white p-1 shadow-sm">
                <svg
                  role="img"
                  aria-label={t('settlement.qrAlt')}
                  viewBox={`-1 -1 ${qrSvg.size + 2} ${qrSvg.size + 2}`}
                  className="h-11 w-11 sm:h-12 sm:w-12 block"
                  shapeRendering="crispEdges"
                >
                  <rect
                    x={-1}
                    y={-1}
                    width={qrSvg.size + 2}
                    height={qrSvg.size + 2}
                    fill="#FFFFFF"
                  />
                  <path d={qrSvg.pathData} fill="#090D0A" />
                </svg>
              </div>
              <span className="text-center text-[8.5px] font-bold text-white/75 leading-tight whitespace-nowrap">
                {t('settlement.qrScanPrompt')}
              </span>
            </div>
          </div>
        </div>

        {/* Interactive Controls Outside the Card Frame: Privacy Hint + Primary Share Card Action */}
        <div className="print:hidden border-t border-white/10 bg-[#0D120E] px-5 py-4 space-y-3">
          <div className="flex items-center gap-2 text-[11px] font-medium text-white/65">
            <Eye className="w-3.5 h-3.5 text-[#B8FF35] shrink-0" aria-hidden="true" />
            <span>{t('settlement.privacyEyeHint')}</span>
          </div>

          <button
            type="button"
            onClick={() => setIsShareSheetOpen(true)}
            className="w-full min-h-[48px] rounded-2xl liquid-neon-btn px-4 py-3 text-sm font-extrabold flex items-center justify-center gap-2 active:scale-[0.99] transition-all"
          >
            <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t('settlement.shareCardBtn')}</span>
          </button>
        </div>
      </motion.div>

      {/* Share & Instant Save JPG Image Bottom Sheet */}
      <BottomSheet
        isOpen={isShareSheetOpen}
        onClose={() => setIsShareSheetOpen(false)}
        title={t('settlement.shareSheetTitle')}
        subtitle={t('settlement.shareSheetSubtitle')}
        historyId="settlement-share-card"
      >
        <div className="space-y-4">
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[#0B0D0E] p-2.5 overflow-hidden">
            {isGeneratingPreview && !sharePreviewUrl ? (
              <div className="py-16 flex flex-col items-center justify-center gap-3 text-center">
                <div className="relative flex h-14 w-14 items-center justify-center">
                  <span className="bh-orbit-ring absolute inset-0 rounded-full border-2 border-transparent border-t-[#B8FF35] border-r-[#75E900]" />
                  <BrandLogo size={28} glow />
                </div>
                <p className="text-xs font-bold text-[#B8FF35]">
                  {t('settlement.generating4kBtn')}
                </p>
              </div>
            ) : sharePreviewUrl ? (
              <img
                src={sharePreviewUrl}
                alt={t('settlement.shareSheetTitle')}
                className="w-full max-h-[52vh] object-contain rounded-xl mx-auto"
              />
            ) : null}
          </div>

          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isExporting}
                onClick={handleSaveFromShareSheet}
                className="min-h-[46px] cursor-pointer rounded-2xl liquid-neon-btn px-3 py-2.5 text-xs sm:text-[13px] font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-65 disabled:cursor-not-allowed whitespace-nowrap"
              >
                {isExporting ? (
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
                <span>{t('settlement.saveImage4kBtn')}</span>
              </button>

              <button
                type="button"
                disabled={isSharingNative}
                onClick={handleNativeShareImage}
                className="min-h-[46px] cursor-pointer rounded-2xl border border-[#75E900]/45 bg-[#090D0A] text-[#B8FF35] dark:bg-[#B8FF35]/14 px-3 py-2.5 text-xs sm:text-[13px] font-extrabold flex items-center justify-center gap-1.5 hover:border-[#B8FF35] active:scale-95 transition-all disabled:opacity-65 disabled:cursor-not-allowed whitespace-nowrap"
              >
                {isSharingNative ? (
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
                ) : (
                  <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
                <span>{t('settlement.shareImageNativeBtn')}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onCopySummary(hiddenFields)}
                className="min-h-[42px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs font-extrabold text-[var(--text-primary)] flex items-center justify-center gap-1.5 active:scale-95 transition-all"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('settlement.copySummaryBtn')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsShareSheetOpen(false);
                  window.setTimeout(() => onPrint(), 150);
                }}
                className="min-h-[42px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs font-extrabold text-[var(--text-primary)] flex items-center justify-center gap-1.5 active:scale-95 transition-all"
              >
                <Printer className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('settlement.printBtn')}</span>
              </button>
            </div>
          </div>
        </div>
      </BottomSheet>

      {/* Off-Screen 1080px Poster Template (1x scale crisp JPG, zero eye toggles, 100% inline styles) */}
      <div
        aria-hidden="true"
        style={{
          position: 'fixed',
          left: '-10000px',
          top: 0,
          width: '1080px',
          pointerEvents: 'none',
          zIndex: -1,
        }}
      >
        <div
          id="settlement-4k-export-sheet"
          ref={exportNodeRef}
          style={{
            position: 'relative',
            overflow: 'hidden',
            width: '1080px',
            backgroundColor: '#0B0D0E',
            backgroundImage:
              'radial-gradient(circle at 92% 6%, rgba(57, 255, 20, 0.08) 0%, rgba(11, 13, 14, 0) 44%), linear-gradient(175deg, #0D100F 0%, #0B0D0E 65%, #070908 100%)',
            color: '#FFFFFF',
            borderRadius: '28px',
            border: '1.5px solid rgba(255, 255, 255, 0.12)',
            fontFamily: '"Plus Jakarta Sans", "Hind Siliguri", Arial, sans-serif',
            letterSpacing: '0.01em',
          }}
        >
          {/* Large Sweeping BetonHisab Logo Watermark at zIndex: 1 */}
          <img
            src={BETONHISAB_ICON_SRC}
            alt=""
            crossOrigin="anonymous"
            style={{
              position: 'absolute',
              top: '-32px',
              right: '-135px',
              width: '860px',
              height: '860px',
              objectFit: 'contain',
              opacity: 0.11,
              transform: 'rotate(-14deg)',
              pointerEvents: 'none',
              zIndex: 1,
            }}
          />

          {/* Main Content Wrapper */}
          <div style={{ position: 'relative', padding: '42px 48px 38px 48px' }}>
            {/* 1. TOP SECTION: Dedicated Worker Profile Card */}
            <div
              style={{
                position: 'relative',
                overflow: 'hidden',
                borderRadius: '26px',
                border: '1.5px solid rgba(184, 255, 53, 0.34)',
                padding: '30px 34px',
                backgroundColor: 'rgba(18, 28, 20, 0.56)',
                backgroundImage:
                  'radial-gradient(120% 100% at 92% 6%, rgba(184, 255, 53, 0.18) 0%, rgba(117, 233, 0, 0.04) 38%, rgba(9, 13, 10, 0) 68%), linear-gradient(160deg, rgba(22, 31, 24, 0.58) 0%, rgba(9, 13, 10, 0.54) 58%, rgba(12, 18, 14, 0.58) 100%)',
              }}
            >
              {/* Profile Card Top Badge Row */}
              <div
                style={{
                  position: 'relative',
                  zIndex: 2,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '16px',
                }}
              >
                {/* Exact Measured Slot: Painted directly onto JPG canvas in settlementCardExport.ts for 100% cross-device vertical alignment */}
                <div
                  id="settlement-verified-badge-slot"
                  data-badge-text={t('profile.verifiedWorker')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    height: '36px',
                    padding: '0 14px',
                    borderRadius: '12px',
                    border: '1px solid rgba(184, 255, 53, 0.42)',
                    backgroundColor: 'rgba(184, 255, 53, 0.14)',
                    color: '#B8FF35',
                    fontSize: '16px',
                    fontWeight: 700,
                    lineHeight: '16px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#B8FF35"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
                    <path d="m9 12 2 2 4-4" />
                  </svg>
                  <span>{t('profile.verifiedWorker')}</span>
                </div>

                <div
                  style={{
                    fontSize: '17px',
                    fontWeight: 800,
                    color: 'rgba(255, 255, 255, 0.74)',
                  }}
                >
                  {t('settlement.stepFinalBadge')}
                </div>
              </div>

              {/* Profile Card Middle Identity Row */}
              <div
                style={{
                  position: 'relative',
                  zIndex: 2,
                  marginTop: '24px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '24px',
                }}
              >
                <div
                  style={{
                    width: '96px',
                    height: '96px',
                    borderRadius: '22px',
                    overflow: 'hidden',
                    border: '2.5px solid #B8FF35',
                    backgroundColor: '#141A16',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '38px',
                    fontWeight: 900,
                    lineHeight: 1,
                    paddingBottom: language === 'bn' ? '12px' : '4px',
                    color: '#FFFFFF',
                    flexShrink: 0,
                  }}
                >
                  {profile.photo_url && !hiddenFields.name ? (
                    <img
                      src={profile.photo_url}
                      alt={workerNameDisplay}
                      crossOrigin="anonymous"
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    <span>{hiddenFields.name ? '-' : avatarInitial}</span>
                  )}
                </div>

                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    style={{
                      fontSize: '42px',
                      fontWeight: 900,
                      lineHeight: 1.18,
                      color: hiddenFields.name ? 'rgba(255, 255, 255, 0.45)' : '#FFFFFF',
                      letterSpacing: hiddenFields.name ? '0.12em' : '-0.02em',
                    }}
                  >
                    {maskCardValue(workerNameDisplay, hiddenFields.name)}
                  </div>

                  <div
                    style={{
                      marginTop: '7px',
                      fontSize: '21px',
                      fontWeight: 800,
                      color: '#B8FF35',
                      lineHeight: 1.35,
                    }}
                  >
                    <span
                      style={{
                        color: hiddenFields.role ? 'rgba(255, 255, 255, 0.45)' : '#B8FF35',
                      }}
                    >
                      {maskCardValue(designationLabel, hiddenFields.role)}
                    </span>
                    <span style={{ margin: '0 10px', color: 'rgba(255, 255, 255, 0.40)' }}>·</span>
                    <span
                      style={{
                        color: hiddenFields.workerId ? 'rgba(255, 255, 255, 0.45)' : '#B8FF35',
                      }}
                    >
                      {maskCardValue(formattedWorkerId, hiddenFields.workerId)}
                    </span>
                  </div>

                  <div
                    style={{
                      marginTop: '6px',
                      fontSize: '19px',
                      fontWeight: 600,
                      color: hiddenFields.factory
                        ? 'rgba(255, 255, 255, 0.45)'
                        : 'rgba(255, 255, 255, 0.82)',
                    }}
                  >
                    {maskCardValue(factoryDisplay, hiddenFields.factory)}
                  </div>
                </div>
              </div>

              {/* Profile Card Bottom Metadata Row */}
              <div
                style={{
                  position: 'relative',
                  zIndex: 2,
                  marginTop: '24px',
                  paddingTop: '22px',
                  borderTop: '1px solid rgba(255, 255, 255, 0.14)',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                  gap: '20px',
                }}
              >
                {profileDetailsGrid.map(({ key, label, value }) => {
                  const isHidden = Boolean(hiddenFields[key]);
                  return (
                    <div key={key}>
                      <div
                        style={{
                          fontSize: '14px',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          letterSpacing: '0.05em',
                          color: 'rgba(255, 255, 255, 0.58)',
                        }}
                      >
                        {label}
                      </div>
                      <div
                        style={{
                          marginTop: '6px',
                          fontSize: '20px',
                          fontWeight: 700,
                          lineHeight: 1.35,
                          color: isHidden ? 'rgba(255, 255, 255, 0.45)' : '#FFFFFF',
                          letterSpacing: isHidden ? '0.12em' : 'normal',
                        }}
                      >
                        {maskCardValue(value, isHidden)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 2. MIDDLE SECTION: Box-Free Lifetime Career Summary */}
            <div style={{ position: 'relative', zIndex: 2, marginTop: '34px' }}>
              <div
                data-canvas-icon-header=""
                data-icon="barchart"
                data-color="#B8FF35"
                data-size="20"
                data-font-size="20"
                data-text={t('settlement.cardLifetimeSection')}
                style={{
                  marginBottom: '16px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#B8FF35"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ flexShrink: 0 }}
                  aria-hidden="true"
                >
                  <path d="M3 3v16a2 2 0 0 0 2 2h16" />
                  <path d="M18 17V9" />
                  <path d="M13 17V5" />
                  <path d="M8 17v-3" />
                </svg>
                <span
                  style={{
                    fontSize: '20px',
                    fontWeight: 800,
                    lineHeight: 1.25,
                    color: '#FFFFFF',
                  }}
                >
                  {t('settlement.cardLifetimeSection')}
                </span>
              </div>

              {/* Open Box-Free 4-Column Career Metrics Bar */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                  gap: '24px',
                  padding: '20px 4px',
                  borderTop: '1px solid rgba(255, 255, 255, 0.12)',
                  borderBottom: '1px solid rgba(255, 255, 255, 0.12)',
                }}
              >
                {lifetimeStatsCells.map((cell) => {
                  const isHidden = Boolean(hiddenFields[cell.key]);
                  return (
                    <div key={cell.key} style={{ minWidth: 0 }}>
                      <div
                        data-canvas-stat-label=""
                        data-icon={cell.iconId}
                        data-color={cell.accentHex}
                        data-text={cell.label}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '8px',
                          whiteSpace: 'nowrap',
                          height: '22px',
                        }}
                      >
                        {renderPosterCategorySvg(cell.iconId, cell.accentHex, 18)}
                        <span
                          style={{
                            fontSize: '15px',
                            fontWeight: 700,
                            color: cell.accentHex,
                          }}
                        >
                          {cell.label}
                        </span>
                      </div>
                      <div
                        style={{
                          marginTop: '10px',
                          fontSize: '28px',
                          fontWeight: 900,
                          lineHeight: 1.2,
                          color: isHidden ? 'rgba(255, 255, 255, 0.45)' : cell.accentHex,
                          letterSpacing: isHidden ? '0.12em' : 'normal',
                        }}
                      >
                        {maskCardValue(cell.value, isHidden)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Unified Legal Breakdown Ledger */}
            <div style={{ position: 'relative', zIndex: 2, marginTop: '30px' }}>
              <div
                data-canvas-icon-header=""
                data-icon="scale"
                data-color="#B8FF35"
                data-size="19"
                data-font-size="19"
                data-text={t('settlement.lawTag')}
                style={{
                  marginBottom: '14px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <svg
                  width="19"
                  height="19"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#B8FF35"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ flexShrink: 0 }}
                  aria-hidden="true"
                >
                  <path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" />
                  <path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" />
                  <path d="M7 21h10" />
                  <path d="M12 3v18" />
                  <path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2" />
                </svg>
                <span
                  style={{
                    fontSize: '19px',
                    fontWeight: 800,
                    lineHeight: 1.25,
                    color: '#FFFFFF',
                  }}
                >
                  {t('settlement.lawTag')}
                </span>
              </div>

              <div
                style={{
                  overflow: 'hidden',
                  borderRadius: '20px',
                  border: '1px solid rgba(255, 255, 255, 0.11)',
                  backgroundColor: 'rgba(255, 255, 255, 0.025)',
                }}
              >
                {breakdownRows.map((row, idx) => {
                  const labelColor = row.primary
                    ? '#FFFFFF'
                    : row.danger
                      ? '#FFA754'
                      : 'rgba(255, 255, 255, 0.88)';
                  const valueColor = hiddenFields.breakdown
                    ? 'rgba(255, 255, 255, 0.45)'
                    : row.valueHex;
                  const maskedVal = maskCardValue(row.value, hiddenFields.breakdown);

                  return (
                    <div
                      key={idx}
                      data-canvas-ledger-row=""
                      data-pad-x="22"
                      data-icon={row.iconId}
                      data-icon-color={row.accentHex}
                      data-icon-size={row.primary ? '22' : '18'}
                      data-label={row.label}
                      data-label-color={labelColor}
                      data-label-size={row.primary ? '22' : '19'}
                      data-label-weight={row.primary ? '800' : '600'}
                      data-value={maskedVal}
                      data-value-color={valueColor}
                      data-value-size={row.primary ? '26' : '21'}
                      data-value-weight={row.primary ? '900' : '800'}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '20px',
                        padding: row.primary ? '18px 22px' : '14px 22px',
                        backgroundColor: row.primary ? 'rgba(184, 255, 53, 0.07)' : 'transparent',
                        borderLeft: row.primary ? '4px solid #39FF14' : '4px solid transparent',
                        borderBottom:
                          idx === breakdownRows.length - 1
                            ? 'none'
                            : '1px solid rgba(255, 255, 255, 0.08)',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <span
                          style={{
                            display: 'inline-block',
                            verticalAlign: 'middle',
                            marginRight: '12px',
                          }}
                        >
                          {renderPosterCategorySvg(row.iconId, row.accentHex, row.primary ? 22 : 18)}
                        </span>
                        <span
                          style={{
                            display: 'inline-block',
                            verticalAlign: 'middle',
                            fontSize: row.primary ? '22px' : '19px',
                            fontWeight: row.primary ? 800 : 600,
                            color: labelColor,
                          }}
                        >
                          {row.label}
                        </span>
                      </div>
                      <span
                        style={{
                          fontSize: row.primary ? '26px' : '21px',
                          fontWeight: row.primary ? 900 : 800,
                          letterSpacing: hiddenFields.breakdown ? '0.14em' : 'normal',
                          color: valueColor,
                          flexShrink: 0,
                        }}
                      >
                        {maskedVal}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3. LOWER-FOCAL PANEL: Balanced Net Final Settlement Summary */}
            <div
              style={{
                position: 'relative',
                zIndex: 2,
                marginTop: '28px',
                borderRadius: '22px',
                border: '1.5px solid rgba(57, 255, 20, 0.36)',
                backgroundImage:
                  'linear-gradient(135deg, rgba(57, 255, 20, 0.10) 0%, rgba(15, 22, 16, 0.90) 56%, rgba(11, 13, 14, 0.96) 100%)',
                padding: '26px 30px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '16px',
                }}
              >
                <div
                  style={{
                    fontSize: '21px',
                    fontWeight: 800,
                    color: '#FFFFFF',
                  }}
                >
                  {t('settlement.resultHeading')}
                </div>
                <div
                  id="settlement-bla-badge-slot"
                  data-badge-text={result.legalSectionRef}
                  style={{
                    padding: '6px 14px',
                    borderRadius: '10px',
                    border: '1px solid rgba(255, 255, 255, 0.14)',
                    backgroundColor: 'rgba(255, 255, 255, 0.04)',
                    fontSize: '14px',
                    fontWeight: 700,
                    lineHeight: '18px',
                    color: 'rgba(255, 255, 255, 0.78)',
                  }}
                >
                  {result.legalSectionRef}
                </div>
              </div>

              <div
                style={{
                  marginTop: '14px',
                  display: 'flex',
                  alignItems: 'flex-end',
                  justifyContent: 'space-between',
                  gap: '24px',
                }}
              >
                <div
                  style={{
                    fontSize: '74px',
                    fontWeight: 900,
                    lineHeight: 1.25,
                    paddingBottom: '4px',
                    color: hiddenFields.netSettlement ? 'rgba(255, 255, 255, 0.45)' : '#39FF14',
                    letterSpacing: hiddenFields.netSettlement ? '0.12em' : '-0.02em',
                  }}
                >
                  {maskCardValue(formattedNetAmount, hiddenFields.netSettlement)}
                </div>

                <div
                  style={{
                    textAlign: 'right',
                    paddingBottom: '12px',
                    flexShrink: 0,
                  }}
                >
                  <div
                    style={{
                      fontSize: '21px',
                      fontWeight: 800,
                      color: '#FFFFFF',
                    }}
                  >
                    {reasonLabel}
                  </div>
                  <div
                    style={{
                      marginTop: '4px',
                      fontSize: '19px',
                      fontWeight: 800,
                      color: '#B8FF35',
                    }}
                  >
                    {displayTenure}
                  </div>
                </div>
              </div>

              <div
                style={{
                  marginTop: '14px',
                  paddingTop: '14px',
                  borderTop: '1px solid rgba(255, 255, 255, 0.12)',
                  fontSize: '17px',
                  fontWeight: 600,
                  lineHeight: 1.55,
                  color: !result.isValidRange
                    ? '#FF9E9E'
                    : result.serviceBenefitEligible
                      ? 'rgba(184, 255, 53, 0.92)'
                      : '#FFC98B',
                }}
              >
                {netEligibilityMessage}
              </div>
            </div>
          </div>

          {/* 4. BOTTOM DOCK: Larger English-Only BetonHisab Branding + Wrapped Website URL + QR Code */}
          <div
            style={{
              position: 'relative',
              zIndex: 2,
              backgroundColor: '#050706',
              borderTop: '1px solid rgba(255, 255, 255, 0.12)',
              padding: '32px 48px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '36px',
            }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '18px' }}>
                <img
                  src={BETONHISAB_ICON_SRC}
                  alt="BetonHisab"
                  crossOrigin="anonymous"
                  style={{ width: '74px', height: '74px', objectFit: 'contain' }}
                />
                <div>
                  <div
                    style={{
                      fontSize: '40px',
                      fontWeight: 900,
                      color: '#FFFFFF',
                      lineHeight: 1.1,
                      letterSpacing: '-0.025em',
                    }}
                  >
                    Beton<span style={{ color: '#B8FF35' }}>Hisab</span>
                  </div>
                  <div
                    style={{
                      marginTop: '5px',
                      fontSize: '18px',
                      fontWeight: 700,
                      color: '#B8FF35',
                    }}
                  >
                    {t('settlement.brandCardSlogan')}
                  </div>
                </div>
              </div>

              <div
                style={{
                  marginTop: '14px',
                  fontSize: '17px',
                  lineHeight: 1.5,
                  color: 'rgba(255, 255, 255, 0.74)',
                }}
              >
                {t('settlement.brandCardDesc')}
              </div>

              <div
                id="settlement-website-row"
                data-prefix={t('settlement.websitePrefix')}
                data-url={displayShareUrl}
                style={{
                  marginTop: '12px',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '8px',
                  fontSize: '16px',
                  fontWeight: 700,
                  lineHeight: '22px',
                  letterSpacing: '0.01em',
                }}
              >
                <span
                  style={{
                    display: 'inline-block',
                    verticalAlign: 'middle',
                    marginTop: '2px',
                    flexShrink: 0,
                  }}
                >
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#B8FF35"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />
                    <path d="M2 12h20" />
                  </svg>
                </span>
                <div style={{ minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                  <span style={{ color: 'rgba(255, 255, 255, 0.72)', marginRight: '6px' }}>
                    {t('settlement.websitePrefix')}
                  </span>
                  <span style={{ color: '#B8FF35' }}>{displayShareUrl}</span>
                </div>
              </div>
            </div>

            <div style={{ textAlign: 'center', flexShrink: 0 }}>
              <div
                style={{
                  padding: '8px',
                  borderRadius: '14px',
                  backgroundColor: '#FFFFFF',
                  display: 'inline-block',
                }}
              >
                <div
                  id="settlement-4k-qr-slot"
                  role="img"
                  aria-label={t('settlement.qrAlt')}
                  style={{
                    width: `${qrSvg.size * (qrSvg.size <= 30 ? 4 : 3)}px`,
                    height: `${qrSvg.size * (qrSvg.size <= 30 ? 4 : 3)}px`,
                    backgroundColor: '#FFFFFF',
                    display: 'block',
                  }}
                />
              </div>
              <div
                style={{
                  marginTop: '7px',
                  fontSize: '12px',
                  fontWeight: 700,
                  color: 'rgba(255, 255, 255, 0.76)',
                  lineHeight: 1.25,
                }}
              >
                {t('settlement.qrScanPrompt')}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
