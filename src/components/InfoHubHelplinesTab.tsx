import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Building2, Check, Copy, Gavel, Phone, ShieldAlert, Siren } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useApp } from '../context/AppContext';
import { toBengaliDigits } from '../utils/dateHelpers';

function getDepartmentIcon(id: string, category: string) {
  if (id === 'hl-1' || category === 'wage_dispute') return Building2;
  if (category === 'emergency') return Siren;
  if (category === 'legal_aid') return Gavel;
  return ShieldAlert;
}

function getDepartmentAccent(category: string): string {
  switch (category) {
    case 'wage_dispute':
      return 'bg-[#75E900]/15 dark:bg-[#B8FF35]/15 text-accent-neon border-[#75E900]/35';
    case 'emergency':
      return 'bg-[#FF4545]/14 text-[#FF4545] border-[#FF4545]/35';
    case 'legal_aid':
      return 'bg-[#090D0A] dark:bg-[#141A16] text-[#B8FF35] border-[#090D0A] dark:border-[#B8FF35]/35';
    default:
      return 'bg-[#FF8A24]/15 text-[#C85A00] dark:text-[#FF8A24] border-[#FF8A24]/35';
  }
}

export const InfoHubHelplinesTab: React.FC = () => {
  const { t } = useTranslation();
  const { helplines, language } = useApp();
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCall = (number: string) => {
    window.location.href = `tel:${number}`;
  };

  const handleCopy = async (id: string, num: string) => {
    try {
      await navigator.clipboard.writeText(num);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Clipboard unsupported in restricted contexts
    }
  };

  return (
    <div className="space-y-3">
      <p className="px-1 text-xs text-[var(--text-muted)] leading-relaxed">{t('infoHub.helplinesLead')}</p>

      <ul className="space-y-3">
        {helplines.map((item, idx) => {
          const title = language === 'bn' && item.title_bn ? item.title_bn : item.title;
          const displayNum = language === 'bn' ? toBengaliDigits(item.number) : item.number;
          const DeptIcon = getDepartmentIcon(item.id, item.category);
          const accent = getDepartmentAccent(item.category);

          return (
            <motion.li
              key={item.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, delay: idx * 0.03 }}
              className="rounded-3xl glossy-card p-4 sm:p-5"
            >
              <div className="flex items-start gap-3.5">
                <span
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border ${accent}`}
                  aria-hidden="true"
                >
                  <DeptIcon className="h-5 w-5" />
                </span>

                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-[var(--text-muted)]">
                    {t(`helplines.categories.${item.category}`, item.category)}
                  </p>
                  <h2 className="mt-0.5 text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)] leading-snug">
                    {title}
                  </h2>
                  <p className="mt-1.5 text-xl sm:text-2xl font-extrabold text-accent-neon tabular-nums">
                    {displayNum}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => handleCall(item.number)}
                  className="flex-1 min-h-[44px] rounded-2xl liquid-neon-btn px-4 py-2.5 text-sm font-extrabold flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Phone className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t('helplines.callNow')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy(item.id, item.number)}
                  className="min-h-[44px] px-4 rounded-2xl glossy-subcard text-sm font-extrabold text-[var(--text-primary)] flex items-center gap-1.5 hover:border-[#75E900]/50 active:scale-95 transition-all whitespace-nowrap"
                >
                  {copiedId === item.id ? (
                    <>
                      <Check className="w-4 h-4 text-accent-neon" aria-hidden="true" />
                      <span>{t('helplines.copied')}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-accent-neon" aria-hidden="true" />
                      <span>{t('helplines.copyNumber')}</span>
                    </>
                  )}
                </button>
              </div>
            </motion.li>
          );
        })}
      </ul>
    </div>
  );
};
