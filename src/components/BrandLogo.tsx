import React from 'react';

export const BETONHISAB_ICON_SRC = '/brand-logo.png';
export const BETONHISAB_LOCKUP_SRC =
  '/assets/aistudio/64b22390-f687-11f1-b7b1-9d7aa7cbd28f__1__58d953ef.png';

interface BrandLogoProps {
  size?: number;
  className?: string;
  glow?: boolean;
}

/**
 * BetonHisab — Official 3D Folded Ribbon 'B' PNG Emblem
 * Uses transparent background PNG; optional Neon Lime glow only in dark mode when glow=true.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 36,
  className = '',
  glow = false,
}) => {
  return (
    <img
      src={BETONHISAB_ICON_SRC}
      alt="BetonHisab logo"
      width={size}
      height={size}
      style={{ width: size, height: size }}
      draggable={false}
      decoding="async"
      className={`inline-block shrink-0 object-contain select-none pointer-events-none ${
        glow ? 'dark:drop-shadow-[0_0_14px_rgba(57,255,20,0.45)]' : ''
      } ${className}`}
    />
  );
};

interface BrandWordmarkProps {
  className?: string;
  accentClassName?: string;
}

/**
 * BetonHisab — Two-tone Official Wordmark matching the primary lockup
 */
export const BrandWordmark: React.FC<BrandWordmarkProps> = ({
  className = 'text-base font-extrabold tracking-tight text-[var(--text-primary)]',
  accentClassName = 'text-[#52C400] dark:text-[#B8FF35]',
}) => {
  return (
    <span className={`inline-flex items-baseline whitespace-nowrap ${className}`}>
      <span>Beton</span>
      <span className={accentClassName}>Hisab</span>
    </span>
  );
};
