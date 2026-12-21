import React, { useId } from 'react';

interface EmbossedLockIconProps {
  variant: 'locked' | 'unlocked';
  size?: number;
  className?: string;
}

/**
 * Tactile 3D embossed padlock SVG with metallic bevels, specular rim,
 * and recessed keyhole for sharp visibility on light, dark, and colored badges.
 */
export const EmbossedLockIcon: React.FC<EmbossedLockIconProps> = ({
  variant,
  size = 14,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const bodyGradId = `emboss-body-${uid}`;
  const shackleGradId = `emboss-shackle-${uid}`;
  const bevelGradId = `emboss-bevel-${uid}`;
  const shadowId = `emboss-shadow-${uid}`;

  const isLocked = variant === 'locked';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={shackleGradId} x1="6" y1="2" x2="18" y2="12" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="45%" stopColor="#D8E0D9" />
          <stop offset="100%" stopColor="#7B857D" />
        </linearGradient>

        {isLocked ? (
          <linearGradient id={bodyGradId} x1="5" y1="9.5" x2="19" y2="21.5" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFE49E" />
            <stop offset="38%" stopColor="#FFA43B" />
            <stop offset="82%" stopColor="#DF6A08" />
            <stop offset="100%" stopColor="#9E4200" />
          </linearGradient>
        ) : (
          <linearGradient id={bodyGradId} x1="5" y1="9.5" x2="19" y2="21.5" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ECFFB3" />
            <stop offset="40%" stopColor="#B8FF35" />
            <stop offset="84%" stopColor="#6AD800" />
            <stop offset="100%" stopColor="#3B8700" />
          </linearGradient>
        )}

        <linearGradient id={bevelGradId} x1="12" y1="10" x2="12" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.72" />
          <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.38" />
        </linearGradient>

        <filter id={shadowId} x="-20%" y="-15%" width="140%" height="145%">
          <feDropShadow
            dx="0"
            dy="1.1"
            stdDeviation="0.9"
            floodColor="#090D0A"
            floodOpacity="0.38"
          />
        </filter>
      </defs>

      <g filter={`url(#${shadowId})`}>
        {/* Metallic 3D Shackle */}
        {isLocked ? (
          <>
            <path
              d="M7.5 10.5V7.4C7.5 4.85 9.5 3 12 3C14.5 3 16.5 4.85 16.5 7.4V10.5"
              stroke="#090D0A"
              strokeOpacity="0.45"
              strokeWidth="3.6"
              strokeLinecap="round"
            />
            <path
              d="M7.5 10.5V7.4C7.5 4.85 9.5 3 12 3C14.5 3 16.5 4.85 16.5 7.4V10.5"
              stroke={`url(#${shackleGradId})`}
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </>
        ) : (
          <>
            <path
              d="M7.5 10.5V6.6C7.5 4.1 9.55 2.4 12.1 2.4C14.15 2.4 15.85 3.55 16.45 5.2"
              stroke="#090D0A"
              strokeOpacity="0.42"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <path
              d="M7.5 10.5V6.6C7.5 4.1 9.55 2.4 12.1 2.4C14.15 2.4 15.85 3.55 16.45 5.2"
              stroke={`url(#${shackleGradId})`}
              strokeWidth="2.35"
              strokeLinecap="round"
            />
          </>
        )}

        {/* Outer Dark Contrast Frame */}
        <rect
          x="4.2"
          y="9.7"
          width="15.6"
          height="11.6"
          rx="3.6"
          fill="#090D0A"
          fillOpacity="0.38"
        />

        {/* Embossed Metallic Padlock Body */}
        <rect
          x="4.7"
          y="10"
          width="14.6"
          height="10.9"
          rx="3.3"
          fill={`url(#${bodyGradId})`}
          stroke={isLocked ? '#6E2E00' : '#1E4D00'}
          strokeOpacity="0.65"
          strokeWidth="0.7"
        />

        {/* Inner Specular Bevel Rim */}
        <rect
          x="5.35"
          y="10.65"
          width="13.3"
          height="9.6"
          rx="2.65"
          fill="none"
          stroke={`url(#${bevelGradId})`}
          strokeWidth="0.85"
        />

        {/* Top Specular Gloss Bar */}
        <rect
          x="7"
          y="11.2"
          width="10"
          height="1.5"
          rx="0.75"
          fill="#FFFFFF"
          fillOpacity="0.42"
        />

        {/* Recessed 3D Keyhole */}
        <circle
          cx="12"
          cy="14.9"
          r="1.45"
          fill="#141815"
          stroke="#FFFFFF"
          strokeOpacity="0.32"
          strokeWidth="0.45"
        />
        <path
          d="M11.35 15.8L11.05 18.25C11.01 18.55 11.24 18.8 11.55 18.8H12.45C12.76 18.8 12.99 18.55 12.95 18.25L12.65 15.8H11.35Z"
          fill="#141815"
        />
      </g>
    </svg>
  );
};
