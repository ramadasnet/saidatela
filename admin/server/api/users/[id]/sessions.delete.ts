// Sign the parent out everywhere.
import {defineEventHandler} from "h3"
import {routeUuid} from "../../../utils/store"
import {revokeUserSessions} from "../../../utils/users"

export default defineEventHandler((event) => revokeUserSessions(event, routeUuid(event, "id")))
