import React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useTheme, type ThemeMode } from '../context/ThemeContext';

interface ThemeToggleProps {
  variant?: 'compact' | 'segmented';
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({ variant = 'compact' }) => {
  const { t } = useTranslation();
  const { themeMode, resolvedTheme, setThemeMode, toggleTheme } = useTheme();

  if (variant === 'segmented') {
    const options: { id: ThemeMode; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
      { id: 'light', label: t('profile.themeLight'), icon: Sun },
      { id: 'dark', label: t('profile.themeDark'), icon: Moon },
      { id: 'system', label: t('profile.themeSystem'), icon: Monitor },
    ];

    return (
      <div
        role="group"
        aria-label={t('profile.themeHeading')}
        className="grid grid-cols-3 gap-1.5 rounded-2xl p-1 border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]"
      >
        {options.map((opt) => {
          const Icon = opt.icon;
          const active = themeMode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setThemeMode(opt.id)}
              aria-pressed={active}
              className={`min-h-[42px] rounded-xl px-2.5 text-[13px] font-extrabold flex items-center justify-center gap-1.5 transition-all whitespace-nowrap active:scale-95 ${
                active
                  ? 'liquid-neon-btn'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon
                className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#090D0A]' : 'text-accent-neon'}`}
                aria-hidden="true"
              />
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={resolvedTheme === 'dark' ? t('profile.themeLight') : t('profile.themeDark')}
      title={resolvedTheme === 'dark' ? t('profile.themeLight') : t('profile.themeDark')}
      className="min-h-[40px] min-w-[40px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[#75E900]/60 dark:hover:border-[#B8FF35]/50 flex items-center justify-center active:scale-95 transition-all shrink-0 shadow-xs"
    >
      {resolvedTheme === 'dark' ? (
        <Sun className="w-4 h-4 text-[#B8FF35]" aria-hidden="true" />
      ) : (
        <Moon className="w-4 h-4 text-accent-neon" aria-hidden="true" />
      )}
    </button>
  );
};
