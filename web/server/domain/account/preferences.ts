// Read and update the signed-in parent's account preferences.
import type {ObjectId} from "mongodb"
import type {AccountSummary} from "~~/shared/types/api"
import type {UserDocument} from "~~/shared/types/domain"
import {collections} from "../../data/collections"
import {getSettings} from "../../utils/settings"
import logger from "../../utils/logger"

// MCP is opt-in. A missing preference is disabled.
export function isMcpEnabled(user: Pick<UserDocument, "preferences">): boolean {
    return user.preferences?.mcpEnabled === true
}

// Public account payload, including the MCP endpoint the parent can give an assistant.
export function serializeAccount(user: UserDocument & {_id: ObjectId}): AccountSummary {
    return {
        id: user._id.toHexString(),
        email: user.email,
        displayName: user.displayName,
        mcpEnabled: isMcpEnabled(user),
        mcpEndpoint: `${getSettings().app.url}/api/mcp`
    }
}

// Persist the MCP toggle and return the updated account.
export async function setMcpEnabled(user: UserDocument & {_id: ObjectId}, mcpEnabled: boolean): Promise<AccountSummary> {
    const db = await collections()
    const now = new Date()
    if (!mcpEnabled) {
        await db.users.updateOne({_id: user._id}, {$set: {"preferences.mcpEnabled": false, updatedAt: now}, $inc: {"preferences.mcpGeneration": 1}})
        const removed = await db.sessions.deleteMany({userId: user._id, scope: "mcp"})
        logger.info("Account.preferences", `User ${user._id.toHexString()}`, `MCP disabled, revoked ${removed.deletedCount} assistant sessions`)
    } else {
        await db.users.updateOne({_id: user._id}, {$set: {"preferences.mcpEnabled": true, updatedAt: now}})
        logger.info("Account.preferences", `User ${user._id.toHexString()}`, "MCP enabled")
    }
    return serializeAccount({...user, preferences: {...user.preferences, mcpEnabled}, updatedAt: now})
}
