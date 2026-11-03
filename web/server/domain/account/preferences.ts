// Read and update the signed-in parent's account preferences.
import type {AccountSummary} from "~~/shared/types/api"
import type {FamilyDocument, UserDocument} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import type {Locale} from "~~/shared/i18n"
import {deleteMcpSessions, listUsersByFamily, setMcpEnabled as setMcpEnabledRow, setUserLocale} from "../../data/records"
import {getSettings} from "../../utils/settings"
import logger from "../../utils/logger"
import {planLimits} from "../family/entitlement"
import {localizedError} from "../../utils/i18n"

// MCP is opt-in. A missing preference is disabled.
export function isMcpEnabled(user: Pick<UserDocument, "preferences">): boolean {
    return user.preferences?.mcpEnabled === true
}

// Public account payload, including the MCP endpoint the parent can give an MCP client.
// `mcpAvailable` is the plan entitlement; `mcpEnabled` the opt-in switch.
export function serializeAccount(user: Doc<UserDocument>, family: Doc<FamilyDocument>): AccountSummary {
    return {
        id: user._id,
        email: user.email,
        displayName: user.displayName,
        mcpEnabled: isMcpEnabled(user),
        mcpAvailable: planLimits(family).mcp,
        mcpEndpoint: `${getSettings().app.url}/api/mcp`,
        locale: user.preferences?.locale
    }
}

// Persist the parent's language and return the updated user.
export async function setLocale(user: Doc<UserDocument>, locale: Locale): Promise<Doc<UserDocument>> {
    const now = new Date()
    if (user.preferences?.locale !== locale) {
        await setUserLocale(user._id, locale, now)
        logger.info("Account.preferences", `User ${user._id}`, `Language ${locale}`)
    }
    return {...user, preferences: {mcpEnabled: false, ...user.preferences, locale}, updatedAt: now}
}

// Persist the MCP toggle and return the updated account. Turning MCP on requires a plan that
// includes it; turning it off is always allowed so a downgraded family can still opt out.
export async function setMcpEnabled(user: Doc<UserDocument>, family: Doc<FamilyDocument>, mcpEnabled: boolean): Promise<AccountSummary> {
    if (mcpEnabled && !planLimits(family).mcp) {
        throw localizedError(403, "server.errors.mcpPlan")
    }
    const now = new Date()
    if (!mcpEnabled) {
        await setMcpEnabledRow(user._id, false, now)
        const removed = await deleteMcpSessions(user._id)
        logger.info("Account.preferences", `User ${user._id}`, `MCP disabled, revoked ${removed} assistant sessions`)
    } else {
        await setMcpEnabledRow(user._id, true, now)
        logger.info("Account.preferences", `User ${user._id}`, "MCP enabled")
    }
    return serializeAccount({...user, preferences: {...user.preferences, mcpEnabled}, updatedAt: now}, family)
}

// Turn MCP off for every parent of a family whose plan no longer includes it, the same way an
// individual opt-out does: the generation bump and the assistant session sweep make every existing
// assistant session unusable, so a later upgrade requires opting in and creating a new session.
export async function disableMcpForFamily(familyId: string): Promise<void> {
    const now = new Date()
    for (const user of await listUsersByFamily(familyId)) {
        if (!isMcpEnabled(user)) {
            continue
        }
        await setMcpEnabledRow(user._id, false, now)
        const removed = await deleteMcpSessions(user._id)
        logger.info("Account.preferences", `User ${user._id}`, `MCP disabled with the plan, revoked ${removed} assistant sessions`)
    }
}
