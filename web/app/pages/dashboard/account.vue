<script setup lang="ts">
// Account preferences, the family's AI advice toggle and the list of MCP clients approved on the consent page.
import {defaultMeasurementSystem} from "~~/shared/measurement"
import type {AccountSummary, FamilySummary, McpConnectionSummary} from "~~/shared/types/api"
import {defaultNotificationLevel} from "~~/shared/types/domain"

definePageMeta({layout: "dashboard", middleware: "auth"})
const {t, dateTime, timeAgo} = useI18n()
useSeoMeta({title: () => t("dashboard.account.title")})

const auth = useAuthStore()
const accountKey = `dashboard-account:${auth.user?.id}`
const {payload} = useNuxtApp()
const cachedAccount = Boolean(payload.data[accountKey])
const {
    data: account,
    status,
    refresh
} = useFetch<AccountSummary>("/api/account", {
    key: accountKey,
    lazy: true,
    server: false,
    immediate: !cachedAccount,
    getCachedData: (key, app, {cause}) => (cause === "initial" ? app.payload.data[key] : undefined)
})
onMounted(() => {
    if (cachedAccount) void refresh()
})
const {data: family} = await useFamily()
const measurementSystem = ref(auth.user?.measurementSystem ?? defaultMeasurementSystem)
const notificationLevel = ref(account.value?.notificationLevel ?? defaultNotificationLevel)
const {busy, error, success, run} = useApiAction()
const {confirm} = useConfirm()
const accountBusy = computed(() => busy.value || status.value === "pending")

function updateAccount(summary: AccountSummary) {
    account.value = summary
    payload.data[accountKey] = summary
}

// Keep the session copy read by the device map in step with the saved preference.
watch(
    account,
    (summary) => {
        if (summary && auth.user?.id === summary.id) {
            auth.user.measurementSystem = summary.measurementSystem
            measurementSystem.value = summary.measurementSystem
        }
    },
    {immediate: true}
)
watch(
    () => account.value?.notificationLevel,
    (level) => (notificationLevel.value = level ?? defaultNotificationLevel)
)

// Update the account and the session copy used by other dashboard pages.
async function saveMeasurementSystem() {
    const updated = await run(() => api<Pick<AccountSummary, "measurementSystem">>("/api/account", {method: "PATCH", body: {measurementSystem: measurementSystem.value}}), t("dashboard.account.unitsSaved"))
    if (updated && account.value) {
        updateAccount({...account.value, measurementSystem: updated.measurementSystem})
    }
    measurementSystem.value = account.value?.measurementSystem ?? defaultMeasurementSystem
}

async function saveNotificationLevel() {
    const updated = await run(() => api<Pick<AccountSummary, "notificationLevel">>("/api/account", {method: "PATCH", body: {notificationLevel: notificationLevel.value}}), t("dashboard.account.notificationsSaved"))
    if (updated && account.value) {
        updateAccount({...account.value, notificationLevel: updated.notificationLevel})
        await refreshNuxtData("notifications")
    }
    notificationLevel.value = account.value?.notificationLevel ?? defaultNotificationLevel
}

// Turn the AI advice of the whole family on or off.
async function setAiAdvice(enabled: boolean) {
    const updated = await run(() => $fetch<FamilySummary>("/api/family", {method: "PATCH", body: {aiAdvice: enabled}}), t(enabled ? "dashboard.account.aiAdviceOn" : "dashboard.account.aiAdviceOff"))
    if (updated) {
        family.value = updated
    }
}

// Turn support access on (after confirmation, also to extend) or off.
async function setSupportAccess(enabled: boolean) {
    const summary = account.value
    if (!summary || (enabled && !(await confirm({title: t("dashboard.account.supportTitle"), message: t("dashboard.account.supportConfirm", {days: summary.supportAccessDays})})))) {
        return
    }
    const supportAccess = {familyId: summary.familyId, days: enabled ? summary.supportAccessDays : null}
    const updated = await run(() => api<Pick<AccountSummary, "supportAccess">>("/api/account", {method: "PATCH", body: {supportAccess}}), t(enabled ? "dashboard.account.supportGranted" : "dashboard.account.supportRevoked"))
    if (updated && account.value) {
        updateAccount({...account.value, supportAccess: updated.supportAccess})
    }
}

