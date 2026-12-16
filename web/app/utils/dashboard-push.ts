export const dashboardPushRecoveryKey = "saidatela:dashboard-push-recovery"

export function pendingDashboardPushRecovery() {
    try {
        return localStorage.getItem(dashboardPushRecoveryKey)
    } catch {
        return null
    }
}

export function decodePushKey(publicKey: string) {
    return Uint8Array.from(atob(publicKey.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0))
}

export function usesPushKey(subscription: PushSubscription, publicKey: string) {
    const key = new Uint8Array(subscription.options.applicationServerKey ?? [])
    const current = decodePushKey(publicKey)
    return key.length === current.length && key.every((byte, index) => byte === current[index])
}

// The server answers 409 when this browser's endpoint is stored for another account (a shared browser).
export function isPushConflict(error: unknown) {
    return Boolean(error && typeof error === "object" && "statusCode" in error && error.statusCode === 409)
}

// Whether pushes reach this browser for the signed-in guardian. A subscription made with an older VAPID key
// cannot receive pushes even when the server still stores it, so it shows as off and is replaced on enable.
export async function syncPushSubscription(subscription: PushSubscription | null, status: {publicKey: string | null; subscribed: boolean}, permission: NotificationPermission, save: (body: PushSubscriptionJSON) => Promise<unknown>): Promise<boolean> {
    if (!subscription || !status.publicKey || !usesPushKey(subscription, status.publicKey)) return false
    if (status.subscribed) return true
    if (permission !== "granted") return false
    try {
        await save(subscription.toJSON())
    } catch (error: unknown) {
        if (isPushConflict(error)) return false
        throw error
    }
    return true
}

export async function restoreRecoveredPush(
    permission: NotificationPermission,
    getStatus: () => Promise<{publicKey: string | null; canRestore: boolean}>,
    getPushManager: () => Promise<Pick<PushManager, "getSubscription" | "subscribe">>,
    save: (body: PushSubscriptionJSON) => Promise<unknown>
) {
    if (permission !== "granted") return false
    const {publicKey, canRestore} = await getStatus()
    if (!canRestore || !publicKey) return false
    const manager = await getPushManager()
    const existing = await manager.getSubscription()
    if (existing && !usesPushKey(existing, publicKey)) return false
    const subscription = existing ?? (await manager.subscribe({userVisibleOnly: true, applicationServerKey: decodePushKey(publicKey)}))
    await save(subscription.toJSON())
    return true
}

// This browser's dashboard push subscription, if any. Never registers the worker or asks for permission.
export async function currentPushSubscription() {
    const registration = await navigator.serviceWorker?.getRegistration("/dashboard").catch(() => undefined)
    return (await registration?.pushManager?.getSubscription().catch(() => null)) ?? null
}
