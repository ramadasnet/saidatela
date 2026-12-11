// Umami analytics (cookieless) for public pages only; see utils/analytics.ts for what is excluded.
// Automatic tracking is off: each pageview sends the bare path (no query string or hash), only the origin of an
// external referrer, and no title when coming from an excluded page (its title could still be showing).
// The script itself only loads once a public page is shown.
type UmamiPayload = Record<string, unknown>
type UmamiTracker = {track: (payload: (props: UmamiPayload) => UmamiPayload) => unknown}

export default defineNuxtPlugin((nuxtApp) => {
    const {scriptUrl, websiteId} = useRuntimeConfig().public.umami
    if (!scriptUrl || !websiteId) return

    const router = useRouter()
    const pending: UmamiPayload[] = []
    let state: "idle" | "loading" | "ready" | "failed" = "idle"
    let lastPath: string | undefined

    const tracker = () => (window as Window & {umami?: UmamiTracker}).umami
    const flush = () => {
        const umami = tracker()
        if (!umami) return
        for (const payload of pending.splice(0)) umami.track((props) => ({...props, ...payload}))
    }
    const load = () => {
        state = "loading"
        const script = document.createElement("script")
        script.src = scriptUrl
        script.defer = true
        Object.assign(script.dataset, {websiteId, autoTrack: "false", excludeSearch: "true", excludeHash: "true"})
        script.addEventListener("load", () => {
            state = "ready"
            flush()
        })
        script.addEventListener("error", () => {
            state = "failed"
            pending.length = 0
        })
        document.head.appendChild(script)
    }

    const pageview = () => {
        const path = router.currentRoute.value.path
        if (path === lastPath) return
        const firstPage = lastPath === undefined
        const cameFromPublicPage = firstPage || isTrackedPath(lastPath!)
        lastPath = path
        if (!isTrackedPath(path) || state === "failed") return
        pending.push({
            url: path,
            title: cameFromPublicPage ? document.title : "",
            // document.referrer never changes during client-side navigation, so only the landing page gets it.
            referrer: firstPage ? analyticsReferrer(document.referrer, window.location.origin) : ""
        })
        if (state === "idle") load()
        else if (state === "ready") flush()
    }
    // Wait a tick so the head manager has written the new page title before it is read.
    const schedule = () => {
        setTimeout(pageview, 0)
    }

    // First load (error pages included), then every client-side navigation.
    nuxtApp.hook("app:suspense:resolve", schedule)
    nuxtApp.hook("page:finish", () => {
        if (!nuxtApp.isHydrating) schedule()
    })
})
