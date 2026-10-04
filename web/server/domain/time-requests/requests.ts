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
import {recordEvent, recordEventOnce} from "../events/record"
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
    await expirePendingTimeRequests({childId, date}, date)
    return db.timeRequests.findOne({childId, date}, {sort: {createdAt: -1}}) as Promise<(TimeRequestDocument & {_id: ObjectId}) | null>
}

// Materialize elapsed requests as expired and release their unique pending-date reservation.
// Expiry is deterministic on read: a pending request is expired once its TTL passed or once the
// family day rolled over past its date, so no reader ever sees a stale "pending" row.
export async function expirePendingTimeRequests(scope: {familyId?: ObjectId; childId?: ObjectId; date?: string}, familyToday: string, now = new Date()): Promise<void> {
    const db = await collections()
    await db.timeRequests.updateMany({...scope, status: "pending", ...timeRequestExpiryClause(familyToday, now)}, {$set: {status: "expired" as TimeRequestStatus}, $unset: {pendingDate: ""}})
}

// Pending requests whose TTL passed, or whose family date is no longer today (including a date left
// in the future by a timezone change). `$ne` matches both sides; `$lt` would leave future dates
// pending and the decision loop would never exit.
export function timeRequestExpiryClause(familyToday: string, now: Date): {$or: Array<Record<string, unknown>>} {
    return {$or: [{expiresAt: {$lte: now}}, {date: {$ne: familyToday}}]}
}

// Pure decision planner for a click on a request: what should happen given the stored state.
// `decide` transitions pending to approved/denied, `expire` materializes the expiry, `repair`
// re-runs the (idempotent) approval side effects, `none` leaves the request alone.
export type TimeRequestAction = "decide" | "expire" | "repair" | "none"

export interface TimeRequestPlan {
    action: TimeRequestAction
    status?: TimeRequestStatus
    redirect: TimeRequestRedirect
}

// Decide what a decision click means for a request in its current state.
export function planTimeRequestDecision(request: Pick<TimeRequestDocument, "status" | "expiresAt" | "date">, decision: TimeRequestDecision, now: Date, familyToday: string): TimeRequestPlan {
    if (request.status === "approved") {
        return {action: "repair", redirect: "already-approved"}
    }
    if (request.status === "denied") {
        return {action: "none", redirect: "already-denied"}
    }
    if (request.status === "expired") {
        return {action: "none", redirect: "expired"}
    }
    // Expired by TTL, or decidable only on the day it was requested.
    if (request.expiresAt.getTime() <= now.getTime() || request.date !== familyToday) {
        return {action: "expire", redirect: "expired"}
    }
    const status: TimeRequestStatus = decision === "approve" ? "approved" : "denied"
    return {action: "decide", status, redirect: decision === "approve" ? "approved" : "denied"}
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
// clicking later only learns the outcome instead of changing it; a request that changed state
// underneath the click is re-read and re-planned so every click lands on a well known outcome.
export async function decideTimeRequest(request: TimeRequestDocument & {_id: ObjectId}, decision: TimeRequestDecision, decidedByUserId?: ObjectId): Promise<DecideOutcome> {
    const db = await collections()
    const now = new Date()
    const family = (await db.families.findOne({_id: request.familyId})) as (FamilyDocument & {_id: ObjectId}) | null
    // Extra time belongs to the requested day: requests are only decidable on their family day.
    const familyToday = family ? localDate(now, family.timezone) : request.date
    let current = request
    for (;;) {
        const plan = planTimeRequestDecision(current, decision, now, familyToday)
        if (plan.action === "expire") {
            const expired = await db.timeRequests.updateOne({_id: current._id, status: "pending", ...timeRequestExpiryClause(familyToday, now)}, {$set: {status: "expired" as TimeRequestStatus}, $unset: {pendingDate: ""}})
            if (expired.matchedCount > 0) {
                return {request: {...current, status: "expired" as TimeRequestStatus}, redirect: "expired", decidedNow: false}
            }
        } else if (plan.action === "decide") {
            const updated = await db.timeRequests.findOneAndUpdate(
                {_id: current._id, status: "pending", expiresAt: {$gt: now}, date: familyToday},
                {$set: {status: plan.status!, decidedAt: now, ...(decidedByUserId ? {decidedByUserId} : {})}, $unset: {pendingDate: ""}},
                {returnDocument: "after"}
            )
            if (updated) {
                const decided = updated as TimeRequestDocument & {_id: ObjectId}
                await afterDecision(decided, family, decision, decidedByUserId)
                return {request: decided, redirect: plan.redirect, decidedNow: true}
            }
        } else if (plan.action === "repair") {
            await completeApproval(current, family, await deciderLabel(decidedByUserId ?? current.decidedByUserId))
            return {request: current, redirect: plan.redirect, decidedNow: false}
        } else {
            return {request: current, redirect: plan.redirect, decidedNow: false}
        }
        // Someone else decided or expired the request concurrently: re-read and follow the new state.
        const fresh = (await db.timeRequests.findOne({_id: current._id})) as (TimeRequestDocument & {_id: ObjectId}) | null
        if (!fresh) {
            return {request: {...current, status: "expired" as TimeRequestStatus}, redirect: "expired", decidedNow: false}
        }
        current = fresh
    }
}

// Human readable label of who decided, for timeline events.
async function deciderLabel(decidedByUserId: ObjectId | undefined): Promise<string> {
    if (!decidedByUserId) {
        return "email link"
    }
    const db = await collections()
    const user = (await db.users.findOne({_id: decidedByUserId})) as (UserDocument & {_id: ObjectId}) | null
    return user ? user.displayName || user.email : "email link"
}

// Complete an approved request after a decision or a retry. Every side effect is idempotent by
// design: the usage-day grant is conditionally incremented by request id, the command per device
// carries a dedupe key, and the extra_time timeline event is written through its dedupe key. A
// retry therefore repairs a failed earlier attempt (including a crash between the grant and the
// event write) without ever granting or notifying twice.
async function completeApproval(request: TimeRequestDocument & {_id: ObjectId}, family: (FamilyDocument & {_id: ObjectId}) | null, by: string): Promise<boolean> {
    const db = await collections()
    const child = (await db.children.findOne({_id: request.childId})) as (ChildDocument & {_id: ObjectId}) | null
    if (!family || !child) {
        return false
    }
    const granted = await addTimeRequestExtraTime(family._id, child._id, request.date, request.minutes, request._id)
    await enqueueTimeRequestExtraTime(child._id, request.minutes, request._id)
    await recordEventOnce(family._id, child._id, {type: "extra_time", data: {minutes: request.minutes, by}, deviceId: request.deviceId}, `extra_time:${request._id.toHexString()}`)
    return granted
}

// Side effects of a fresh decision: extra time + timeline + notification on approve, and always the
// decision timeline event and notification.
async function afterDecision(request: TimeRequestDocument & {_id: ObjectId}, family: (FamilyDocument & {_id: ObjectId}) | null, decision: TimeRequestDecision, decidedByUserId?: ObjectId): Promise<void> {
    const db = await collections()
    const [child, decider] = await Promise.all([
        db.children.findOne({_id: request.childId}) as Promise<(ChildDocument & {_id: ObjectId}) | null>,
        decidedByUserId ? (db.users.findOne({_id: decidedByUserId}) as Promise<(UserDocument & {_id: ObjectId}) | null>) : Promise.resolve(null)
    ])
    const by = decider ? decider.displayName || decider.email : "email link"
    const childName = child?.name ?? "The child"
    if (decision === "approve") {
        await completeApproval(request, family, by)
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
