import {expect, mock, test} from "bun:test"
import {syncPushSubscription} from "../app/utils/dashboard-push"

test("restores a rotated subscription with granted permission and the current VAPID key", async () => {
    const body = {endpoint: "https://fcm.googleapis.com/fcm/send/rotated", keys: {p256dh: "key", auth: "auth"}}
    const subscription = {
        endpoint: body.endpoint,
        expirationTime: null,
        options: {applicationServerKey: new Uint8Array([1, 2, 3]).buffer, userVisibleOnly: true},
        getKey: () => null,
        unsubscribe: async () => true,
        toJSON: () => body
    }
    const save = mock(async (_body: PushSubscriptionJSON) => undefined)
    const status = {publicKey: "AQID", subscribed: false}
    expect(await syncPushSubscription(subscription, status, "granted", save)).toBe(true)
    expect(save.mock.calls).toEqual([[body]])

    save.mockClear()
    expect(await syncPushSubscription(subscription, {...status, subscribed: true}, "granted", save)).toBe(true)
    expect(await syncPushSubscription(null, status, "granted", save)).toBe(false)
    expect(await syncPushSubscription(subscription, status, "denied", save)).toBe(false)
    expect(await syncPushSubscription(subscription, {...status, publicKey: null}, "granted", save)).toBe(false)
    expect(await syncPushSubscription(subscription, {...status, publicKey: "AgME"}, "granted", save)).toBe(false)
    expect(save).not.toHaveBeenCalled()
})
