// Umami analytics (cookieless) for public pages plus dashboard sections (no IDs, names or titles).
// Automatic tracking is off: utils/analytics.ts decides what each pageview sends (the bare path of a public page,
// or the route pattern and a fixed title of a dashboard section) and which pages are never reported.
// The script itself only loads once a reported page is shown.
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
        const previousPath = lastPath
        lastPath = path
        if (state === "failed") return
        const payload = analyticsPageview({path, previousPath, title: document.title, referrer: document.referrer, origin: window.location.origin})
        if (!payload) return
        pending.push(payload)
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
