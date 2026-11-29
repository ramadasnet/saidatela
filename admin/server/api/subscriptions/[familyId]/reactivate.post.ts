// Undo a scheduled cancellation.
import {defineEventHandler} from "h3"
import {routeUuid} from "../../../utils/store"
import {resumeSubscription} from "../../../utils/subscriptions"

export default defineEventHandler((event) => resumeSubscription(event, routeUuid(event, "familyId")))
