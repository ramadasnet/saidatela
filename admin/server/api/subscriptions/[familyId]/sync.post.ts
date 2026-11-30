// Re-apply the live Creem subscription.
import {defineEventHandler} from "h3"
import {routeUuid} from "../../../utils/store"
import {syncSubscription} from "../../../utils/subscriptions"

export default defineEventHandler((event) => syncSubscription(event, routeUuid(event, "familyId")))
