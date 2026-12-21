import React from 'react';
import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Gender } from '../types/rmg';

interface IconProps {
  className?: string;
}

export const MaleIcon: React.FC<IconProps> = ({ className = 'h-5 w-5' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M5 19.5C5 16.15 8.13 13.75 12 13.75C15.87 13.75 19 16.15 19 19.5"
      fill="currentColor"
      fillOpacity="0.14"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
    />
    <path
      d="M9.6 14.1L12 16.9L14.4 14.1"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle
      cx="12"
      cy="7.85"
      r="3.45"
      fill="currentColor"
      fillOpacity="0.12"
      stroke="currentColor"
      strokeWidth="1.85"
    />
    <path
      d="M8.7 7.15C9.2 5.35 10.55 4.35 12.1 4.35C13.65 4.35 14.95 5.25 15.35 6.8C14.35 6.2 13.15 5.95 11.8 6.05C10.55 6.15 9.5 6.55 8.7 7.15Z"
      fill="currentColor"
    />
  </svg>
);

export const FemaleIcon: React.FC<IconProps> = ({ className = 'h-5 w-5' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M7.35 12.85C7.05 11.55 7.05 9.65 7.3 8.15C7.7 5.55 9.6 4.1 12 4.1C14.4 4.1 16.3 5.55 16.7 8.15C16.95 9.65 16.95 11.55 16.65 12.85C16.05 12.25 15.45 11.85 14.8 11.6C15.15 10.95 15.35 10.15 15.35 9.25C15.35 7.45 13.85 6.05 12 6.05C10.15 6.05 8.65 7.45 8.65 9.25C8.65 10.15 8.85 10.95 9.2 11.6C8.55 11.85 7.95 12.25 7.35 12.85Z"
      fill="currentColor"
    />
    <path
      d="M7.25 13.1C7.0 11.75 7.05 9.65 7.3 8.15C7.7 5.55 9.6 4.1 12 4.1C14.4 4.1 16.3 5.55 16.7 8.15C16.95 9.65 17.0 11.75 16.75 13.1"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
    />
    <circle
      cx="12"
      cy="8.65"
      r="3.2"
      fill="currentColor"
      fillOpacity="0.12"
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <path
      d="M5.4 19.5C5.65 16.25 8.5 14.0 12 14.0C15.5 14.0 18.35 16.25 18.6 19.5"
      fill="currentColor"
      fillOpacity="0.14"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
    />
    <path
      d="M9.8 14.35C10.4 15.25 11.15 15.7 12 15.7C12.85 15.7 13.6 15.25 14.2 14.35"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
    />
  </svg>
);

interface GenderSelectorProps {
  value: Gender | '';
  onChange: (value: Gender) => void;
  hasError?: boolean;
  ariaLabel?: string;
}

const GENDER_OPTIONS: Array<{
  id: Gender;
  labelKey: 'profile.genderMale' | 'profile.genderFemale';
  Icon: React.FC<IconProps>;
}> = [
  {
    id: 'male',
    labelKey: 'profile.genderMale',
    Icon: MaleIcon,
  },
  {
    id: 'female',
    labelKey: 'profile.genderFemale',
    Icon: FemaleIcon,
  },
];

export const GenderSelector: React.FC<GenderSelectorProps> = ({
  value,
  onChange,
  hasError = false,
  ariaLabel,
}) => {
  const { t } = useTranslation();

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel ?? t('profile.genderLabel')}
      className={`grid grid-cols-2 gap-2.5 rounded-2xl transition-all ${
        hasError ? 'ring-2 ring-[#FF4545]/35 p-0.5' : ''
      }`}
    >
      {GENDER_OPTIONS.map(({ id, labelKey, Icon }) => {
        const active = value === id;

        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(id)}
            className={`min-h-[54px] rounded-2xl border px-3 py-2 flex items-center justify-between gap-2 text-left transition-all active:scale-[0.98] ${
              active
                ? 'border-[1.5px] border-[#75E900] dark:border-[#B8FF35] bg-[#75E900]/10 dark:bg-[#B8FF35]/10 text-[var(--text-primary)] shadow-[0_6px_18px_-10px_rgba(117,233,0,0.45)]'
                : hasError
                  ? 'border-[#FF4545]/75 bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[#FF4545]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-all ${
                  active
                    ? 'bg-[#090D0A] dark:bg-[#B8FF35] text-[#B8FF35] dark:text-[#090D0A] border-[#090D0A] dark:border-[#B8FF35] shadow-sm'
                    : 'bg-[var(--bg-surface-2)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                <Icon className="h-[19px] w-[19px]" />
              </span>
              <span
                className={`truncate text-xs sm:text-[13px] ${
                  active ? 'font-extrabold text-[var(--text-primary)]' : 'font-bold'
                }`}
              >
                {t(labelKey)}
              </span>
            </span>

            {active ? (
              <span
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#75E900] dark:bg-[#B8FF35] text-[#090D0A] shadow-[0_2px_8px_rgba(117,233,0,0.45)]"
                aria-hidden="true"
              >
                <Check className="h-3 w-3 stroke-[3]" />
              </span>
            ) : (
              <span
                className="h-5 w-5 shrink-0 rounded-full border-[1.5px] border-[var(--border-strong)] bg-[var(--bg-surface-2)]/65"
                aria-hidden="true"
              />
            )}
          </button>
        );
      })}
    </div>
  );
};
