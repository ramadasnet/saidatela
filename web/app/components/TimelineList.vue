<script setup lang="ts">
// Timeline of a child: today's and yesterday's events first, older ones on demand, and a search over the whole history.
import {Ban, BatteryLow, Clock, Download, Eye, EyeOff, Gift, KeyRound, LockOpen, MapPin, MapPinOff, Minus, Package, Plus, Search, ShieldAlert, ShieldCheck, ShieldOff, Signal, SignalZero, Trash2, Wifi, WifiOff} from "lucide-vue-next"
import type {MessageKey} from "~~/shared/i18n"
import type {TimelineEvent} from "~~/shared/types/api"
import {devicePermissions, type DevicePermission} from "~~/shared/types/domain"

const props = defineProps<{childId: string; deviceId?: string; privacyMode?: boolean}>()
const {t, locale, dateTime} = useI18n()

// Older events are loaded in pages of this size; the first page covers today and yesterday, up to the API maximum.
const pageSize = 50
const recentLimit = 200
const events = ref<TimelineEvent[]>([])
const search = ref("")
const loading = ref(false)
const failed = ref(false)
const hasMore = ref(true)
// Ignores answers of requests that were superseded by a newer filter or search.
let requestId = 0

// Local midnight of yesterday, where the default view starts.
function recentStart(): Date {
    const date = new Date()
    date.setHours(0, 0, 0, 0)
    date.setDate(date.getDate() - 1)
    return date
}

function fetchEvents(params: {before?: string; beforeId?: string; after?: string; limit: number}): Promise<TimelineEvent[]> {
    const term = search.value.trim()
    const query = {...params, ...(props.deviceId ? {deviceId: props.deviceId} : {}), ...(term ? {q: term} : {})}
    return $fetch<TimelineEvent[]>(`/api/children/${props.childId}/events`, {query})
}

// Drop the rows of the previous filter. A load always follows, so `loading` hides the empty state meanwhile.
function resetFilter() {
    requestId++
    events.value = []
    loading.value = true
    failed.value = false
    hasMore.value = true
}

// Load the first page (`more` false) or the page after the oldest loaded event.
async function load(more = false) {
    const id = ++requestId
    const searching = Boolean(search.value.trim())
    const oldest = events.value.at(-1)
    const params = more ? {before: oldest?.at ?? recentStart().toISOString(), beforeId: oldest?.id, limit: pageSize} : searching ? {limit: pageSize} : {after: new Date(recentStart().getTime() - 1).toISOString(), limit: recentLimit}
    loading.value = true
    failed.value = false
    try {
        const page = await fetchEvents(params)
        if (id !== requestId) {
            return
        }
        events.value = more ? [...events.value, ...page] : page
        // The recent window does not tell whether older events exist, so "Load more" stays until a page comes back short.
        hasMore.value = !more && !searching ? true : page.length === params.limit
    } catch {
        if (id === requestId) {
            failed.value = true
        }
    } finally {
        if (id === requestId) {
            loading.value = false
        }
    }
}

// Reconcile the displayed interval so late-uploaded events keep their occurrence time and position.
async function refresh() {
    const oldest = events.value.at(-1)?.at
    if (loading.value || (!events.value.length && search.value.trim())) {
        return
    }
    const id = requestId
    try {
        const after = new Date((oldest ? new Date(oldest).getTime() : recentStart().getTime()) - 1).toISOString()
        const page = await fetchEvents({after, limit: recentLimit})
        if (id === requestId) {
            failed.value = false
            const merged = new Map([...page, ...events.value].map((event) => [event.id, event]))
            events.value = [...merged.values()].sort((a, b) => (a.at === b.at ? (a.id < b.id ? 1 : -1) : a.at < b.at ? 1 : -1))
        }
    } catch {
        // A failed background refresh keeps the current list.
    }
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, () => {
    clearTimeout(searchTimer)
    resetFilter()
    searchTimer = setTimeout(() => load(), 300)
})
watch(
    () => [props.childId, props.deviceId],
    () => {
        clearTimeout(searchTimer)
        resetFilter()
        void load()
    }
)
onMounted(() => load())
onBeforeUnmount(() => clearTimeout(searchTimer))
defineExpose({refresh})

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
    for (const event of events.value) {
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
    app_used: {icon: Clock, tone: ""},
    wifi_connected: {icon: Wifi, tone: ""},
    wifi_disconnected: {icon: WifiOff, tone: ""},
    vpn_connected: {icon: ShieldOff, tone: "warn"},
    protection_disabled: {icon: ShieldOff, tone: "danger"},
    protection_enabled: {icon: ShieldCheck, tone: "ok"},
    extra_time: {icon: Plus, tone: "ok"},
    extra_time_revoked: {icon: Minus, tone: "warn"},
    device_paired: {icon: Package, tone: "ok"},
    device_removed: {icon: Trash2, tone: "warn"},
    location_updated: {icon: MapPin, tone: ""},
    time_requested: {icon: Plus, tone: "warn"},
    time_request_decided: {icon: ShieldCheck, tone: "ok"},
    app_blocked: {icon: Ban, tone: "danger"},
    apps_allowed: {icon: LockOpen, tone: "ok"},
    bonus_used: {icon: Gift, tone: "ok"},
    privacy_mode_changed: {icon: EyeOff, tone: ""},
    battery_low: {icon: BatteryLow, tone: "warn"},
    permission_removed: {icon: ShieldAlert, tone: "danger"}
}

