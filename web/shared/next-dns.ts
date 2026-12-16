import type {DeviceSummary} from "./types/api"
import type {NextDnsConfig} from "./types/domain"

/**
 * The Private DNS hostname to recommend when an active Android device has not reported the NextDNS profile in Private DNS.
 * `vpn` only comes from older app versions still on the removed Saidatela DNS tunnel, which need to move to Private DNS.
 */
export function privateDnsRecommendation(device: Pick<DeviceSummary, "platform" | "status" | "lastHeartbeat">, config?: NextDnsConfig | null): string | undefined {
    const code = config?.code.trim().toLowerCase()
    if (config?.enabled && code && device.platform === "android" && device.status === "active" && device.lastHeartbeat?.dnsMode !== "private_dns") {
        return `${code}.dns.nextdns.io`
    }
}

/** Warn after a successful disable if Android Private DNS may still be in use. */
export function shouldWarnAboutPrivateDnsAfterDisable(wasEnabled: boolean, nextDns: NextDnsConfig | null | undefined, devices: Pick<DeviceSummary, "platform" | "lastHeartbeat">[]): boolean {
    return (
        wasEnabled &&
        !nextDns?.enabled &&
        devices.some((device) => {
            // "none" means the device reported that nothing is filtering, so there is nothing to undo.
            // "vpn" comes from older app versions on the removed DNS tunnel: once they update, the tunnel is gone
            // and Private DNS may already be set, so warn for them as well as for "private_dns" and unknown modes.
            return device.platform === "android" && device.lastHeartbeat?.dnsMode !== "none"
        })
    )
}
