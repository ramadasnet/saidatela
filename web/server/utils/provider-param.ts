// Read and validate the login provider route parameter.
import type {H3Event} from "h3"
import type {AuthProvider} from "~~/shared/types/domain"

// Fail with 404 for anything other than the supported providers.
export function getProviderParam(event: H3Event): AuthProvider {
    const value = getRouterParam(event, "provider")
    if (value !== "google" && value !== "microsoft" && value !== "apple") {
        throw createError({statusCode: 404, statusMessage: "Unknown login provider"})
    }
    return value
}
