// Location policy uses server receipt time, not the device's clock.
import type {DeviceDocument, GeoLocation} from "~~/shared/types/domain"

export const autoLocationIntervalMs = 5 * 60_000

export function locationFixTime(at: Date | undefined, now: Date): Date {
    return new Date(Math.min((at ?? now).getTime(), now.getTime()))
}

export function staleLocation(previous: GeoLocation | undefined, location: GeoLocation, now: Date): boolean {
    return !!previous && previous.at <= now && previous.at > location.at
}

export function locationTrigger(trigger: "auto" | "manual" | undefined, requestedAt: Date | undefined, now: Date): "auto" | "manual" {
    const age = requestedAt ? now.getTime() - requestedAt.getTime() : Infinity
    return trigger ?? (age >= 0 && age <= 10 * 60_000 ? "manual" : "auto")
}

// Ignore jitter inside 100 m or the combined uncertainty of the two fixes.
export function ignoreAutoLocation(privacyMode: boolean, device: Pick<DeviceDocument, "lastAutoLocationAt" | "lastLocation">, location: GeoLocation, now: Date, autoLocation = true): "plan" | "privacy_mode" | "throttled" | "not_moved" | null {
    if (!autoLocation) return "plan"
    if (privacyMode) return "privacy_mode"
    if (device.lastAutoLocationAt && now.getTime() - device.lastAutoLocationAt.getTime() < autoLocationIntervalMs) return "throttled"
    const previous = device.lastLocation
    if (!previous || previous.at > now) return null
    const radians = (degrees: number) => (degrees * Math.PI) / 180
    const lat = radians(location.latitude - previous.latitude)
    const lon = radians(location.longitude - previous.longitude)
    const a = Math.sin(lat / 2) ** 2 + Math.cos(radians(previous.latitude)) * Math.cos(radians(location.latitude)) * Math.sin(lon / 2) ** 2
    const distance = 6_371_000 * 2 * Math.asin(Math.sqrt(Math.min(1, a)))
    return distance > Math.max(100, previous.accuracyMeters + location.accuracyMeters) ? null : "not_moved"
}
