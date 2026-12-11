<script setup lang="ts">
// Render timeline events with an icon and a readable description.
import {Ban, Download, Eye, EyeOff, Gift, KeyRound, LockOpen, MapPin, Package, Plus, ShieldCheck, ShieldOff, Trash2, Wifi} from "lucide-vue-next"
import type {MessageKey} from "~~/shared/i18n"
import type {TimelineEvent} from "~~/shared/types/api"

const props = defineProps<{events: TimelineEvent[]; showChild?: boolean; childNames?: Record<string, string>; privacyMode?: boolean}>()
const {t, locale, dateTime} = useI18n()

// Day label such as "Today", "Yesterday" or "Monday, 12 October".
function dayLabel(value: string): string {
    const date = new Date(value)
    const today = new Date()
    const days = Math.round((new Date(today.toDateString()).getTime() - new Date(date.toDateString()).getTime()) / 86_400_000)
    if (days === 0) {
        return t("dashboard.timeline.today")
    }
    if (days === 1) {
        return t("dashboard.timeline.yesterday")
    }
    return date.toLocaleDateString(locale.value, {weekday: "long", day: "numeric", month: "long"})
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
    apps_allowed: {icon: LockOpen, tone: "ok"},
    bonus_used: {icon: Gift, tone: "ok"},
    privacy_mode_changed: {icon: EyeOff, tone: ""}
}

// Turning privacy mode off shows an open eye instead of the closed one.
function iconOf(event: TimelineEvent): unknown {
    if (event.type === "privacy_mode_changed" && !event.data?.enabled) {
        return Eye
    }
    return icons[event.type]?.icon ?? KeyRound
}

// Human readable sentence for an event; the "By" variants name the parent who acted.
function describe(event: TimelineEvent): string {
    const data = event.data as Record<string, string | number | null | undefined>
    const by = data.by ? String(data.by) : ""
    const count = Number(data.minutes ?? 0)
    switch (event.type) {
        case "app_installed":
            return t("dashboard.timeline.events.appInstalled", {app: String(data.name || data.appId)})
        case "wifi_connected":
            return t("dashboard.timeline.events.wifiConnected", {ssid: String(data.ssid || t("dashboard.timeline.events.unknownNetwork"))})
        case "vpn_connected":
            return data.name ? t("dashboard.timeline.events.vpnConnectedNamed", {name: String(data.name)}) : t("dashboard.timeline.events.vpnConnected")
        case "protection_disabled": {
            if (data.method === "device_admin_removed") {
                return t("dashboard.timeline.events.deviceAdminRemoved")
            }
            if (data.method === "accessibility_disabled") {
                return t("dashboard.timeline.events.accessibilityDisabled")
            }
            if (data.method === "authorization_revoked") {
                return t("dashboard.timeline.events.authorizationRevoked")
            }
            if (data.method === "service_stopped") {
                return t("dashboard.timeline.events.serviceStopped")
            }
            if (data.reactivateAt) {
                return t("dashboard.timeline.events.pausedCodeUntil", {time: dateTime(String(data.reactivateAt))})
            }
            return t("dashboard.timeline.events.pausedCode")
        }
        case "protection_enabled":
            return t(resumedKeys[String(data.method)] ?? "dashboard.timeline.events.resumed")
        case "bonus_used":
            return t(data.period === "week" ? "dashboard.timeline.events.bonusUsedWeek" : "dashboard.timeline.events.bonusUsedMonth", {count, used: Number(data.used ?? 0), total: Number(data.count ?? 0)})
        case "extra_time":
            return by ? t("dashboard.timeline.events.extraTimeBy", {count, by}) : t("dashboard.timeline.events.extraTime", {count})
        case "time_requested":
            return data.deviceName ? t("dashboard.timeline.events.timeRequestedOn", {count, device: String(data.deviceName)}) : t("dashboard.timeline.events.timeRequested", {count})
        case "time_request_decided":
            if (data.decision === "deny") {
                return by ? t("dashboard.timeline.events.requestDeniedBy", {by}) : t("dashboard.timeline.events.requestDenied")
            }
            return by ? t("dashboard.timeline.events.requestApprovedBy", {count, by}) : t("dashboard.timeline.events.requestApproved", {count})
        case "device_paired":
            return data.model ? t("dashboard.timeline.events.devicePairedModel", {model: String(data.model)}) : t("dashboard.timeline.events.devicePaired")
        case "device_removed":
            return by ? t("dashboard.timeline.events.deviceRemovedBy", {by}) : t("dashboard.timeline.events.deviceRemoved")
        case "location_updated":
            return typeof data.address === "string" && data.address ? data.address : t(data.trigger === "auto" ? "dashboard.timeline.events.locationUpdatedAuto" : "dashboard.timeline.events.locationUpdated")
        case "app_blocked": {
            const app = String(data.name || data.appId || t("dashboard.timeline.events.anApp"))
            return by ? t("dashboard.timeline.events.appBlockedBy", {app, by}) : t("dashboard.timeline.events.appBlocked", {app})
        }
        case "privacy_mode_changed":
            if (data.enabled) {
                return by ? t("dashboard.timeline.events.privacyEnabledBy", {by}) : t("dashboard.timeline.events.privacyEnabled")
            }
            return by ? t("dashboard.timeline.events.privacyDisabledBy", {by}) : t("dashboard.timeline.events.privacyDisabled")
        case "apps_allowed":
            return by ? t("dashboard.timeline.events.appsAllowedBy", {by}) : t("dashboard.timeline.events.appsAllowed")
        default:
            return event.type
    }
}

// Who or what resumed protection (see enableProtection on the server).
const resumedKeys: Record<string, MessageKey> = {
    auto: "dashboard.timeline.events.resumedAuto",
    manual: "dashboard.timeline.events.resumedManual",
    parent: "dashboard.timeline.events.resumedParent"
}
</script>

<template>
    <p v-if="privacyMode" class="alert alert-info timeline-privacy-notice"><EyeOff :size="16" /> {{ t("dashboard.privacy.timelineNotice") }}</p>
    <div v-if="!events.length" class="empty">{{ t("dashboard.timeline.empty") }}</div>
    <div v-else>
        <template v-for="group in groups" :key="group.label">
            <p class="timeline-day">{{ group.label }}</p>
            <ul class="timeline">
                <li v-for="event in group.events" :key="event.id">
                    <span class="icon" :class="icons[event.type]?.tone">
                        <component :is="iconOf(event)" :size="16" />
                    </span>
                    <div>
                        <div>
                            <strong v-if="showChild && childNames?.[event.childId]">{{ childNames[event.childId] }} · </strong>
                            <span>{{ describe(event) }}</span>
                            <small v-if="event.type === 'location_updated' && event.data?.address"> · {{ t(event.data.trigger === "auto" ? "dashboard.timeline.events.automatic" : "dashboard.timeline.events.requested") }}</small>
                        </div>
                        <time :datetime="event.at" :title="dateTime(event.at)"
                            >{{ new Date(event.at).toLocaleTimeString(locale, {hour: "2-digit", minute: "2-digit"}) }}<template v-if="event.deviceName"> · {{ event.deviceName }}</template></time
                        >
                    </div>
                </li>
            </ul>
        </template>
    </div>
</template>

<style scoped>
.timeline-privacy-notice {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 16px;
}
.timeline-privacy-notice svg {
    flex-shrink: 0;
}
</style>
