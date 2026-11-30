// End the parent's support access consent.
import {defineEventHandler} from "h3"
import {routeUuid} from "../../../utils/store"
import {endUserSupportAccess} from "../../../utils/users"

export default defineEventHandler((event) => endUserSupportAccess(event, routeUuid(event, "id")))
