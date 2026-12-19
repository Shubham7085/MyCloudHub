import { Capacitor, registerPlugin } from '@capacitor/core';

// Background upload support.
// - APK: native Android foreground service keeps the app process alive while
//   uploads run in the WebView, with a persistent progress notification.
//   This is the reliable path when the user switches apps.
// - Chrome PWA: Android may freeze a background tab; we hold a screen Wake
//   Lock while uploading, keep the progress notification updated, and the
//   resumable chunked upload auto-continues from Google's offset when the
//   user returns. Background Fetch is not usable for resumable PUT uploads
//   to Google (it is designed for downloads / simple requests and cannot
//   drive the chunk/offset protocol), so we do not pretend otherwise.

interface UploadForegroundPlugin {
  start(options: { title: string; body: string; percent: number }): Promise<void>;
  update(options: { title: string; body: string; percent: number }): Promise<void>;
  stop(): Promise<void>;
}
const UploadForeground = registerPlugin<UploadForegroundPlugin>('UploadForeground');
const isNative = () => { try { return Capacitor.isNativePlatform(); } catch { return false; } };

let wakeLock: any = null;
let wakeWanted = false;
async function acquireWakeLock() {
  wakeWanted = true;
  try {
    if (!wakeLock && 'wakeLock' in navigator) {
      wakeLock = await (navigator as any).wakeLock.request('screen');
      wakeLock.addEventListener?.('release', () => { wakeLock = null; });
    }
  } catch { /* wake lock is best-effort */ }
}
function releaseWakeLock() {
  wakeWanted = false;
  try { void wakeLock?.release?.(); } catch { /* ignore */ }
  wakeLock = null;
}
// Re-acquire after returning to the app (the lock auto-releases when hidden).
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && wakeWanted) void acquireWakeLock();
  });
}

let nativeRunning = false;
let lastNativeAt = 0;
export function backgroundUploadStart(title: string, body: string, percent: number) {
  void acquireWakeLock();
  if (isNative()) {
    nativeRunning = true;
    lastNativeAt = Date.now();
    void UploadForeground.start({ title, body, percent }).catch(() => {});
  }
}
export function backgroundUploadUpdate(title: string, body: string, percent: number, force = false) {
  if (!isNative()) return;
  const now = Date.now();
  if (!force && now - lastNativeAt < 1500) return;
  lastNativeAt = now;
  if (!nativeRunning) { backgroundUploadStart(title, body, percent); return; }
  void UploadForeground.update({ title, body, percent }).catch(() => {});
}
export function backgroundUploadStop() {
  releaseWakeLock();
  if (isNative() && nativeRunning) {
    nativeRunning = false;
    void UploadForeground.stop().catch(() => {});
  }
}
export const backgroundUploadSupported = () => isNative();
