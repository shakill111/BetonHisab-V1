import React from 'react';
import { WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const { t } = useTranslation();
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed top-16 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-2xl border border-[#FF8A24]/40 bg-[#090D0A]/95 px-4 py-2 text-xs font-semibold text-white shadow-[0_12px_30px_rgba(0,0,0,0.35)] backdrop-blur-md"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#FF8A24] shrink-0" aria-hidden="true" />
      <span>{t('common.offlineBanner')}</span>
    </div>
  );
};
