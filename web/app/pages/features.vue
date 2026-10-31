<script setup lang="ts">
// Feature matrix for Android and iOS.
import {ArrowRight, Check, Info, Minus, TriangleAlert} from "lucide-vue-next"

const config = useRuntimeConfig()

useSeoMeta({title: "Features", description: "Everything Saidatela can do on Android and iOS devices."})

type Support = "yes" | "partial" | "no"
interface FeatureRow {
    name: string
    description: string
    android: Support
    ios: Support
    note?: string
}

const rows: FeatureRow[] = [
    {
        name: "Daily screen time budget",
        description: "One limit per child, synced across every device. Per weekday limits.",
        android: "yes",
        ios: "yes",
        note: "iOS measures usage through Screen Time thresholds, so it is accurate to the minute rather than the second."
    },
    {name: "Extra time", description: "Parents extend today's allowance by 10, 20, 30, 45 or 60 minutes.", android: "yes", ios: "yes"},
    {name: "Allowed hours", description: "Outside the allowed time of day the device is completely blocked.", android: "yes", ios: "yes"},
    {name: "Holiday mode", description: "Different limits and hours between two dates, disabled automatically afterwards.", android: "yes", ios: "yes"},
    {
        name: "App policies: always allow / always block",
        description: "Per app rules that override the budget or forbid an app entirely.",
        android: "yes",
        ios: "partial",
        note: "On iOS apps are selected on the child device (Apple does not expose app identities to the web), the rest is managed from the dashboard."
    },
    {name: "Block system Settings", description: "Prevent the child from opening the OS settings.", android: "yes", ios: "no", note: "Apple's Screen Time API cannot block the Settings app."},
    {name: "Block the app store", description: "Prevent installing new apps.", android: "yes", ios: "yes"},
    {name: "NextDNS integration", description: "Encrypted DNS through your NextDNS configuration for filtering.", android: "yes", ios: "partial", note: "iOS installs a DNS profile that must be enabled once in Settings."},
    {name: "Schedules", description: "Allow only specific apps, or block everything, on given weekdays and hours.", android: "yes", ios: "yes"},
    {name: "Location requests", description: "Ask a device for its position and see it on the map.", android: "yes", ios: "yes"},
    {name: "Activity timeline", description: "App installs, Wi-Fi networks, VPN connections, protection pauses, extra time.", android: "yes", ios: "partial", note: "iOS cannot report installed apps."},
    {name: "Tamper resistance", description: "Device administrator, protected settings screens, uninstall protection.", android: "yes", ios: "partial", note: "iOS relies on Screen Time's built in app removal restriction."},
    {name: "Offline PIN and online codes", description: "Pause protection with a PIN set on the device, or with a one time code from the dashboard.", android: "yes", ios: "yes"},
    {name: "Child notifications", description: "15 and 5 minutes before the budget runs out or the device locks. Extra time received.", android: "yes", ios: "yes"},
    {name: "MCP server", description: "Let MCP clients such as AI assistants manage the family: screen time answers, rules, devices and extra-time requests. Max plan only.", android: "yes", ios: "yes"}
]
</script>

<template>
    <div class="shell page-shell">
        <div class="page-heading">
            <p class="eyebrow">Features</p>
            <h1>What {{ config.public.appName }} does <em>on each platform.</em></h1>
            <p>Android offers the deepest control because apps can act as a device administrator. On iOS {{ config.public.appName }} builds on Apple's Screen Time API, which is powerful but comes with a few platform limits, listed honestly below.</p>
        </div>
        <table class="compare">
            <thead>
                <tr>
                    <th>Feature</th>
                    <th style="width: 130px">Android</th>
                    <th style="width: 130px">iOS</th>
                </tr>
            </thead>
            <tbody>
                <tr v-for="row in rows" :key="row.name">
                    <td>
                        <strong>{{ row.name }}</strong>
                        <p class="muted" style="margin: 4px 0 0; font-size: 0.92rem">{{ row.description }}</p>
                        <p v-if="row.note" class="feature-note"><Info :size="14" /> {{ row.note }}</p>
                    </td>
                    <td v-for="platform in ['android', 'ios'] as const" :key="platform">
                        <span class="platform-label">{{ platform === "android" ? "Android" : "iOS" }}</span>
                        <span v-if="row[platform] === 'yes'" class="badge badge-teal"><Check :size="13" /> Yes</span>
                        <span v-else-if="row[platform] === 'partial'" class="badge badge-sun"><TriangleAlert :size="13" /> Partial</span>
                        <span v-else class="badge"><Minus :size="13" /> No</span>
                    </td>
                </tr>
            </tbody>
        </table>
        <div class="form-actions" style="margin-top: 32px">
            <NuxtLink class="button button-primary button-large" to="/pricing">Compare plans <ArrowRight class="arrow" :size="17" /></NuxtLink>
            <NuxtLink class="button button-large" to="/login">Start for free</NuxtLink>
        </div>
    </div>
</template>
