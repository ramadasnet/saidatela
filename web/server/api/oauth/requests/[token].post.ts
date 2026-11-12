// Approve or deny a pending MCP consent request and return the client redirect to follow.
import {z} from "zod"
import {requireAuth} from "../../../domain/auth/session"
import {decideAuthorization} from "../../../domain/mcp/oauth"

const bodySchema = z.object({approve: z.boolean()})

export default defineEventHandler(async (event) => {
    const {user, family} = await requireAuth(event)
    const {approve} = await readValidatedBody(event, bodySchema.parse)
    return decideAuthorization(getRouterParam(event, "token") ?? "", user, family, approve)
})
