import { toast } from '../store/toastStore';
import { useNotificationStore } from '../store/notificationStore';
import { usePrefsStore } from '../store/prefsStore';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

// Android APK (Capacitor WebView) has no Web Notification API, so bridge to
// native Local Notifications there. Same tag -> same numeric id, so progress
// updates replace the previous notification instead of stacking.
const isNative = () => { try { return Capacitor.isNativePlatform(); } catch { return false; } };
const idForTag = (tag?: string) => {
  if (!tag) return Math.floor(Math.random() * 2000000000) + 1;
  let h = 0; for (let i = 0; i < tag.length; i++) h = ((h << 5) - h + tag.charCodeAt(i)) | 0;
  return (Math.abs(h) % 2000000000) + 1;
};
let channelReady = false;
async function nativeNotify(title: string, body: string, tag?: string, ongoing = false) {
  const perm = await LocalNotifications.checkPermissions();
  if (perm.display !== 'granted') return;
  if (!channelReady) {
    channelReady = true;
    try {
      await LocalNotifications.createChannel({ id: 'transfers', name: 'Uploads & downloads', importance: 3, visibility: 1 });
    } catch { /* channel exists / unsupported */ }
  }
  await LocalNotifications.schedule({
    notifications: [{
      id: idForTag(tag), title, body,
      schedule: { at: new Date(Date.now() + 100) },
      channelId: 'transfers', ongoing, autoCancel: !ongoing,
    }],
  });
}

// In-app toast always; system notification only when the Profile toggle is
// ON and the browser permission is granted. Uses the service worker
// (registration.showNotification) so it also works when the tab is in the
// background / installed as a PWA, with plain Notification as fallback.
export async function notifySystem(title: string, body: string, tag?: string, ongoing?: boolean) {
  try {
    if (!usePrefsStore.getState().notifications) return;
    if (isNative()) { await nativeNotify(title, body, tag, ongoing ?? (tag === 'uploads' || (tag?.startsWith('dl-') ?? false))); return; }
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
  try { useNotificationStore.getState().add(title, body, kind); } catch {}
  void notifySystem(title, body, tag, false);
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (isNative()) {
    try {
      const cur = await LocalNotifications.checkPermissions();
      if (cur.display === 'granted') return 'granted';
      const res = await LocalNotifications.requestPermissions();
      return res.display === 'granted' ? 'granted' : 'denied';
    } catch { return 'denied'; }
  }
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
