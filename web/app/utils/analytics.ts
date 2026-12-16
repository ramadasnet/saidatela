// Umami pageview rules: which pages are reported and how much of each visit is sent.
// Public pages plus dashboard sections (no IDs, names or titles). Pages that carry secret tokens in the URL
// (invites, login redirects, OAuth consent) are never reported. Dashboard pages are reported only as their
// route pattern with a fixed title, because their URLs hold IDs and their titles include children's names.
const untrackedPrefixes = ["/invite", "/authorize", "/login"]

// Fixed title of every dashboard route pattern; anything else under /dashboard is reported as "/dashboard/[other]".
const dashboardSections: Record<string, string> = {
    "/dashboard": "Dashboard",
    "/dashboard/account": "Dashboard – Account",
    "/dashboard/app-settings": "Dashboard – App settings",
    "/dashboard/children/[id]": "Dashboard – Child",
    "/dashboard/family": "Dashboard – Family",
    "/dashboard/map": "Dashboard – Map",
    "/dashboard/notifications": "Dashboard – Notifications",
    "/dashboard/timeline": "Dashboard – Timeline"
}

export type AnalyticsPageview = {url: string; title: string; referrer: string}

// Paths are compared case-insensitively and without trailing slashes, like the router.
const normalize = (path: string) => path.toLowerCase().replace(/\/+$/, "")
const isUnder = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`)

// True for public pages, whose own path and title may be reported.
export function isPublicPath(path: string): boolean {
    const lower = normalize(path)
    return !["/dashboard", ...untrackedPrefixes].some((prefix) => isUnder(lower, prefix))
}

// The route pattern and fixed title reported for a dashboard page, never its real path or title. Undefined outside the dashboard.
export function dashboardSection(path: string): {url: string; title: string} | undefined {
    const lower = normalize(path)
    if (!isUnder(lower, "/dashboard")) return undefined
    const url = /^\/dashboard\/children\/[^/]+$/.test(lower) ? "/dashboard/children/[id]" : lower
    const title = dashboardSections[url]
    return title ? {url, title} : {url: "/dashboard/[other]", title: "Dashboard – Other"}
}

// Only the origin of an external referrer is kept. Same-site referrers can hold tokens, so they are dropped.
export function analyticsReferrer(referrer: string, origin: string): string {
    try {
        const url = new URL(referrer)
        return url.origin === origin ? "" : `${url.origin}/`
    } catch {
        return ""
    }
}

// What Umami receives for a page, or undefined if the page is never reported. previousPath is undefined on the landing page.
// Public pages send the bare path, and their title only when reached from another public page (an excluded page's
// title could still be showing). Dashboard pages send their section and no referrer. document.referrer never changes
// during client-side navigation, so only a public landing page reports one.
export function analyticsPageview(page: {path: string; previousPath?: string; title: string; referrer: string; origin: string}): AnalyticsPageview | undefined {
    const section = dashboardSection(page.path)
    if (section) return {...section, referrer: ""}
    if (!isPublicPath(page.path)) return undefined
    const landing = page.previousPath === undefined
    return {
        url: page.path,
        title: landing || isPublicPath(page.previousPath!) ? page.title : "",
        referrer: landing ? analyticsReferrer(page.referrer, page.origin) : ""
    }
}
