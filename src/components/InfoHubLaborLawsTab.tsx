import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, Scale, Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useApp } from '../context/AppContext';
import { LABOR_LAWS } from '../data/infoHubData';
import { formatNumberLocalized } from '../utils/dateHelpers';
import { filterLaborLaws } from '../utils/infoHubHelpers';

export const InfoHubLaborLawsTab: React.FC = () => {
  const { t } = useTranslation();
  const { language } = useApp();
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(LABOR_LAWS[0]?.id ?? null);

  const filteredLaws = useMemo(
    () => filterLaborLaws(LABOR_LAWS, searchQuery),
    [searchQuery]
  );

  const handleToggle = (id: string) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  return (
    <div className="space-y-3.5">
      {/* Search Bar */}
      <div className="relative">
        <label htmlFor="labor-laws-search" className="sr-only">
          {t('infoHub.lawsSearchPlaceholder')}
        </label>
        <Search
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-accent-neon"
          aria-hidden="true"
        />
        <input
          id="labor-laws-search"
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={t('infoHub.lawsSearchPlaceholder')}
          className="app-input pl-10 pr-10"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label={t('infoHub.lawsClearSearch')}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <p className="px-1 text-xs font-medium text-[var(--text-muted)]">
        {t('infoHub.lawsCountLabel', {
          count: formatNumberLocalized(filteredLaws.length, language),
        })}
      </p>

      {/* Accordion List */}
      {filteredLaws.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 text-center space-y-3">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30">
            <Scale className="h-6 w-6" aria-hidden="true" />
          </span>
          <p className="text-sm font-medium text-[var(--text-secondary)]">{t('infoHub.lawsEmpty')}</p>
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="inline-flex min-h-[42px] items-center justify-center rounded-2xl glossy-subcard px-4 text-[13px] font-extrabold text-[var(--text-primary)] hover:border-[#75E900]/50 active:scale-95 transition-all"
          >
            {t('infoHub.lawsClearSearch')}
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredLaws.map((law) => {
            const isOpen = expandedId === law.id;
            const title = language === 'bn' ? law.title_bn : law.title_en;
            const sectionTag = language === 'bn' ? law.sectionTag_bn : law.sectionTag_en;
            const summary = language === 'bn' ? law.summary_bn : law.summary_en;
            const details = language === 'bn' ? law.details_bn : law.details_en;

            return (
              <div
                key={law.id}
                className="rounded-3xl glossy-card overflow-hidden"
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={`law-panel-${law.id}`}
                  onClick={() => handleToggle(law.id)}
                  className="w-full min-h-[64px] px-5 py-4 text-left flex items-start justify-between gap-3 hover:bg-[var(--bg-surface-2)]/60 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-accent-neon">{sectionTag}</p>
                    <h2 className="mt-0.5 text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)] leading-snug">
                      {title}
                    </h2>
                    <p className="mt-1 text-xs text-[var(--text-muted)] leading-relaxed">{summary}</p>
                  </div>

                  <motion.span
                    animate={{ rotate: isOpen ? 180 : 0 }}
                    transition={{ duration: 0.2 }}
                    className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl glossy-subcard text-[var(--text-secondary)]"
                    aria-hidden="true"
                  >
                    <ChevronDown className="h-4 w-4" />
                  </motion.span>
                </button>

                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      id={`law-panel-${law.id}`}
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-5 py-3.5">
                        <ul className="list-disc space-y-2 pl-4 text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed marker:text-[#75E900] dark:marker:text-[#B8FF35]">
                          {details.map((point, idx) => (
                            <li key={idx}>{point}</li>
                          ))}
                        </ul>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
