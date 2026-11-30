/* MASSAR service worker — desktop (Web Push) notifications for the weekly summary. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (_) { data = { title: 'MASSAR', body: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(data.title || 'MASSAR', {
    body: data.body || '',
    icon: '/assets/logo-icon.png',
    badge: '/assets/favicon.png',
    tag: data.tag || 'massar',
    renotify: true,
    data: { url: data.url || '/#/dashboard' },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url.startsWith(self.location.origin)) { await c.focus(); c.navigate(url); return; }
    }
    await self.clients.openWindow(url);
  })());
});
