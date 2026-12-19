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
    const opts: NotificationOptions = { body, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag };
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
