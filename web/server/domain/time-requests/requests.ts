// A child asks for more time from the block screen; parents decide once via email links or dashboard.
import type {ObjectId} from "mongodb"
import type {TimeRequestSummary} from "~~/shared/types/api"
import type {ChildDocument, DeviceDocument, FamilyDocument, TimeRequestDocument, TimeRequestStatus, UserDocument} from "~~/shared/types/domain"
import {localDate} from "~~/shared/time"
import {collections} from "../../data/collections"
import {generateOpaqueToken, hashSecret} from "../../utils/codes"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"
import {enqueueTimeRequestExtraTime} from "../devices/commands"
import {recordEvent} from "../events/record"
import {sendMail} from "../mail/send"
import {timeRequestEmail, type TimeRequestRedirect} from "../mail/templates"
import {addNotification} from "../notifications/notify"
import {addTimeRequestExtraTime} from "../usage/usage"

export type TimeRequestDecision = "approve" | "deny"

// One-click links sent by email. No session is required: possession of the token authorizes the decision.
export function timeRequestLinks(token: string): {approveUrl: string; denyUrl: string} {
    const base = getSettings().app.url
    return {
        approveUrl: `${base}/api/time-requests/verify?token=${encodeURIComponent(token)}&decision=approve`,
        denyUrl: `${base}/api/time-requests/verify?token=${encodeURIComponent(token)}&decision=deny`
    }
}

// Latest request of a child for a local date (used to avoid duplicates and for the child polling).
export async function currentTimeRequest(childId: ObjectId, date: string): Promise<(TimeRequestDocument & {_id: ObjectId}) | null> {
    const db = await collections()
    await expirePendingTimeRequests(childId, date)
    return db.timeRequests.findOne({childId, date}, {sort: {createdAt: -1}}) as Promise<(TimeRequestDocument & {_id: ObjectId}) | null>
}

// Materialize elapsed requests as expired and release their unique pending-date reservation.
export async function expirePendingTimeRequests(childId: ObjectId, date: string, now = new Date()): Promise<void> {
    const db = await collections()
    await db.timeRequests.updateMany({childId, date, status: "pending", expiresAt: {$lte: now}}, {$set: {status: "expired" as TimeRequestStatus}, $unset: {pendingDate: ""}})
}

// Create a pending request (or reuse the pending one) and email every parent of the family.
export async function createTimeRequest(
    family: FamilyDocument & {_id: ObjectId},
    child: ChildDocument & {_id: ObjectId},
    device: DeviceDocument & {_id: ObjectId},
    minutes: number
): Promise<{request: TimeRequestDocument & {_id: ObjectId}; token: string | null; created: boolean}> {
    const presets = getSettings().screenTime.extraTimePresets
    if (!presets.includes(minutes)) {
        throw createError({statusCode: 400, statusMessage: `Extra time must be one of ${presets.join(", ")} minutes`})
    }
    const today = localDate(new Date(), family.timezone)
    const db = await collections()
    let request: TimeRequestDocument & {_id: ObjectId}
    let token: string
    // The sparse unique {childId, pendingDate} index makes this safe across concurrently running
    // API processes. A duplicate-key loser returns the winner rather than sending another email.
    for (;;) {
        const existing = await currentTimeRequest(child._id, today)
        if (existing?.status === "pending") {
            return {request: existing, token: null, created: false}
        }
        token = generateOpaqueToken(32)
        const now = new Date()
        const expiryMinutes = getSettings().screenTime.timeRequestExpiryMinutes
        const document: TimeRequestDocument = {
            familyId: family._id,
            childId: child._id,
            deviceId: device._id,
            date: today,
            minutes,
            status: "pending",
            pendingDate: today,
            tokenHash: hashSecret(token),
            createdAt: now,
            expiresAt: new Date(now.getTime() + expiryMinutes * 60 * 1000)
        }
        try {
            const result = await db.timeRequests.insertOne(document)
            request = {...document, _id: result.insertedId} as TimeRequestDocument & {_id: ObjectId}
            break
        } catch (error: unknown) {
            if (!(error && typeof error === "object" && "code" in error && error.code === 11000)) {
                throw error
            }
            const winner = await db.timeRequests.findOne({childId: child._id, pendingDate: today})
            if (winner) {
                return {request: winner as TimeRequestDocument & {_id: ObjectId}, token: null, created: false}
            }
        }
    }
    logger.info("TimeRequests.create", `Child ${child._id.toHexString()}`, `${minutes} minutes`)
    await recordEvent(family._id, child._id, {type: "time_requested", data: {minutes, deviceId: device._id.toHexString(), deviceName: device.name}, deviceId: device._id})
    await addNotification(family._id, {type: "time_requested", title: "Extra time requested", message: `${child.name} asks for ${minutes} more minutes`, childId: child._id, deviceId: device._id})
    await emailParents(family, child, device, request, token)
    return {request, token, created: true}
}

