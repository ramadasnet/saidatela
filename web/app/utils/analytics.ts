// Umami pageview rules: which pages are reported and how much of each visit is sent.
// Pages that carry secret tokens in the URL (invites, login redirects, OAuth consent) or family data
// (the dashboard, whose titles include children's names) are never reported.
const untrackedPrefixes = ["/dashboard", "/invite", "/authorize", "/login"]

// True for public pages that may be reported (paths are compared case-insensitively, like the router).
export function isTrackedPath(path: string): boolean {
    const lower = path.toLowerCase()
    return !untrackedPrefixes.some((prefix) => lower === prefix || lower.startsWith(`${prefix}/`))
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
