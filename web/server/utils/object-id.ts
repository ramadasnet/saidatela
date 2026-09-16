// Parse route and body identifiers into MongoDB ObjectIds with friendly errors.
import {ObjectId} from "mongodb"

// Convert a string into an ObjectId or fail with a 400 response.
export function parseObjectId(value: unknown, label = "identifier"): ObjectId {
    if (typeof value !== "string" || !ObjectId.isValid(value)) {
        throw createError({statusCode: 400, statusMessage: `Invalid ${label}`})
    }
    return new ObjectId(value)
}

// Read a route parameter and convert it into an ObjectId.
export function routeObjectId(event: Parameters<typeof getRouterParam>[0], name: string, label = name): ObjectId {
    return parseObjectId(getRouterParam(event, name), label)
}
