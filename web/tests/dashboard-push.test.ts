import {expect, mock, test} from "bun:test"
import {isPushConflict, restoreRecoveredPush, syncPushSubscription} from "../app/utils/dashboard-push"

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
    // A stored subscription made with a rotated-out VAPID key cannot receive pushes, so it shows as off.
    expect(await syncPushSubscription(subscription, {publicKey: "AgME", subscribed: true}, "granted", save)).toBe(false)
    expect(save).not.toHaveBeenCalled()

    // An endpoint owned by another account on a shared browser shows as off instead of failing the card.
    const conflict = Object.assign(new Error("Conflict"), {statusCode: 409})
    expect(isPushConflict(conflict)).toBe(true)
    expect(isPushConflict(Object.assign(new Error("Unauthorized"), {statusCode: 401}))).toBe(false)
    save.mockImplementationOnce(async () => {
        throw conflict
    })
    expect(await syncPushSubscription(subscription, status, "granted", save)).toBe(false)
    const failure = Object.assign(new Error("Unauthorized"), {statusCode: 401})
    save.mockImplementationOnce(async () => {
        throw failure
    })
    await expect(syncPushSubscription(subscription, status, "granted", save)).rejects.toBe(failure)
})

test("recovery checks permission and account before restoring browser push", async () => {
    const body = {endpoint: "https://fcm.googleapis.com/fcm/send/recovered", keys: {p256dh: "key", auth: "auth"}}
    const subscription = {
        endpoint: body.endpoint,
        expirationTime: null,
        options: {applicationServerKey: new Uint8Array([1, 2, 3]).buffer, userVisibleOnly: true},
        getKey: () => null,
        unsubscribe: async () => true,
        toJSON: () => body
    }
    const getStatus = mock(async () => ({publicKey: "AQID", canRestore: true}))
    const getSubscription = mock(async (): Promise<PushSubscription | null> => subscription)
    const subscribe = mock(async (_options?: PushSubscriptionOptionsInit) => subscription)
    const getPushManager = mock(async () => ({getSubscription, subscribe}))
    const save = mock(async (_body: PushSubscriptionJSON) => undefined)
    const restore = (permission: NotificationPermission) => restoreRecoveredPush(permission, getStatus, getPushManager, save)

    expect(await restore("denied")).toBe(false)
    expect(await restore("default")).toBe(false)
    expect(getStatus).not.toHaveBeenCalled()
    getStatus.mockResolvedValueOnce({publicKey: "AQID", canRestore: false})
    expect(await restore("granted")).toBe(false)
    expect(getPushManager).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()

    expect(await restore("granted")).toBe(true)
    expect(subscribe).not.toHaveBeenCalled()
    expect(save.mock.calls).toEqual([[body]])

    getSubscription.mockResolvedValueOnce(null)
    expect(await restore("granted")).toBe(true)
    expect(subscribe.mock.calls).toEqual([[{userVisibleOnly: true, applicationServerKey: new Uint8Array([1, 2, 3])}]])
    expect(save.mock.calls).toEqual([[body], [body]])
})
