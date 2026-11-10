<script setup lang="ts">
// Account preferences, including the opt-in switch for MCP access.
import type {AccountSummary} from "~~/shared/types/api"

definePageMeta({layout: "dashboard", middleware: "auth"})
const {t, dateTime} = useI18n()
useSeoMeta({title: () => t("dashboard.account.title")})

const {data: account} = await useFetch<AccountSummary>("/api/account")
const {busy, error, success, run} = useApiAction()
const agent = ref<{token: string; expiresAt: string; endpoint: string} | null>(null)
const copied = ref(false)

async function toggleMcp() {
    if (!account.value) {
        return
    }
    const mcpEnabled = !account.value.mcpEnabled
    const updated = await run(() => $fetch<AccountSummary>("/api/account", {method: "PATCH", body: {mcpEnabled}}), t(mcpEnabled ? "dashboard.account.mcpOn" : "dashboard.account.mcpOff"))
    if (updated) {
        account.value = updated
        if (!mcpEnabled) {
            agent.value = null
        }
    }
}

async function createAgentSession() {
    const created = await run(() => $fetch<{token: string; expiresAt: string; endpoint: string}>("/api/account/agent-session", {method: "POST"}), t("dashboard.account.sessionCreated"))
    if (created) {
        agent.value = created
        copied.value = false
    }
}

async function copyToken() {
    if (!agent.value) {
        return
    }
    try {
        await navigator.clipboard.writeText(agent.value.token)
        copied.value = true
    } catch {
        copied.value = false
    }
}
</script>

<template>
    <div v-if="account">
        <div class="page-heading">
            <p class="eyebrow">{{ t("dashboard.account.title") }}</p>
            <h2>{{ account.displayName || account.email }}</h2>
        </div>
        <p v-if="error" class="alert alert-error" style="margin-bottom: 20px">{{ error }}</p>
        <p v-if="success" class="alert alert-success" style="margin-bottom: 20px">{{ success }}</p>

        <div class="card" style="margin-bottom: 20px">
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
                <h3>MCP</h3>
            </div>
            <template v-if="account.mcpAvailable">
                <div class="row spread">
                    <div>
                        <strong>{{ t("dashboard.account.enableMcp") }}</strong>
                        <p class="muted" style="margin: 6px 0 0; font-size: 0.9rem">{{ t("dashboard.account.mcpHelp") }}</p>
                    </div>
                    <button class="switch" :class="{on: account.mcpEnabled}" type="button" role="switch" :aria-checked="account.mcpEnabled" :aria-label="t('dashboard.account.enableMcp')" :disabled="busy" @click="toggleMcp"></button>
                </div>

                <div v-if="account.mcpEnabled" class="stack" style="margin-top: 18px">
                    <p class="muted" style="margin: 0; font-size: 0.9rem">
                        {{ t("dashboard.account.endpointIntro") }} <span class="mono">{{ account.mcpEndpoint }}</span
                        >. {{ t("dashboard.account.endpointAuth") }} <span class="mono">Authorization: Bearer</span>
                        {{ t("dashboard.account.endpointSession") }}
                    </p>
                    <div class="form-actions" style="margin-top: 0">
                        <button class="button button-primary" type="button" :disabled="busy" @click="createAgentSession">{{ t("dashboard.account.createSession") }}</button>
                    </div>
                    <div v-if="agent" class="stack">
                        <label class="field">
                            {{ t("dashboard.account.sessionToken") }}
                            <input class="input" type="text" readonly :value="agent.token" />
                        </label>
                        <p class="muted" style="margin: 0; font-size: 0.9rem">
                            {{ t("dashboard.account.tokenExpires", {time: dateTime(agent.expiresAt)}) }} <span class="mono">Authorization: Bearer</span> {{ t("dashboard.account.tokenTo") }} <span class="mono">{{ agent.endpoint }}</span
                            >.
                        </p>
                        <div class="form-actions" style="margin-top: 0">
                            <button class="button" type="button" @click="copyToken">{{ t(copied ? "dashboard.account.copied" : "dashboard.account.copyToken") }}</button>
                        </div>
                    </div>
                </div>
            </template>
            <div v-else>
                <strong>{{ t("dashboard.account.maxOnly") }}</strong>
                <p class="muted" style="margin: 6px 0 0; font-size: 0.9rem">{{ t("dashboard.account.upgradeHelp") }}</p>
                <div v-if="account.mcpEnabled" class="row spread" style="margin-top: 16px">
                    <div>
                        <strong>{{ t("dashboard.account.enableMcp") }}</strong>
                        <p class="muted" style="margin: 6px 0 0; font-size: 0.9rem">{{ t("dashboard.account.notIncluded") }}</p>
                    </div>
                    <button class="switch" :class="{on: account.mcpEnabled}" type="button" role="switch" :aria-checked="account.mcpEnabled" :aria-label="t('dashboard.account.enableMcp')" :disabled="busy" @click="toggleMcp"></button>
                </div>
                <div class="form-actions" style="margin-top: 14px">
                    <NuxtLink class="button button-primary" to="/pricing?highlight=max">{{ t("dashboard.actions.upgrade") }}</NuxtLink>
                </div>
            </div>
        </div>
    </div>
</template>
