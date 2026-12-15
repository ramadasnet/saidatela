<script setup lang="ts">
// Family settings: name, timezone, linked parents, invitations, plan and billing.
import {CalendarClock, CreditCard, Mail, RotateCcw, Trash2} from "lucide-vue-next"
import type {MessageKey} from "~~/shared/i18n"
import {isPlanAtLeast} from "~~/shared/plans"
import type {FamilySummary, PlanLimits, PlansResponse} from "~~/shared/types/api"
import {defaultTimelineRetentionDays, timelineRetentionOptions, type PlanId, type TimelineRetentionDays} from "~~/shared/types/domain"

definePageMeta({layout: "dashboard", middleware: "auth"})
const {t, dateTime, price} = useI18n()
const {confirm} = useConfirm()
useSeoMeta({title: () => t("dashboard.family.title")})

const auth = useAuthStore()
const route = useRoute()
const config = useRuntimeConfig()
const {timezoneFallbacks} = useAppConfig()
// Live plan data and billing availability resolved on the server; baked config is the fallback.
const {data: plansData} = await useFetch<PlansResponse>("/api/plans", {
    default: () => ({
        plans: config.public.plans as Record<PlanId, PlanLimits>,
        billingConfigured: Boolean(config.public.billingConfigured),
        promo: null
    })
})
const plans = computed(() => plansData.value.plans)
const billingConfigured = computed(() => plansData.value.billingConfigured)
const {data: family, refresh} = await useFamily()
const {
    form: settings,
    dirty: settingsDirty,
    saved: settingsSaved,
    reset: resetSettings
} = useFormSync(() => ({
    name: family.value?.name ?? "",
    timezone: family.value?.timezone ?? "",
    timelineRetentionDays: family.value?.timelineRetentionDays ?? defaultTimelineRetentionDays
}))
// Track the last synced retention so unrelated saves omit an unchanged (or stale) effective value.
const syncedRetention = ref(settings.value.timelineRetentionDays)
watch(
    () => [settingsDirty.value, settings.value.timelineRetentionDays] as const,
    ([dirty, days]) => {
        if (!dirty) {
            syncedRetention.value = days
        }
    }
)
const inviteEmail = ref("")
const inviteLink = ref("")
const {busy, error, success, run} = useApiAction()
const settingsValidationError = ref("")
const startCheckout = useCheckout(run)
// Full IANA list when the browser supports it, otherwise the configurable fallback shortlist.
const timezones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : timezoneFallbacks

watch(
    () => settings.value.name,
    (name) => {
        if (settingsValidationError.value && name.trim()) {
            settingsValidationError.value = ""
        }
    }
)

async function saveSettings(): Promise<boolean> {
    settingsValidationError.value = ""
    if (!settings.value.name.trim()) {
        settingsValidationError.value = t("dashboard.validation.nameRequired")
        return false
    }
    // Snapshot before the request: anything typed while the save is in flight stays dirty afterwards.
    const sent = {...settings.value}
    const retentionChanged = sent.timelineRetentionDays !== syncedRetention.value
    const body = retentionChanged ? sent : {name: sent.name, timezone: sent.timezone}
    const updated = await run(() => $fetch<FamilySummary>("/api/family", {method: "PATCH", body}))
    if (updated) {
        const savedRetention = retentionChanged ? sent.timelineRetentionDays : updated.timelineRetentionDays
        if (!retentionChanged && settings.value.timelineRetentionDays === syncedRetention.value) {
            settings.value.timelineRetentionDays = savedRetention
        }
        syncedRetention.value = savedRetention
        settingsSaved({...sent, timelineRetentionDays: savedRetention})
        family.value = updated
        return true
    }
    return false
}

const settingsFormEl = ref<HTMLFormElement | null>(null)
registerUnsavedForm(
    settingsDirty,
    saveSettings,
    () => {
        settingsValidationError.value = ""
        resetSettings()
        syncedRetention.value = settings.value.timelineRetentionDays
    },
    settingsFormEl,
    computed(() => settingsValidationError.value || error.value)
)

async function invite() {
    const result = await run(() => $fetch<{family: FamilySummary; link?: string}>("/api/family/invites", {method: "POST", body: {email: inviteEmail.value}}), t("dashboard.family.inviteCreated"))
    if (result) {
        family.value = result.family
        inviteLink.value = result.link ?? ""
        inviteEmail.value = ""
    }
}

async function cancelInvite(id: string) {
    await run(() => api(`/api/family/invites/${id}`, {method: "DELETE"}))
    await refresh()
}

