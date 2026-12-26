const files = ['/', '/style.css', '/app.js', '/manifest.webmanifest', '/icon.svg']
self.oninstall = e => e.waitUntil(caches.open('kb2').then(c => c.addAll(files)))
self.onfetch = e => {
    if (files.includes(new URL(e.request.url).pathname)) e.respondWith(fetch(e.request).catch(() => caches.match(e.request)))
}
self.onpush = e => {
    const event = e.data.json()
    e.waitUntil(self.registration.showNotification('Wicket · ' + event.team, {
        body: event.batter + ' out · ' + event.score + '/' + event.wickets + ' after ' + event.overs + ' overs',
        tag: 'wicket-' + event.seq,
        icon: '/icon.svg'
    }))
}
self.onnotificationclick = e => {
    e.notification.close()
    e.waitUntil(clients.openWindow('/'))
}