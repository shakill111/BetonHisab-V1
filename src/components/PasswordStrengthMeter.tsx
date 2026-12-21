import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  evaluatePasswordStrength,
  type PasswordStrengthLevel,
} from '../utils/passwordStrength';

interface PasswordStrengthMeterProps {
  password: string;
}

const LEVEL_STYLES: Record<
  Exclude<PasswordStrengthLevel, 'empty'>,
  {
    labelKey: string;
    textClass: string;
    barClass: string;
    isStrongIcon: boolean;
  }
> = {
  weak: {
    labelKey: 'auth.strengthWeak',
    textClass: 'text-[#D92D20] dark:text-[#FF6B6B]',
    barClass: 'bg-[#FF4545]',
    isStrongIcon: false,
  },
  fair: {
    labelKey: 'auth.strengthFair',
    textClass: 'text-[#C85A00] dark:text-[#FF9E44]',
    barClass: 'bg-[#FF8A24]',
    isStrongIcon: false,
  },
  good: {
    labelKey: 'auth.strengthGood',
    textClass: 'text-accent-neon',
    barClass: 'bg-[#75E900]',
    isStrongIcon: true,
  },
  strong: {
    labelKey: 'auth.strengthStrong',
    textClass: 'text-accent-neon',
    barClass:
      'bg-gradient-to-r from-[#75E900] to-[#B8FF35] shadow-[0_0_8px_rgba(184,255,53,0.45)]',
    isStrongIcon: true,
  },
};

export const PasswordStrengthMeter: React.FC<PasswordStrengthMeterProps> = ({
  password,
}) => {
  const { t } = useTranslation();
  const result = evaluatePasswordStrength(password);

  return (
    <AnimatePresence initial={false}>
      {result.level !== 'empty' && (
        <motion.div
          key="password-strength-meter"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className="overflow-hidden"
        >
          {(() => {
            const style = LEVEL_STYLES[result.level as Exclude<PasswordStrengthLevel, 'empty'>];
            const StatusIcon = style.isStrongIcon ? ShieldCheck : ShieldAlert;

            const rules = [
              { ok: result.checks.hasMinLength, label: t('auth.ruleMinChars') },
              { ok: result.checks.hasUpperAndLower, label: t('auth.ruleMixedCase') },
              { ok: result.checks.hasNumber, label: t('auth.ruleNumber') },
              { ok: result.checks.hasSymbol, label: t('auth.ruleSymbol') },
            ];

            return (
              <div className="mt-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/75 px-3 py-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[var(--text-muted)]">
                    {t('auth.passwordStrengthTitle')}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-extrabold ${style.textClass}`}
                    aria-live="polite"
                  >
                    <StatusIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{t(style.labelKey)}</span>
                  </span>
                </div>

                {/* 4-Segment Progress Bar */}
                <div
                  className="grid grid-cols-4 gap-1.5"
                  role="progressbar"
                  aria-label={t('auth.passwordStrengthTitle')}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={result.percent}
                >
                  {[1, 2, 3, 4].map((segment) => {
                    const active = result.score >= segment;
                    return (
                      <div
                        key={segment}
                        className="h-1.5 rounded-full bg-[var(--border-subtle)] overflow-hidden"
                      >
                        <motion.div
                          initial={false}
                          animate={{ scaleX: active ? 1 : 0, opacity: active ? 1 : 0 }}
                          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                          style={{ transformOrigin: 'left center' }}
                          className={`h-full w-full rounded-full ${style.barClass}`}
                        />
                      </div>
                    );
                  })}
                </div>

                {/* Compact Requirements Row */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold">
                  {rules.map((rule) => (
                    <span
                      key={rule.label}
                      className={`inline-flex items-center gap-1 transition-colors ${
                        rule.ok ? 'text-accent-neon font-bold' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      <Check
                        className={`w-3 h-3 shrink-0 transition-opacity ${
                          rule.ok ? 'opacity-100' : 'opacity-35'
                        }`}
                        strokeWidth={rule.ok ? 3 : 2}
                        aria-hidden="true"
                      />
                      <span>{rule.label}</span>
                    </span>
                  ))}
                </div>
              </div>
            );
          })()}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
