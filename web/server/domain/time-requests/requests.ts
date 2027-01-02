// A child asks for more time from the block screen; parents decide once via email links or dashboard.
import type {TimeRequestSummary} from "~~/shared/types/api"
import type {ChildDocument, DeviceDocument, FamilyDocument, TimeRequestDocument, TimeRequestStatus} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {localDate} from "~~/shared/time"
import {createId} from "../../data/ids"
import {
    childNames,
    decideTimeRequestRow,
    deviceNames,
    expirePendingTimeRequests as expirePendingRows,
    expireTimeRequest,
    findPendingTimeRequest,
    getChild,
    getFamily,
    getTimeRequest,
    getTimeRequestInFamily,
    getUser,
    insertTimeRequest,
    latestTimeRequest,
    listTimeRequests,
    listUsersByFamily
} from "../../data/records"
import {isUniqueViolation} from "../../data/sql"
import {generateOpaqueToken, hashSecret} from "../../utils/codes"
import logger from "../../utils/logger"
import {parseId} from "../../utils/object-id"
import {getSettings} from "../../utils/settings"
import type {AuthContext} from "../auth/session"
import {bonusesUsedUp, getBonusStatus} from "../children/bonuses"
import {enqueueTimeRequestExtraTime} from "../devices/commands"
import {currentChildConfig} from "../devices/state"
import {recordEvent, recordEventOnce} from "../events/record"
import {isDeviceEntitled} from "../family/entitlement"
import {sendMail} from "../mail/send"
import {timeRequestEmail, type TimeRequestRedirect} from "../mail/templates"
import {addNotification} from "../notifications/notify"
import {addTimeRequestExtraTime} from "../usage/usage"
import {localizedError, preferredLocale} from "../../utils/i18n"

export type TimeRequestDecision = "approve" | "deny"

// One-click links sent by email. No session is required: possession of the token authorizes the decision.
export function timeRequestLinks(token: string): {approveUrl: string; denyUrl: string} {
    const base = getSettings().app.url
    return {
        approveUrl: `${base}/api/time-requests/verify?token=${encodeURIComponent(token)}&decision=approve`,
        denyUrl: `${base}/api/time-requests/verify?token=${encodeURIComponent(token)}&decision=deny`
    }
}

// A pending request is stale when its TTL has passed or its date is not the family day.
// A less-than comparison on the date would leave a future date (after a timezone change) pending forever.
export function timeRequestExpiryClause(familyToday: string, now: Date): {expiresAtLte: Date; dateNot: string} {
    return {expiresAtLte: now, dateNot: familyToday}
}

// Latest request of a child for a local date (used to avoid duplicates and for the child polling).
export async function currentTimeRequest(childId: string, date: string): Promise<Doc<TimeRequestDocument> | null> {
    await expirePendingTimeRequests({childId, date}, date)
    return latestTimeRequest(childId, date)
}

