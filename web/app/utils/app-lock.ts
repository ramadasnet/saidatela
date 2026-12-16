export const appLockEndpoint = "/api/auth/app-lock"
export const appLockPromptKey = "saidatela:app-lock-prompted"

export function appUnlockPath(redirect: string) {
    return `/dashboard/unlock?redirect=${encodeURIComponent(redirect)}`
}

export function appUnlockTarget(redirect: unknown) {
    return typeof redirect === "string" && /^\/(?!\/)/.test(redirect) && !/[\\\x00-\x20]/.test(redirect) && !redirect.startsWith("/dashboard/unlock") ? redirect : "/dashboard"
}
