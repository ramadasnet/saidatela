// Store the authenticated parent and expose logout behavior to the app shell.
import {defineStore} from "pinia"
import type {SessionUser} from "~~/shared/types/api"

async function endSession(recovery = false) {
    const subscription = await currentPushSubscription()
    await api("/api/auth/logout", {method: "POST", body: {pushEndpoint: subscription?.endpoint, recovery: recovery || undefined}})
    await subscription?.unsubscribe().catch(() => false)
    try {
        localStorage.removeItem(appLockPromptKey)
    } catch {}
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
        // Only called once the guardian confirmed on the lock screen that unsaved edits are discarded and push
        // alerts end on this device. The server then allows only an email link to sign in again here.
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
