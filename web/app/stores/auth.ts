// Store the authenticated parent and expose logout behavior to the app shell.
import {defineStore} from "pinia"
import type {SessionUser} from "~~/shared/types/api"

async function endSession(recovery = false) {
    const subscription = await currentPushSubscription()
    const result = await api<{ok: boolean; pushRecovery?: string}>("/api/auth/logout", {method: "POST", body: {pushEndpoint: subscription?.endpoint, recovery: recovery || undefined}})
    let resumePush = false
    try {
        if (result.pushRecovery) {
            localStorage.setItem(dashboardPushRecoveryKey, result.pushRecovery)
            resumePush = true
        }
        localStorage.removeItem(appLockPromptKey)
    } catch {}
    if (!resumePush) {
        await subscription?.unsubscribe().catch(() => false)
    }
}

// Central client-side session state.
export const useAuthStore = defineStore("auth", {
    state: () => ({
        user: null as SessionUser | null,
        appLockEnabled: false,
        loaded: false
    }),
    actions: {
        setUser(user: SessionUser | null) {
            this.user = user
            this.loaded = true
        },
        async logout(redirect = "/") {
            const {confirmLeave} = useUnsavedChanges()
            if (!(await confirmLeave())) {
                return
            }
            await endSession()
            this.setUser(null)
            this.appLockEnabled = false
            await navigateTo(redirect)
        },
        // The lock screen confirms discarding edits before signing out for recovery.
        async recoverWithEmail(target: string) {
            const recovering = useState("app-lock-recovering", () => false)
            recovering.value = true
            try {
                await endSession(true)
            } catch (error) {
                recovering.value = false
                throw error
            }
            window.location.replace(appRecoveryLoginPath(target))
        }
    }
})
