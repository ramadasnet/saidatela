// Child asks for more time from the block screen when the allowance is exhausted.
import {z} from "zod"
import {requireDevice} from "../../domain/devices/auth"
import {createTimeRequest, serializeTimeRequests} from "../../domain/time-requests/requests"
import {enforceRateLimit} from "../../utils/rate-limit"
import {getSettings} from "../../utils/settings"

const bodySchema = z.object({minutes: z.number().int().positive()})

export default defineEventHandler(async (event) => {
    const {child, device, family} = await requireDevice(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    // Creating a request emails every parent: throttle per client IP and per child.
    enforceRateLimit(event, getSettings().rateLimit.timeRequest, "timeRequest", [`child:${child._id.toHexString()}`])
    const {request, created} = await createTimeRequest(family, child, device, body.minutes)
    const [summary] = await serializeTimeRequests([request])
    setResponseStatus(event, created ? 201 : 200)
    return summary
})
