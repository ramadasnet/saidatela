<script setup lang="ts">
import {decodePushKey, isPushConflict, syncPushSubscription, usesPushKey} from "../utils/dashboard-push"

const {t} = useI18n()
const {$registerDashboardWorker, $restoreDashboardPush} = useNuxtApp()
const endpoint = "/api/notifications/push"
const mode = ref<"loading" | "unsupported" | "unconfigured" | "ready" | "error">("loading")
const blocked = ref(false)
const busy = ref(false)
const enabled = ref(false)
const failed = ref(false)
let publicKey = ""
let registration: ServiceWorkerRegistration

function saveSubscription(body: PushSubscriptionJSON) {
    return api(endpoint, {method: "PUT", body})
}

async function load() {
    if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) {
        mode.value = "unsupported"
        return
    }
    mode.value = "loading"
    try {
        await $restoreDashboardPush()
        registration = await $registerDashboardWorker()
        if (!registration.active) {
            registration = await navigator.serviceWorker.ready
        }
        const subscription = await registration.pushManager.getSubscription()
        const status = await api<{publicKey: string | null; subscribed: boolean}>(endpoint, {method: "POST", body: {endpoint: subscription?.endpoint}})
        publicKey = status.publicKey ?? ""
        blocked.value = Notification.permission === "denied"
        // A retained recovery subscription must not be silently adopted by a different account.
        const permission = pendingDashboardPushRecovery() ? "default" : Notification.permission
        enabled.value = await syncPushSubscription(subscription, status, permission, saveSubscription)
        mode.value = publicKey ? "ready" : "unconfigured"
    } catch {
        mode.value = "error"
    }
}

function subscribe() {
    return registration.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: decodePushKey(publicKey)})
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
                await subscription.unsubscribe()
                await api(endpoint, {method: "DELETE", body: {endpoint: subscription.endpoint}})
            }
            enabled.value = false
        } else {
            if (subscription && !usesPushKey(subscription, publicKey)) {
                await subscription.unsubscribe()
                subscription = null
            }
            subscription ??= await subscribe()
            try {
                await saveSubscription(subscription.toJSON())
            } catch (error: unknown) {
                if (!isPushConflict(error)) {
                    throw error
                }
                // Another account still owns this browser's endpoint: replace it with a fresh one.
                await subscription.unsubscribe()
                await saveSubscription((await subscribe()).toJSON())
            }
            enabled.value = true
        }
        try {
            localStorage.removeItem(dashboardPushRecoveryKey)
        } catch {}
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
