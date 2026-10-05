// Parse route and body identifiers. Primary keys are UUID strings.
import {canonicalId, isId} from "../data/ids"

// Convert a string into an id or fail with a 400 response.
export function parseId(value: unknown, label = "identifier"): string {
    if (!isId(value)) {
        throw createError({statusCode: 400, statusMessage: `Invalid ${label}`})
    }
    return canonicalId(value)
}

// Read a route parameter and convert it into an id.
export function routeId(event: Parameters<typeof getRouterParam>[0], name: string, label = name): string {
    return parseId(getRouterParam(event, name), label)
}
