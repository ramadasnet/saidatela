// Grant extra screen time for today and notify the child's devices.
import {z} from "zod"
import {localDate} from "~~/shared/time"
import {requireAuth} from "../../../domain/auth/session"
import {requireChild} from "../../../domain/children/access"
import {serializeChild} from "../../../domain/children/serialize"
import {enqueueForChild} from "../../../domain/devices/commands"
import {recordEvent} from "../../../domain/events/record"
import {addExtraTime} from "../../../domain/usage/usage"
import logger from "../../../utils/logger"
import {getSettings} from "../../../utils/settings"

const bodySchema = z.object({minutes: z.number().int().positive()})

export default defineEventHandler(async (event) => {
    const {family, user} = await requireAuth(event)
    const child = await requireChild(event, family._id)
    const body = await readValidatedBody(event, bodySchema.parse)
    const presets = getSettings().screenTime.extraTimePresets
    if (!presets.includes(body.minutes)) {
        throw createError({statusCode: 400, statusMessage: `Extra time must be one of ${presets.join(", ")} minutes`})
    }
    const today = localDate(new Date(), family.timezone)
    await addExtraTime(family._id, child._id, today, body.minutes)
    await recordEvent(family._id, child._id, {type: "extra_time", data: {minutes: body.minutes, by: user.displayName || user.email}})
    logger.info("Children.extraTime", `Child ${child._id.toHexString()}`, `User ${user._id.toHexString()}`, `${body.minutes} minutes`)
    event.waitUntil(enqueueForChild(child._id, "extra_time", {minutes: body.minutes}))
    return serializeChild(child, family)
})
