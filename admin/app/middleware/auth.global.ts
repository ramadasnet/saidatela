import type {SessionResponse} from "../../shared/contracts"

/** Checks the admin session once per page load and keeps signed-out visitors on /login. */
export default defineNuxtRouteMiddleware(async (to) => {
    const session = useAdminSession()
    if (session.value === undefined) {
        try {
            session.value = (await useRequestFetch()<SessionResponse>("/api/session")).admin
        } catch {
            // A failing session check shows the error page instead of bouncing between / and /login.
            throw createError({statusCode: 503, statusMessage: "The admin session could not be checked. Please retry in a moment.", fatal: true})
        }
    }
    if (!session.value && to.path !== "/login") return navigateTo("/login")
    if (session.value && to.path === "/login") return navigateTo("/")
})
