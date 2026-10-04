// Read and update the signed-in parent's account preferences.
import type {AccountSummary} from "~~/shared/types/api"
import type {UserDocument} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {deleteMcpSessions, setMcpEnabled as setMcpEnabledRow} from "../../data/records"
import {getSettings} from "../../utils/settings"
import logger from "../../utils/logger"

// MCP is opt-in. A missing preference is disabled.
export function isMcpEnabled(user: Pick<UserDocument, "preferences">): boolean {
    return user.preferences?.mcpEnabled === true
}

// Public account payload, including the MCP endpoint the parent can give an assistant.
export function serializeAccount(user: Doc<UserDocument>): AccountSummary {
    return {
        id: user._id,
        email: user.email,
        displayName: user.displayName,
        mcpEnabled: isMcpEnabled(user),
        mcpEndpoint: `${getSettings().app.url}/api/mcp`
    }
}

// Persist the MCP toggle and return the updated account.
export async function setMcpEnabled(user: Doc<UserDocument>, mcpEnabled: boolean): Promise<AccountSummary> {
    const now = new Date()
    if (!mcpEnabled) {
        await setMcpEnabledRow(user._id, false, now)
        const removed = await deleteMcpSessions(user._id)
        logger.info("Account.preferences", `User ${user._id}`, `MCP disabled, revoked ${removed} assistant sessions`)
    } else {
        await setMcpEnabledRow(user._id, true, now)
        logger.info("Account.preferences", `User ${user._id}`, "MCP enabled")
    }
    return serializeAccount({...user, preferences: {...user.preferences, mcpEnabled}, updatedAt: now})
}
