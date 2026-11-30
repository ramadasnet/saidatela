/**
 * Provides `$api`: $fetch with the request cookies on the server, which sends the admin to /login on any 401.
 * Pass it to useFetch as `$fetch` and call it directly for mutations.
 */
export default defineNuxtPlugin((nuxtApp) => {
    const session = useAdminSession()
    // During SSR the browser's session cookie is forwarded to the internal API calls.
    const api = $fetch.create({
        headers: import.meta.server ? useRequestHeaders(["cookie"]) : undefined,
        onResponseError({response}) {
            if (response.status !== 401) return
            session.value = null
            nuxtApp.runWithContext(() => navigateTo("/login"))
        }
    })
    return {provide: {api}}
})
