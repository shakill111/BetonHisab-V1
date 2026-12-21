import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, FileLock2, Lock, Mail, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LanguageToggle } from '../components/LanguageToggle';
import { ThemeToggle } from '../components/ThemeToggle';
import { useApp } from '../context/AppContext';

export const PrivacyPolicyPage: React.FC = () => {
  const { i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useApp();
  const isBn = i18n.language === 'bn';

  const handleBack = () => {
    const stateFrom = (location.state as { from?: string } | null)?.from;
    if (window.history.length > 1) {
      navigate(-1);
      return;
    }
    navigate(stateFrom || (user ? '/' : '/login'));
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] px-4 py-6 sm:py-10">
      <div className="mx-auto max-w-2xl space-y-5">
        <header className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-sm font-extrabold text-[var(--text-primary)] hover:border-[var(--border-strong)] active:scale-95 transition-all"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{isBn ? 'ফিরে যান' : 'Back to App'}</span>
          </button>
          <div className="flex items-center gap-1.5">
            <ThemeToggle variant="compact" />
            <LanguageToggle />
          </div>
        </header>

        <article className="rounded-3xl glossy-card p-6 sm:p-8 space-y-6">
          <div className="flex items-start gap-3.5 border-b border-[var(--border-subtle)] pb-5">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30">
              <FileLock2 className="h-6 w-6" aria-hidden="true" />
            </span>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--text-primary)] leading-tight">
                {isBn ? 'গোপনীয়তা নীতি (Privacy Policy)' : 'BetonHisab Privacy Policy'}
              </h1>
              <p className="mt-1 text-xs font-medium text-[var(--text-muted)]">
                {isBn
                  ? 'সর্বশেষ হালনাগাদ: ডিসেম্বর ২০২৬ · গুগল প্লে ও অ্যাপ স্টোর মানদণ্ড অনুযায়ী'
                  : 'Last Updated: December 2026 · Google Play & App Store Compliance'}
              </p>
            </div>
          </div>

          <section className="space-y-2">
            <h2 className="flex items-center gap-2 text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)]">
              <ShieldCheck className="h-4 w-4 text-accent-neon" aria-hidden="true" />
              <span>{isBn ? '১. আমরা কী কী তথ্য সংগ্রহ করি' : '1. Information We Collect'}</span>
            </h2>
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              {isBn
                ? 'BetonHisab শুধুমাত্র আপনার দৈনিক হাজিরা, ওভারটাইম ঘণ্টা, ছুটির আবেদন, বেতন স্লিপ হিসাব এবং প্রোফাইল তথ্য (নাম, শ্রমিক আইডি, কারখানা, গ্রেড ও আইডি কার্ডের ছবি) সংরক্ষণ করে।'
                : 'BetonHisab stores only the workplace records you enter: full name, worker ID, factory and 2026 minimum wage grade, optional ID card photo, daily attendance and overtime logs, leave requests, and pay slips.'}
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="flex items-center gap-2 text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)]">
              <Lock className="h-4 w-4 text-accent-neon" aria-hidden="true" />
              <span>
                {isBn ? '২. ডেটা সুরক্ষা ও ব্যক্তিগত মালিকানা' : '2. Data Security & Strict Ownership'}
              </span>
            </h2>
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              {isBn
                ? 'আপনার সব তথ্য এনক্রিপ্টেড অবস্থায় থাকে এবং Row-Level Security (RLS) দ্বারা সুরক্ষিত। আপনার অনুমতি ছাড়া কোনো কারখানা, নিয়োগকর্তা বা তৃতীয় পক্ষের সাথে আপনার ব্যক্তিগত তথ্য বা হিসাব বিক্রি বা শেয়ার করা হয় না।'
                : 'All cloud records are encrypted in transit and protected with strict per-user Row-Level Security (RLS). Your personal profile, attendance records, and wage slips belong exclusively to you and are never sold or shared with employers or third parties.'}
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)]">
              {isBn ? '৩. স্থানীয় নোটিফিকেশন ও অফলাইন মোড' : '3. Local Reminders & Offline Mode'}
            </h2>
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              {isBn
                ? 'সন্ধ্যা ৬:০০ টার হাজিরা রিমাইন্ডার এবং মাসের ১ তারিখের বেতন সতর্কতা সম্পূর্ণ আপনার ডিভাইসের অনুমতি সাপেক্ষে পরিচালিত হয়। আপনি প্রোফাইল সেটিংস থেকে যেকোনো সময় এটি চালু বা বন্ধ করতে পারেন।'
                : 'Automated 6:00 PM attendance reminders and 1st-of-month salary alerts run locally based on your explicit toggle preferences in Profile Settings. You can turn push notifications on or off at any time.'}
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)]">
              {isBn ? '৪. তথ্য মুছে ফেলা ও যোগাযোগ' : '4. Data Deletion & Contact'}
            </h2>
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              {isBn
                ? 'আপনার অ্যাকাউন্ট ও সংরক্ষিত সব ডেটা সম্পূর্ণ মুছে ফেলার অনুরোধ করতে আমাদের সহায়তা ইমেইলে যোগাযোগ করতে পারেন।'
                : 'You may request full account and saved data deletion at any time by contacting our worker privacy desk.'}
            </p>
            <div className="mt-3 flex items-center gap-2 rounded-2xl glossy-subcard px-4 py-3 text-sm font-bold text-[var(--text-primary)]">
              <Mail className="h-4 w-4 text-accent-neon shrink-0" aria-hidden="true" />
              <span>support@betonhisab.bd</span>
            </div>
          </section>
        </article>
      </div>
    </div>
  );
};