// On / off icons and texts of each device setting reported as `setting_changed`.
const settings: Record<string, {on: unknown; off: unknown; onKey: MessageKey; offKey: MessageKey}> = {
    location: {on: MapPin, off: MapPinOff, onKey: "dashboard.timeline.events.locationOn", offKey: "dashboard.timeline.events.locationOff"},
    wifi: {on: Wifi, off: WifiOff, onKey: "dashboard.timeline.events.wifiOn", offKey: "dashboard.timeline.events.wifiOff"},
    mobile_data: {on: Signal, off: SignalZero, onKey: "dashboard.timeline.events.mobileDataOn", offKey: "dashboard.timeline.events.mobileDataOff"}
}

// Turning privacy mode off shows an open eye instead of the closed one; settings show their on / off icon.
function iconOf(event: TimelineEvent): unknown {
    if (event.type === "privacy_mode_changed" && !event.data?.enabled) {
        return Eye
    }
    const setting = event.type === "setting_changed" ? settings[String(event.data?.setting)] : undefined
    if (setting) {
        return event.data?.state === "off" ? setting.off : setting.on
    }
    return icons[event.type]?.icon ?? KeyRound
}

// A setting turned off is a warning; other events use the tone of their type.
function toneOf(event: TimelineEvent): string {
    return event.type === "setting_changed" ? (event.data?.state === "off" ? "warn" : "") : (icons[event.type]?.tone ?? "")
}

// Human readable sentence for an event; the "By" variants name the parent who acted.
function describe(event: TimelineEvent): string {
    const data = event.data as Record<string, string | number | null | undefined>
    const by = data.by ? String(data.by) : ""
    const count = Number(data.minutes ?? 0)
    switch (event.type) {
        case "app_installed":
            return t("dashboard.timeline.events.appInstalled", {app: String(data.name || data.appId)})
        case "app_used":
            return t("dashboard.timeline.events.appUsed", {app: String(data.name || data.appId)})
        case "wifi_connected":
            return t("dashboard.timeline.events.wifiConnected", {ssid: String(data.ssid || t("dashboard.timeline.events.unknownNetwork"))})
        case "wifi_disconnected":
            return t("dashboard.timeline.events.wifiDisconnected", {ssid: String(data.ssid || t("dashboard.timeline.events.unknownNetwork"))})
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
        case "extra_time_revoked":
            return by ? t("dashboard.timeline.events.extraTimeRevokedBy", {by}) : t("dashboard.timeline.events.extraTimeRevoked")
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
        case "setting_changed": {
            const setting = settings[String(data.setting)]
            return setting ? t(data.state === "off" ? setting.offKey : setting.onKey) : event.type
        }
        case "battery_low":
            return t("dashboard.timeline.events.batteryLow", {level: Number(data.level ?? 0)})
        case "permission_removed": {
            const permission = String(data.permission)
            const name = (devicePermissions as readonly string[]).includes(permission) ? t(`dashboard.timeline.permissions.${permission as DevicePermission}`) : permission
            return t("dashboard.timeline.events.permissionRemoved", {permission: name})
        }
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
    <label class="timeline-search">
        <Search :size="16" aria-hidden="true" />
        <input v-model="search" class="input" type="search" :placeholder="t('dashboard.timeline.searchHint')" :aria-label="t('dashboard.timeline.search')" />
    </label>
    <p v-if="failed" class="alert alert-error">{{ t("dashboard.timeline.loadFailed") }}</p>
    <div v-else-if="!events.length && !loading" class="empty">{{ t(search.trim() ? "dashboard.timeline.noMatches" : hasMore ? "dashboard.timeline.emptyRecent" : "dashboard.timeline.empty") }}</div>
    <div v-if="events.length">
        <template v-for="group in groups" :key="group.label">
            <p class="timeline-day">{{ group.label }}</p>
            <ul class="timeline">
                <li v-for="event in group.events" :key="event.id">
                    <span class="icon" :class="toneOf(event)">
                        <component :is="iconOf(event)" :size="16" />
                    </span>
                    <div>
                        <div>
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
    <div v-if="hasMore && (events.length || !loading) && !failed" class="timeline-more">
        <button class="button" type="button" :disabled="loading" @click="load(true)">{{ t("dashboard.timeline.loadMore") }}</button>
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
.timeline-search {
    position: relative;
    display: flex;
    align-items: center;
    margin-bottom: 16px;
}
.timeline-search svg {
    position: absolute;
    left: 12px;
    color: var(--ink-2);
    pointer-events: none;
}
.timeline-search .input {
    padding-left: 36px;
}
.timeline-more {
    display: flex;
    justify-content: center;
    margin-top: 16px;
}
</style>
