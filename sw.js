/* 客厅后台 Service Worker：接收 Web Push，显示系统通知并更新图标角标 */
self.addEventListener('install', function () {
  self.skipWaiting()
})

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim())
})

function applyBadge(count) {
  try {
    if (typeof count !== 'number' || !isFinite(count)) return Promise.resolve()
    var nav = self.navigator
    if (nav && typeof nav.setAppBadge === 'function') {
      if (count > 0) return Promise.resolve(nav.setAppBadge(count)).catch(function () {})
      if (typeof nav.clearAppBadge === 'function') return Promise.resolve(nav.clearAppBadge()).catch(function () {})
    }
  } catch (e) {}
  return Promise.resolve()
}

self.addEventListener('push', function (event) {
  var data = { title: '客厅 · 新预约', body: '', url: './', tag: 'booking' }
  try {
    if (event.data) data = Object.assign(data, event.data.json())
  } catch (e) {
    if (event.data) data.body = event.data.text()
  }
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title || '客厅', {
        body: data.body || '',
        icon: 'icon-192.png',
        badge: 'icon-180.png',
        tag: data.tag || 'booking',
        renotify: true,
        data: { url: data.url || './' }
      }),
      applyBadge(data.badge)
    ])
  )
})

self.addEventListener('notificationclick', function (event) {
  event.notification.close()
  var url = (event.notification.data && event.notification.data.url) || './'
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        var client = list[i]
        if ('focus' in client) {
          if (client.navigate) { try { client.navigate(url) } catch (e) {} }
          return client.focus()
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url)
    })
  )
})
