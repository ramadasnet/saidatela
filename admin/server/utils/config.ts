// Admin site settings, read from the web app's SetMeUp tree (the `admin` group) so there is one source of truth.
import {getSettings, type Settings} from "../../../web/server/utils/settings"

/**
 * Origin of the admin site: admin.url, or derived from app.url in local/subdomain development
 * (localhost -> port 3011, dev.example.com -> dev-admin.example.com). Returns empty when unconfigured on an apex domain.
 * @param settings Settings tree to read.
 * @returns Admin origin without a trailing slash, or empty string when unset.
 */
export function adminUrl(settings: Settings = getSettings()): string {
    if (settings.admin.url) {
        return settings.admin.url
    }
    const url = new URL(settings.app.url)
    if (["localhost", "127.0.0.1"].includes(url.hostname)) {
        url.port = "3011"
        return url.origin
    }
    const labels = url.hostname.split(".")
    if (labels.length < 3) {
        return ""
    }
    const [subdomain, ...domain] = labels
    url.hostname = [`${subdomain}-admin`, ...domain].join(".")
    return url.origin
}

/** Google OAuth client of the admin site, falling back to the parents login client. */
export function adminGoogleClient(settings: Settings = getSettings()): {clientId: string; clientSecret: string} {
    const own = settings.admin.google
    return own.clientId ? own : settings.auth.google
}

/**
 * Deny by default: only verified Google addresses on the allow list are admins.
 * @param email Address from the Google ID token or a stored admin session.
 * @param verified Whether Google verified the address.
 */
export function isAllowedAdmin(email: string, verified: boolean, settings: Settings = getSettings()): boolean {
    return verified && settings.admin.allowedEmails.includes(email.trim().toLowerCase())
}
