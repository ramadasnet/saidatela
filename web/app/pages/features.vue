<script setup lang="ts">
// Feature matrix for Android, iOS, Windows and macOS.
import {ArrowRight, Check, Info, Minus, TriangleAlert} from "lucide-vue-next"
import type {MessageKey, Messages} from "~~/shared/i18n"
import {planIds} from "~~/shared/plans"
import type {PlanLimits} from "~~/shared/types/api"
import type {PlanId} from "~~/shared/types/domain"

const config = useRuntimeConfig()
const {t} = useI18n()

useSeoMeta({title: () => t("site.features.seoTitle"), description: () => t("site.features.seoDescription")})

type Support = "yes" | "partial" | "no"
type RowId = keyof Messages["site"]["features"]["rows"]

// Platform support per feature; `note` marks rows with a platform caveat in the dictionary, `plan` the
// plan setting that enables the feature (every plan has it otherwise).
const rows: {id: RowId; android: Support; ios: Support; windows: Support; macos: Support; note?: boolean; plan?: "customSchedules" | "locationSchedules" | "autoLocation" | "aiAdvice" | "mcp"}[] = [
    {id: "budget", android: "yes", ios: "yes", windows: "yes", macos: "yes", note: true},
    {id: "extraTime", android: "yes", ios: "yes", windows: "yes", macos: "yes"},
    {id: "hours", android: "yes", ios: "yes", windows: "yes", macos: "yes"},
    {id: "holiday", android: "yes", ios: "yes", windows: "yes", macos: "yes"},
    {id: "appPolicies", android: "yes", ios: "partial", windows: "yes", macos: "yes", note: true},
    {id: "blockSettings", android: "yes", ios: "no", windows: "yes", macos: "yes", note: true},
    {id: "blockStore", android: "yes", ios: "yes", windows: "yes", macos: "yes"},
    {id: "nextdns", android: "yes", ios: "partial", windows: "yes", macos: "partial", note: true},
    {id: "schedules", android: "yes", ios: "yes", windows: "yes", macos: "yes", plan: "customSchedules"},
    {id: "locationSchedules", android: "yes", ios: "yes", windows: "no", macos: "no", plan: "locationSchedules"},
    {id: "location", android: "yes", ios: "yes", windows: "yes", macos: "yes", note: true},
    {id: "autoLocation", android: "yes", ios: "yes", windows: "yes", macos: "yes", plan: "autoLocation"},
    {id: "timeline", android: "yes", ios: "partial", windows: "yes", macos: "yes", note: true},
    {id: "tamper", android: "yes", ios: "partial", windows: "partial", macos: "partial", note: true},
    {id: "guardianCode", android: "yes", ios: "yes", windows: "yes", macos: "yes"},
    {id: "notifications", android: "yes", ios: "yes", windows: "yes", macos: "yes"},
    {id: "aiAdvice", android: "yes", ios: "partial", windows: "yes", macos: "yes", note: true, plan: "aiAdvice"},
    {id: "mcp", android: "yes", ios: "yes", windows: "yes", macos: "yes", plan: "mcp"},
    {id: "appLock", android: "yes", ios: "yes", windows: "yes", macos: "yes"}
]
const plans = config.public.plans as Record<PlanId, PlanLimits>
const rowPlans = (row: (typeof rows)[number]) => planIds.map((id) => ({id, name: plans[id].name, included: !row.plan || plans[id][row.plan]}))
const rowText = (id: RowId, field: "name" | "description" | "note") => t(`site.features.rows.${id}.${field}` as MessageKey)
const openSourceText = computed(() => t("site.openSource.text", {app: config.public.appName}))
</script>

<template>
    <div class="shell page-shell">
        <div class="page-heading">
            <p class="eyebrow">{{ t("site.features.eyebrow") }}</p>
            <h1>
                {{ t("site.features.titleLead", {app: config.public.appName}) }} <em>{{ t("site.features.titleEmphasis") }}</em> {{ t("site.features.titleTail") }}
            </h1>
            <p>{{ t("site.features.intro", {app: config.public.appName}) }}</p>
        </div>
        <table class="compare">
            <thead>
                <tr>
                    <th>{{ t("site.features.feature") }}</th>
                    <th style="width: 130px">Android</th>
                    <th style="width: 130px">iOS</th>
                    <th style="width: 130px">Windows</th>
                    <th style="width: 130px">macOS</th>
                </tr>
            </thead>
            <tbody>
                <tr v-for="row in rows" :key="row.id">
                    <td>
                        <strong><LinkedText :text="rowText(row.id, 'name')" /></strong>
                        <p class="muted" style="margin: 4px 0 0; font-size: 0.92rem"><LinkedText :text="rowText(row.id, 'description')" /></p>
                        <p v-if="row.note" class="feature-note"><Info :size="14" /> {{ rowText(row.id, "note") }}</p>
                        <p class="feature-plans">
                            <span class="plan-label">{{ t("site.features.plans") }}</span>
                            <span v-for="plan in rowPlans(row)" :key="plan.id" class="badge" :class="plan.included ? 'badge-accent' : 'badge-gray'"><Check v-if="plan.included" :size="12" /><Minus v-else :size="12" /> {{ plan.name }}</span>
                        </p>
                    </td>
                    <td v-for="platform in ['android', 'ios', 'windows', 'macos'] as const" :key="platform">
                        <span class="platform-label">{{ t(`dashboard.devices.${platform}`) }}</span>
                        <span v-if="row[platform] === 'yes'" class="badge badge-teal"><Check :size="13" /> {{ t("site.features.yes") }}</span>
                        <span v-else-if="row[platform] === 'partial'" class="badge badge-sun"><TriangleAlert :size="13" /> {{ t("site.features.partial") }}</span>
                        <span v-else class="badge"><Minus :size="13" /> {{ t("site.features.no") }}</span>
                    </td>
                </tr>
            </tbody>
        </table>
        <div class="form-actions" style="margin-top: 32px">
            <NuxtLink class="button button-primary button-large" to="/pricing">{{ t("site.features.comparePlans") }} <ArrowRight class="arrow" :size="17" /></NuxtLink>
            <NuxtLink class="button button-large" to="/login">{{ t("site.features.startFree") }}</NuxtLink>
        </div>
        <div class="card" style="margin-top: 32px">
            <h3 style="margin: 0 0 6px">{{ t("site.openSource.title") }}</h3>
            <p class="muted" style="margin: 0"><LinkedText :text="openSourceText" :link="t('site.openSource.link')" :href="sourceUrl" /></p>
        </div>
    </div>
</template>
