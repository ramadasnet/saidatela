// Require an authenticated session before entering dashboard pages.
export default defineNuxtRouteMiddleware((to) => {
    const auth = useAuthStore()
    if (auth.appLockEnabled && !auth.user) {
        return navigateTo(appUnlockPath(to.fullPath))
    }
    if (auth.loaded && !auth.user) {
        return navigateTo(`/login?redirect=${encodeURIComponent(to.fullPath)}`)
    }
})
