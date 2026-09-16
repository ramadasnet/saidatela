// Return one child with configuration, devices and today's usage.
import {requireAuth} from "../../../domain/auth/session"
import {requireChild} from "../../../domain/children/access"
import {serializeChild} from "../../../domain/children/serialize"

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    return serializeChild(await requireChild(event, family._id), family)
})
