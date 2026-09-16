// Update a child's name, color or any section of its configuration, then notify the child's devices.
import {z} from "zod"
import {collections} from "../../../data/collections"
import {requireAuth} from "../../../domain/auth/session"
import {requireChild} from "../../../domain/children/access"
import {applyConfigPatch, childConfigPatchSchema} from "../../../domain/children/config"
import {serializeChild} from "../../../domain/children/serialize"
import {enqueueForChild} from "../../../domain/devices/commands"
import {assertCustomSchedules} from "../../../domain/family/entitlement"
import logger from "../../../utils/logger"

const bodySchema = z.object({
    name: z.string().trim().min(1).max(60).optional(),
    color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
    config: childConfigPatchSchema.optional()
})

export default defineEventHandler(async (event) => {
    const {family, user} = await requireAuth(event)
    const child = await requireChild(event, family._id)
    const body = await readValidatedBody(event, bodySchema.parse)
    const config = body.config ? applyConfigPatch(child.config, body.config) : child.config
    if (body.config?.schedules) {
        assertCustomSchedules(family, config.schedules.length)
    }
    const now = new Date()
    const db = await collections()
    await db.children.updateOne({_id: child._id}, {$set: {...(body.name ? {name: body.name} : {}), ...(body.color ? {color: body.color} : {}), config, updatedAt: now}})
    logger.info("Children.update", `Child ${child._id.toHexString()}`, `User ${user._id.toHexString()}`, [...(body.name ? ["name"] : []), ...(body.color ? ["color"] : []), ...Object.keys(body.config ?? {})].join(", "))
    if (body.config) {
        event.waitUntil(enqueueForChild(child._id, "sync"))
    }
    return serializeChild({...child, name: body.name ?? child.name, color: body.color ?? child.color, config, updatedAt: now}, family)
})
