<script setup lang="ts">
// Account preferences, including the opt-in switch for assistant access.
import type {AccountSummary} from "~~/shared/types/api"

definePageMeta({layout: "dashboard", middleware: "auth"})
useSeoMeta({title: "Account"})

const {data: account} = await useFetch<AccountSummary>("/api/account")
const {busy, error, success, run} = useApiAction()
const agent = ref<{token: string; expiresAt: string; endpoint: string} | null>(null)
const copied = ref(false)

async function toggleMcp() {
    if (!account.value) {
        return
    }
    const mcpEnabled = !account.value.mcpEnabled
    const updated = await run(() => $fetch<AccountSummary>("/api/account", {method: "PATCH", body: {mcpEnabled}}), mcpEnabled ? "Assistant access is on." : "Assistant access is off.")
    if (updated) {
        account.value = updated
        if (!mcpEnabled) {
            agent.value = null
        }
    }
}

async function createAgentSession() {
    const created = await run(() => $fetch<{token: string; expiresAt: string; endpoint: string}>("/api/account/agent-session", {method: "POST"}), "Session created. Copy it now; it will not be shown again.")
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
            <p class="eyebrow">Account</p>
            <h2 style="margin: 0">{{ account.displayName || account.email }}</h2>
        </div>
        <p v-if="error" class="alert alert-error" style="margin-bottom: 20px">{{ error }}</p>
        <p v-if="success" class="alert alert-success" style="margin-bottom: 20px">{{ success }}</p>

        <div class="card">
            <div class="card-header">
                <h3>Assistant access</h3>
            </div>
            <div class="row spread">
                <div>
                    <strong>Let an assistant use this account</strong>
                    <p class="muted" style="margin: 6px 0 0; font-size: 0.9rem">When this is on, an assistant signed in as you can check screen time and change app rules. When it is off, every assistant request is refused.</p>
                </div>
                <button class="switch" :class="{on: account.mcpEnabled}" type="button" role="switch" :aria-checked="account.mcpEnabled" aria-label="Let an assistant use this account" :disabled="busy" @click="toggleMcp"></button>
            </div>

            <div v-if="account.mcpEnabled" class="stack" style="margin-top: 18px">
                <p class="muted" style="margin: 0; font-size: 0.9rem">
                    Point the assistant at <span class="mono">{{ account.mcpEndpoint }}</span
                    >. It signs in with your Saidatela session: the dashboard cookie, or <span class="mono">Authorization: Bearer</span> with a session from the button below. That session is a normal login, not a separate key. Turning this switch off
                    refuses assistant requests even if the session is still valid.
                </p>
                <div class="form-actions" style="margin-top: 0">
                    <button class="button button-primary" type="button" :disabled="busy" @click="createAgentSession">Create a session for your assistant</button>
                </div>
                <div v-if="agent" class="stack">
                    <label class="field">
                        Session token
                        <input class="input" type="text" readonly :value="agent.token" />
                    </label>
                    <p class="muted" style="margin: 0; font-size: 0.9rem">
                        Expires {{ formatDateTime(agent.expiresAt) }}. Send it as <span class="mono">Authorization: Bearer</span> to <span class="mono">{{ agent.endpoint }}</span
                        >.
                    </p>
                    <div class="form-actions" style="margin-top: 0">
                        <button class="button" type="button" @click="copyToken">{{ copied ? "Copied" : "Copy token" }}</button>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>
