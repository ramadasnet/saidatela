// Formatting helpers shared by the admin pages. Numbers use a fixed locale so server and browser render the same text.
import {Apple, Laptop, Monitor, Smartphone} from "lucide-vue-next"
import type {Component} from "vue"
import type {PlanId, Platform} from "../../shared/contracts"

type Failure = {data?: {statusMessage?: string; message?: string; data?: {fields?: Record<string, string>}; fields?: Record<string, string>}; statusCode?: number; status?: number; message?: string}

/** Present API errors without exposing server traces. */
export function errorLabel(error: unknown) {
    const failure = error as Failure | null
    return failure?.data?.statusMessage || failure?.data?.message || failure?.message || "The request failed. Please retry."
}

/** HTTP status of a failed $fetch / useFetch call, if any. */
export function errorStatus(error: unknown) {
    const failure = error as Failure | null
    return failure?.statusCode ?? failure?.status
}

/** Per-field validation messages of a 400 answer (data.data.fields or data.fields). */
export function errorFields(error: unknown): Record<string, string> {
    const failure = error as Failure | null
    return failure?.data?.data?.fields ?? failure?.data?.fields ?? {}
}

const numbers = new Intl.NumberFormat("en-US")
const euros = new Intl.NumberFormat("en-US", {style: "currency", currency: "EUR", maximumFractionDigits: 0})

/** Thousands-separated integer. */
export const formatNumber = (value: number) => numbers.format(value)

/** Whole euros, e.g. "€1,234". */
export const formatEur = (value: number) => euros.format(value)

/** Minor currency units (Stripe amounts) as money, e.g. "€49.00". */
export function formatCents(cents: number, currency = "EUR") {
    try {
        return new Intl.NumberFormat("en-US", {style: "currency", currency}).format(cents / 100)
    } catch {
        return `${(cents / 100).toFixed(2)} ${currency}`
    }
}

export const planIds: PlanId[] = ["free", "plus", "max"]
export const planNames: Record<PlanId, string> = {free: "Free", plus: "Plus", max: "Max"}

export const platformIds: Platform[] = ["android", "ios", "macos", "windows"]
export const platformNames: Record<Platform, string> = {android: "Android", ios: "iOS", macos: "macOS", windows: "Windows"}
export const platformIcons: Record<Platform, Component> = {android: Smartphone, ios: Apple, macos: Laptop, windows: Monitor}

/** Human label of a snake_case state, e.g. "scheduled_cancel" → "Scheduled cancel". */
export function stateLabel(value: string) {
    const text = value.replace(/[_-]+/g, " ").trim()
    return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Up to two initials of a name, falling back to the email. */
export function initials(name: string | undefined, email: string) {
    const words = (name || email.split("@")[0] || "?").split(/[\s._-]+/).filter(Boolean)
    return words
        .slice(0, 2)
        .map((word) => word.charAt(0).toUpperCase())
        .join("")
}

/** Value for a datetime-local input in the browser's timezone. */
export function toLocalInput(date: Date) {
    const pad = (value: number) => String(value).padStart(2, "0")
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** ISO-8601 instant with the browser's UTC offset from a datetime-local value, e.g. "2026-12-01T10:00:00+01:00". */
export function localInputToIso(value: string) {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return null
    const offset = -date.getTimezoneOffset()
    const pad = (number: number) => String(Math.floor(Math.abs(number))).padStart(2, "0")
    const sign = offset >= 0 ? "+" : "-"
    return `${toLocalInput(date)}:00${sign}${pad(offset / 60)}:${pad(offset % 60)}`
}
