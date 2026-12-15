// 서비스워커: 푸시 알림 표시 + 알림 누르면 앱 열기
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { title: 'KU LabDuty', body: event.data && event.data.text() }; }
  // 다른 기기에서 이미 확인함: 이 기기의 아이콘 숫자와 남은 알림 지우기 (새 알림은 띄우지 않음)
  if (d.clear) {
    try { if (self.navigator.clearAppBadge) self.navigator.clearAppBadge(); } catch (e) { /* 지원 안 함 */ }
    event.waitUntil(self.registration.getNotifications().then((ns) => ns.forEach((n) => n.close())).catch(() => {}));
    return;
  }
  // 앱 아이콘에 안 읽은 알림 수 (지원하는 폰만: 아이폰 홈 화면 앱, 일부 안드로이드)
  try { if (self.navigator.setAppBadge && d.badge) self.navigator.setAppBadge(d.badge); } catch (e) { /* 지원 안 함 */ }
  event.waitUntil(self.registration.showNotification(d.title || 'KU LabDuty', {
    body: d.body || '',
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    tag: d.tag || ('g' + Date.now()),
    renotify: true,
    vibrate: [200, 100, 200, 100, 300],
    silent: false,
    timestamp: Date.now(),
    data: { url: d.url || './' },
  }));
});

// 앱을 열면 화면에서 보내는 '지우기': 아이콘 숫자와 알림창의 알림 모두
self.addEventListener('message', (event) => {
  if (!event.data || event.data.type !== 'clear') return;
  try { if (self.navigator.clearAppBadge) self.navigator.clearAppBadge(); } catch (e) { /* 지원 안 함 */ }
  event.waitUntil(self.registration.getNotifications().then((ns) => ns.forEach((n) => n.close())).catch(() => {}));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  // 알림을 눌러 앱으로 들어가면 아이콘 숫자와 남은 알림 지우기
  try { if (self.navigator.clearAppBadge) self.navigator.clearAppBadge(); } catch (e) { /* 지원 안 함 */ }
  event.waitUntil(self.registration.getNotifications().then((ns) => ns.forEach((n) => n.close())).catch(() => {}));
  const url = new URL((event.notification.data && event.notification.data.url) || './', self.registration.scope).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url.startsWith(self.registration.scope)) { await c.focus(); c.postMessage({ type: 'navigate', url }); return; }
    }
    await self.clients.openWindow(url);
  })());
});
