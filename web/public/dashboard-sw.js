self.addEventListener("activate", (event) => {
    event.waitUntil(self.clients.claim())
})

self.addEventListener("push", (event) => {
    if (event.data) {
        const {title, body, url, id} = event.data.json()
        event.waitUntil(self.registration.showNotification(title, {body, icon: "/dashboard-icon-192.png", tag: id, data: {url}}))
    }
})

// Browsers may rotate or expire a subscription in the background: store the replacement for the signed-in
// guardian right away when the session allows it, or on the next visit to App settings.
self.addEventListener("pushsubscriptionchange", (event) => {
    event.waitUntil(
        (async () => {
            const api = "/api/notifications/push"
            const headers = {"Content-Type": "application/json"}
            let subscription = event.newSubscription ?? (await self.registration.pushManager.getSubscription())
            if (!subscription) {
                const response = await fetch(api, {method: "POST", headers, body: "{}"})
                const {publicKey} = response.ok ? await response.json() : {}
                if (!publicKey) {
                    return
                }
                subscription = await self.registration.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: publicKey})
            }
            await fetch(api, {method: "PUT", headers, body: JSON.stringify(subscription.toJSON())})
            const old = event.oldSubscription?.endpoint
            if (old && old !== subscription.endpoint) {
                await fetch(api, {method: "DELETE", headers, body: JSON.stringify({endpoint: old})})
            }
        })().catch(() => undefined)
    )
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
