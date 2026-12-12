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

    return {provide: {installPrompt, registerDashboardWorker}}
})
