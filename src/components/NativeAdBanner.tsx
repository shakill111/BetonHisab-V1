import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useApp } from '../context/AppContext';
import type { AdPlacementSlot } from '../types/rmg';

function normalizeAdPlacement(slot: string | undefined): AdPlacementSlot {
  return slot === 'dashboard' || slot === 'history' || slot === 'payslip' ? slot : 'dashboard';
}

function sanitizeSafeUrl(raw: string | undefined, fallback: string, allowRelative = false): string {
  const value = (raw ?? '').trim();
  if (!value) return fallback;
  if (allowRelative && value.startsWith('/') && !value.startsWith('//')) {
    return value;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

interface NativeAdBannerProps {
  placement?: AdPlacementSlot;
}

export const NativeAdBanner: React.FC<NativeAdBannerProps> = ({ placement = 'dashboard' }) => {
  const { t } = useTranslation();
  const { ads } = useApp();
  const [imgFailed, setImgFailed] = useState(false);

  const activeAd = ads.find(
    (a) => a.is_active && normalizeAdPlacement(a.placement) === placement
  );

  useEffect(() => {
    setImgFailed(false);
  }, [activeAd?.id, activeAd?.image_url]);

  if (!activeAd) {
    return null;
  }

  const targetUrl = sanitizeSafeUrl(activeAd.target_url, '/info', true);
  const safeImageUrl = sanitizeSafeUrl(activeAd.image_url, '', true);
  const isInternal = targetUrl.startsWith('/');
  const showImage = Boolean(safeImageUrl) && !imgFailed;
  const headline = activeAd.title?.trim() || t('dashboard.adFallbackTitle');
  const subtitle = activeAd.description?.trim() || t('dashboard.adFallbackDesc');

  const content = (
    <div className="rounded-3xl glossy-card p-4 hover:border-[#75E900]/45 dark:hover:border-[#B8FF35]/40 transition-colors">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
          {t('dashboard.sponsored')}
        </span>
        <ArrowUpRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
      </div>

      {showImage ? (
        <div className="space-y-2.5">
          <img
            src={safeImageUrl}
            alt={headline}
            onError={() => setImgFailed(true)}
            className="w-full h-28 object-cover rounded-2xl bg-[var(--bg-surface-2)]"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-[var(--text-primary)] truncate">{headline}</p>
              {activeAd.description && (
                <p className="text-xs font-medium text-[var(--text-muted)] truncate">{subtitle}</p>
              )}
            </div>
            <span className="text-[13px] font-extrabold text-accent-neon shrink-0">
              {t('dashboard.adFallbackCta')}
            </span>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-3.5">
          <span className="h-11 w-11 rounded-2xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-extrabold text-[var(--text-primary)] truncate">{headline}</p>
            <p className="mt-0.5 text-xs font-medium text-[var(--text-muted)] line-clamp-2 leading-relaxed">
              {subtitle}
            </p>
          </div>
          <span className="text-[13px] font-extrabold text-accent-neon shrink-0">
            {t('dashboard.adFallbackCta')}
          </span>
        </div>
      )}
    </div>
  );

  if (isInternal) {
    return (
      <Link to={targetUrl} className="block active:scale-[0.99] transition-transform">
        {content}
      </Link>
    );
  }

  return (
    <a
      href={targetUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="block active:scale-[0.99] transition-transform"
    >
      {content}
    </a>
  );
};
