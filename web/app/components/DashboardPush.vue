<script setup lang="ts">
const {t} = useI18n()
const {$registerDashboardWorker} = useNuxtApp()
const endpoint = "/api/notifications/push"
const mode = ref<"loading" | "unsupported" | "unconfigured" | "ready" | "error">("loading")
const blocked = ref(false)
const busy = ref(false)
const enabled = ref(false)
const failed = ref(false)
let publicKey = ""
let registration: ServiceWorkerRegistration

function applicationServerKey() {
    return Uint8Array.from(atob(publicKey.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0))
}

function usesCurrentKey(subscription: PushSubscription) {
    const key = new Uint8Array(subscription.options.applicationServerKey ?? [])
    const current = applicationServerKey()
    return key.length === current.length && key.every((byte, index) => byte === current[index])
}

async function load() {
    if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) {
        mode.value = "unsupported"
        return
    }
    mode.value = "loading"
    try {
        registration = await $registerDashboardWorker()
        if (!registration.active) {
            registration = await navigator.serviceWorker.ready
        }
        const subscription = await registration.pushManager.getSubscription()
        const status = await api<{publicKey: string | null; subscribed: boolean}>(endpoint, {method: "POST", body: {endpoint: subscription?.endpoint}})
        publicKey = status.publicKey ?? ""
        blocked.value = Notification.permission === "denied"
        enabled.value = Boolean(status.subscribed && subscription)
        mode.value = publicKey ? "ready" : "unconfigured"
    } catch {
        mode.value = "error"
    }
}

async function toggle() {
    if (busy.value || mode.value !== "ready") {
        return
    }
    busy.value = true
    failed.value = false
    try {
        if (!enabled.value && (await Notification.requestPermission()) !== "granted") {
            blocked.value = Notification.permission === "denied"
            return
        }
        let subscription = await registration.pushManager.getSubscription()
        if (enabled.value) {
            if (subscription) {
                await api(endpoint, {method: "DELETE", body: {endpoint: subscription.endpoint}})
                await subscription.unsubscribe().catch(() => false)
            }
            enabled.value = false
        } else {
            if (subscription && !usesCurrentKey(subscription)) {
                await subscription.unsubscribe()
                subscription = null
            }
            subscription ??= await registration.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: applicationServerKey()})
            await api(endpoint, {method: "PUT", body: subscription.toJSON()})
            enabled.value = true
        }
    } catch {
        failed.value = true
    } finally {
        busy.value = false
    }
}

onMounted(load)
</script>

<template>
    <section class="card">
        <div class="card-header">
            <h3 id="dashboard-push-label">{{ t("dashboard.pwa.pushTitle") }}</h3>
            <button
                v-if="mode === 'ready'"
                class="switch"
                :class="{on: enabled}"
                type="button"
                role="switch"
                :aria-checked="enabled"
                aria-labelledby="dashboard-push-label"
                aria-describedby="dashboard-push-help"
                :disabled="busy || (blocked && !enabled)"
                @click="toggle"
            />
        </div>
        <p v-if="mode === 'loading'" class="muted" role="status">{{ t("common.loading") }}</p>
        <p v-else-if="mode === 'unsupported'" class="muted">{{ t("dashboard.pwa.pushUnsupported") }}</p>
        <p v-else-if="mode === 'unconfigured'" class="muted">{{ t("dashboard.pwa.pushUnconfigured") }}</p>
        <div v-else-if="mode === 'error'" class="row spread">
            <p class="muted" role="alert">{{ t("dashboard.pwa.pushFailed") }}</p>
            <button class="button button-small" type="button" @click="load">{{ t("dashboard.actions.retry") }}</button>
        </div>
        <template v-else>
            <p id="dashboard-push-help" class="muted">{{ t(blocked ? "dashboard.pwa.pushBlocked" : "dashboard.pwa.pushHelp") }}</p>
            <p v-if="failed" class="alert alert-warn" role="alert">{{ t("dashboard.pwa.pushFailed") }}</p>
        </template>
    </section>
</template>
