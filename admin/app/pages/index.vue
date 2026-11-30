<script setup lang="ts">
// Dashboard: headline KPIs, 30-day signups, plan and platform breakdowns, and recent admin activity.
import {ArrowRight, RefreshCw} from "lucide-vue-next"
import type {PlanId, Stats} from "../../shared/contracts"

useHead({title: "Dashboard · Saidatela Admin"})
const {$api} = useNuxtApp()
const {data, status, error, refresh} = await useFetch<Stats>("/api/stats", {$fetch: $api})
const loading = computed(() => status.value === "pending")

const tiles = computed(() => {
    const stats = data.value
    if (!stats) return []
    return [
        {label: "Users", value: formatNumber(stats.users.total), note: `+${formatNumber(stats.users.new24h)} 24h · +${formatNumber(stats.users.new7d)} 7d · +${formatNumber(stats.users.new30d)} 30d`, to: "/users"},
        {label: "Active users", value: formatNumber(stats.users.active7d), note: `in 7 days · ${formatNumber(stats.users.active30d)} in 30 days`},
        {label: "Families", value: formatNumber(stats.families.total), note: `${formatNumber(stats.families.promo)} on a promo plan`, to: "/users?role=owner"},
        {label: "Paying subscriptions", value: formatNumber(stats.subscriptions.paying), note: `${formatNumber(stats.subscriptions.plus)} Plus · ${formatNumber(stats.subscriptions.max)} Max`, to: "/subscriptions?status=paying"},
        {label: "Annual recurring revenue", value: formatEur(stats.subscriptions.arrEur), note: `${formatNumber(stats.subscriptions.scheduledCancel)} cancelling · ${formatNumber(stats.subscriptions.pastDue)} past due`, to: "/subscriptions"},
        {label: "Devices", value: formatNumber(stats.devices.total), note: `${formatNumber(stats.devices.online)} online · ${formatNumber(stats.devices.pending)} pending pairing`, to: "/apps"},
        {label: "Unprotected devices", value: formatNumber(stats.devices.unprotected), note: "protection is not active", to: "/apps", warn: stats.devices.unprotected > 0},
        {label: "Children", value: formatNumber(stats.children), note: `${formatNumber(stats.devices.active)} active devices`},
        {label: "MCP connections", value: formatNumber(stats.mcpConnections), note: "AI assistant clients"},
        {label: "Pending time requests", value: formatNumber(stats.pendingTimeRequests), note: "waiting for a parent"},
        {label: "Support access", value: formatNumber(stats.users.supportAccess), note: "families allowing support to view their data", to: "/users?support=granted"}
    ]
})

// Plan shares as one segmented bar; colors follow the plan, never its rank.
const planColors: Record<PlanId, string> = {free: "var(--series-1)", plus: "var(--series-2)", max: "var(--series-3)"}
// Label ink inside each segment, picked by the fill luminance.
const planInk: Record<PlanId, string> = {free: "#fff", plus: "#0e1a26", max: "#0e1a26"}
const NuxtLink = resolveComponent("NuxtLink")
const plans = computed(() => {
    const byPlan = data.value?.families.byPlan
    if (!byPlan) return []
    const total = planIds.reduce((sum, plan) => sum + (byPlan[plan] ?? 0), 0)
    return planIds.map((plan) => ({plan, count: byPlan[plan] ?? 0, share: total ? (byPlan[plan] ?? 0) / total : 0}))
})
const platforms = computed(() => {
    const byPlatform = data.value?.devices.byPlatform
    if (!byPlatform) return []
    const max = Math.max(1, ...platformIds.map((platform) => byPlatform[platform] ?? 0))
    return platformIds.map((platform) => ({platform, count: byPlatform[platform] ?? 0, width: ((byPlatform[platform] ?? 0) / max) * 100}))
})
const percent = (share: number) => `${Math.round(share * 100)}%`
const day = (date: string) => new Intl.DateTimeFormat("en-US", {dateStyle: "medium", timeZone: "UTC"}).format(new Date(`${date.slice(0, 10)}T00:00:00Z`))
</script>

