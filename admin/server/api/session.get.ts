// The signed-in admin, or null (public: the login page and route middleware ask it).
import {defineEventHandler, isError} from "h3"
import type {SessionResponse} from "../../shared/contracts"
import {requireAdmin} from "../utils/auth"

export default defineEventHandler(async (event): Promise<SessionResponse> => {
    try {
        return {admin: await requireAdmin(event)}
    } catch (error) {
        if (isError(error) && error.statusCode === 401) {
            return {admin: null}
        }
        throw error
    }
})
