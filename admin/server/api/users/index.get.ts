// Search registered parents.
import {defineEventHandler} from "h3"
import {listUsers} from "../../utils/users"

export default defineEventHandler((event) => listUsers(event))