<template>
    <div class="page-heading">
        <div>
            <p class="eyebrow">Overview</p>
            <h1>Dashboard</h1>
            <p class="muted small" aria-live="polite">
                <template v-if="data">Updated <DateLabel :value="data.measuredAt" relative /></template><template v-else-if="loading">Loading statistics…</template>
            </p>
        </div>
        <button type="button" class="icon-button" title="Refresh statistics" aria-label="Refresh statistics" :disabled="loading" @click="refresh()"><RefreshCw :size="18" :class="{spin: loading}" aria-hidden="true" /></button>
    </div>

    <p v-if="error" class="notice error" role="alert">{{ errorLabel(error) }}</p>
    <p v-if="loading && !data" class="state" role="status">Loading statistics…</p>

    <div v-if="data" :class="{loading}">
        <section aria-label="Key figures" class="tiles">
            <component :is="tile.to ? NuxtLink : 'div'" v-for="tile in tiles" :key="tile.label" :to="tile.to" class="tile">
                <span class="tile-label">{{ tile.label }}</span>
                <span class="tile-value" :class="{warn: tile.warn}">{{ tile.value }}</span>
                <span class="tile-note">{{ tile.note }}</span>
            </component>
        </section>

        <section class="card signups" aria-labelledby="signups-title">
            <div class="card-heading">
                <h2 id="signups-title">Signups, last 30 days</h2>
                <span class="muted small">UTC days</span>
            </div>
            <div class="grid two">
                <ColumnChart title="New users" unit="users" :points="data.signups.map((entry) => ({date: entry.date, value: entry.users}))" color="var(--series-1)" />
                <ColumnChart title="Paired devices" unit="devices" :points="data.signups.map((entry) => ({date: entry.date, value: entry.devices}))" color="var(--series-3)" />
            </div>
            <details class="data-table">
                <summary>Show as table</summary>
                <div class="table-scroll">
                    <table class="table">
                        <thead>
                            <tr>
                                <th scope="col">Day</th>
                                <th scope="col">New users</th>
                                <th scope="col">Paired devices</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr v-for="entry in [...data.signups].reverse()" :key="entry.date">
                                <td>{{ day(entry.date) }}</td>
                                <td class="num">{{ formatNumber(entry.users) }}</td>
                                <td class="num">{{ formatNumber(entry.devices) }}</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </details>
        </section>

        <div class="grid two breakdowns">
            <section class="card" aria-labelledby="plans-title">
                <div class="card-heading">
                    <h2 id="plans-title">Families by effective plan</h2>
                    <span class="muted small num">{{ formatNumber(data.families.total) }} families</span>
                </div>
                <div class="segments" role="img" :aria-label="plans.map((entry) => `${planNames[entry.plan]} ${formatNumber(entry.count)} (${percent(entry.share)})`).join(', ')">
                    <span
                        v-for="entry in plans.filter((item) => item.count > 0)"
                        :key="entry.plan"
                        class="segment"
                        :style="{flexGrow: entry.count, background: planColors[entry.plan], color: planInk[entry.plan]}"
                        :title="`${planNames[entry.plan]}: ${formatNumber(entry.count)} (${percent(entry.share)})`"
                        >{{ entry.share >= 0.12 ? percent(entry.share) : "" }}</span
                    >
                </div>
                <ul class="legend list-plain">
                    <li v-for="entry in plans" :key="entry.plan">
                        <span class="swatch" :style="{background: planColors[entry.plan]}" aria-hidden="true"></span>
                        <NuxtLink :to="`/users?plan=${entry.plan}&role=owner`" class="text-link">{{ planNames[entry.plan] }}</NuxtLink>
                        <span class="legend-value num"
                            ><strong>{{ formatNumber(entry.count) }}</strong> <span class="muted">{{ percent(entry.share) }}</span></span
                        >
                    </li>
                </ul>
            </section>

            <section class="card" aria-labelledby="platforms-title">
                <div class="card-heading">
                    <h2 id="platforms-title">Devices by platform</h2>
                    <NuxtLink to="/apps" class="text-link small">Apps</NuxtLink>
                </div>
                <ul class="bars">
                    <li v-for="entry in platforms" :key="entry.platform" class="bar-row">
                        <span><component :is="platformIcons[entry.platform]" :size="16" aria-hidden="true" />{{ platformNames[entry.platform] }}</span>
                        <span class="bar-track" aria-hidden="true"><span class="bar-fill" :style="{width: `${entry.width}%`}"></span></span>
                        <strong class="num">{{ formatNumber(entry.count) }}</strong>
                    </li>
                </ul>
                <p class="muted small devices-note">{{ formatNumber(data.devices.active) }} active · {{ formatNumber(data.devices.pending) }} pending · {{ formatNumber(data.devices.online) }} online now</p>
            </section>
        </div>

        <section class="card table-card activity" aria-labelledby="activity-title">
            <div class="card-heading activity-heading">
                <h2 id="activity-title">Recent admin activity</h2>
                <NuxtLink to="/audit" class="text-link small">Full audit log<ArrowRight :size="14" aria-hidden="true" /></NuxtLink>
            </div>
            <table class="table responsive">
                <thead>
                    <tr>
                        <th scope="col">Time</th>
                        <th scope="col">Admin</th>
                        <th scope="col">Action</th>
                        <th scope="col">Target</th>
                        <th scope="col">Result</th>
                    </tr>
                </thead>
                <tbody>
                    <tr v-for="entry in data.audit" :key="entry.id">
                        <td data-label="Time"><DateLabel :value="entry.createdAt" /></td>
                        <td data-label="Admin">{{ entry.actor }}</td>
                        <td data-label="Action" class="mono">{{ entry.action }}</td>
                        <td data-label="Target" class="mono">{{ entry.target }}</td>
                        <td data-label="Result" class="nowrap"><StatusBadge :status="entry.status" /></td>
                    </tr>
                    <tr v-if="!data.audit.length" class="empty">
                        <td colspan="5">No admin changes recorded yet.</td>
                    </tr>
                </tbody>
            </table>
        </section>
    </div>
