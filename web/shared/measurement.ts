export const measurementSystems = ["metric", "imperial"] as const
export type MeasurementSystem = (typeof measurementSystems)[number]
export const defaultMeasurementSystem: MeasurementSystem = "metric"

// Location accuracy is shown in whole meters or feet without changing stored telemetry.
export function formatLocationAccuracy(meters: number, system: MeasurementSystem, locale: string): string {
    const imperial = system === "imperial"
    return new Intl.NumberFormat(locale, {style: "unit", unit: imperial ? "foot" : "meter", maximumFractionDigits: 0}).format(imperial ? meters / 0.3048 : meters)
}
