import React from 'react';
import { motion } from 'motion/react';
import { Globe } from 'lucide-react';
import { useApp } from '../context/AppContext';

interface LanguageToggleProps {
  variant?: 'light' | 'dark';
}

export const LanguageToggle: React.FC<LanguageToggleProps> = ({ variant }) => {
  const { language, setLanguage } = useApp();

  const toggleLanguage = () => {
    setLanguage(language === 'bn' ? 'en' : 'bn');
  };

  const forceDark = variant === 'dark';

  return (
    <button
      type="button"
      onClick={toggleLanguage}
      aria-label={language === 'bn' ? 'Switch language to English' : 'ভাষা বাংলায় পরিবর্তন করুন'}
      className={`min-h-[40px] px-3 rounded-2xl border text-[13px] sm:text-sm font-extrabold flex items-center gap-1.5 active:scale-95 transition-all whitespace-nowrap shrink-0 shadow-xs ${
        forceDark
          ? 'border-[#28312A] bg-[#141A16] text-white hover:border-[#B8FF35]/50'
          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[#75E900]/60 dark:hover:border-[#B8FF35]/50'
      }`}
    >
      <Globe className="w-3.5 h-3.5 text-accent-neon shrink-0" aria-hidden="true" />
      <motion.span
        key={language}
        initial={{ opacity: 0, y: -2 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.07 }}
        className="inline-block min-w-[34px] text-center"
      >
        {language === 'bn' ? 'বাংলা' : 'EN'}
      </motion.span>
    </button>
  );
};
