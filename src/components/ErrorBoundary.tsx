import React from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import i18n from '../i18n';

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isBn = i18n.language === 'bn';

    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-3xl glossy-card p-7 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FF4545]/12 text-[#FF4545] border border-[#FF4545]/25">
            <AlertTriangle className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            {isBn ? 'কিছু একটা সমস্যা হয়েছে' : 'Something went wrong'}
          </h1>
          <p className="mt-2 text-xs sm:text-[13px] font-medium text-[var(--text-muted)] leading-relaxed">
            {isBn
              ? 'অপ্রত্যাশিত ত্রুটির কারণে পেজটি লোড করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'
              : 'An unexpected error interrupted this screen. Reloading will safely restore your session.'}
          </p>

          <div className="mt-6 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[46px] rounded-2xl liquid-neon-btn px-4 text-sm font-extrabold inline-flex items-center justify-center gap-2"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>{isBn ? 'রিলোড করুন' : 'Reload App'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                window.location.href = '/';
              }}
              className="min-h-[46px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-4 text-sm font-extrabold text-[var(--text-primary)] hover:opacity-90 active:scale-95 transition-transform inline-flex items-center justify-center gap-2"
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              <span>{isBn ? 'হোম' : 'Home'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
