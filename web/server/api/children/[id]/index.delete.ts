// Delete a child together with its devices, usage, commands, events, requests and notifications.
import {requireAuth} from "../../../domain/auth/session"
import {requireChild} from "../../../domain/children/access"
import {deleteChildEntry} from "../../../domain/children/manage"

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const child = await requireChild(event, context.family._id)
    await deleteChildEntry(context, child)
    return {ok: true}
})
