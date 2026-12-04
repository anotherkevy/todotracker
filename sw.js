// Service worker: lets the app open offline. Network-first, so new app versions
// show up as soon as you're online. Bump CACHE when you ship an update.
// NOTE: this only caches app CODE. Your tasks live in localStorage + Supabase,
// which a code update never touches.
const CACHE = 'lifetodo-1.51.0';
const ASSETS = ['./', './index.html', './app.js', './parse.js', './styles.css', './config.js', './changelog.js',
  './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    // cache: 'no-cache' revalidates with the server, so a new deploy is picked up right away
    // instead of waiting out GitHub Pages' 10-minute browser cache.
    fetch(e.request, { cache: 'no-cache' }).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request).then(r => r || caches.match('./index.html')))
  );
});

// ── Reminder notifications ──────────────────────────────────────────────────
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  const jobs = [self.registration.showNotification(d.title || 'Life Todo', {
    body: d.body || 'Check your outstanding tasks.', icon: 'icon-192.png', badge: 'icon-192.png', tag: d.tag || 'lifetodo-reminder', data: { url: d.url || './' } })];
  if (typeof d.badge === 'number' && self.navigator.setAppBadge) jobs.push(self.navigator.setAppBadge(d.badge).catch(() => {}));
  e.waitUntil(Promise.all(jobs));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const url = e.notification.data?.url || './';
    for (const c of cs) if ('focus' in c) { if (url.includes('#notifications')) c.postMessage({ open: 'notifications' }); return c.focus(); }
    return clients.openWindow(e.notification.data?.url || './');
  }));
});
