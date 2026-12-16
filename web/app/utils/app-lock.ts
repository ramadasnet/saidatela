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

// App lock state shared between same-origin tabs. Messages carry only the state change, never credentials or tokens.
export type AppLockSignal = "enabled" | "disabled" | "locked" | "unlocked"
const appLockSignals: readonly AppLockSignal[] = ["enabled", "disabled", "locked", "unlocked"]
export const appLockChannelName = "saidatela:app-lock"

export function isAppLockSignal(value: unknown): value is AppLockSignal {
    return typeof value === "string" && appLockSignals.includes(value as AppLockSignal)
}

// How a tab's lock state follows a signal from another tab, or from the server (a 423 is "locked"). A tab that
// never saw the enrollment still locks: the server is the authority on whether the session has an app lock.
export function nextAppLockState(state: {enabled: boolean; obscured: boolean; signedIn: boolean}, signal: AppLockSignal) {
    switch (signal) {
        case "enabled":
            return {enabled: true, obscured: state.obscured}
        case "disabled":
            return {enabled: false, obscured: false}
        case "locked":
            return {enabled: true, obscured: state.obscured || state.signedIn}
        case "unlocked":
            return {enabled: true, obscured: false}
    }
}

let channel: BroadcastChannel | null | undefined

export function appLockChannel() {
    if (channel === undefined) {
        channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(appLockChannelName)
    }
    return channel
}

export function announceAppLock(signal: AppLockSignal) {
    try {
        appLockChannel()?.postMessage(signal)
    } catch {}
}

// Signing in again after leaving the app lock is limited to an email link (see the recovery cookie on the server).
export function appRecoveryLoginPath(target: string) {
    return `/login?recovery=1&redirect=${encodeURIComponent(target)}`
}
