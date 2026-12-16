interface InstallPrompt extends Event {
    prompt(): Promise<{outcome: "accepted" | "dismissed"}>
}

export default defineNuxtPlugin(() => {
    const installPrompt = shallowRef<InstallPrompt>()
    window.addEventListener("beforeinstallprompt", (event) => {
        if (!/^\/dashboard(?:\/|$)/.test(window.location.pathname)) {
            return
        }
        event.preventDefault()
        installPrompt.value = event as InstallPrompt
    })
    window.addEventListener("appinstalled", () => {
        installPrompt.value = undefined
    })

    let worker: Promise<ServiceWorkerRegistration> | undefined
    function registerDashboardWorker() {
        return (worker ??= navigator.serviceWorker.register("/dashboard-sw.js", {scope: "/dashboard"}).catch((error: unknown) => {
            worker = undefined
            throw error
        }))
    }

    let restoringPush: Promise<void> | undefined
    function restoreDashboardPush() {
        const recovery = pendingDashboardPushRecovery()
        if (!recovery || !("Notification" in window && "serviceWorker" in navigator && "PushManager" in window)) return
        return (restoringPush ??= restoreRecoveredPush(
            Notification.permission,
            () => api<{publicKey: string | null; canRestore: boolean}>("/api/notifications/push", {method: "POST", body: {recovery}}),
            async () => {
                const registration = await registerDashboardWorker()
                return (registration.active ? registration : await navigator.serviceWorker.ready).pushManager
            },
            (body) => api("/api/notifications/push", {method: "PUT", body: {...body, recovery}})
        )
            .then((restored) => {
                if (restored && pendingDashboardPushRecovery() === recovery) localStorage.removeItem(dashboardPushRecoveryKey)
            })
            .catch(() => {})
            .finally(() => {
                restoringPush = undefined
            }))
    }

    return {provide: {installPrompt, registerDashboardWorker, restoreDashboardPush}}
})
