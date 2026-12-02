// Reactivate a subscription whose downgrade to Free is scheduled, so it renews again.
import {requireOwner} from "../../domain/auth/session"
import {reactivateSubscription} from "../../domain/billing/stripe"
import {serializeFamily} from "../../domain/family/serialize"
import {getFamily} from "../../data/records"

export default defineEventHandler(async (event) => {
    const {family} = await requireOwner(event)
    await reactivateSubscription(family)
    return serializeFamily((await getFamily(family._id)) ?? family)
})
