// Grant, extend or end the complimentary promo plan.
import {defineEventHandler} from "h3"
import {routeUuid} from "../../../utils/store"
import {updatePromo} from "../../../utils/subscriptions"

export default defineEventHandler((event) => updatePromo(event, routeUuid(event, "familyId")))
