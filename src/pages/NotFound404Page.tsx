import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, FileWarning } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export const NotFound404Page: React.FC = () => {
  const { i18n } = useTranslation();
  const isBn = i18n.language === 'bn';

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-3xl glossy-card p-8 text-center">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30">
          <FileWarning className="h-7 w-7" aria-hidden="true" />
        </div>
        <p className="text-xs font-extrabold uppercase tracking-widest text-accent-neon tabular-nums">
          404
        </p>
        <h1 className="mt-2 text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
          {isBn ? 'পৃষ্ঠাটি পাওয়া যায়নি' : 'Page Not Found'}
        </h1>
        <p className="mt-2 text-xs sm:text-[13px] font-medium text-[var(--text-muted)] leading-relaxed">
          {isBn
            ? 'আপনি যে পৃষ্ঠাটি খুঁজছেন তা বিদ্যমান নেই অথবা আপনার দেখার অনুমতি নেই।'
            : 'The page you are looking for does not exist or is unavailable.'}
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl liquid-neon-btn px-5 py-2.5 text-sm font-extrabold"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{isBn ? 'হোম পেজে ফিরুন' : 'Back to Home'}</span>
        </Link>
      </div>
    </div>
  );
};
