/* MyCloudHub service worker: app-shell cache + Web Share Target inbox.
   NEVER caches /api/, auth, Drive files, thumbnails or streams.
   Shared files wait in a separate cache until the user confirms the
   upload inside the app (see src/components/ShareInbox.tsx). */
const CACHE = 'mycloudhub-shell-v10';
const SHARE_CACHE = 'mycloudhub-share-inbox';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/favicon.png', '/logo-icon.png', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== SHARE_CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Share-to-MyCloudHub: Android POSTs the shared files here. Stash them
// in the share inbox cache, then open the app, which asks the user to
// confirm before uploading. Nothing is uploaded from here.
async function handleShareTarget(request) {
  try {
    const form = await request.formData();
    const title = String(form.get('title') || '');
    const text = String(form.get('text') || '');
    const url = String(form.get('url') || '');
    let files = form.getAll('files').filter((f) => f && typeof f === 'object' && f.name);
    // Text/link-only share: save it as a small text file.
    if (!files.length && (text || url || title)) {
      const body = [title, text, url].filter(Boolean).join('\n');
      files = [new File([body], 'Shared note.txt', { type: 'text/plain' })];
    }
    const cache = await caches.open(SHARE_CACHE);
    // Replace any older unconfirmed share.
    for (const key of await cache.keys()) await cache.delete(key);
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      await cache.put('/__share-inbox__/file-' + i, new Response(f, {
        headers: {
          'Content-Type': f.type || 'application/octet-stream',
          'X-File-Name': encodeURIComponent(f.name),
        },
      }));
    }
    await cache.put('/__share-inbox__/meta', new Response(
      JSON.stringify({ title, text, url, count: files.length, ts: Date.now() }),
      { headers: { 'Content-Type': 'application/json' } },
    ));
  } catch (err) {
    // Fall through: still open the app; ShareInbox shows nothing if
    // the stash failed, and no data was uploaded anywhere.
  }
  return Response.redirect('/?shared=1', 303);
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.origin === self.location.origin && url.pathname === '/share-target') {
    e.respondWith(handleShareTarget(e.request));
    return;
  }
  // Network-only: API, auth, uploads/downloads/streams/thumbnails, non-GET, cross-origin
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then((r) => {
      const copy = r.clone();
      caches.open(CACHE).then((c) => c.put('/index.html', copy));
      return r;
    }).catch(() => caches.match('/index.html')));
    return;
  }
  // Static assets (hashed JS/CSS, icons, fonts): cache-first, refresh in background
  if (/\.(js|css|png|jpg|jpeg|webp|svg|ico|woff2?)$/.test(url.pathname)) {
    e.respondWith(caches.match(e.request).then((hit) => {
      const net = fetch(e.request).then((r) => {
        if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return r;
      }).catch(() => hit);
      return hit || net;
    }));
  }
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ('focus' in c) return c.focus(); }
    return clients.openWindow('/');
  }));
});
