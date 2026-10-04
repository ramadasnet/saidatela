// Register a new child with the default screen time configuration.
import {z} from "zod"
import {defaultChildConfig} from "~~/shared/screen-time"
import {createId} from "../../data/ids"
import {insertChild} from "../../data/records"
import {requireAuth} from "../../domain/auth/session"
import {serializeChild} from "../../domain/children/serialize"
import {assertCanAddChild, enforceChildLimit} from "../../domain/family/entitlement"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"

const bodySchema = z.object({
    name: z.string().trim().min(1).max(60),
    color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .default("#2f5bea")
})

export default defineEventHandler(async (event) => {
    const {family, user} = await requireAuth(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    await assertCanAddChild(family)
    const screenTime = getSettings().screenTime
    const now = new Date()
    const child = {_id: createId(), familyId: family._id, name: body.name, color: body.color, config: defaultChildConfig(screenTime.defaultDailyLimitMinutes, screenTime.defaultWindow), createdAt: now, updatedAt: now}
    await insertChild(child)
    // The pre-check cannot see concurrent creates: re-check after the insert and roll back the
    // excess so the plan limit holds even under a race.
    await enforceChildLimit(family, child._id)
    logger.info("Children.create", `Child ${child._id}`, `Family ${family._id}`, `User ${user._id}`)
    setResponseStatus(event, 201)
    return serializeChild(child, family)
})
