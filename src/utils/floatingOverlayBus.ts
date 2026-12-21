/**
 * Lightweight pub/sub coordination bus for transient floating overlays
 * (ModernSelect dropdowns and InfoHintButton popovers).
 *
 * Ensures at most ONE floating overlay is open at any moment across the entire
 * app, and allows modal closures, route changes, or focus shifts to dismiss
 * open dropdowns/popovers synchronously without touching browser history.
 */

type OverlayListener = () => void;

const closeListeners = new Map<string, OverlayListener>();

export function subscribeFloatingOverlayClose(
  id: string,
  onClose: OverlayListener
): () => void {
  closeListeners.set(id, onClose);
  return () => {
    if (closeListeners.get(id) === onClose) {
      closeListeners.delete(id);
    }
  };
}

export function announceFloatingOverlayOpen(activeId: string): void {
  for (const [id, close] of Array.from(closeListeners.entries())) {
    if (id !== activeId) {
      close();
    }
  }
}

export function closeAllFloatingOverlays(): void {
  for (const close of Array.from(closeListeners.values())) {
    close();
  }
}
