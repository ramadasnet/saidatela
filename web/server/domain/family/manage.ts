// Family settings and membership changes shared by the parent API routes and the MCP tools.
import type {FamilySummary} from "~~/shared/types/api"
import type {TimelineRetentionDays} from "~~/shared/types/domain"
import {deleteFamilyInvite, setAiAdvice, updateFamily} from "../../data/records"
import {generateOpaqueToken} from "../../utils/codes"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"
import {isAiConfigured} from "../ai/recommendations"
import type {AuthContext} from "../auth/session"
import {isMailConfigured, sendMail} from "../mail/send"
import {inviteEmail} from "../mail/templates"
import {createInvite} from "./account"
import {assertAiAdvice, assertTimelineRetention} from "./entitlement"
import {serializeFamily} from "./serialize"
import {currentLocale, localizedError} from "../../utils/i18n"

// Update the family name, timezone, timeline retention and/or the AI advice toggle and return the updated summary.
export async function updateFamilyDetails(context: AuthContext, input: {name?: string; timezone?: string; timelineRetentionDays?: TimelineRetentionDays; aiAdvice?: boolean}): Promise<FamilySummary> {
    const {family, user} = context
    const {aiAdvice, ...details} = input
    const now = new Date()
    if (details.timelineRetentionDays !== undefined) {
        assertTimelineRetention(family, details.timelineRetentionDays)
    }
    // Saving a toggle that is already on must not restart the inactivity period. Off is always written,
    // so retrying a failed opt-out finishes deleting the stored advice.
    const toggleAdvice = aiAdvice === false || (aiAdvice === true && !family.aiAdviceEnabled)
    if (toggleAdvice && aiAdvice) {
        assertAiAdvice(family)
        if (!isAiConfigured()) {
            throw localizedError(503, "server.errors.aiNotConfigured")
        }
    }
    await updateFamily(family._id, {...details, updatedAt: now})
    // Refresh the shared context: batched MCP calls read context.family after this update (for
    // example a timezone change must reach a later grant_extra_time or get_screen_time).
    Object.assign(family, {...details, updatedAt: now})
    if (toggleAdvice) {
        await setAiAdvice(family._id, aiAdvice, now)
        Object.assign(family, {aiAdviceEnabled: aiAdvice, aiAdvicePendingSince: undefined})
    }
    logger.info("Family.update", `Family ${family._id}`, `User ${user._id}`, Object.keys(input).join(", "))
    return serializeFamily(family)
}

// Invite another parent by email. The link is returned so it can be shared manually when
// outbound mail is not configured.
export async function inviteParent(context: AuthContext, email: string): Promise<{family: FamilySummary; link?: string}> {
    const {family, user} = context
    const token = generateOpaqueToken(32)
    await createInvite(family, user._id, email, token)
    const link = `${getSettings().app.url}/invite?token=${encodeURIComponent(token)}`
    if (isMailConfigured()) {
        await sendMail({to: email, sender: "noreply", ...inviteEmail(link, user.displayName || user.email, family.name, currentLocale())})
    }
    return {family: await serializeFamily(family), link: isMailConfigured() ? undefined : link}
}

// Cancel a pending invitation of the family.
export async function cancelFamilyInvite(context: AuthContext, inviteId: string): Promise<void> {
    const deleted = await deleteFamilyInvite(inviteId, context.family._id)
    if (!deleted) {
        throw localizedError(404, "server.errors.inviteNotFound")
    }
}
