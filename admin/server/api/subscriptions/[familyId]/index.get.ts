// Stored and live state of one subscription.
import {defineEventHandler} from "h3"
import {routeUuid} from "../../../utils/store"
import {getSubscriptionDetail} from "../../../utils/subscriptions"

export default defineEventHandler((event) => getSubscriptionDetail(routeUuid(event, "familyId")))
