<script setup lang="ts">
// Family settings: name, timezone, linked parents, invitations, plan and billing.
import {CreditCard, Mail, Trash2} from "lucide-vue-next"
import type {MessageKey} from "~~/shared/i18n"
import type {FamilySummary, PlanLimits} from "~~/shared/types/api"
import type {PlanId} from "~~/shared/types/domain"

definePageMeta({layout: "dashboard", middleware: "auth"})
const {t, dateTime, price} = useI18n()
const {confirm} = useConfirm()
useSeoMeta({title: () => t("dashboard.family.title")})

const auth = useAuthStore()
const route = useRoute()
const config = useRuntimeConfig()
// Live plan data with the Creem prices loaded at startup; the baked public config is the fallback.
const {data: plans} = await useFetch<Record<PlanId, PlanLimits>>("/api/plans", {default: () => config.public.plans as Record<PlanId, PlanLimits>})
const {data: family, refresh} = await useFetch<FamilySummary>("/api/family")
const {form: settings, dirty: settingsDirty, saved: settingsSaved} = useFormSync(() => ({name: family.value?.name ?? "", timezone: family.value?.timezone ?? ""}))
const inviteEmail = ref("")
const inviteLink = ref("")
const {busy, error, success, run} = useApiAction()
// Full IANA list when the browser supports it, otherwise the configurable fallback shortlist.
const timezones = (typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : config.public.timezoneFallbacks) as string[]

async function saveSettings() {
    // Snapshot before the request: anything typed while the save is in flight stays dirty afterwards.
    const sent = {...settings.value}
    const updated = await run(() => $fetch<FamilySummary>("/api/family", {method: "PATCH", body: sent}), t("dashboard.family.saved"))
    if (updated) {
        settingsSaved(sent)
        family.value = updated
    }
}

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

// Creem subscription status in words; unknown statuses are shown as they come.
function statusLabel(status: string): string {
    const key = `dashboard.family.statuses.${status}` as MessageKey
    const label = t(key)
    return label === key ? status : label
}

// Checkout button label, for example "Upgrade to Plus · 39 €/year".
function checkoutLabel(plan: PlanLimits): string {
    const action = family.value?.promoEndsAt ? "subscribeTo" : family.value?.plan === "free" ? "upgradeTo" : "switchTo"
    return t(`dashboard.family.${action}`, {plan: plan.name, price: t("common.time.perYear", {price: price(plan.priceEur)})})
}

async function checkout(plan: PlanId) {
    const result = await run(() => $fetch<{url: string}>("/api/billing/checkout", {method: "POST", body: {plan}}))
    if (result?.url) {
        window.location.href = result.url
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
            <form class="card" @submit.prevent="saveSettings">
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
                </div>
                <div class="form-actions">
                    <button class="button button-primary" type="submit" :disabled="busy || !settingsDirty">{{ t("dashboard.actions.save") }}</button>
                </div>
            </form>

            <div class="card">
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
                        <strong>{{ family.limits.devicesPerChild }}</strong
                        ><small>{{ t("dashboard.family.devicesPerChild") }}</small>
                    </div>
                </div>
                <p v-if="family.promoEndsAt" class="alert alert-info" style="margin-top: 14px">
                    {{ t("dashboard.family.promo", {plan: family.limits.name, date: dateTime(family.promoEndsAt), app: config.public.appName, free: plans.free.name}) }}
                </p>
                <p v-if="family.usage.children > family.limits.children || family.usage.unprotectedDevices > 0" class="alert alert-error" style="margin-top: 14px">
                    {{
                        t("dashboard.family.overLimit", {
                            children: t("dashboard.family.childrenCount", {count: family.limits.children}),
                            devices: t("dashboard.family.devicesCount", {count: family.limits.devicesPerChild})
                        })
                    }}
                </p>
                <p v-if="family.subscriptionStatus" class="muted" style="margin-top: 14px; font-size: 0.9rem">
                    {{
                        family.planPeriodEnd
                            ? t("dashboard.family.subscriptionRenews", {status: statusLabel(family.subscriptionStatus), date: dateTime(family.planPeriodEnd)})
                            : t("dashboard.family.subscription", {status: statusLabel(family.subscriptionStatus)})
                    }}
                </p>
                <div v-if="auth.user?.isOwner" class="form-actions">
                    <button v-if="family.subscriptionStatus" class="button" type="button" :disabled="busy" @click="portal"><CreditCard :size="16" /> {{ t("dashboard.family.manageBilling") }}</button>
                    <template v-for="(plan, id) in plans" :key="id">
                        <button v-if="id !== 'free' && (id !== family.plan || family.promoEndsAt)" class="button button-primary" type="button" :disabled="busy" @click="checkout(id as PlanId)">
                            {{ checkoutLabel(plan) }}
                        </button>
                    </template>
                </div>
                <p v-else class="muted" style="font-size: 0.9rem">{{ t("dashboard.family.ownerOnly") }}</p>
            </div>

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
    </div>
</template>

<style scoped>
/* Wider tiles so long translated labels (Elternteile, Responsáveis) fit on phones. */
.stats {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 128px), 1fr));
}
</style>