async function removeMember(id: string, email: string) {
    if (!(await confirm({title: t("dashboard.family.removeParent"), message: t("dashboard.family.removeConfirm", {email}), danger: true}))) {
        return
    }
    await run(() => api(`/api/family/members/${id}`, {method: "DELETE"}), t("dashboard.family.removed"))
    await refresh()
}

// Timeline retention option label, annotated with the Max plan name when locked on lower plans.
function retentionOptionLabel(days: TimelineRetentionDays): string {
    const label = t(`dashboard.family.timelineRetentionOptions.days${days}` as MessageKey)
    return family.value && days > family.value.limits.timelineRetentionDays ? t("dashboard.family.timelineRetentionMaxOnly", {label, plan: plans.value.max.name}) : label
}

// Stripe subscription status in words; unknown statuses are shown as they come.
function statusLabel(status: string): string {
    const key = `dashboard.family.statuses.${status}` as MessageKey
    const label = t(key)
    return label === key ? status : label
}

// Colour of the subscription status dot: renewing, needs attention, or ended.
function statusTone(status: string): string {
    return ["active", "trialing"].includes(status) ? "good" : ["canceled", "incomplete_expired"].includes(status) ? "ended" : "warn"
}

// Label of the period end date, which means something else for each status.
function periodEndLabel(status: string): string {
    return t(status === "scheduled_cancel" ? "dashboard.family.endsOn" : ["canceled", "incomplete_expired"].includes(status) ? "dashboard.family.endedOn" : "dashboard.family.renewsOn")
}

const periodEnd = computed(() => (family.value?.planPeriodEnd ? dateTime(family.value.planPeriodEnd, {dateStyle: "long"}) : ""))
const paidPlanName = computed(() => (family.value ? plans.value[family.value.paidPlan].name : ""))
// A renewing subscription can be downgraded; a scheduled downgrade can be undone until the period ends.
const canDowngrade = computed(() => ["active", "trialing", "past_due"].includes(family.value?.subscriptionStatus ?? "") && family.value?.paidPlan !== "free")
const downgradeScheduled = computed(() => family.value?.subscriptionStatus === "scheduled_cancel")

// Checkout button label, for example "Upgrade to Plus · 39 €/year".
function checkoutLabel(id: PlanId, plan: PlanLimits): string {
    const action = family.value?.promoEndsAt ? "subscribeTo" : isPlanAtLeast(id, family.value?.plan ?? "free") ? "upgradeTo" : "switchTo"
    const label = t(`dashboard.family.${action}`, {plan: plan.name, price: t("common.time.perYear", {price: price(plan.priceEur)})})
    return billingConfigured.value ? label : `${label} (${t("common.soon")})`
}

async function checkout(plan: PlanId) {
    if (billingConfigured.value && plan !== "free" && (await startCheckout(plan, plans.value[plan]))) {
        await refresh()
        success.value = t("dashboard.family.planChanged", {plan: plans.value[plan].name})
    }
}

async function downgrade() {
    const params = {plan: paidPlanName.value, free: plans.value.free.name, date: periodEnd.value}
    if (!(await confirm({title: t("dashboard.family.downgradeTitle", params), message: t("dashboard.family.downgradeConfirm", params), action: t("dashboard.family.downgrade", params), danger: true}))) {
        return
    }
    const updated = await run(() => $fetch<FamilySummary>("/api/billing/downgrade", {method: "POST"}), t("dashboard.family.downgraded", params))
    if (updated) {
        family.value = updated
    }
}

async function reactivate() {
    const updated = await run(() => $fetch<FamilySummary>("/api/billing/reactivate", {method: "POST"}), t("dashboard.family.reactivated", {plan: paidPlanName.value}))
    if (updated) {
        family.value = updated
    }
}

async function portal() {
    const result = await run(() => $fetch<{url: string}>("/api/billing/portal", {method: "POST"}))
    if (result?.url) {
        window.location.href = result.url
    }
}
</script>

