import React, { useMemo, useRef } from 'react';
import { motion } from 'motion/react';
import { Camera, Droplets, Eye, Share2, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { resolveDesignationLabel } from '../data/rmgReference';
import type { LanguagePref, WorkerProfile } from '../types/rmg';
import { formatDateLocalized, toBengaliDigits } from '../utils/dateHelpers';
import { isValidPublicUserId } from '../utils/publicUserId';

interface DigitalIdCardProps {
  profile: WorkerProfile;
  companyName: string;
  gradeName: string;
  language: LanguagePref;
  isDemo?: boolean;
  publicUserId?: string | null;
  onUpdatePhoto?: (photoUrl: string) => Promise<void>;
}

function buildQrMatrix(seedText: string): boolean[][] {
  const size = 11;
  const matrix: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      // Top-left, top-right, bottom-left 3x3 finder patterns
      const inTopLeft = r < 3 && c < 3;
      const inTopRight = r < 3 && c >= size - 3;
      const inBottomLeft = r >= size - 3 && c < 3;

      if (inTopLeft || inTopRight || inBottomLeft) {
        const lr = r >= size - 3 ? r - (size - 3) : r;
        const lc = c >= size - 3 ? c - (size - 3) : c;
        matrix[r][c] = !(lr === 1 && lc === 1);
      } else {
        const bitHash = Math.imul(hash ^ (r * 31 + c * 17), 2654435761) >>> 0;
        matrix[r][c] = (bitHash & 1) === 1;
      }
    }
  }
  return matrix;
}

function buildBarcodeWidths(seedText: string): number[] {
  const widths: number[] = [];
  let hash = 5381;
  for (let i = 0; i < seedText.length; i++) {
    hash = (hash * 33) ^ seedText.charCodeAt(i);
  }
  for (let i = 0; i < 24; i++) {
    const val = Math.abs((hash >> (i % 16)) + i * 7) % 3;
    widths.push(val === 0 ? 1.5 : val === 1 ? 2.5 : 3.5);
  }
  return widths;
}

