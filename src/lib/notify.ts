import { toast } from '../store/toastStore';
import { usePrefsStore } from '../store/prefsStore';

// In-app toast always; system notification only when the Profile toggle is
// ON and the browser permission is granted. Uses the service worker
// (registration.showNotification) so it also works when the tab is in the
// background / installed as a PWA, with plain Notification as fallback.
export async function notifySystem(title: string, body: string, tag?: string) {
  try {
    if (!usePrefsStore.getState().notifications) return;
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const opts = { body, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag, renotify: false, silent: true } as NotificationOptions;
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration().catch(() => undefined);
      if (reg) { await reg.showNotification(title, opts); return; }
    }
    new Notification(title, opts);
  } catch { /* notifications are best-effort */ }
}

export function notifyDone(title: string, body: string, kind: 'success' | 'error' = 'success', tag?: string) {
  toast(body, kind);
  void notifySystem(title, body, tag);
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  try { return await Notification.requestPermission(); } catch { return Notification.permission; }
}

// Ongoing progress notification: same tag replaces the previous one (no
// spam), throttled to at most one update per 2s unless progress moved 5%+.
const progressState = new Map<string, { at: number; pct: number }>();
export function notifyProgress(tag: string, title: string, body: string, pct: number, force = false) {
  const now = Date.now();
  const prev = progressState.get(tag);
  if (!force && prev && now - prev.at < 2000 && Math.abs(pct - prev.pct) < 5) return;
  progressState.set(tag, { at: now, pct });
  void notifySystem(title, body, tag);
}
export function clearProgress(tag: string) { progressState.delete(tag); }

export const fmtBytes = (n: number) => {
  if (!isFinite(n) || n < 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${u[i]}`;
};
export const fmtEta = (sec?: number) => {
  if (!sec || !isFinite(sec) || sec <= 0) return '';
  if (sec < 60) return ` · ${Math.ceil(sec)}s left`;
  if (sec < 3600) return ` · ${Math.ceil(sec / 60)} min left`;
  return ` · ${(sec / 3600).toFixed(1)} hr left`;
};