<template>
    <div v-if="family">
        <div class="page-heading">
            <p class="eyebrow">{{ t("dashboard.family.eyebrow") }}</p>
            <h2>{{ family.name }}</h2>
        </div>
        <p v-if="route.query.checkout === 'success'" class="alert alert-success" style="margin-bottom: 20px">{{ t("dashboard.family.checkoutSuccess") }}</p>
        <p v-if="error" class="alert alert-error" style="margin-bottom: 20px">{{ error }}</p>
        <p v-if="success" class="alert alert-success" style="margin-bottom: 20px">{{ success }}</p>

        <div class="grid grid-2">
            <form ref="settingsFormEl" class="card" @submit.prevent="saveSettings">
                <div class="card-header">
                    <h3>{{ t("dashboard.family.settings") }}</h3>
                </div>
                <div class="stack">
                    <label class="field">{{ t("dashboard.family.familyName") }} <input v-model="settings.name" class="input" type="text" required maxlength="80" /></label>
                    <label class="field">
                        {{ t("dashboard.family.timezone") }} <small>{{ t("dashboard.family.timezoneHelp") }}</small>
                        <select v-model="settings.timezone" class="select">
                            <option v-for="zone in timezones" :key="zone" :value="zone">{{ zone }}</option>
                        </select>
                    </label>
                    <label class="field">
                        {{ t("dashboard.family.timelineRetention") }} <small>{{ t("dashboard.family.timelineRetentionHelp") }}</small>
                        <select v-model.number="settings.timelineRetentionDays" class="select">
                            <option v-for="days in timelineRetentionOptions" :key="days" :value="days" :disabled="days > family.limits.timelineRetentionDays">{{ retentionOptionLabel(days) }}</option>
                        </select>
                    </label>
                </div>
                <div v-if="settingsValidationError" class="form-actions">
                    <span class="alert alert-error">{{ settingsValidationError }}</span>
                </div>
            </form>

            <div class="card">
                <div class="card-header">
                    <h3>{{ t("dashboard.family.parents") }}</h3>
                </div>
                <table class="table">
                    <tbody>
                        <tr v-for="member in family.members" :key="member.id">
                            <td>
                                <strong>{{ member.displayName || member.email }}</strong>
                                <br />
                                <span class="muted" style="font-size: 0.85rem">{{ member.email }}</span>
                            </td>
                            <td>
                                <span v-if="member.isOwner" class="badge">{{ t("dashboard.family.owner") }}</span>
                            </td>
                            <td style="text-align: right">
                                <button
                                    v-if="auth.user?.isOwner && !member.isOwner"
                                    class="icon-button"
                                    type="button"
                                    :title="t('dashboard.family.removeParent')"
                                    :aria-label="t('dashboard.family.removeParent')"
                                    :disabled="busy"
                                    @click="removeMember(member.id, member.email)"
                                >
                                    <Trash2 :size="15" />
                                </button>
                            </td>
                        </tr>
                        <tr v-for="pending in family.invites" :key="pending.id">
                            <td>
                                <strong>{{ pending.email }}</strong>
                                <br />
                                <span class="muted" style="font-size: 0.85rem">{{ t("dashboard.family.invited", {date: dateTime(pending.expiresAt)}) }}</span>
                            </td>
                            <td>
                                <span class="badge badge-sun">{{ t("dashboard.family.pending") }}</span>
                            </td>
                            <td style="text-align: right">
                                <button v-if="auth.user?.isOwner" class="icon-button" type="button" :title="t('dashboard.family.cancelInvite')" :aria-label="t('dashboard.family.cancelInvite')" :disabled="busy" @click="cancelInvite(pending.id)">
                                    <Trash2 :size="15" />
                                </button>
                            </td>
                        </tr>
                    </tbody>
                </table>
                <form v-if="auth.user?.isOwner" class="form-row" style="margin-top: 16px" @submit.prevent="invite">
                    <label class="field">{{ t("dashboard.family.inviteLabel") }} <input v-model="inviteEmail" class="input" type="email" required :placeholder="t('dashboard.family.invitePlaceholder')" /></label>
                    <button class="button button-primary" type="submit" :disabled="busy || family.members.length + family.invites.length >= family.limits.parents"><Mail :size="16" /> {{ t("dashboard.family.invite") }}</button>
                </form>
                <p v-if="family.members.length + family.invites.length >= family.limits.parents" class="muted" style="font-size: 0.85rem; margin-top: 10px">
                    {{ t("dashboard.family.parentsLimit", {count: family.limits.parents}) }}
                </p>
                <p v-if="inviteLink" class="alert alert-info" style="margin-top: 12px; word-break: break-all">{{ t("dashboard.family.inviteLink", {link: inviteLink}) }}</p>
            </div>
        </div>

        <section class="card plan-card">
            <div class="card-header">
                <h3>{{ t("dashboard.family.plan") }}</h3>
                <span class="badge" :class="{'badge-teal': family.plan === 'plus', 'badge-sun': family.plan === 'max'}">{{ family.limits.name }}</span>
            </div>
            <div class="stats">
                <div class="stat">
                    <strong>{{ family.usage.children }} / {{ family.limits.children }}</strong
                    ><small>{{ t("dashboard.family.children") }}</small>
                </div>
                <div class="stat">
                    <strong>{{ family.usage.parents }} / {{ family.limits.parents }}</strong
                    ><small>{{ t("dashboard.family.parents") }}</small>
                </div>
                <div class="stat">
                    <strong>{{ family.limits.devicesPerChild }}</strong><small>{{ t("dashboard.family.devicesPerChild") }}</small>
                </div>
            </div>
            <div v-if="family.subscriptionStatus" class="subscription">
                <div class="subscription-item">
                    <span class="icon-chip"><CreditCard :size="16" /></span>
                    <div>
                        <small>{{ t("dashboard.family.subscription") }}</small>
                        <strong><span class="status-dot" :class="statusTone(family.subscriptionStatus)" /> {{ statusLabel(family.subscriptionStatus) }}</strong>
                    </div>
                </div>
                <div v-if="periodEnd" class="subscription-item">
                    <span class="icon-chip"><CalendarClock :size="16" /></span>
                    <div>
                        <small>{{ periodEndLabel(family.subscriptionStatus) }}</small>
                        <strong>{{ periodEnd }}</strong>
                    </div>
                </div>
            </div>
            <div v-if="downgradeScheduled" class="alert alert-warn alert-row plan-alert">
                <span>{{ t(periodEnd ? "dashboard.family.downgradePending" : "dashboard.family.downgradePendingNoDate", {plan: paidPlanName, free: plans.free.name, date: periodEnd}) }}</span>
                <button v-if="auth.user?.isOwner" class="button button-small button-teal" type="button" :disabled="busy" @click="reactivate"><RotateCcw :size="15" /> {{ t("dashboard.family.reactivate", {plan: paidPlanName}) }}</button>
            </div>
            <p v-if="family.promoEndsAt" class="alert alert-info plan-alert">
                {{ t("dashboard.family.promo", {plan: family.limits.name, date: dateTime(family.promoEndsAt), app: config.public.appName, free: plans.free.name}) }}
            </p>
            <p v-if="family.usage.children > family.limits.children || family.usage.unprotectedDevices > 0" class="alert alert-error plan-alert">
                {{
                    t("dashboard.family.overLimit", {
                        children: t("dashboard.family.childrenCount", {count: family.limits.children}),
                        devices: t("dashboard.family.devicesCount", {count: family.limits.devicesPerChild})
                    })
                }}
            </p>
            <div v-if="auth.user?.isOwner" class="form-actions">
                <template v-for="(plan, id) in plans" :key="id">
                    <button v-if="id !== 'free' && id !== family.paidPlan" class="button button-primary" type="button" :disabled="busy || !billingConfigured" @click="checkout(id as PlanId)">
                        {{ checkoutLabel(id as PlanId, plan) }}
                    </button>
                </template>
                <button v-if="family.subscriptionStatus" class="button" type="button" :disabled="busy" @click="portal"><CreditCard :size="16" /> {{ t("dashboard.family.manageBilling") }}</button>
                <button v-if="canDowngrade" class="button downgrade" type="button" :disabled="busy" @click="downgrade">{{ t("dashboard.family.downgrade", {free: plans.free.name}) }}</button>
            </div>
            <p v-else class="muted" style="font-size: 0.9rem; margin-top: 14px">{{ t("dashboard.family.ownerOnly") }}</p>
        </section>
    </div>
</template>

<style scoped>
.plan-card {
    margin-top: 16px;
}
/* Wider tiles so long translated labels (Elternteile, Responsáveis) fit on phones. */
.stats {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 128px), 1fr));
}
.plan-alert {
    margin-top: 14px;
}
.subscription {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
    margin-top: 14px;
    border: 1px solid var(--line);
    border-radius: 12px;
    overflow: hidden;
}
.subscription-item {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 16px;
    box-shadow: -1px -1px 0 var(--line);
}
.subscription-item small {
    display: block;
    color: var(--ink-3);
    font-family: var(--font-mono);
    font-size: 0.68rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
}
.subscription-item strong {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-weight: 600;
}
.status-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--sun);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--sun) 20%, transparent);
}
.status-dot.good {
    background: var(--moss);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--moss) 20%, transparent);
}
.status-dot.ended {
    background: var(--danger);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--danger) 20%, transparent);
}
.downgrade {
    margin-left: auto;
    color: var(--ink-2);
}
</style>
