// Revoke all extra screen time for today and notify the child's devices.
import {requireAuth} from "../../../domain/auth/session"
import {requireChild} from "../../../domain/children/access"
import {revokeExtraTime} from "../../../domain/children/manage"

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const child = await requireChild(event, context.family._id)
    return revokeExtraTime(event, context, child)
})
