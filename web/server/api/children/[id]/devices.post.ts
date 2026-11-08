// Register a device for a child and return its pairing code and QR.
import {z} from "zod"
import {requireAuth} from "../../../domain/auth/session"
import {requireChild} from "../../../domain/children/access"
import {registerDevice} from "../../../domain/devices/manage"

const bodySchema = z.object({
    name: z.string().trim().min(1).max(60),
    platform: z.enum(["android", "ios", "windows", "macos"])
})

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const child = await requireChild(event, context.family._id)
    const body = await readValidatedBody(event, bodySchema.parse)
    const device = await registerDevice(context, child, body)
    setResponseStatus(event, 201)
    return device
})
