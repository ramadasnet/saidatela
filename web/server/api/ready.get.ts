// Readiness probe: verifies the database connection.
import {pingDatabase} from "../data/sql"

export default defineEventHandler(async () => {
    try {
        await pingDatabase()
        return {status: "ready"}
    } catch {
        throw createError({statusCode: 503, statusMessage: "Database unavailable"})
    }
})
