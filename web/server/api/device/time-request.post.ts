// Child asks for more time from the block screen when the allowance is exhausted.
import {z} from "zod"
import {requireDevice} from "../../domain/devices/auth"
import {createTimeRequest, serializeTimeRequests} from "../../domain/time-requests/requests"

const bodySchema = z.object({minutes: z.number().int().positive()})

export default defineEventHandler(async (event) => {
    const {child, device, family} = await requireDevice(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    const {request, created} = await createTimeRequest(family, child, device, body.minutes)
    const [summary] = await serializeTimeRequests([request])
    setResponseStatus(event, created ? 201 : 200)
    return summary
})