export const DigitalIdCard: React.FC<DigitalIdCardProps> = ({
  profile,
  companyName,
  gradeName,
  language,
  isDemo = false,
  publicUserId,
  onUpdatePhoto,
}) => {
  const { t } = useTranslation();
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const validPublicUserId = !isDemo && isValidPublicUserId(publicUserId) ? publicUserId : null;

  const qrMatrix = useMemo(
    () => buildQrMatrix(`${profile.worker_id}-${profile.full_name}`),
    [profile.full_name, profile.worker_id]
  );

  const barcodeWidths = useMemo(
    () => buildBarcodeWidths(profile.worker_id || 'RMG-PASS'),
    [profile.worker_id]
  );

  const displayWorkerId = profile.worker_id
    ? language === 'bn'
      ? toBengaliDigits(profile.worker_id)
      : profile.worker_id
    : t('profile.idNotSetShort');

  const designationLabel = resolveDesignationLabel(
    profile.designation,
    profile.grade_id,
    language
  );

  const initial = (profile.full_name.trim().charAt(0) || 'W').toUpperCase();

  const handleShare = async () => {
    const shareText = [
      `${profile.full_name}`,
      `${t('profile.workerId')}: ${profile.worker_id || t('profile.notSet')}`,
      `${t('profile.designationLabel')}: ${designationLabel}`,
      ...(profile.gender
        ? [`${t('profile.genderLabel')}: ${t(profile.gender === 'male' ? 'profile.genderMale' : 'profile.genderFemale')}`]
        : []),
      ...(profile.blood_group ? [`${t('profile.bloodGroupLabel')}: ${profile.blood_group}`] : []),
      `${t('profile.factory')}: ${profile.branch ? `${companyName} (${profile.branch})` : companyName}`,
      `${t('profile.grade')}: ${gradeName}`,
      `${t('profile.joinDate')}: ${formatDateLocalized(profile.join_date, language)}`,
    ].join('\n');

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${t('appName')} · ${t('profile.idCardTitle')}`,
          text: shareText,
        });
        toast.success(t('profile.shareIdSuccess'));
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
      }
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareText);
      }
      toast.success(t('profile.shareIdCopied'));
    } catch {
      toast.success(t('profile.shareIdCopied'));
    }
  };

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUpdatePhoto) return;
    if (file.size > 4 * 1024 * 1024) {
      toast.error(t('profile.docTooLargeError'));
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        await onUpdatePhoto(reader.result);
        toast.success(t('profile.savedToast'));
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      aria-label={t('profile.idCardTitle')}
      className="rounded-3xl glossy-hero p-5 text-white"
    >
      {/* Subtle luminous neon & obsidian edge glow */}
      <div
        className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-[#B8FF35]/18 blur-2xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -bottom-16 -left-10 h-36 w-36 rounded-full bg-[#75E900]/12 blur-2xl"
        aria-hidden="true"
      />

      {/* Top Row: Verified / Demo Badge & Share ID */}
      <div className="relative z-10 flex items-center justify-between gap-2">
        {isDemo ? (
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#FF8A24]/55 bg-[#FF8A24]/20 px-2.5 py-1 text-[11px] font-extrabold text-[#FFB36B]">
            <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t('demo.idBadge')}</span>
          </div>
        ) : (
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#B8FF35]/35 bg-[#B8FF35]/14 px-2.5 py-1 text-[11px] font-bold text-[#B8FF35]">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t('profile.verifiedWorker')}</span>
          </div>
        )}

        <button
          type="button"
          onClick={handleShare}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-2xl border border-white/15 bg-white/10 px-3.5 py-1.5 text-[13px] font-extrabold text-white backdrop-blur-xs hover:bg-white/20 active:scale-95 transition-transform"
        >
          <Share2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t('profile.shareIdBtn')}</span>
        </button>
      </div>

      {/* Middle Row: Photo + Identity */}
      <div className="relative z-10 mt-4 flex items-center gap-3.5">
        <div className="relative shrink-0">
          <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl border-2 border-[#B8FF35] bg-[#141A16] text-xl font-extrabold text-white shadow-inner">
            {profile.photo_url ? (
              <img
                src={profile.photo_url}
                alt={profile.full_name}
                className="h-full w-full object-cover"
              />
            ) : (
              <span>{initial}</span>
            )}
          </div>
          {onUpdatePhoto && (
            <>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoChange}
                className="hidden"
                aria-label={t('profile.idCardTitle')}
              />
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                aria-label="Update ID photo"
                className="absolute -bottom-1.5 -right-1.5 flex h-7 w-7 items-center justify-center rounded-xl border border-[#090D0A] bg-[#B8FF35] text-[#090D0A] shadow-[0_4px_12px_rgba(184,255,53,0.45)] hover:brightness-105 active:scale-95 transition-transform"
              >
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-lg font-extrabold leading-snug text-white">
              {profile.full_name || 'RMG Worker'}
            </h2>
            {profile.blood_group && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-[#FF4545]/45 bg-[#FF4545]/18 px-1.5 py-0.5 text-[10px] font-extrabold text-[#FF9B9B] shrink-0">
                <Droplets className="h-2.5 w-2.5" aria-hidden="true" />
                <span>{profile.blood_group}</span>
              </span>
            )}
          </div>
          {validPublicUserId && (
            <p className="mt-0.5 text-[11px] font-semibold text-white/85 tabular-nums tracking-wide">
              {t('profile.betonHisabIdLabel')}:{' '}
              <span className="font-extrabold text-[#B8FF35]">{validPublicUserId}</span>
            </p>
          )}
          <p className="mt-0.5 text-xs font-bold text-[#B8FF35] tabular-nums">
            {designationLabel} · {displayWorkerId}
          </p>
          <p className="mt-1 truncate text-xs text-white/75">
            {profile.branch ? `${companyName} · ${profile.branch}` : companyName}
          </p>
        </div>
      </div>

      {/* Details Row: Grade & Join Date */}
      <div className="relative z-10 mt-4 grid grid-cols-2 gap-3 border-t border-white/12 pt-3.5">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-white/55">
            {t('profile.grade')}
          </p>
          <p className="mt-0.5 truncate text-xs font-semibold text-white">{gradeName}</p>
        </div>
        <div className="min-w-0 text-right">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-white/55">
            {t('profile.joinDate')}
          </p>
          <p className="mt-0.5 truncate text-xs font-semibold text-white tabular-nums">
            {formatDateLocalized(profile.join_date, language)}
          </p>
        </div>
      </div>

      {/* Bottom Security Strip: QR + Barcode */}
      <div className="relative z-10 mt-4 flex items-center justify-between gap-3 rounded-2xl bg-white px-3.5 py-2.5 text-[#090D0A]">
        {/* Deterministic QR SVG */}
        <div className="shrink-0 rounded-lg border border-[#E1E8D9] bg-white p-1" aria-hidden="true">
          <svg viewBox="0 0 11 11" className="h-10 w-10">
            {qrMatrix.map((row, r) =>
              row.map((filled, c) =>
                filled ? (
                  <rect key={`${r}-${c}`} x={c} y={r} width="0.92" height="0.92" fill="#090D0A" />
                ) : null
              )
            )}
          </svg>
        </div>

        {/* Barcode & Pass ID */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between text-[10px] font-bold tracking-wider text-[#5C675E] uppercase">
            <span>BETONHISAB RMG PASS</span>
            <span className="rounded-md bg-[#090D0A] px-1.5 py-0.5 tabular-nums text-[#B8FF35]">
              {displayWorkerId}
            </span>
          </div>
          <svg viewBox="0 0 140 18" className="mt-1 h-4 w-full" aria-hidden="true">
            {barcodeWidths.reduce<{ x: number; els: React.ReactNode[] }>(
              (acc, w, idx) => {
                acc.els.push(
                  <rect
                    key={idx}
                    x={acc.x}
                    y={0}
                    width={w}
                    height={18}
                    fill="#090D0A"
                    rx="0.4"
                  />
                );
                acc.x += w + (idx % 2 === 0 ? 2.2 : 3.2);
                return acc;
              },
              { x: 0, els: [] }
            ).els}
          </svg>
        </div>
      </div>
    </motion.section>
  );
};
