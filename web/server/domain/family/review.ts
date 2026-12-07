// App store review access: a reusable pairing code and reviewer email domains, both landing on one demo family.
import type {DeviceDocument, Platform, UserDocument} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {createId} from "../../data/ids"
import {getFamily, getUser, insertDevice, listChildren, listDeviceIds} from "../../data/records"
import {hashesMatch, hashSecret, normalizeShortCode} from "../../utils/codes"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"
import {deleteDeviceRecords} from "../children/remove"
import {planLimits} from "./entitlement"

// Shared guardian (the review family owner) for an email from a reviewer domain, otherwise null.
// Reviewers never get users of their own: every one of them signs in as that owner.
export async function reviewGuardian(email: string): Promise<Doc<UserDocument> | null> {
    const {familyId, emailDomains} = getSettings().review
    const domain = email.slice(email.lastIndexOf("@") + 1).toLowerCase()
    if (!familyId || !emailDomains.includes(domain)) {
        return null
    }
    const family = await getFamily(familyId)
    const owner = family ? await getUser(family.ownerUserId) : null
    if (owner?.familyId !== familyId) {
        logger.warn("Review.login", `Review family ${familyId} or its owner is missing`)
        return null
    }
    logger.info("Review.login", `${email} as user ${owner._id}`)
    return owner
}

// Pending device on the review family's first child when `code` is the review pairing code, otherwise null.
// The oldest devices of that child are removed first so the new one stays within the plan limit.
export async function createReviewDevice(code: string, input: {platform: Platform; name?: string; model?: string}): Promise<Doc<DeviceDocument> | null> {
    const {familyId, pairingCode} = getSettings().review
    if (!familyId || !pairingCode || !hashesMatch(hashSecret(code), hashSecret(normalizeShortCode(pairingCode)))) {
        return null
    }
    const family = await getFamily(familyId)
    const child = family ? (await listChildren(familyId))[0] : undefined
    if (!family || !child) {
        logger.warn("Review.pair", `Review family ${familyId} or its child is missing`)
        return null
    }
    const ids = await listDeviceIds(familyId, child._id)
    for (const id of ids.slice(0, Math.max(0, ids.length - planLimits(family).devicesPerChild + 1))) {
        await deleteDeviceRecords(id)
    }
    const now = new Date()
    const device: Doc<DeviceDocument> = {
        _id: createId(),
        familyId,
        childId: child._id,
        name: (input.name || input.model || input.platform).slice(0, 60),
        platform: input.platform,
        status: "pending",
        protection: {active: true, disabledAt: null, disabledBy: null, reactivateAt: null},
        apps: [],
        createdAt: now,
        updatedAt: now
    }
    await insertDevice(device)
    logger.info("Review.pair", `Device ${device._id}`, `Child ${child._id}`, input.platform)
    return device
}
