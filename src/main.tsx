import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import { MotionConfig } from 'motion/react'
import './index.css'
import { Capacitor } from '@capacitor/core';

// 🚀 Global Fix: Agar app mobile (Capacitor) mein hai, toh saare /api requests automatic Vercel par chale jayenge!
if (Capacitor.isNativePlatform()) {
  const originalFetch = window.fetch;
  window.fetch = async (input, init) => {
    let url = input;
    if (typeof url === 'string' && url.startsWith('/api')) {
      url = "https://my-cloud-hub.vercel.app" + url;
    }
    return originalFetch(url, init);
  };
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <MotionConfig reducedMotion="user"><App /></MotionConfig>
  </React.StrictMode>,
)

if ('serviceWorker' in navigator && !Capacitor.isNativePlatform()) {
  // Always pick up a new version promptly: check for updates on load and
  // whenever the app returns to the foreground, and reload once when a
  // new service worker takes control so nobody stays trapped on an old
  // cached shell (reported 2026-12-30: site/app not opening on phone).
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', async () => {
    if (!hadController || reloading) return;
    reloading = true;
    // Never reload under an active upload: wait until the queue drains.
    try {
      const { useUploadStore } = await import('./store/uploadStore');
      while (useUploadStore.getState().tasks.some(t => t.status === 'uploading' || t.status === 'pending')) {
        await new Promise(r => setTimeout(r, 5000));
      }
    } catch { /* reload anyway */ }
    window.location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        reg.update().catch(() => {});
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
      })
      .catch(() => {});
  });
}
