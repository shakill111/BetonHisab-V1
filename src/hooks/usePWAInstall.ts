import { useCallback, useEffect, useState } from 'react';
import {
  readA2HSDismissedAt,
  recordSessionVisit,
  saveA2HSDismissedAt,
  shouldShowA2HSPrompt,
} from '../utils/a2hsEngine';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __pwaInstallPrompt?: BeforeInstallPromptEvent | null;
    __pwaAppInstalled?: boolean;
  }
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    Boolean(window.__pwaAppInstalled) ||
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

let sharedDeferredPrompt: BeforeInstallPromptEvent | null =
  typeof window !== 'undefined' ? (window.__pwaInstallPrompt ?? null) : null;
let sharedIsInstalled: boolean = detectStandalone();
let sharedListenersBound = false;
const subscribers = new Set<() => void>();

function notifySubscribers() {
  subscribers.forEach((fn) => fn());
}

function bindGlobalPWAListeners() {
  if (sharedListenersBound || typeof window === 'undefined') return;
  sharedListenersBound = true;

  if (window.__pwaInstallPrompt && !sharedDeferredPrompt) {
    sharedDeferredPrompt = window.__pwaInstallPrompt;
  }
  if (detectStandalone()) {
    sharedIsInstalled = true;
  }

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    const promptEvent = e as BeforeInstallPromptEvent;
    sharedDeferredPrompt = promptEvent;
    window.__pwaInstallPrompt = promptEvent;
    notifySubscribers();
  });

  window.addEventListener('appinstalled', () => {
    sharedIsInstalled = true;
    sharedDeferredPrompt = null;
    window.__pwaAppInstalled = true;
    window.__pwaInstallPrompt = null;
    notifySubscribers();
  });

  try {
    const mq = window.matchMedia('(display-mode: standalone)');
    const onDisplayModeChange = (ev: MediaQueryListEvent) => {
      if (ev.matches) {
        sharedIsInstalled = true;
        sharedDeferredPrompt = null;
        window.__pwaInstallPrompt = null;
        notifySubscribers();
      }
    };
    mq.addEventListener('change', onDisplayModeChange);
  } catch {
    // Ignore unsupported matchMedia listeners
  }
}

bindGlobalPWAListeners();

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() => {
    bindGlobalPWAListeners();
    return sharedDeferredPrompt;
  });
  const [isInstalled, setIsInstalled] = useState<boolean>(() => detectStandalone() || sharedIsInstalled);
  const [isIOS, setIsIOS] = useState(false);
  const [visitCount, setVisitCount] = useState(1);
  const [dismissedAt, setDismissedAt] = useState<number | null>(() => readA2HSDismissedAt());

  useEffect(() => {
    bindGlobalPWAListeners();

    const syncFromStore = () => {
      setDeferredPrompt(sharedDeferredPrompt);
      setIsInstalled(detectStandalone() || sharedIsInstalled);
    };

    subscribers.add(syncFromStore);
    syncFromStore();

    const userAgent = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(userAgent));
    setVisitCount(recordSessionVisit());

    return () => {
      subscribers.delete(syncFromStore);
    };
  }, []);

  const install = useCallback(async () => {
    const promptEvent = sharedDeferredPrompt ?? window.__pwaInstallPrompt ?? null;
    if (!promptEvent) return false;
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === 'accepted') {
        sharedIsInstalled = true;
        window.__pwaAppInstalled = true;
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      sharedDeferredPrompt = null;
      window.__pwaInstallPrompt = null;
      notifySubscribers();
    }
  }, []);

  const dismissA2HS = useCallback(() => {
    const now = Date.now();
    saveA2HSDismissedAt(now);
    setDismissedAt(now);
  }, []);

  const shouldPromptA2HS = shouldShowA2HSPrompt({
    visitCount,
    isInstalled,
    isInstallable: !!deferredPrompt,
    isIOS,
    dismissedAt,
  });

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isIOS,
    visitCount,
    shouldPromptA2HS,
    install,
    dismissA2HS,
  };
}