</template>

<style scoped>
.tile-value.warn {
    color: var(--sun-ink);
}
.signups,
.breakdowns,
.activity {
    margin-top: 16px;
}
.data-table {
    margin-top: 16px;
}
.data-table summary {
    min-height: var(--touch);
    display: flex;
    align-items: center;
    cursor: pointer;
    color: var(--accent-deep);
    font-weight: 560;
    font-size: 0.9rem;
}
.data-table .table-scroll {
    max-height: 320px;
    overflow-y: auto;
}
.segments {
    display: flex;
    gap: 2px;
    height: 28px;
    margin-bottom: 12px;
    border-radius: 4px;
    overflow: hidden;
    background: var(--paper);
}
.segment {
    display: flex;
    align-items: center;
    min-width: 2px;
    padding-left: 8px;
    border-radius: 4px;
    color: #fff;
    font-size: 0.78rem;
    font-weight: 650;
    white-space: nowrap;
}
.legend li {
    flex-wrap: nowrap;
    padding: 8px 0;
}
.swatch {
    width: 12px;
    height: 12px;
    border-radius: 3px;
    flex: none;
}
.legend-value {
    margin-left: auto;
}
.devices-note {
    margin: 14px 0 0;
}
/* Matches the padding the other cards give their headings (the table-card itself is unpadded). */
.activity-heading {
    padding: 16px 16px 0;
}
@media (min-width: 720px) {
    .activity-heading {
        padding: 20px 20px 0;
    }
}
.activity-heading .text-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
}
</style>
