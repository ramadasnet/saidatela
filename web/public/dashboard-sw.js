self.addEventListener("activate", (event) => {
    event.waitUntil(self.clients.claim())
})

self.addEventListener("push", (event) => {
    if (event.data) {
        const {title, body, url, id} = event.data.json()
        event.waitUntil(self.registration.showNotification(title, {body, icon: "/dashboard-icon-192.png", tag: id, data: {url}}))
    }
})

self.addEventListener("notificationclick", (event) => {
    event.notification.close()
    event.waitUntil(
        (async () => {
            const target = new URL(event.notification.data?.url ?? "/dashboard/notifications", self.location.origin)
            if (!isDashboard(target)) {
                return
            }
            const windows = await self.clients.matchAll({type: "window", includeUncontrolled: true})
            const dashboard = windows.find((client) => {
                try {
                    return isDashboard(new URL(client.url))
                } catch {
                    return false
                }
            })
            const navigated = await dashboard?.navigate(target.href).catch(() => null)
            if (navigated) {
                await navigated.focus()
            } else {
                await self.clients.openWindow(target.href)
            }
        })()
    )
})

function isDashboard(url) {
    return url.origin === self.location.origin && /^\/dashboard(?:\/|$)/.test(url.pathname)
}
