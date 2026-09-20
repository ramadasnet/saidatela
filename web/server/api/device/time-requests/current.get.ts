// Latest extra-time request of today for this device's child, so the block screen can show its status.
import {localDate} from "~~/shared/time"
import {requireDevice} from "../../../domain/devices/auth"
import {currentTimeRequest, serializeTimeRequests} from "../../../domain/time-requests/requests"

export default defineEventHandler(async (event) => {
    const {child, family} = await requireDevice(event)
    const today = localDate(new Date(), family.timezone)
    const request = await currentTimeRequest(child._id, today)
    if (!request) {
        return {request: null}
    }
    const [summary] = await serializeTimeRequests([request])
    return {request: summary}
})