// Materialize elapsed requests as expired and release their unique pending-date reservation.
// Expiry is deterministic on read: a pending request is expired once its TTL passed or once the
// family day rolled over past its date, so no reader ever sees a stale "pending" row.
export async function expirePendingTimeRequests(scope: {familyId?: string; childId?: string; date?: string}, familyToday: string, now = new Date()): Promise<void> {
    const clause = timeRequestExpiryClause(familyToday, now)
    await expirePendingRows(scope, clause.dateNot, clause.expiresAtLte)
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
export async function createTimeRequest(family: Doc<FamilyDocument>, child: Doc<ChildDocument>, device: Doc<DeviceDocument>, minutes: number): Promise<{request: Doc<TimeRequestDocument>; token: string | null; created: boolean}> {
    const presets = getSettings().screenTime.extraTimePresets
    if (!presets.includes(minutes)) {
        logger.warn("TimeRequests.create", `Device ${device._id}`, `Unsupported time preset: ${minutes} minutes`)
        throw localizedError(400, "server.errors.extraTimePreset", {presets: presets.join(", ")})
    }
    const today = localDate(new Date(), family.timezone)
    // A retry of a request already pending stays idempotent, even if the device lost plan coverage or the guardians turned requests off since.
    const pending = await currentTimeRequest(child._id, today)
    if (pending?.status === "pending") {
        return {request: pending, token: null, created: false}
    }
    if (!(await isDeviceEntitled(family, device._id))) {
        logger.warn("TimeRequests.create", `Device ${device._id}`, "Device is not covered by the plan")
        throw localizedError(403, "server.errors.deviceNotCovered")
    }
    // With time bonuses, the guardians may turn requests off altogether; otherwise a child who used every
    // time bonus of the week or month cannot ask for more time either.
    const bonuses = await getBonusStatus(child._id, await currentChildConfig(child, today), today)
    if (bonuses && !bonuses.timeRequests) {
        logger.warn("TimeRequests.create", `Device ${device._id}`, "Time requests are disabled")
        throw localizedError(409, "server.errors.timeRequestsDisabled")
    }
    if (bonusesUsedUp(bonuses)) {
        logger.warn("TimeRequests.create", `Device ${device._id}`, "Bonus period limit reached")
        throw localizedError(409, bonuses!.period === "week" ? "server.errors.timeRequestBonusesUsedUpWeek" : "server.errors.timeRequestBonusesUsedUpMonth")
    }
    let request: Doc<TimeRequestDocument>
    let token: string
    // The unique (child_id, pending_date) index makes this safe across concurrently running
    // API processes. A duplicate-key loser returns the winner rather than sending another email.
    for (;;) {
        const existing = await currentTimeRequest(child._id, today)
        if (existing?.status === "pending") {
            return {request: existing, token: null, created: false}
        }
        token = generateOpaqueToken(32)
        const now = new Date()
        const expiryMinutes = getSettings().screenTime.timeRequestExpiryMinutes
        const document: Doc<TimeRequestDocument> = {
            _id: createId(),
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
            await insertTimeRequest(document)
            request = document
            break
        } catch (error: unknown) {
            if (!isUniqueViolation(error)) {
                throw error
            }
            const winner = await findPendingTimeRequest(child._id, today)
            if (winner) {
                return {request: winner, token: null, created: false}
            }
        }
    }
    logger.info("TimeRequests.create", `Child ${child._id}`, `${minutes} minutes`)
    await recordEvent(family._id, child._id, {type: "time_requested", data: {minutes, deviceId: device._id, deviceName: device.name}, deviceId: device._id})
    await addNotification(family._id, {type: "time_requested", title: "server.notifications.timeRequested.title", message: "server.notifications.timeRequested.message", params: {child: child.name, minutes}, childId: child._id, deviceId: device._id})
    await emailParents(family, child, device, request, token)
    return {request, token, created: true}
}

// Send the approve/deny links to every parent account of the family.
async function emailParents(family: Doc<FamilyDocument>, child: Doc<ChildDocument>, device: Doc<DeviceDocument>, request: Doc<TimeRequestDocument>, token: string): Promise<void> {
    const parents = await listUsersByFamily(family._id)
    if (!parents.length) {
        return
    }
    const {approveUrl, denyUrl} = timeRequestLinks(token)
    const dashboardUrl = `${getSettings().app.url}/dashboard/children/${encodeURIComponent(child._id)}?tab=time`
    const expiryMinutes = getSettings().screenTime.timeRequestExpiryMinutes
    await Promise.all(
        parents.map((parent) =>
            sendMail({to: parent.email, sender: "noreply", ...timeRequestEmail(child.name, device.name, request.minutes, approveUrl, denyUrl, dashboardUrl, expiryMinutes, preferredLocale(parent.preferences?.locale))}).catch((error) =>
                logger.warn("TimeRequests.email", `To ${parent.email}`, String(error))
            )
        )
    )
}

export interface DecideOutcome {
    request: Doc<TimeRequestDocument>
    redirect: TimeRequestRedirect
    decidedNow: boolean
}

// Decide a request exactly once. The atomic filter on `pending` guarantees the second parent
// clicking later only learns the outcome instead of changing it; a request that changed state
// underneath the click is re-read and re-planned so every click lands on a well known outcome.
export async function decideTimeRequest(request: Doc<TimeRequestDocument>, decision: TimeRequestDecision, decidedByUserId?: string): Promise<DecideOutcome> {
    const now = new Date()
    const family = await getFamily(request.familyId)
    // Extra time belongs to the requested day: requests are only decidable on their family day.
    const familyToday = family ? localDate(now, family.timezone) : request.date
    let current = request
    for (;;) {
        const plan = planTimeRequestDecision(current, decision, now, familyToday)
        if (plan.action === "expire") {
            const clause = timeRequestExpiryClause(familyToday, now)
            const expired = await expireTimeRequest(current._id, clause.dateNot, clause.expiresAtLte)
            if (expired > 0) {
                return {request: {...current, status: "expired", pendingDate: undefined}, redirect: "expired", decidedNow: false}
            }
        } else if (plan.action === "decide") {
            const updated = await decideTimeRequestRow(current._id, plan.status!, decidedByUserId ?? null, familyToday, now)
            if (updated) {
                await afterDecision(updated, family, decision, decidedByUserId)
                return {request: updated, redirect: plan.redirect, decidedNow: true}
            }
        } else if (plan.action === "repair") {
            await completeApproval(current, family, await deciderLabel(decidedByUserId ?? current.decidedByUserId))
            return {request: current, redirect: plan.redirect, decidedNow: false}
        } else {
            return {request: current, redirect: plan.redirect, decidedNow: false}
        }
        // Someone else decided or expired the request concurrently: re-read and follow the new state.
        const fresh = await getTimeRequest(current._id)
        if (!fresh) {
            return {request: {...current, status: "expired", pendingDate: undefined}, redirect: "expired", decidedNow: false}
        }
        current = fresh
    }
}

// Human readable label of who decided, for timeline events.
async function deciderLabel(decidedByUserId: string | undefined): Promise<string> {
    if (!decidedByUserId) {
        return "email link"
    }
    const user = await getUser(decidedByUserId)
    return user ? user.displayName || user.email : "email link"
}

// Complete an approved request after a decision or a retry. Every side effect is idempotent by
// design: the usage-day grant is conditionally incremented by request id, the command per device
// carries a dedupe key, and the extra_time timeline event is written through its dedupe key. A
// retry therefore repairs a failed earlier attempt (including a crash between the grant and the
// event write) without ever granting or notifying twice.
async function completeApproval(request: Doc<TimeRequestDocument>, family: Doc<FamilyDocument> | null, by: string): Promise<boolean> {
    const child = await getChild(request.childId)
    if (!family || !child) {
        return false
    }
    const granted = await addTimeRequestExtraTime(family._id, child._id, request.date, request.minutes, request._id)
    await enqueueTimeRequestExtraTime(child._id, request.minutes, request._id)
    await recordEventOnce(family._id, child._id, {type: "extra_time", data: {minutes: request.minutes, by}, deviceId: request.deviceId}, `extra_time:${request._id}`)
    return granted
}

// Side effects of a fresh decision: extra time + timeline + notification on approve, and always the
// decision timeline event and notification.
async function afterDecision(request: Doc<TimeRequestDocument>, family: Doc<FamilyDocument> | null, decision: TimeRequestDecision, decidedByUserId?: string): Promise<void> {
    const [child, decider] = await Promise.all([getChild(request.childId), decidedByUserId ? getUser(decidedByUserId) : Promise.resolve(null)])
    const by = decider ? decider.displayName || decider.email : "email link"
    if (decision === "approve") {
        await completeApproval(request, family, by)
    }
    if (family && child) {
        await recordEvent(family._id, child._id, {type: "time_request_decided", data: {minutes: request.minutes, decision, by}, deviceId: request.deviceId})
        await addNotification(family._id, {
            type: "time_request_decided",
            title: decision === "approve" ? "server.notifications.timeApproved.title" : "server.notifications.timeDenied.title",
            message: `server.notifications.${decision === "approve" ? "timeApproved" : "timeDenied"}.${decider ? "message" : "messageViaLink"}`,
            params: {child: child.name, minutes: request.minutes, by},
            childId: child._id,
            deviceId: request.deviceId
        })
    }
    logger.info("TimeRequests.decide", `Request ${request._id}`, decision, by)
}

// Pending and recent requests of a family (optionally one child), with the deterministic expiry
// sweep on read so the listing never shows a stale "pending" row. Shared by the API route and MCP.
export async function listFamilyTimeRequests(context: AuthContext, filter: {childId?: string; pendingOnly?: boolean}): Promise<TimeRequestSummary[]> {
    await expirePendingTimeRequests({familyId: context.family._id}, localDate(new Date(), context.family.timezone))
    return serializeTimeRequests(await listTimeRequests({familyId: context.family._id, childId: filter.childId, status: filter.pendingOnly ? "pending" : undefined}, 50))
}

// Decide one request of the family exactly once, from the dashboard or an MCP tool.
export async function decideFamilyTimeRequest(context: AuthContext, requestId: string, decision: TimeRequestDecision): Promise<TimeRequestSummary> {
    const request = await getTimeRequestInFamily(parseId(requestId, "time request"), context.family._id)
    if (!request) {
        throw localizedError(404, "server.errors.requestNotFound")
    }
    const outcome = await decideTimeRequest(request, decision, context.user._id)
    const [summary] = await serializeTimeRequests([outcome.request])
    if (!outcome.decidedNow || !summary) {
        throw localizedError(409, outcome.redirect === "already-approved" ? "server.errors.requestAlreadyApproved" : outcome.redirect === "already-denied" ? "server.errors.requestAlreadyDenied" : "server.errors.requestExpired")
    }
    return summary
}

// Serialize requests with child and device names resolved.
export async function serializeTimeRequests(requests: Doc<TimeRequestDocument>[]): Promise<TimeRequestSummary[]> {
    const childIds = [...new Set(requests.map((request) => request.childId))]
    const deviceIds = [...new Set(requests.map((request) => request.deviceId))]
    const [children, devices] = await Promise.all([childNames(childIds), deviceNames(deviceIds)])
    const childNameById = new Map(children.map((child) => [child.id, child.name]))
    const deviceNameById = new Map(devices.map((device) => [device.id, device.name]))
    return requests.map((request) => ({
        id: request._id,
        childId: request.childId,
        childName: childNameById.get(request.childId),
        deviceId: request.deviceId,
        deviceName: deviceNameById.get(request.deviceId),
        date: request.date,
        minutes: request.minutes,
        status: request.status,
        createdAt: request.createdAt.toISOString(),
        decidedAt: request.decidedAt?.toISOString()
    }))
}
