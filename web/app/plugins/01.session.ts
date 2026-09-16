// Load the parent session before route middleware runs, so protected pages can redirect to the login page.
import type {SessionUser} from "~~/shared/types/api"

export default defineNuxtPlugin(async () => {
    const auth = useAuthStore()
    const {data} = await useFetch<{user: SessionUser | null}>("/api/me", {key: "session"})
    auth.setUser(data.value?.user || null)
})
