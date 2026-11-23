<script setup lang="ts">
// OAuth consent page for MCP clients: approve or deny the pending authorization request.
// Anonymous visitors are sent to login by the auth middleware and come back with the same URL.
import type {AuthorizationDescription} from "~~/server/domain/mcp/oauth"

definePageMeta({middleware: "auth"})
const {t} = useI18n()
const route = useRoute()
const config = useRuntimeConfig()
useSeoMeta({title: () => t("site.authorize.seoTitle")})

const requestToken = computed(() => (typeof route.query.request === "string" ? route.query.request : ""))
const pageError = computed(() => (typeof route.query.error === "string" ? route.query.error : ""))
const request = ref<AuthorizationDescription | null>(null)
const missing = ref(false)
const done = ref(false)
const approved = ref(false)
const {busy, error, run} = useApiAction()

onMounted(async () => {
    if (!requestToken.value || pageError.value) {
        return
    }
    try {
        request.value = await api<AuthorizationDescription>(`/api/oauth/requests/${encodeURIComponent(requestToken.value)}`)
    } catch {
        missing.value = true
    }
})

// Approve or deny, then send the browser back to the client. Custom app schemes may leave this
// page open, so a confirmation text replaces the card.
async function decide(approve: boolean) {
    const result = await run(() => api<{redirectUrl: string}>(`/api/oauth/requests/${encodeURIComponent(requestToken.value)}`, {method: "POST", body: {approve}}))
    if (result) {
        approved.value = approve
        done.value = true
        window.location.assign(result.redirectUrl)
    }
}

// Sign out and return here through the login page so another guardian account can be used.
async function useAnotherAccount() {
    await api("/api/auth/logout", {method: "POST"})
    useAuthStore().setUser(null)
    await navigateTo(`/login?redirect=${encodeURIComponent(route.fullPath)}`)
}
</script>

<template>
    <div class="shell page-shell">
        <div class="authorize-card card">
            <template v-if="pageError || missing || !requestToken">
                <p class="alert alert-error">{{ pageError || t("site.authorize.invalid") }}</p>
                <div class="form-actions">
                    <NuxtLink class="button" to="/dashboard">{{ t("site.authorize.backToDashboard") }}</NuxtLink>
                </div>
            </template>
            <template v-else-if="done && request">
                <p :class="approved ? 'alert alert-success' : 'alert alert-info'">{{ t(approved ? "site.authorize.done" : "site.authorize.denied", {app: request.clientName}) }}</p>
            </template>
            <template v-else-if="request">
                <h2>{{ request.clientName }}</h2>
                <p>{{ t("site.authorize.wantsAccess") }}</p>
                <p class="muted">
                    {{ t("site.authorize.signedInAs", {email: request.email}) }}
                    <button class="button-link" type="button" @click="useAnotherAccount">{{ t("site.authorize.useAnotherAccount") }}</button>
                </p>
                <p class="muted">{{ t("site.authorize.canDoTitle") }}</p>
                <ul class="stack" style="margin: 0; padding-left: 20px">
                    <li>{{ t("site.authorize.canScreenTime") }}</li>
                    <li>{{ t("site.authorize.canRules") }}</li>
                    <li>{{ t("site.authorize.canManage") }}</li>
                    <li>{{ t("site.authorize.canBilling") }}</li>
                </ul>
                <p class="muted" style="margin-bottom: 0">
                    {{ t("site.authorize.from", {host: request.clientHost}) }}
                    <span v-if="request.clientKind === 'dcr'" class="muted">{{ " " }}{{ t("site.authorize.selfNamed") }}</span>
                </p>
                <p class="muted">{{ t("site.authorize.redirect", {host: request.redirectHost}) }}</p>
                <p v-if="request.localRedirect" class="alert alert-warn">{{ t("site.authorize.localWarning") }}</p>
                <template v-if="request.mcpAvailable">
                    <p v-if="error" class="alert alert-error">{{ error }}</p>
                    <div class="form-actions">
                        <button class="button button-primary" type="button" :disabled="busy" @click="decide(true)">{{ t("site.authorize.approve") }}</button>
                        <button class="button" type="button" :disabled="busy" @click="decide(false)">{{ t("site.authorize.deny") }}</button>
                    </div>
                </template>
                <template v-else>
                    <p class="alert alert-warn">{{ t("site.authorize.planRequired") }}</p>
                    <p v-if="error" class="alert alert-error">{{ error }}</p>
                    <div class="form-actions">
                        <NuxtLink v-if="request.billingConfigured" class="button button-primary" to="/pricing?highlight=max">{{ t("site.authorize.upgrade") }}</NuxtLink>
                        <button v-else class="button button-primary" type="button" disabled>{{ t("site.authorize.upgrade") }} ({{ t("common.soon") }})</button>
                        <button class="button" type="button" :disabled="busy" @click="decide(false)">{{ t("site.authorize.deny") }}</button>
                    </div>
                </template>
            </template>
            <p v-else class="muted">{{ t("site.authorize.loading") }}</p>
        </div>
    </div>
</template>
