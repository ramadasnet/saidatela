import {appLockIdleMs} from "~~/shared/app-lock"
import type {AppLockSignal} from "~/utils/app-lock"

export default defineNuxtPlugin(() => {
    const auth = useAuthStore()
    const obscured = useState("app-lock-obscured", () => false)
    let hiddenAt: number | undefined
    const active = () => auth.appLockEnabled && Boolean(auth.user)

    function apply(signal: AppLockSignal) {
        const next = nextAppLockState({enabled: auth.appLockEnabled, obscured: obscured.value, signedIn: Boolean(auth.user)}, signal)
        auth.appLockEnabled = next.enabled
        obscured.value = next.obscured
    }

    function lock() {
        if (active()) {
            apply("locked")
            announceAppLock("locked")
        }
    }

    // A 423 means the server holds an app lock for this session, even if this tab was opened before it was enrolled.
    function lockFromServer() {
        apply("locked")
        announceAppLock("locked")
    }

    // Other tabs report enrolling, disabling, locking and unlocking; received signals are not passed on again.
    appLockChannel()?.addEventListener("message", (event: MessageEvent<unknown>) => {
        if (isAppLockSignal(event.data)) {
            apply(event.data)
        }
    })

    // Nuxt captures its $fetch before plugins run; ofetch still reads the browser transport at request time.
    globalThis.fetch = observeAppLockedResponses(globalThis.fetch.bind(globalThis), window.location.origin, lockFromServer)

    // A tab that missed the enrollment (no BroadcastChannel, or frozen in the background) asks the server after the
    // same idle time that locks an enrolled tab, instead of showing family data until its next API request.
    async function checkServerLock() {
        if (!auth.user) {
            return
        }
        try {
            const result = await fetch("/api/me", {headers: {Accept: "application/json"}})
            if (result.ok && ((await result.json()) as {appLock?: boolean}).appLock) {
                lockFromServer()
            }
        } catch {
            // Offline: the next API request answers 423 if the session is locked.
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
            if (result.status === 400) {
                // The server has no app lock for this session any more (disabled in another tab).
                apply("disabled")
            } else if (result.status === 401 || result.status === 423) {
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
            if (active()) {
                lock()
            } else {
                void checkServerLock()
            }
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
    function renewWhenVisible() {
        if (!document.hidden) {
            void renew()
        }
    }
    window.addEventListener("focus", renewWhenVisible)
    window.addEventListener("online", renewWhenVisible)
    window.setInterval(renewWhenVisible, 60_000)
})
