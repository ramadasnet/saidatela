// Prefer free on-device geocoding, then configured reverse-geocoding providers.
import {getSettings} from "../../utils/settings"
import logger from "../../utils/logger"

export async function geocodedAddress(latitude: number, longitude: number, address?: string): Promise<string | undefined> {
    if (address?.trim()) return address.trim().slice(0, 200)
    const settings = getSettings()
    const mapboxToken = settings.mapbox.serverToken || settings.mapbox.token
    if (mapboxToken) {
        try {
            const params = new URLSearchParams({longitude: String(longitude), latitude: String(latitude), access_token: mapboxToken, types: "address", limit: "1"})
            const response = await fetch(`https://api.mapbox.com/search/geocode/v6/reverse?${params}`, {signal: AbortSignal.timeout(4000)})
            if (!response.ok) throw new Error(`HTTP ${response.status}`)
            const body = (await response.json()) as {features?: {properties?: {full_address?: string; name?: string; place_formatted?: string}}[]}
            const properties = body.features?.[0]?.properties
            const result = properties?.full_address || [properties?.name, properties?.place_formatted].filter(Boolean).join(", ")
            if (result?.trim()) return result.trim().slice(0, 200)
        } catch {
            logger.warn("Location.geocode", "Mapbox reverse geocoding failed")
        }
    }
    if (settings.google.geocoding.apiKey) {
        try {
            const params = new URLSearchParams({latlng: `${latitude},${longitude}`, key: settings.google.geocoding.apiKey, result_type: "street_address|route"})
            const response = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?${params}`, {signal: AbortSignal.timeout(4000)})
            if (!response.ok) throw new Error(`HTTP ${response.status}`)
            const body = (await response.json()) as {results?: {formatted_address?: string}[]}
            const result = body.results?.[0]?.formatted_address
            if (result?.trim()) return result.trim().slice(0, 200)
        } catch {
            logger.warn("Location.geocode", "Google reverse geocoding failed")
        }
    }
    return undefined
}
