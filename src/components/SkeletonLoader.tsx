import React from 'react';

interface SkeletonLoaderProps {
  variant?: 'dashboard' | 'history' | 'payslip' | 'reports' | 'default';
}

export const SkeletonLoader: React.FC<SkeletonLoaderProps> = ({ variant = 'default' }) => {
  const block = 'bg-[var(--bg-surface-2)]';
  const blockSub = 'bg-[var(--bg-surface)]';
  const neonTint = 'bg-[#B8FF35]/18 dark:bg-[#B8FF35]/12';

  if (variant === 'dashboard') {
    return (
      <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading dashboard">
        <div className="flex items-center justify-between pt-2">
          <div className="flex items-center gap-3">
            <div className={`h-11 w-11 rounded-2xl ${block}`} />
            <div className="space-y-2">
              <div className={`h-4 w-32 rounded-lg ${block}`} />
              <div className={`h-3 w-20 rounded-lg ${blockSub}`} />
            </div>
          </div>
          <div className={`h-10 w-10 rounded-2xl ${block}`} />
        </div>
        <div className={`h-36 rounded-3xl ${block}`} />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className={`h-28 rounded-3xl ${neonTint}`} />
          <div className={`h-28 rounded-3xl ${block}`} />
          <div className={`h-28 rounded-3xl ${block}`} />
          <div className={`h-28 rounded-3xl ${blockSub}`} />
        </div>
        <div className={`h-14 rounded-2xl ${neonTint}`} />
        <div className={`h-44 rounded-3xl ${block}`} />
      </div>
    );
  }

  if (variant === 'history') {
    return (
      <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading history">
        <div className="flex items-center justify-between">
          <div className={`h-6 w-36 rounded-xl ${block}`} />
          <div className={`h-10 w-24 rounded-2xl ${neonTint}`} />
        </div>
        <div className={`h-24 rounded-3xl ${block}`} />
        <div className={`h-64 rounded-3xl ${block}`} />
        <div className="space-y-2.5">
          <div className={`h-20 rounded-2xl ${block}`} />
          <div className={`h-20 rounded-2xl ${blockSub}`} />
        </div>
      </div>
    );
  }

  if (variant === 'payslip') {
    return (
      <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading pay slips">
        <div className="flex items-center justify-between">
          <div className={`h-6 w-40 rounded-xl ${block}`} />
          <div className={`h-9 w-24 rounded-2xl ${block}`} />
        </div>
        <div className={`h-28 rounded-3xl ${neonTint}`} />
        <div className="space-y-3">
          <div className={`h-20 rounded-3xl ${block}`} />
          <div className={`h-20 rounded-3xl ${block}`} />
          <div className={`h-20 rounded-3xl ${blockSub}`} />
        </div>
      </div>
    );
  }

  if (variant === 'reports') {
    return (
      <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading reports">
        <div className="flex items-center justify-between">
          <div className={`h-6 w-44 rounded-xl ${block}`} />
          <div className={`h-10 w-28 rounded-2xl ${neonTint}`} />
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div className={`h-24 rounded-3xl ${neonTint}`} />
          <div className={`h-24 rounded-3xl ${block}`} />
          <div className={`h-24 rounded-3xl ${blockSub}`} />
        </div>
        <div className={`h-64 rounded-3xl ${block}`} />
        <div className={`h-64 rounded-3xl ${block}`} />
      </div>
    );
  }

  return (
    <div
      className="w-full max-w-5xl mx-auto px-4 py-6 space-y-4 animate-pulse"
      aria-busy="true"
      aria-label="Loading content"
    >
      <div className={`h-8 w-44 rounded-xl ${block}`} />
      <div className={`h-32 rounded-3xl ${block}`} />
      <div className="grid grid-cols-2 gap-3">
        <div className={`h-24 rounded-3xl ${neonTint}`} />
        <div className={`h-24 rounded-3xl ${block}`} />
      </div>
      <div className={`h-44 rounded-3xl ${block}`} />
    </div>
  );
};
