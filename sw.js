/* ATASO BOOK INDUSTRIES ERP — Service Worker for Real PC & Mobile Web Push Notifications */
'use strict';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', event => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (_) {
    payload = { title: 'ATASO ERP Notification', body: event.data ? event.data.text() : 'New ERP activity recorded.' };
  }

  const title = payload.title || 'ATASO BOOK INDUSTRIES ERP';
  const options = {
    body: payload.body || payload.message || 'Operational alert from ATASO ERP.',
    tag: payload.tag || payload.notif_code || `ataso-ntf-${Date.now()}`,
    silent: false,
    renotify: true,
    requireInteraction: payload.severity === 'CRITICAL',
    vibrate: [250, 120, 250, 120, 350],
    data: {
      url: payload.url || './index.html#notifications',
      module_key: payload.module_key || 'notifications',
      notification_id: payload.notification_id || null,
      severity: payload.severity || 'INFO'
    }
  };

  event.waitUntil((async () => {
    await self.registration.showNotification(title, options);
    try {
      const openClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of openClients) {
        client.postMessage({
          type: 'ATASO_PUSH_RECEIVED',
          severity: payload.severity || 'INFO',
          notification_id: payload.notification_id || null
        });
      }
    } catch (_) {}
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const targetData = event.notification.data || {};
  const targetUrl = new URL(targetData.url || './index.html#notifications', self.location.origin + self.location.pathname.replace(/[^/]*$/, '')).href;

  event.waitUntil((async () => {
    const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of allClients) {
      if ('focus' in client) {
        await client.focus();
        client.postMessage({
          type: 'ATASO_NOTIFICATION_CLICK',
          module_key: targetData.module_key || 'notifications',
          notification_id: targetData.notification_id || null
        });
        return;
      }
    }
    if (self.clients.openWindow) {
      await self.clients.openWindow(targetUrl);
    }
  })());
});
