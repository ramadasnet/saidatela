<script setup lang="ts">
// Render timeline events with an icon and a readable description.
import {Ban, Download, KeyRound, LockOpen, MapPin, Package, Plus, ShieldCheck, ShieldOff, Trash2, Wifi} from "lucide-vue-next"
import type {TimelineEvent} from "~~/shared/types/api"

const props = defineProps<{events: TimelineEvent[]; showChild?: boolean; childNames?: Record<string, string>}>()

// Day label such as "Today", "Yesterday" or "Monday, 12 October".
function dayLabel(value: string): string {
    const date = new Date(value)
    const today = new Date()
    const days = Math.round((new Date(today.toDateString()).getTime() - new Date(date.toDateString()).getTime()) / 86_400_000)
    if (days === 0) {
        return "Today"
    }
    if (days === 1) {
        return "Yesterday"
    }
    return date.toLocaleDateString(undefined, {weekday: "long", day: "numeric", month: "long"})
}

// Events are already sorted newest first, so consecutive grouping keeps the order.
const groups = computed(() => {
    const result: {label: string; events: TimelineEvent[]}[] = []
    for (const event of props.events) {
        const label = dayLabel(event.at)
        if (result.at(-1)?.label !== label) {
            result.push({label, events: []})
        }
        result.at(-1)!.events.push(event)
    }
    return result
})

// Icon component and tone for each event type.
const icons: Record<string, {icon: unknown; tone: string}> = {
    app_installed: {icon: Download, tone: ""},
    wifi_connected: {icon: Wifi, tone: ""},
    vpn_connected: {icon: ShieldOff, tone: "warn"},
    protection_disabled: {icon: ShieldOff, tone: "danger"},
    protection_enabled: {icon: ShieldCheck, tone: "ok"},
    extra_time: {icon: Plus, tone: "ok"},
    device_paired: {icon: Package, tone: "ok"},
    device_removed: {icon: Trash2, tone: "warn"},
    location_updated: {icon: MapPin, tone: ""},
    time_requested: {icon: Plus, tone: "warn"},
    time_request_decided: {icon: ShieldCheck, tone: "ok"},
    app_blocked: {icon: Ban, tone: "danger"},
    apps_allowed: {icon: LockOpen, tone: "ok"}
}

// Human readable sentence for an event.
function describe(event: TimelineEvent): string {
    const data = event.data as Record<string, string | number | null | undefined>
    switch (event.type) {
        case "app_installed":
            return `Installed ${data.name || data.appId}`
        case "wifi_connected":
            return `Connected to Wi-Fi ${data.ssid || "unknown network"}`
        case "vpn_connected":
            return `VPN connected${data.name ? `: ${data.name}` : ""}`
        case "protection_disabled":
            if (data.method === "device_admin_removed") {
                return "Protection disabled: the device administrator was deactivated"
            }
            if (data.method === "accessibility_disabled") {
                return "Protection disabled: the accessibility service was turned off"
            }
            if (data.method === "authorization_revoked") {
                return "Protection disabled: Screen Time authorization was revoked"
            }
            return `Protection paused with ${data.method === "pin" ? "the offline PIN" : "an online code"}${data.reactivateAt ? `, resumes ${formatDateTime(String(data.reactivateAt))}` : ""}`
        case "protection_enabled":
            return `Protection resumed (${data.method || "manual"})`
        case "extra_time":
            return `${data.minutes} minutes of extra time given${data.by ? ` by ${data.by}` : ""}`
        case "time_requested":
            return `Asked for ${data.minutes} more minutes${data.deviceName ? ` on ${data.deviceName}` : ""}`
        case "time_request_decided":
            return data.decision === "deny" ? `Extra-time request denied${data.by ? ` by ${data.by}` : ""}` : `${data.minutes} minutes of extra time approved${data.by ? ` by ${data.by}` : ""}`
        case "device_paired":
            return `Device paired${data.model ? ` (${data.model})` : ""}`
        case "device_removed":
            return `Device removed${data.by ? ` by ${data.by}` : ""}`
        case "location_updated":
            return "Location reported"
        case "app_blocked":
            return `Blocked ${data.name || data.appId || "an app"} via MCP${data.by ? `, by ${data.by}` : ""}`
        case "apps_allowed":
            return `All apps allowed for the rest of the day via MCP${data.by ? `, by ${data.by}` : ""}`
        default:
            return event.type
    }
}
</script>

<template>
    <div v-if="!events.length" class="empty">No events yet. Installs, networks and protection changes appear here.</div>
    <div v-else>
        <template v-for="group in groups" :key="group.label">
            <p class="timeline-day">{{ group.label }}</p>
            <ul class="timeline">
                <li v-for="event in group.events" :key="event.id">
                    <span class="icon" :class="icons[event.type]?.tone">
                        <component :is="icons[event.type]?.icon ?? KeyRound" :size="16" />
                    </span>
                    <div>
                        <div>
                            <strong v-if="showChild && childNames?.[event.childId]">{{ childNames[event.childId] }} · </strong>
                            <span>{{ describe(event) }}</span>
                        </div>
                        <time :datetime="event.at" :title="formatDateTime(event.at)"
                            >{{ new Date(event.at).toLocaleTimeString(undefined, {hour: "2-digit", minute: "2-digit"}) }}<template v-if="event.deviceName"> · {{ event.deviceName }}</template></time
                        >
                    </div>
                </li>
            </ul>
        </template>
    </div>
</template>
