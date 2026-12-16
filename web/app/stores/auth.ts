// Store the authenticated parent and expose logout behavior to the app shell.
import {defineStore} from "pinia"
import type {SessionUser} from "~~/shared/types/api"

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
            const registration = await navigator.serviceWorker?.getRegistration("/dashboard").catch(() => undefined)
            const subscription = await registration?.pushManager?.getSubscription().catch(() => null)
            await api("/api/auth/logout", {method: "POST", body: {pushEndpoint: subscription?.endpoint}})
            await subscription?.unsubscribe().catch(() => false)
            this.setUser(null)
            this.appLockEnabled = false
            await navigateTo(redirect)
        }
    }
})