// Send the approve/deny links to every parent account of the family.
async function emailParents(family: FamilyDocument & {_id: ObjectId}, child: ChildDocument & {_id: ObjectId}, device: DeviceDocument & {_id: ObjectId}, request: TimeRequestDocument & {_id: ObjectId}, token: string): Promise<void> {
    const db = await collections()
    const parents = (await db.users.find({familyId: family._id}).project<{email: string}>({email: 1}).toArray()) as Pick<UserDocument, "email">[]
    if (!parents.length) {
        return
    }
    const {approveUrl, denyUrl} = timeRequestLinks(token)
    const expiryMinutes = getSettings().screenTime.timeRequestExpiryMinutes
    const email = timeRequestEmail(child.name, device.name, request.minutes, approveUrl, denyUrl, expiryMinutes)
    await Promise.all(parents.map((parent) => sendMail({to: parent.email, ...email}).catch((error) => logger.warn("TimeRequests.email", `To ${parent.email}`, String(error)))))
}

export interface DecideOutcome {
    request: TimeRequestDocument & {_id: ObjectId}
    redirect: TimeRequestRedirect
    decidedNow: boolean
}

// Decide a request exactly once. The atomic filter on `pending` guarantees the second parent
// clicking later only learns the outcome instead of changing it.
export async function decideTimeRequest(request: TimeRequestDocument & {_id: ObjectId}, decision: TimeRequestDecision, decidedByUserId?: ObjectId): Promise<DecideOutcome> {
    const db = await collections()
    const now = new Date()
    if (request.status === "approved") {
        await completeApproval(request)
        return {request, redirect: "already-approved", decidedNow: false}
    }
    if (request.status === "denied") {
        return {request, redirect: "already-denied", decidedNow: false}
    }
    if (request.status === "expired" || request.expiresAt.getTime() <= now.getTime()) {
        if (request.status === "pending") {
            const expired = await db.timeRequests.updateOne({_id: request._id, status: "pending", expiresAt: {$lte: now}}, {$set: {status: "expired" as TimeRequestStatus}, $unset: {pendingDate: ""}})
            if (expired.matchedCount === 0) {
                const fresh = (await db.timeRequests.findOne({_id: request._id})) as (TimeRequestDocument & {_id: ObjectId}) | null
                if (fresh?.status === "approved") {
                    await completeApproval(fresh)
                    return {request: fresh, redirect: "already-approved", decidedNow: false}
                }
                if (fresh?.status === "denied") return {request: fresh, redirect: "already-denied", decidedNow: false}
            }
            request = {...request, status: "expired"}
        }
        return {request, redirect: "expired", decidedNow: false}
    }
    const next: TimeRequestStatus = decision === "approve" ? "approved" : "denied"
    // Expire requests whose family day already rolled over: extra time belongs to the requested day.
    const family = (await db.families.findOne({_id: request.familyId})) as (FamilyDocument & {_id: ObjectId}) | null
    if (family && localDate(now, family.timezone) !== request.date) {
        const expired = await db.timeRequests.updateOne({_id: request._id, status: "pending"}, {$set: {status: "expired" as TimeRequestStatus}, $unset: {pendingDate: ""}})
        if (expired.matchedCount === 0) {
            const fresh = (await db.timeRequests.findOne({_id: request._id})) as (TimeRequestDocument & {_id: ObjectId}) | null
            if (fresh?.status === "approved") {
                await completeApproval(fresh)
                return {request: fresh, redirect: "already-approved", decidedNow: false}
            }
            if (fresh?.status === "denied") return {request: fresh, redirect: "already-denied", decidedNow: false}
        }
        return {request: {...request, status: "expired" as TimeRequestStatus}, redirect: "expired", decidedNow: false}
    }
    const updated = await db.timeRequests.findOneAndUpdate(
        {_id: request._id, status: "pending", expiresAt: {$gt: now}},
        {$set: {status: next, decidedAt: now, ...(decidedByUserId ? {decidedByUserId} : {})}, $unset: {pendingDate: ""}},
        {returnDocument: "after"}
    )
    if (!updated) {
        await expirePendingTimeRequests(request.childId, request.date, now)
        const fresh = (await db.timeRequests.findOne({_id: request._id})) as (TimeRequestDocument & {_id: ObjectId}) | null
        const status = fresh?.status ?? next
        if (status === "approved" && fresh) {
            await completeApproval(fresh)
        }
        return {request: fresh ?? {...request, status: next}, redirect: status === "approved" ? "already-approved" : status === "denied" ? "already-denied" : "expired", decidedNow: false}
    }
    const decided = updated as TimeRequestDocument & {_id: ObjectId}
    await afterDecision(decided, family, decision, decidedByUserId)
    return {request: decided, redirect: decision === "approve" ? "approved" : "denied", decidedNow: true}
}

