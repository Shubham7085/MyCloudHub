/**
 * Google Drive connect that works across browsers:
 * 1. Desktop/modern browsers: OAuth in a popup opened synchronously from the
 *    click (so popup blockers allow it); the completion page postMessages back.
 * 2. Popup blocked / mobile / popup closed without a result: caller can offer
 *    the full-page redirect fallback (startDriveConnectRedirect).
 * 3. In-app webviews (Facebook/Instagram/etc.): Google blocks OAuth there
 *    (disallowed_useragent), so we say so clearly instead of failing silently.
 */
export interface DriveConnectHandlers {
  onSuccess: () => void;
  onError: (message: string, opts: { canUseRedirect: boolean }) => void;
}

const IN_APP_RE = /FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|Snapchat|TikTok|musical_ly|; wv\)/i;
export const isInAppBrowser = () => IN_APP_RE.test(navigator.userAgent || '');

const connectUrl = (driveId: string | undefined, mode: 'popup' | 'redirect') =>
  `/api/drives/google/connect?mode=${mode}${driveId ? `&driveId=${encodeURIComponent(driveId)}` : ''}`;

export function startDriveConnectRedirect(driveId?: string) {
  window.location.assign(connectUrl(driveId, 'redirect'));
}

export function startDriveConnect(driveId: string | undefined, handlers: DriveConnectHandlers) {
  if (isInAppBrowser()) {
    handlers.onError(
      'Google sign-in does not work inside this in-app browser. Please open MyCloudHub in Chrome or Safari, then connect your Drive there.',
      { canUseRedirect: false },
    );
    return;
  }

  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '')
    || window.matchMedia?.('(pointer: coarse)').matches;
  // Mobile browsers handle full-page OAuth far more reliably than popups.
  if (isMobile) { startDriveConnectRedirect(driveId); return; }

  const width = 520; const height = 680;
  const left = Math.max(0, (window.screen.width - width) / 2);
  const top = Math.max(0, (window.screen.height - height) / 2);
  // Open synchronously inside the click handler — after any await, browsers
  // treat it as unsolicited and block it.
  const popup = window.open('about:blank', 'mycloudhub-drive-oauth',
    `popup=yes,width=${width},height=${height},left=${left},top=${top}`);
  if (!popup) {
    // Popup blocked: fall back to full-page redirect immediately.
    startDriveConnectRedirect(driveId);
    return;
  }

  let settled = false;
  const cleanup = () => {
    window.removeEventListener('message', onMessage);
    window.clearInterval(closedTimer);
    window.clearTimeout(timeoutTimer);
  };
  const finish = (fn: () => void) => { if (!settled) { settled = true; cleanup(); fn(); } };

  const onMessage = (event: MessageEvent) => {
    if (event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || data.type !== 'mycloudhub-drive-oauth') return;
    if (data.status === 'success') finish(handlers.onSuccess);
    else finish(() => handlers.onError(
      data.message || 'Google Drive connection failed. Please try again.',
      { canUseRedirect: true },
    ));
  };
  window.addEventListener('message', onMessage);

  const closedTimer = window.setInterval(() => {
    if (popup.closed) {
      finish(() => handlers.onError(
        'The Google sign-in window was closed before finishing. Try again, or use the full-page option below.',
        { canUseRedirect: true },
      ));
    }
  }, 600);

  const timeoutTimer = window.setTimeout(() => {
    finish(() => handlers.onError(
      'Google sign-in is taking too long. Please try again, or use the full-page option below.',
      { canUseRedirect: true },
    ));
  }, 5 * 60 * 1000);

  try {
    popup.location.assign(connectUrl(driveId, 'popup'));
    popup.focus();
  } catch {
    finish(() => startDriveConnectRedirect(driveId));
  }
}
