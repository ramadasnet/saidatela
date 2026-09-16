// Readiness probe: verifies the database connection.
import {getDatabase} from "../utils/database"

export default defineEventHandler(async () => {
    try {
        await (await getDatabase()).command({ping: 1})
        return {status: "ready"}
    } catch {
        throw createError({statusCode: 503, statusMessage: "Database unavailable"})
    }
})
