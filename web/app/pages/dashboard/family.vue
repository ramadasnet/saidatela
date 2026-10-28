<script setup lang="ts">
// Family settings: name, timezone, linked parents, invitations, plan and billing.
import {CreditCard, Mail, Trash2} from "lucide-vue-next"
import type {FamilySummary, PlanLimits} from "~~/shared/types/api"
import type {PlanId} from "~~/shared/types/domain"

definePageMeta({layout: "dashboard", middleware: "auth"})
useSeoMeta({title: "Family & plan"})

const auth = useAuthStore()
const route = useRoute()
const config = useRuntimeConfig()
const plans = config.public.plans as Record<PlanId, PlanLimits>
const {data: family, refresh} = await useFetch<FamilySummary>("/api/family")
const settings = ref({name: family.value?.name ?? "", timezone: family.value?.timezone ?? ""})
const inviteEmail = ref("")
const inviteLink = ref("")
const {busy, error, success, run} = useApiAction()
// Full IANA list when the browser supports it, otherwise the configurable fallback shortlist.
const timezones = (typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : config.public.timezoneFallbacks) as string[]

async function saveSettings() {
    const updated = await run(() => $fetch<FamilySummary>("/api/family", {method: "PATCH", body: settings.value}), "Family settings saved.")
    if (updated) {
        family.value = updated
    }
}

