import type { LanguagePref } from '../types/rmg';
import { isCustomGradeId } from '../data/rmgReference';
import type { ModernSelectOptionAccent } from '../components/ModernSelect';

export type WageGradeRankKey = 'gold' | 'silver' | 'bronze' | 'emerald' | 'custom';

export interface WageGradeRankTheme extends ModernSelectOptionAccent {
  key: WageGradeRankKey;
  label_en: string;
  label_bn: string;
}

export function resolveWageGradeRankKey(gradeId: string | null | undefined): WageGradeRankKey {
  if (!gradeId) return 'emerald';
  if (isCustomGradeId(gradeId)) return 'custom';
  if (gradeId === 'grade-1') return 'gold';
  if (gradeId === 'grade-2') return 'silver';
  if (gradeId === 'grade-3') return 'bronze';
  return 'emerald';
}

const RANK_THEMES: Record<
  WageGradeRankKey,
  Omit<WageGradeRankTheme, 'chipText'> & { chip_en: string; chip_bn: string }
> = {
  gold: {
    key: 'gold',
    label_en: 'Gold',
    label_bn: 'গোল্ড',
    chip_en: 'G1',
    chip_bn: 'গ১',
    chipClass: 'grade-metal-gold text-[#3B2100]',
    selectedRowClass:
      'border-[#D99B00]/80 dark:border-[#FFD54F]/70 bg-gradient-to-r from-[#FFE066]/30 via-[#F5B800]/14 to-[var(--bg-surface)] dark:from-[#F5B800]/22 dark:via-[#2A2008] dark:to-[#141A16] shadow-[0_8px_22px_-12px_rgba(245,184,0,0.65)]',
    idleRowClass:
      'border-[#D99B00]/22 dark:border-[#FFD54F]/16 bg-gradient-to-r from-[#FFE066]/10 via-transparent to-transparent dark:from-[#F5B800]/8 dark:via-transparent dark:to-transparent hover:border-[#D99B00]/55 dark:hover:border-[#FFD54F]/45 hover:from-[#FFE066]/20 dark:hover:from-[#F5B800]/16',
    badgeClass:
      'grade-metal-gold text-[#3B2100] border border-[#FFF2B2]/80',
    checkClass: 'grade-metal-gold text-[#3B2100]',
    triggerClass:
      'border-[#D99B00]/55 dark:border-[#FFD54F]/45 bg-gradient-to-r from-[#FFE066]/14 via-[var(--bg-surface-2)] to-[var(--bg-surface-2)] dark:from-[#F5B800]/12 dark:via-[var(--bg-surface-2)] dark:to-[var(--bg-surface-2)]',
    openTriggerClass:
      'border-[#D99B00] dark:border-[#FFD54F] bg-[var(--bg-surface)]',
    textClass: 'text-[#8A5A00] dark:text-[#FFD84D]',
  },
  silver: {
    key: 'silver',
    label_en: 'Silver',
    label_bn: 'সিলভার',
    chip_en: 'G2',
    chip_bn: 'গ২',
    chipClass: 'grade-metal-silver text-[#1E293B]',
    selectedRowClass:
      'border-[#94A3B8]/85 dark:border-[#E2E8F0]/65 bg-gradient-to-r from-[#E2E8F0]/45 via-[#CBD5E1]/20 to-[var(--bg-surface)] dark:from-[#CBD5E1]/20 dark:via-[#1B222C] dark:to-[#141A16] shadow-[0_8px_22px_-12px_rgba(148,163,184,0.6)]',
    idleRowClass:
      'border-[#94A3B8]/25 dark:border-[#CBD5E1]/16 bg-gradient-to-r from-[#CBD5E1]/14 via-transparent to-transparent dark:from-[#CBD5E1]/7 dark:via-transparent dark:to-transparent hover:border-[#94A3B8]/60 dark:hover:border-[#E2E8F0]/45 hover:from-[#E2E8F0]/28 dark:hover:from-[#CBD5E1]/14',
    badgeClass:
      'grade-metal-silver text-[#0F172A] border border-white/85',
    checkClass: 'grade-metal-silver text-[#0F172A]',
    triggerClass:
      'border-[#94A3B8]/60 dark:border-[#CBD5E1]/45 bg-gradient-to-r from-[#CBD5E1]/20 via-[var(--bg-surface-2)] to-[var(--bg-surface-2)] dark:from-[#CBD5E1]/12 dark:via-[var(--bg-surface-2)] dark:to-[var(--bg-surface-2)]',
    openTriggerClass:
      'border-[#64748B] dark:border-[#E2E8F0] bg-[var(--bg-surface)]',
    textClass: 'text-[#334155] dark:text-[#E2E8F0]',
  },
  bronze: {
    key: 'bronze',
    label_en: 'Bronze',
    label_bn: 'ব্রোঞ্জ',
    chip_en: 'G3',
    chip_bn: 'গ৩',
    chipClass: 'grade-metal-bronze text-[#FFF7ED]',
    selectedRowClass:
      'border-[#CD7F32]/80 dark:border-[#F4A261]/70 bg-gradient-to-r from-[#FDBA74]/30 via-[#CD7F32]/14 to-[var(--bg-surface)] dark:from-[#CD7F32]/24 dark:via-[#26170D] dark:to-[#141A16] shadow-[0_8px_22px_-12px_rgba(205,127,50,0.62)]',
    idleRowClass:
      'border-[#CD7F32]/24 dark:border-[#F4A261]/18 bg-gradient-to-r from-[#FDBA74]/12 via-transparent to-transparent dark:from-[#CD7F32]/10 dark:via-transparent dark:to-transparent hover:border-[#CD7F32]/55 dark:hover:border-[#F4A261]/48 hover:from-[#FDBA74]/22 dark:hover:from-[#CD7F32]/18',
    badgeClass:
      'grade-metal-bronze text-[#FFF7ED] border border-[#FED7AA]/65',
    checkClass: 'grade-metal-bronze text-[#FFF7ED]',
    triggerClass:
      'border-[#CD7F32]/55 dark:border-[#F4A261]/45 bg-gradient-to-r from-[#FDBA74]/16 via-[var(--bg-surface-2)] to-[var(--bg-surface-2)] dark:from-[#CD7F32]/14 dark:via-[var(--bg-surface-2)] dark:to-[var(--bg-surface-2)]',
    openTriggerClass:
      'border-[#B45309] dark:border-[#F4A261] bg-[var(--bg-surface)]',
    textClass: 'text-[#8C3D0E] dark:text-[#F4A261]',
  },
  emerald: {
    key: 'emerald',
    label_en: 'Base Floor',
    label_bn: 'বেস গ্রেড',
    chip_en: 'G4',
    chip_bn: 'গ৪',
    chipClass: 'grade-metal-emerald text-[#090D0A]',
    selectedRowClass:
      'border-[#75E900]/80 dark:border-[#B8FF35]/70 bg-gradient-to-r from-[#CCFF66]/32 via-[#75E900]/14 to-[var(--bg-surface)] dark:from-[#B8FF35]/20 dark:via-[#142310] dark:to-[#141A16] shadow-[0_8px_22px_-12px_rgba(117,233,0,0.58)]',
    idleRowClass:
      'border-[#75E900]/22 dark:border-[#B8FF35]/16 bg-gradient-to-r from-[#B8FF35]/12 via-transparent to-transparent dark:from-[#B8FF35]/7 dark:via-transparent dark:to-transparent hover:border-[#75E900]/55 dark:hover:border-[#B8FF35]/45 hover:from-[#CCFF66]/22 dark:hover:from-[#B8FF35]/15',
    badgeClass:
      'grade-metal-emerald text-[#090D0A] border border-white/60',
    checkClass: 'grade-metal-emerald text-[#090D0A]',
    triggerClass:
      'border-[#75E900]/50 dark:border-[#B8FF35]/40 bg-gradient-to-r from-[#B8FF35]/14 via-[var(--bg-surface-2)] to-[var(--bg-surface-2)] dark:from-[#B8FF35]/10 dark:via-[var(--bg-surface-2)] dark:to-[var(--bg-surface-2)]',
    openTriggerClass:
      'border-[#75E900] dark:border-[#B8FF35] bg-[var(--bg-surface)]',
    textClass: 'text-[#3B8F00] dark:text-[#B8FF35]',
  },
  custom: {
    key: 'custom',
    label_en: 'Custom',
    label_bn: 'কাস্টম',
    chip_en: '★',
    chip_bn: '★',
    chipClass: 'grade-metal-custom text-[#04141D]',
    selectedRowClass:
      'border-[#0EA5E9]/80 dark:border-[#38BDF8]/70 bg-gradient-to-r from-[#7DD3FC]/30 via-[#0EA5E9]/14 to-[var(--bg-surface)] dark:from-[#38BDF8]/20 dark:via-[#0F202A] dark:to-[#141A16] shadow-[0_8px_22px_-12px_rgba(14,165,233,0.58)]',
    idleRowClass:
      'border-[#0EA5E9]/22 dark:border-[#38BDF8]/16 bg-gradient-to-r from-[#38BDF8]/10 via-transparent to-transparent dark:from-[#38BDF8]/8 dark:via-transparent dark:to-transparent hover:border-[#0EA5E9]/55 dark:hover:border-[#38BDF8]/45 hover:from-[#7DD3FC]/22 dark:hover:from-[#38BDF8]/15',
    badgeClass:
      'grade-metal-custom text-[#04141D] border border-white/65',
    checkClass: 'grade-metal-custom text-[#04141D]',
    triggerClass:
      'border-[#0EA5E9]/50 dark:border-[#38BDF8]/40 bg-gradient-to-r from-[#38BDF8]/12 via-[var(--bg-surface-2)] to-[var(--bg-surface-2)] dark:from-[#38BDF8]/10 dark:via-[var(--bg-surface-2)] dark:to-[var(--bg-surface-2)]',
    openTriggerClass:
      'border-[#0EA5E9] dark:border-[#38BDF8] bg-[var(--bg-surface)]',
    textClass: 'text-[#0369A1] dark:text-[#38BDF8]',
  },
};

export function getWageGradeRankTheme(
  gradeId: string | null | undefined,
  language: LanguagePref
): WageGradeRankTheme {
  const key = resolveWageGradeRankKey(gradeId);
  const spec = RANK_THEMES[key];
  return {
    key: spec.key,
    label_en: spec.label_en,
    label_bn: spec.label_bn,
    chipText: language === 'bn' ? spec.chip_bn : spec.chip_en,
    chipClass: spec.chipClass,
    selectedRowClass: spec.selectedRowClass,
    idleRowClass: spec.idleRowClass,
    badgeClass: spec.badgeClass,
    checkClass: spec.checkClass,
    triggerClass: spec.triggerClass,
    openTriggerClass: spec.openTriggerClass,
    textClass: spec.textClass,
  };
}
