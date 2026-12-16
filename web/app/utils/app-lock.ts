export const appLockEndpoint = "/api/auth/app-lock"
export const appLockPromptKey = "saidatela:app-lock-prompted"
// WebAuthn challenges expire on the server after 5 minutes, so prepared options are refreshed a minute earlier.
export const appLockOptionsLifetimeMs = 4 * 60_000

export function appLockOptionsStale(preparedAt: number, now = Date.now()) {
    return now - preparedAt >= appLockOptionsLifetimeMs
}

// The API only answers 423 when the session's app lock is engaged, so any 423 from our own API means "locked".
export function isAppLockedResponse(status: number, url: string, origin: string) {
    return status === 423 && url.startsWith(`${origin}/api/`)
}

export function observeAppLockedResponses(fetch: typeof globalThis.fetch, origin: string, onLocked: () => void): typeof globalThis.fetch {
    return async (input, init) => {
        const response = await fetch(input, init)
        if (isAppLockedResponse(response.status, response.url, origin)) {
            onLocked()
        }
        return response
    }
}

export function appUnlockPath(redirect: string) {
    return `/dashboard/unlock?redirect=${encodeURIComponent(redirect)}`
}

export function appUnlockTarget(redirect: unknown) {
    return typeof redirect === "string" && /^\/(?!\/)/.test(redirect) && !/[\\\x00-\x20]/.test(redirect) && !redirect.startsWith("/dashboard/unlock") ? redirect : "/dashboard"
}
