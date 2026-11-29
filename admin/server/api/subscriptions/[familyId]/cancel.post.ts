// Cancel at the end of the paid period.
import {defineEventHandler} from "h3"
import {routeUuid} from "../../../utils/store"
import {cancelSubscription} from "../../../utils/subscriptions"

export default defineEventHandler((event) => cancelSubscription(event, routeUuid(event, "familyId")))
