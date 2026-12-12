export function decodePushKey(publicKey: string) {
    return Uint8Array.from(atob(publicKey.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0))
}

export function usesPushKey(subscription: PushSubscription, publicKey: string) {
    const key = new Uint8Array(subscription.options.applicationServerKey ?? [])
    const current = decodePushKey(publicKey)
    return key.length === current.length && key.every((byte, index) => byte === current[index])
}

export async function syncPushSubscription(subscription: PushSubscription | null, status: {publicKey: string | null; subscribed: boolean}, permission: NotificationPermission, save: (body: PushSubscriptionJSON) => Promise<unknown>): Promise<boolean> {
    if (!subscription || !status.publicKey) return false
    if (status.subscribed) return true
    if (permission !== "granted" || !usesPushKey(subscription, status.publicKey)) return false
    await save(subscription.toJSON())
    return true
}
