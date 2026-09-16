// List the children of the family with devices and today's usage.
import {requireAuth} from "../../domain/auth/session"
import {serializeChildren} from "../../domain/children/serialize"

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    return serializeChildren(family)
})