// Complete an approved request after a retry or recovery. Its usage-day grant is conditionally
// incremented by request id, so concurrent callers and failures cannot double the allowance.
async function completeApproval(request: TimeRequestDocument & {_id: ObjectId}): Promise<boolean> {
    const db = await collections()
    const [family, child] = await Promise.all([db.families.findOne({_id: request.familyId}) as Promise<(FamilyDocument & {_id: ObjectId}) | null>, db.children.findOne({_id: request.childId}) as Promise<(ChildDocument & {_id: ObjectId}) | null>])
    if (!family || !child) {
        return false
    }
    const granted = await addTimeRequestExtraTime(family._id, child._id, request.date, request.minutes, request._id)
    // This command also has a per-device unique request id, so a retry repairs delivery safely.
    await enqueueTimeRequestExtraTime(child._id, request.minutes, request._id)
    return granted
}

// Side effects of a fresh decision: extra time + timeline + notification on approve.
async function afterDecision(request: TimeRequestDocument & {_id: ObjectId}, family: (FamilyDocument & {_id: ObjectId}) | null, decision: TimeRequestDecision, decidedByUserId?: ObjectId): Promise<void> {
    const db = await collections()
    const [child, decider] = await Promise.all([
        db.children.findOne({_id: request.childId}) as Promise<(ChildDocument & {_id: ObjectId}) | null>,
        decidedByUserId ? (db.users.findOne({_id: decidedByUserId}) as Promise<(UserDocument & {_id: ObjectId}) | null>) : Promise.resolve(null)
    ])
    const by = decider ? decider.displayName || decider.email : "email link"
    const childName = child?.name ?? "The child"
    if (decision === "approve") {
        const granted = await completeApproval(request)
        if (family && child && granted) {
            await recordEvent(family._id, child._id, {type: "extra_time", data: {minutes: request.minutes, by}, deviceId: request.deviceId})
        }
    }
    if (family && child) {
        await recordEvent(family._id, child._id, {type: "time_request_decided", data: {minutes: request.minutes, decision, by}, deviceId: request.deviceId})
        await addNotification(family._id, {
            type: "time_request_decided",
            title: decision === "approve" ? "Extra time approved" : "Extra time denied",
            message: decision === "approve" ? `${childName} received ${request.minutes} more minutes (${by})` : `${childName}'s request for ${request.minutes} minutes was denied (${by})`,
            childId: child._id,
            deviceId: request.deviceId
        })
    }
    logger.info("TimeRequests.decide", `Request ${request._id.toHexString()}`, decision, by)
}

// Serialize requests with child and device names resolved.
export async function serializeTimeRequests(requests: (TimeRequestDocument & {_id: ObjectId})[]): Promise<TimeRequestSummary[]> {
    const db = await collections()
    const childIds = [...new Set(requests.map((request) => request.childId.toHexString()))]
    const deviceIds = [...new Set(requests.map((request) => request.deviceId.toHexString()))]
    const [children, devices] = await Promise.all([
        childIds.length
            ? db.children
                  .find({_id: {$in: requests.map((request) => request.childId)}})
                  .project<{_id: ObjectId; name: string}>({name: 1})
                  .toArray()
            : [],
        deviceIds.length
            ? db.devices
                  .find({_id: {$in: requests.map((request) => request.deviceId)}})
                  .project<{_id: ObjectId; name: string}>({name: 1})
                  .toArray()
            : []
    ])
    const childNames = new Map(children.map((child) => [child._id.toHexString(), child.name]))
    const deviceNames = new Map(devices.map((device) => [device._id.toHexString(), device.name]))
    return requests.map((request) => ({
        id: request._id.toHexString(),
        childId: request.childId.toHexString(),
        childName: childNames.get(request.childId.toHexString()),
        deviceId: request.deviceId.toHexString(),
        deviceName: deviceNames.get(request.deviceId.toHexString()),
        date: request.date,
        minutes: request.minutes,
        status: request.status,
        createdAt: request.createdAt.toISOString(),
        decidedAt: request.decidedAt?.toISOString()
    }))
}
