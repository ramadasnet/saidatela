// Today's foreground usage by app, summed across the child's devices.
import {localDate} from "~~/shared/time"
import {listTopAppUsage} from "../../../data/records"
import {requireAuth} from "../../../domain/auth/session"
import {requireChild} from "../../../domain/children/access"

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    const child = await requireChild(event, family._id)
    if (child.config.privacyMode) return []
    const today = localDate(new Date(), family.timezone)
    return listTopAppUsage(child._id, today, today)
})
