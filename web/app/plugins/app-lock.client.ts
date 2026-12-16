import {appLockIdleMs} from "~~/shared/app-lock"

export default defineNuxtPlugin(() => {
    const auth = useAuthStore()
    const obscured = useState("app-lock-obscured", () => false)
    let hiddenAt: number | undefined
    const active = () => auth.appLockEnabled && Boolean(auth.user)

    function lock() {
        if (active()) {
            obscured.value = true
        }
    }

    async function renew() {
        if (obscured.value || !active()) {
            return
        }
        try {
            const result = await fetch(appLockEndpoint, {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({action: "renew"}),
                keepalive: true
            })
            if ([400, 401, 423].includes(result.status)) {
                lock()
            }
        } catch {
            // The lease expires on the server even if the app loses its connection.
        }
    }

    document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
            hiddenAt = Date.now()
            void renew()
            return
        }
        if (hiddenAt !== undefined && Date.now() - hiddenAt >= appLockIdleMs) {
            lock()
        } else {
            void renew()
        }
        hiddenAt = undefined
    })
    window.addEventListener("pageshow", (event) => {
        if (event.persisted && active()) {
            lock()
        }
    })
    window.setInterval(() => {
        if (!document.hidden) {
            void renew()
        }
    }, 60_000)
})
