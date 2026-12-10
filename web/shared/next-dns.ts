import type {DeviceSummary} from "./types/api"
import type {NextDnsConfig} from "./types/domain"

/** The Private DNS hostname to recommend only while an Android device is using the NextDNS tunnel. */
export function privateDnsRecommendation(device: Pick<DeviceSummary, "platform" | "status" | "lastHeartbeat">, config?: NextDnsConfig | null): string | undefined {
    const code = config?.code.trim().toLowerCase()
    if (config?.enabled && code && device.platform === "android" && device.status === "active" && device.lastHeartbeat?.dnsMode === "vpn") {
        return `${code}.dns.nextdns.io`
    }
}

/** Warn after a successful disable if Android Private DNS may still be in use. */
export function shouldWarnAboutPrivateDnsAfterDisable(wasEnabled: boolean, nextDns: NextDnsConfig | null | undefined, devices: Pick<DeviceSummary, "platform" | "lastHeartbeat">[]): boolean {
    return (
        wasEnabled &&
        !nextDns?.enabled &&
        devices.some((device) => {
            const mode = device.lastHeartbeat?.dnsMode
            return device.platform === "android" && (mode === "private_dns" || mode === undefined)
        })
    )
}