// Revoke one MCP connection after confirmation; the API answers with the updated account.
async function revoke(connection: McpConnectionSummary) {
    if (!(await confirm({title: t("dashboard.account.revoke"), message: t("dashboard.account.revokeConfirm", {name: connection.clientName}), danger: true}))) {
        return
    }
    const updated = await run(() => api<AccountSummary>(`/api/account/mcp-connections/${connection.id}`, {method: "DELETE"}), t("dashboard.account.revoked"))
    if (updated) {
        updateAccount(updated)
    }
}
</script>

<template>
    <div>
        <div class="page-heading">
            <p class="eyebrow">{{ t("dashboard.account.title") }}</p>
            <h2>{{ account?.displayName || account?.email || t("dashboard.account.title") }}</h2>
        </div>
        <div v-if="status === 'error' && !account" class="alert alert-warn alert-row" role="alert">
            {{ t("common.errors.generic") }}
            <button class="button button-small" type="button" @click="refresh()">{{ t("dashboard.actions.retry") }}</button>
        </div>
        <p v-else-if="!account" class="muted" role="status">{{ t("common.loading") }}</p>
        <template v-else>
            <p v-if="error" class="alert alert-error" role="alert" style="margin-bottom: 20px">{{ error }}</p>
            <p v-if="success" class="alert alert-success" role="status" style="margin-bottom: 20px">{{ success }}</p>

            <div class="grid grid-2" style="margin-bottom: 16px">
                <div class="card">
                    <div class="card-header">
                        <h3>{{ t("common.language") }}</h3>
                    </div>
                    <div class="row spread">
                        <p class="muted" style="margin: 0; font-size: 0.9rem">{{ t("dashboard.account.languageHelp") }}</p>
                        <LanguageSelect />
                    </div>
                </div>

                <div class="card">
                    <div class="card-header">
                        <h3>
                            <label for="measurement-units">{{ t("dashboard.account.units") }}</label>
                        </h3>
                    </div>
                    <div class="row spread">
                        <p id="measurement-units-help" class="muted" style="margin: 0; font-size: 0.9rem">{{ t("dashboard.account.unitsHelp") }}</p>
                        <select id="measurement-units" v-model="measurementSystem" class="select compact" aria-describedby="measurement-units-help" :disabled="accountBusy" @change="saveMeasurementSystem">
                            <option value="metric">{{ t("dashboard.account.unitsMetric") }}</option>
                            <option value="imperial">{{ t("dashboard.account.unitsImperial") }}</option>
                        </select>
                    </div>
                </div>
            </div>

            <div class="card" style="margin-bottom: 16px">
                <div class="card-header">
                    <h3>
                        <label for="notification-level">{{ t("dashboard.notifications.title") }}</label>
                    </h3>
                </div>
                <div class="row spread">
                    <p id="notification-level-help" class="muted" style="margin: 0; font-size: 0.9rem">{{ t("dashboard.account.notificationsHelp") }}</p>
                    <select id="notification-level" v-model="notificationLevel" class="select compact" aria-describedby="notification-level-help" :disabled="accountBusy" @change="saveNotificationLevel">
                        <option value="all">{{ t("dashboard.account.notificationsAll") }}</option>
                        <option value="important">{{ t("dashboard.account.notificationsImportant") }}</option>
                    </select>
                </div>
            </div>

            <div class="grid grid-2" style="margin-bottom: 16px">
                <div v-if="family" class="card">
                    <div class="card-header">
                        <h3>{{ t("dashboard.account.aiAdvice") }}</h3>
                        <button
                            class="switch"
                            :class="{on: family.aiAdvice.enabled}"
                            type="button"
                            role="switch"
                            :aria-checked="family.aiAdvice.enabled"
                            :aria-label="t('dashboard.account.aiAdvice')"
                            :disabled="busy || !family.limits.aiAdvice"
                            @click="setAiAdvice(!family.aiAdvice.enabled)"
                        />
                    </div>
                    <p class="muted" style="margin: 0; font-size: 0.9rem">{{ t("dashboard.account.aiAdviceHelp") }}</p>
                    <p v-if="!family.limits.aiAdvice" class="alert alert-warn" style="margin-top: 14px">
                        {{ t("dashboard.account.aiAdviceRequiresMax") }} <NuxtLink to="/pricing?highlight=max">{{ t("dashboard.account.aiAdviceUpgrade") }}</NuxtLink>
                    </p>
                </div>

                <div class="card">
                    <div class="card-header">
                        <h3>{{ t("dashboard.account.supportTitle") }}</h3>
                    </div>
                    <p class="muted" style="margin: 0; font-size: 0.9rem">{{ t("dashboard.account.supportHelp", {days: account.supportAccessDays}) }}</p>
                    <div class="row spread" style="margin-top: 14px">
                        <strong>{{ account.supportAccess ? t("dashboard.account.supportOn", {date: dateTime(account.supportAccess.expiresAt)}) : t("dashboard.account.supportOff") }}</strong>
                        <div class="row">
                            <button v-if="account.supportAccess" class="button" type="button" :disabled="accountBusy" @click="setSupportAccess(true)">{{ t("dashboard.account.supportExtend") }}</button>
                            <button class="button" :class="{'button-primary': !account.supportAccess}" type="button" :disabled="accountBusy" @click="setSupportAccess(!account.supportAccess)">
                                {{ account.supportAccess ? t("dashboard.account.supportRevoke") : t("dashboard.account.supportAllow") }}
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            <div class="card">
                <div class="card-header">
                    <h3>{{ t("dashboard.account.mcpTitle") }}</h3>
                </div>
                <template v-if="account.mcpAvailable">
                    <p class="muted" style="margin: 0; font-size: 0.9rem">{{ t("dashboard.account.mcpHelp") }}</p>
                    <div class="row" style="margin-top: 14px">
                        <span class="muted" style="font-size: 0.9rem">{{ t("dashboard.account.endpointIntro") }}</span>
                        <CopyCode :code="account.mcpEndpoint" text />
                    </div>

                    <h4 style="margin: 22px 0 0; font-size: 0.95rem">{{ t("dashboard.account.connectionsTitle") }}</h4>
                    <div v-if="account.mcpConnections.length" class="stack" style="margin-top: 14px">
                        <div v-for="connection in account.mcpConnections" :key="connection.id" class="row spread">
                            <div>
                                <strong>{{ connection.clientName }}</strong>
                                <span class="muted mono" style="font-size: 0.85rem">{{ " " }}{{ connection.clientHost }}</span>
                                <p class="muted" style="margin: 2px 0 0; font-size: 0.85rem">
                                    {{ t("dashboard.account.connectedAt", {date: dateTime(connection.createdAt)}) }}<template v-if="connection.lastUsedAt"> · {{ t("dashboard.account.lastUsed", {time: timeAgo(connection.lastUsedAt)}) }}</template>
                                </p>
                            </div>
                            <button class="button" type="button" :disabled="accountBusy" @click="revoke(connection)">{{ t("dashboard.account.revoke") }}</button>
                        </div>
                    </div>
                    <p v-else class="muted" style="margin: 14px 0 0; font-size: 0.9rem">{{ t("dashboard.account.connectionsEmpty") }}</p>
                </template>
                <div v-else>
                    <strong>{{ t("dashboard.account.maxOnly") }}</strong>
                    <p class="muted" style="margin: 6px 0 0; font-size: 0.9rem">{{ t("dashboard.account.upgradeHelp") }}</p>
                    <div class="form-actions" style="margin-top: 14px">
                        <NuxtLink v-if="account.billingConfigured" class="button button-primary" to="/pricing?highlight=max">{{ t("dashboard.actions.upgrade") }}</NuxtLink>
                        <button v-else class="button button-primary" type="button" disabled>{{ t("dashboard.actions.upgrade") }} ({{ t("common.soon") }})</button>
                    </div>
                </div>
            </div>
        </template>
    </div>
</template>
