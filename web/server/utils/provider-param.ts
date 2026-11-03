// Read and validate the login provider route parameter.
import type {H3Event} from "h3"
import type {AuthProvider} from "~~/shared/types/domain"
import {localizedError} from "./i18n"

// Fail with 404 for anything other than the supported providers.
export function getProviderParam(event: H3Event): AuthProvider {
    const value = getRouterParam(event, "provider")
    if (value !== "google" && value !== "microsoft" && value !== "apple") {
        throw localizedError(404, "server.errors.unknownProvider")
    }
    return value
}
