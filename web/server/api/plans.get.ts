// Public plan data (limits and prices) for the pricing page and checkout labels. Resolved per
// request: the prices loaded live from the Creem products at startup only exist on the server,
// so the public config baked at build time is just the client's fallback.
import {publicPlans} from "../domain/family/entitlement"

export default defineEventHandler(() => publicPlans())
