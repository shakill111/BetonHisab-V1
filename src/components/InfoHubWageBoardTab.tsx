import React from 'react';
import {
  AlertTriangle,
  CalendarCheck,
  CheckCircle2,
  FileSpreadsheet,
  History,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { InfoHintButton } from './InfoHintButton';
import { useApp } from '../context/AppContext';
import { WAGE_BOARD_2026_GRADES } from '../data/infoHubData';
import { WAGE_SCHEDULES_METADATA } from '../data/rmgReference';
import { formatCurrencyBDT, formatDateLocalized } from '../utils/dateHelpers';

export const InfoHubWageBoardTab: React.FC = () => {
  const { t } = useTranslation();
  const { language } = useApp();

  const meta = WAGE_SCHEDULES_METADATA['rmg-2026'];
  const rows = WAGE_BOARD_2026_GRADES;
  const isVerifiedGazette = meta.verification_status === 'gazetted_verified';

  const sourceText = language === 'bn' ? meta.source_bn : meta.source_en;
  const verificationNote =
    language === 'bn' ? meta.verification_note_bn : meta.verification_note_en;
  const revisionItems =
    language === 'bn' ? meta.revision_history_bn : meta.revision_history_en;

  return (
    <div className="space-y-3.5">
      {/* Official Source & Legal Verification Metadata Card */}
      <section className="rounded-3xl glossy-card p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-extrabold ${
              isVerifiedGazette
                ? 'border-[#B8FF35]/35 bg-[#090D0A] dark:bg-[#B8FF35]/14 text-[#B8FF35]'
                : 'border-[#FF8A24]/45 bg-[#FF8A24]/14 text-[#C85A00] dark:text-[#FFA754]'
            }`}
          >
            {isVerifiedGazette ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>
              {isVerifiedGazette
                ? t('infoHub.verificationVerifiedBadge')
                : t('infoHub.verificationBoardBadge')}
            </span>
          </span>

          <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-[var(--text-muted)] tabular-nums">
            <span className="inline-flex items-center gap-1">
              <CalendarCheck className="h-3.5 w-3.5 text-accent-neon" aria-hidden="true" />
              <span>
                {t('infoHub.publishedDateLabel')}: {formatDateLocalized(meta.published_date, language)}
              </span>
            </span>
            <span>·</span>
            <span>
              {t('infoHub.effectiveDateLabel')}: {formatDateLocalized(meta.effective_date, language)}
            </span>
          </div>
        </div>

        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            {t('infoHub.sourceLabel')}
          </p>
          <p className="mt-0.5 text-xs sm:text-[13px] font-extrabold text-[var(--text-primary)]">
            {sourceText}
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
            {verificationNote}
          </p>
        </div>

        <div className="border-t border-[var(--border-subtle)] pt-2.5">
          <p className="flex items-center gap-1.5 text-[11px] font-extrabold text-[var(--text-muted)]">
            <History className="h-3.5 w-3.5 text-accent-neon shrink-0" aria-hidden="true" />
            <span>{t('infoHub.revisionHistoryLabel')}</span>
          </p>
          <ul className="mt-1.5 space-y-1 text-[11.5px] text-[var(--text-secondary)] list-disc pl-4 leading-relaxed">
            {revisionItems.map((rev, i) => (
              <li key={i}>{rev}</li>
            ))}
          </ul>
        </div>
      </section>

      {/* Financial Wage Table */}
      <section className="rounded-3xl glossy-card overflow-hidden">
        <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30"
                aria-hidden="true"
              >
                <FileSpreadsheet className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)] leading-snug">
                    {t('infoHub.wageBoardTitle')} ({meta.year})
                  </h2>
                  <InfoHintButton
                    title={t('infoHub.wageBoardInfoTitle')}
                    body={t('infoHub.wageBoardInfoBody')}
                    ariaLabel={t('infoHub.wageBoardInfoTitle')}
                  />
                </div>
                <p className="mt-0.5 text-xs font-medium text-[var(--text-muted)] leading-relaxed">
                  {t('infoHub.wageBoardSubtitle2026')}
                </p>
              </div>
            </div>
            <span className="rounded-lg border border-[#FF8A24]/40 bg-[#FF8A24]/12 px-2 py-1 text-[10px] font-extrabold text-[#C85A00] dark:text-[#FFA754] shrink-0">
              {t('infoHub.estimatedSplitBadge')}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[#28312A] bg-[#090D0A] text-white">
                <th
                  scope="col"
                  className="sticky left-0 z-10 bg-[#090D0A] px-4 py-3 font-semibold whitespace-nowrap border-r border-[#28312A]"
                >
                  {t('infoHub.wageColumns.grade')}
                </th>
                <th scope="col" className="px-3.5 py-3 text-right font-semibold whitespace-nowrap">
                  {t('infoHub.wageColumns.basic')}
                </th>
                <th scope="col" className="px-3.5 py-3 text-right font-semibold whitespace-nowrap">
                  {t('infoHub.wageColumns.houseRent')}
                </th>
                <th scope="col" className="px-3.5 py-3 text-right font-semibold whitespace-nowrap">
                  {t('infoHub.wageColumns.medical')}
                </th>
                <th scope="col" className="px-3.5 py-3 text-right font-semibold whitespace-nowrap">
                  {t('infoHub.wageColumns.transport')}
                </th>
                <th scope="col" className="px-3.5 py-3 text-right font-semibold whitespace-nowrap">
                  {t('infoHub.wageColumns.food')}
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-right font-extrabold whitespace-nowrap bg-[#141A16] text-[#B8FF35]"
                >
                  {t('infoHub.wageColumns.totalGross')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {rows.map((row, idx) => {
                const gradeLabel = language === 'bn' ? row.gradeLabel_bn : row.gradeLabel_en;
                const roleSummary = language === 'bn' ? row.roleSummary_bn : row.roleSummary_en;
                const rowBg = row.isMinimumFloor
                  ? 'bg-[#EEF9D8] dark:bg-[#1A2611]'
                  : idx % 2 === 0
                  ? 'bg-[var(--bg-surface)]'
                  : 'bg-[var(--bg-surface-2)]';

                return (
                  <tr key={row.gradeNumber} className={`${rowBg} transition-colors`}>
                    <th
                      scope="row"
                      className={`sticky left-0 z-10 ${rowBg} px-4 py-3 border-r border-[var(--border-subtle)] align-top min-w-[165px]`}
                    >
                      <div className="font-bold text-[var(--text-primary)] whitespace-nowrap">{gradeLabel}</div>
                      <div className="mt-0.5 text-[11px] font-normal text-[var(--text-muted)] leading-snug">
                        {roleSummary}
                      </div>
                    </th>
                    <td className="px-3.5 py-3 text-right font-semibold text-[var(--text-primary)] tabular-nums whitespace-nowrap">
                      {formatCurrencyBDT(row.basic, language)}
                    </td>
                    <td className="px-3.5 py-3 text-right font-medium text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                      {formatCurrencyBDT(row.houseRent, language)}
                    </td>
                    <td className="px-3.5 py-3 text-right text-[var(--text-muted)] tabular-nums whitespace-nowrap">
                      {formatCurrencyBDT(row.medical, language)}
                    </td>
                    <td className="px-3.5 py-3 text-right text-[var(--text-muted)] tabular-nums whitespace-nowrap">
                      {formatCurrencyBDT(row.transport, language)}
                    </td>
                    <td className="px-3.5 py-3 text-right text-[var(--text-muted)] tabular-nums whitespace-nowrap">
                      {formatCurrencyBDT(row.food, language)}
                    </td>
                    <td className="px-4 py-3 text-right font-extrabold text-accent-neon tabular-nums whitespace-nowrap bg-[#75E900]/8 dark:bg-[#B8FF35]/8">
                      {formatCurrencyBDT(row.totalGross, language)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <p className="rounded-2xl glossy-card px-4 py-3 text-xs text-[var(--text-secondary)] leading-relaxed">
        {t('infoHub.wageBoardNote2026')}
      </p>
    </div>
  );
};

