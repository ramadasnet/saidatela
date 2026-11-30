// Family subscriptions.
import {defineEventHandler} from "h3"
import {listSubscriptions} from "../../utils/subscriptions"

export default defineEventHandler((event) => listSubscriptions(event))
