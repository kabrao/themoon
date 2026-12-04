// TheMoon service worker: shows notifications pushed by the server while TheMoon is closed,
// and opens the right conversation when one is tapped. It doesn't cache anything.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'TheMoon', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'TheMoon';
  event.waitUntil(
    (async () => {
      // If TheMoon is open and visible, it shows its own notification instead.
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (wins.some((w) => w.visibilityState === 'visible' && w.focused)) return;
      await self.registration.showNotification(title, {
        body: data.body || '',
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: data.tag || undefined,
        renotify: Boolean(data.tag),
        requireInteraction: Boolean(data.urgent),
        data: { url: data.url || '/channels/@me' },
      });
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/channels/@me', self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const w of wins) {
        if (new URL(w.url).origin !== url.origin) continue;
        await w.focus();
        // The app moves to the conversation without reloading.
        w.postMessage({ type: 'themoon:open', path: url.pathname });
        return;
      }
      await self.clients.openWindow(url.href);
    })(),
  );
});
