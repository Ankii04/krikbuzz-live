const files = ['/', '/style.css', '/app.js', '/manifest.webmanifest', '/icon.svg']
self.oninstall = e => e.waitUntil(caches.open('kb1').then(c => c.addAll(files)))
self.onfetch = e => {
    if (files.includes(new URL(e.request.url).pathname)) e.respondWith(fetch(e.request).catch(() => caches.match(e.request)))
}