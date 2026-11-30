// Delete a parent account (an owner takes the family with them).
import {defineEventHandler} from "h3"
import {routeUuid} from "../../../utils/store"
import {deleteUserAccount} from "../../../utils/users"

export default defineEventHandler((event) => deleteUserAccount(event, routeUuid(event, "id")))