async function invite() {
    const result = await run(() => $fetch<{family: FamilySummary; link?: string}>("/api/family/invites", {method: "POST", body: {email: inviteEmail.value}}), "Invitation created.")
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
    if (!confirm(`Remove ${email} from your family?`)) {
        return
    }
    await run(() => api(`/api/family/members/${id}`, {method: "DELETE"}), "Parent removed.")
    await refresh()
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
            <p class="eyebrow">Family</p>
            <h2 style="margin: 0">{{ family.name }}</h2>
        </div>
        <p v-if="route.query.checkout === 'success'" class="alert alert-success" style="margin-bottom: 20px">Thank you! Your subscription is being activated; the plan updates as soon as Stripe confirms the payment.</p>
        <p v-if="error" class="alert alert-error" style="margin-bottom: 20px">{{ error }}</p>
        <p v-if="success" class="alert alert-success" style="margin-bottom: 20px">{{ success }}</p>

        <div class="grid grid-2">
            <form class="card" @submit.prevent="saveSettings">
                <div class="card-header"><h3>Settings</h3></div>
                <div class="stack">
                    <label class="field">Family name <input v-model="settings.name" class="input" type="text" required maxlength="80" /></label>
                    <label class="field">
                        Timezone <small>All limits, hours and schedules are interpreted in this timezone.</small>
                        <select v-model="settings.timezone" class="select">
                            <option v-for="zone in timezones" :key="zone" :value="zone">{{ zone }}</option>
                        </select>
                    </label>
                </div>
                <div class="form-actions"><button class="button button-primary" type="submit" :disabled="busy">Save</button></div>
            </form>

            <div class="card">
                <div class="card-header">
                    <h3>Plan</h3>
                    <span class="badge" :class="{'badge-teal': family.plan === 'plus', 'badge-sun': family.plan === 'max'}">{{ family.limits.name }}</span>
                </div>
                <div class="stats">
                    <div class="stat">
                        <strong>{{ family.usage.children }} / {{ family.limits.children }}</strong
                        ><small>Children</small>
                    </div>
                    <div class="stat">
                        <strong>{{ family.usage.parents }} / {{ family.limits.parents }}</strong
                        ><small>Parents</small>
                    </div>
                    <div class="stat">
                        <strong>{{ family.limits.devicesPerChild }}</strong
                        ><small>Devices per child</small>
                    </div>
                </div>
                <p v-if="family.promoEndsAt" class="alert alert-info" style="margin-top: 14px">
                    {{ family.limits.name }} is free until {{ formatDateTime(family.promoEndsAt) }} while we test {{ config.public.appName }}. Subscribe before then to keep it, otherwise your family moves to the {{ plans.free.name }} plan.
                </p>
                <p v-if="family.usage.children > family.limits.children || family.usage.unprotectedDevices > 0" class="alert alert-error" style="margin-top: 14px">
                    Your plan protects only the first {{ family.limits.children }} child{{ family.limits.children === 1 ? "" : "ren" }} and {{ family.limits.devicesPerChild }} device{{ family.limits.devicesPerChild === 1 ? "" : "s" }} per child. The
                    other devices enforce nothing until you upgrade.
                </p>
                <p v-if="family.subscriptionStatus" class="muted" style="margin-top: 14px; font-size: 0.9rem">
                    Subscription {{ family.subscriptionStatus }}<template v-if="family.planPeriodEnd">, renews or ends {{ formatDateTime(family.planPeriodEnd) }}</template
                    >.
                </p>
                <div v-if="auth.user?.isOwner" class="form-actions">
                    <button v-if="family.subscriptionStatus" class="button" type="button" :disabled="busy" @click="portal"><CreditCard :size="16" /> Manage billing</button>
                    <template v-for="(plan, id) in plans" :key="id">
                        <button v-if="id !== 'free' && (id !== family.plan || family.promoEndsAt)" class="button button-primary" type="button" :disabled="busy" @click="checkout(id as PlanId)">
                            {{ family.promoEndsAt ? "Subscribe" : family.plan === "free" ? "Upgrade" : "Switch" }} to {{ plan.name }} · {{ plan.priceEur }} €/year
                        </button>
                    </template>
                </div>
                <p v-else class="muted" style="font-size: 0.9rem">Only the family owner can change the plan.</p>
            </div>

            <div class="card">
                <div class="card-header"><h3>Parents</h3></div>
                <table class="table">
                    <tbody>
                        <tr v-for="member in family.members" :key="member.id">
                            <td>
                                <strong>{{ member.displayName || member.email }}</strong>
                                <br />
                                <span class="muted" style="font-size: 0.85rem">{{ member.email }}</span>
                            </td>
                            <td><span v-if="member.isOwner" class="badge">Owner</span></td>
                            <td style="text-align: right">
                                <button v-if="auth.user?.isOwner && !member.isOwner" class="icon-button" type="button" title="Remove parent" aria-label="Remove parent" :disabled="busy" @click="removeMember(member.id, member.email)">
                                    <Trash2 :size="15" />
                                </button>
                            </td>
                        </tr>
                        <tr v-for="pending in family.invites" :key="pending.id">
                            <td>
                                <strong>{{ pending.email }}</strong>
                                <br />
                                <span class="muted" style="font-size: 0.85rem">Invited, expires {{ formatDateTime(pending.expiresAt) }}</span>
                            </td>
                            <td><span class="badge badge-sun">Pending</span></td>
                            <td style="text-align: right">
                                <button v-if="auth.user?.isOwner" class="icon-button" type="button" title="Cancel invitation" aria-label="Cancel invitation" :disabled="busy" @click="cancelInvite(pending.id)"><Trash2 :size="15" /></button>
                            </td>
                        </tr>
                    </tbody>
                </table>
                <form v-if="auth.user?.isOwner" class="form-row" style="margin-top: 16px" @submit.prevent="invite">
                    <label class="field">Invite another parent <input v-model="inviteEmail" class="input" type="email" required placeholder="partner@example.com" /></label>
                    <button class="button button-primary" type="submit" :disabled="busy || family.members.length + family.invites.length >= family.limits.parents"><Mail :size="16" /> Invite</button>
                </form>
                <p v-if="family.members.length + family.invites.length >= family.limits.parents" class="muted" style="font-size: 0.85rem; margin-top: 10px">
                    Your plan allows {{ family.limits.parents }} parent account{{ family.limits.parents === 1 ? "" : "s" }}.
                </p>
                <p v-if="inviteLink" class="alert alert-info" style="margin-top: 12px; word-break: break-all">Email is not configured, share this link with the invited parent: {{ inviteLink }}</p>
            </div>
        </div>
    </div>
</template>
