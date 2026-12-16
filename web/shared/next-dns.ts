import type {DeviceSummary} from "./types/api"
import type {NextDnsConfig} from "./types/domain"

type PrivateDnsDevice = Pick<DeviceSummary, "platform" | "status" | "lastHeartbeat" | "osVersion" | "entitled">

/** Android Private DNS (Settings > Network & internet > Private DNS) exists from Android 9 (API 28). */
export const PRIVATE_DNS_MIN_ANDROID_VERSION = 9

/** Major Android release from a reported OS version ("8.1.0" → 8, "15" → 15), or undefined when it cannot be read. */
export function androidMajorVersion(osVersion: string | null | undefined): number | undefined {
    const match = osVersion?.trim().match(/^(?:android\s*)?(\d+)(?:\.\d+)*$/i)
    const major = match ? Number(match[1]) : NaN
    return Number.isSafeInteger(major) && major > 0 ? major : undefined
}

/** Whether the device runs an Android version known to lack Private DNS. An unknown version is assumed to have it. */
function predatesPrivateDns(device: Pick<DeviceSummary, "osVersion">): boolean {
    const major = androidMajorVersion(device.osVersion)
    return major !== undefined && major < PRIVATE_DNS_MIN_ANDROID_VERSION
}

/**
 * The profile hostname when an active Android device the plan covers has not reported the NextDNS profile in Private DNS.
 * `vpn` only comes from older app versions still on the removed Saidatela DNS tunnel, which need to move to Private DNS.
 * Devices outside the plan get no NextDNS config (see buildDeviceState), so they always report `none` and are skipped.
 */
function missingPrivateDnsHostname(device: PrivateDnsDevice, config?: NextDnsConfig | null): string | undefined {
    const code = config?.code.trim().toLowerCase()
    if (config?.enabled && code && device.platform === "android" && device.status === "active" && device.entitled && device.lastHeartbeat?.dnsMode !== "private_dns") {
        return `${code}.dns.nextdns.io`
    }
}

/** The Private DNS hostname to recommend, unless the device's Android version has no Private DNS setting. */
export function privateDnsRecommendation(device: PrivateDnsDevice, config?: NextDnsConfig | null): string | undefined {
    const hostname = missingPrivateDnsHostname(device, config)
    return hostname && !predatesPrivateDns(device) ? hostname : undefined
}

/** Whether NextDNS should filter this device but cannot, because its Android version has no Private DNS setting. */
export function privateDnsUnsupported(device: PrivateDnsDevice, config?: NextDnsConfig | null): boolean {
    return !!missingPrivateDnsHostname(device, config) && predatesPrivateDns(device)
}

/** Warn after a successful disable if Android Private DNS may still be in use. */
export function shouldWarnAboutPrivateDnsAfterDisable(wasEnabled: boolean, nextDns: NextDnsConfig | null | undefined, devices: Pick<DeviceSummary, "platform">[]): boolean {
    // Every Android device may still filter: a reported "none" only means Private DNS does not match the current
    // profile code, so a hostname set for an earlier profile keeps filtering. "vpn" comes from older app versions on
    // the removed DNS tunnel, which may already have Private DNS set once they update.
    return wasEnabled && !nextDns?.enabled && devices.some((device) => device.platform === "android")
}
