// Downgrade to Free at the end of the paid period by scheduling the Paddle cancellation.
import {requireOwner} from "../../domain/auth/session"
import {scheduleDowngrade} from "../../domain/billing/paddle"
import {serializeFamily} from "../../domain/family/serialize"
import {getFamily} from "../../data/records"

export default defineEventHandler(async (event) => {
    const {family} = await requireOwner(event)
    await scheduleDowngrade(family)
    return serializeFamily((await getFamily(family._id)) ?? family)
})
