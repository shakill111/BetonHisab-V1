import type { LeaveType } from '../types/rmg';

export interface LeaveCategoryTheme {
  // Dark Hero (Home Watch-Dial Card)
  gradFrom: string;
  gradTo: string;
  tipHex: string;
  track: string;
  barClass: string;
  dotClass: string;
  textClass: string;
  accentBarClass: string;
  glowFilter: string;
  spotlightClass: string;
  // Adaptive Light / Dark Surfaces (Leaves Page Cards & History List)
  cardClass: string;
  cardBarTrackClass: string;
  cardValueClass: string;
  cardCodeClass: string;
  cardDotClass: string;
}

export const LEAVE_CATEGORY_THEMES: Record<LeaveType, LeaveCategoryTheme> = {
  casual: {
    gradFrom: '#65A30D',
    gradTo: '#B8FF35',
    tipHex: '#D9FF7A',
    track: 'rgba(184, 255, 53, 0.14)',
    barClass: 'bg-[#B8FF35]',
    dotClass: 'bg-[#B8FF35]',
    textClass: 'text-[#B8FF35]',
    accentBarClass: 'bg-gradient-to-b from-[#D9FF7A] to-[#65A30D]',
    glowFilter: 'drop-shadow-[0_0_6px_rgba(184,255,53,0.45)]',
    spotlightClass: 'bg-[radial-gradient(circle_at_50%_42%,rgba(184,255,53,0.18),transparent_70%)]',
    cardClass:
      'border border-[#84CC16]/45 dark:border-[#B8FF35]/40 bg-gradient-to-br from-[#B8FF35]/18 via-[var(--bg-surface)] to-[#84CC16]/6 shadow-[var(--card-shadow)]',
    cardBarTrackClass: 'bg-[#84CC16]/18 dark:bg-[#B8FF35]/16',
    cardValueClass: 'text-[#3F6212] dark:text-[#B8FF35]',
    cardCodeClass: 'text-[#4D7C0F] dark:text-[#B8FF35]',
    cardDotClass: 'bg-[#65A30D] dark:bg-[#B8FF35]',
  },
  sick: {
    gradFrom: '#0284C7',
    gradTo: '#38BDF8',
    tipHex: '#BAE6FD',
    track: 'rgba(56, 189, 248, 0.15)',
    barClass: 'bg-[#38BDF8]',
    dotClass: 'bg-[#38BDF8]',
    textClass: 'text-[#7DD3FC]',
    accentBarClass: 'bg-gradient-to-b from-[#7DD3FC] to-[#0284C7]',
    glowFilter: 'drop-shadow-[0_0_6px_rgba(56,189,248,0.45)]',
    spotlightClass: 'bg-[radial-gradient(circle_at_50%_42%,rgba(56,189,248,0.18),transparent_70%)]',
    cardClass:
      'border border-[#0EA5E9]/45 dark:border-[#38BDF8]/38 bg-gradient-to-br from-[#38BDF8]/16 via-[var(--bg-surface)] to-[#0284C7]/6 shadow-[var(--card-shadow)]',
    cardBarTrackClass: 'bg-[#0EA5E9]/18 dark:bg-[#38BDF8]/16',
    cardValueClass: 'text-[#0369A1] dark:text-[#7DD3FC]',
    cardCodeClass: 'text-[#0284C7] dark:text-[#7DD3FC]',
    cardDotClass: 'bg-[#0EA5E9] dark:bg-[#38BDF8]',
  },
  annual: {
    gradFrom: '#059669',
    gradTo: '#34D399',
    tipHex: '#A7F3D0',
    track: 'rgba(52, 211, 153, 0.15)',
    barClass: 'bg-[#34D399]',
    dotClass: 'bg-[#34D399]',
    textClass: 'text-[#6EE7B7]',
    accentBarClass: 'bg-gradient-to-b from-[#6EE7B7] to-[#059669]',
    glowFilter: 'drop-shadow-[0_0_6px_rgba(52,211,153,0.45)]',
    spotlightClass: 'bg-[radial-gradient(circle_at_50%_42%,rgba(52,211,153,0.18),transparent_70%)]',
    cardClass:
      'border border-[#10B981]/45 dark:border-[#34D399]/38 bg-gradient-to-br from-[#34D399]/16 via-[var(--bg-surface)] to-[#059669]/6 shadow-[var(--card-shadow)]',
    cardBarTrackClass: 'bg-[#10B981]/18 dark:bg-[#34D399]/16',
    cardValueClass: 'text-[#047857] dark:text-[#6EE7B7]',
    cardCodeClass: 'text-[#059669] dark:text-[#6EE7B7]',
    cardDotClass: 'bg-[#10B981] dark:bg-[#34D399]',
  },
  maternity: {
    gradFrom: '#E11D48',
    gradTo: '#FB7185',
    tipHex: '#FECDD3',
    track: 'rgba(251, 113, 133, 0.15)',
    barClass: 'bg-[#FB7185]',
    dotClass: 'bg-[#FB7185]',
    textClass: 'text-[#FDA4AF]',
    accentBarClass: 'bg-gradient-to-b from-[#FDA4AF] to-[#E11D48]',
    glowFilter: 'drop-shadow-[0_0_6px_rgba(251,113,133,0.45)]',
    spotlightClass: 'bg-[radial-gradient(circle_at_50%_42%,rgba(251,113,133,0.18),transparent_70%)]',
    cardClass:
      'border border-[#F43F5E]/40 dark:border-[#FB7185]/38 bg-gradient-to-br from-[#FB7185]/15 via-[var(--bg-surface)] to-[#E11D48]/6 shadow-[var(--card-shadow)]',
    cardBarTrackClass: 'bg-[#F43F5E]/16 dark:bg-[#FB7185]/16',
    cardValueClass: 'text-[#BE123C] dark:text-[#FDA4AF]',
    cardCodeClass: 'text-[#E11D48] dark:text-[#FDA4AF]',
    cardDotClass: 'bg-[#F43F5E] dark:bg-[#FB7185]',
  },
  festival_holiday: {
    gradFrom: '#D97706',
    gradTo: '#FBBF24',
    tipHex: '#FDE68A',
    track: 'rgba(251, 191, 36, 0.15)',
    barClass: 'bg-[#FBBF24]',
    dotClass: 'bg-[#FBBF24]',
    textClass: 'text-[#FCD34D]',
    accentBarClass: 'bg-gradient-to-b from-[#FDE68A] to-[#D97706]',
    glowFilter: 'drop-shadow-[0_0_6px_rgba(251,191,36,0.45)]',
    spotlightClass: 'bg-[radial-gradient(circle_at_50%_42%,rgba(251,191,36,0.18),transparent_70%)]',
    cardClass:
      'border border-[#F59E0B]/45 dark:border-[#FBBF24]/38 bg-gradient-to-br from-[#FBBF24]/18 via-[var(--bg-surface)] to-[#D97706]/6 shadow-[var(--card-shadow)]',
    cardBarTrackClass: 'bg-[#F59E0B]/18 dark:bg-[#FBBF24]/16',
    cardValueClass: 'text-[#B45309] dark:text-[#FCD34D]',
    cardCodeClass: 'text-[#D97706] dark:text-[#FCD34D]',
    cardDotClass: 'bg-[#F59E0B] dark:bg-[#FBBF24]',
  },
  compensatory_weekly_holiday: {
    gradFrom: '#7C3AED',
    gradTo: '#A78BFA',
    tipHex: '#DDD6FE',
    track: 'rgba(167, 139, 250, 0.16)',
    barClass: 'bg-[#A78BFA]',
    dotClass: 'bg-[#A78BFA]',
    textClass: 'text-[#C4B5FD]',
    accentBarClass: 'bg-gradient-to-b from-[#DDD6FE] to-[#7C3AED]',
    glowFilter: 'drop-shadow-[0_0_6px_rgba(167,139,250,0.45)]',
    spotlightClass: 'bg-[radial-gradient(circle_at_50%_42%,rgba(167,139,250,0.18),transparent_70%)]',
    cardClass:
      'border border-[#8B5CF6]/40 dark:border-[#A78BFA]/38 bg-gradient-to-br from-[#A78BFA]/16 via-[var(--bg-surface)] to-[#7C3AED]/6 shadow-[var(--card-shadow)]',
    cardBarTrackClass: 'bg-[#8B5CF6]/18 dark:bg-[#A78BFA]/16',
    cardValueClass: 'text-[#6D28D9] dark:text-[#C4B5FD]',
    cardCodeClass: 'text-[#7C3AED] dark:text-[#C4B5FD]',
    cardDotClass: 'bg-[#8B5CF6] dark:bg-[#A78BFA]',
  },
  unpaid: {
    gradFrom: '#EA580C',
    gradTo: '#FB923C',
    tipHex: '#FED7AA',
    track: 'rgba(251, 146, 60, 0.15)',
    barClass: 'bg-[#FB923C]',
    dotClass: 'bg-[#FB923C]',
    textClass: 'text-[#FDBA74]',
    accentBarClass: 'bg-gradient-to-b from-[#FDBA74] to-[#EA580C]',
    glowFilter: 'drop-shadow-[0_0_6px_rgba(251,146,60,0.45)]',
    spotlightClass: 'bg-[radial-gradient(circle_at_50%_42%,rgba(251,146,60,0.18),transparent_70%)]',
    cardClass:
      'border border-[#F97316]/45 dark:border-[#FB923C]/38 bg-gradient-to-br from-[#FB923C]/16 via-[var(--bg-surface)] to-[#EA580C]/6 shadow-[var(--card-shadow)]',
    cardBarTrackClass: 'bg-[#F97316]/18 dark:bg-[#FB923C]/16',
    cardValueClass: 'text-[#C2410C] dark:text-[#FDBA74]',
    cardCodeClass: 'text-[#EA580C] dark:text-[#FDBA74]',
    cardDotClass: 'bg-[#F97316] dark:bg-[#FB923C]',
  },
  custom: {
    gradFrom: '#0D9488',
    gradTo: '#2DD4BF',
    tipHex: '#99F6E4',
    track: 'rgba(45, 212, 191, 0.15)',
    barClass: 'bg-[#2DD4BF]',
    dotClass: 'bg-[#2DD4BF]',
    textClass: 'text-[#5EEAD4]',
    accentBarClass: 'bg-gradient-to-b from-[#5EEAD4] to-[#0D9488]',
    glowFilter: 'drop-shadow-[0_0_6px_rgba(45,212,191,0.45)]',
    spotlightClass: 'bg-[radial-gradient(circle_at_50%_42%,rgba(45,212,191,0.18),transparent_70%)]',
    cardClass:
      'border border-[#14B8A6]/45 dark:border-[#2DD4BF]/38 bg-gradient-to-br from-[#2DD4BF]/16 via-[var(--bg-surface)] to-[#0D9488]/6 shadow-[var(--card-shadow)]',
    cardBarTrackClass: 'bg-[#14B8A6]/18 dark:bg-[#2DD4BF]/16',
    cardValueClass: 'text-[#0F766E] dark:text-[#5EEAD4]',
    cardCodeClass: 'text-[#0D9488] dark:text-[#5EEAD4]',
    cardDotClass: 'bg-[#14B8A6] dark:bg-[#2DD4BF]',
  },
};

export function getLeaveCategoryTheme(type: LeaveType): LeaveCategoryTheme {
  return LEAVE_CATEGORY_THEMES[type] ?? LEAVE_CATEGORY_THEMES.custom;
}
