const BUILD = '__BUILD__'
const CACHE = 'kb-centre-' + BUILD
const base = '/assets/' + BUILD + '/'
const files = [
  'style.css',
  'app.js',
  'stats.js',
  'manifest.webmanifest',
  'icon.svg',
  'inter.woff2',
  'stadium.webp',
  'stands.webp',
  'stadium.js',
  'play.js',
].map((name) => base + name)
files.push('/')

self.oninstall = (e) =>
  e.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      await cache.addAll(files.map((path) => new Request(path, { cache: 'reload' })))
      await self.skipWaiting()
    })(),
  )
self.onactivate = (e) =>
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) {
        if (k === 'kb2' || (k.startsWith('kb-centre-') && k !== CACHE)) await caches.delete(k)
      }
      await clients.claim()
    })(),
  )
self.onfetch = (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || !files.includes(url.pathname)) return
  e.respondWith(fetch(e.request).catch(async () => (await caches.open(CACHE)).match(url.pathname)))
}
self.onpush = (e) => {
  const event = e.data.json()
  e.waitUntil(
    self.registration.showNotification('Wicket · ' + event.team, {
      body:
        event.batter + ' out · ' + event.score + '/' + event.wickets + ' after ' + event.overs + ' overs',
      tag: 'wicket-' + event.seq,
      icon: base + 'icon.svg',
    }),
  )
}
self.onnotificationclick = (e) => {
  e.notification.close()
  e.waitUntil(clients.openWindow('/'))
}
