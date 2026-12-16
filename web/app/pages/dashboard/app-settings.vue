<script setup lang="ts">
definePageMeta({layout: "dashboard", middleware: "auth"})

const {t} = useI18n()
const auth = useAuthStore()
const {supported, busy, failed, options, detect, prepare, toggle} = useAppLockSetup()

// Clear stale registration options when another tab enrolls, and fetch fresh ones when it disables app lock.
watch(
    () => auth.appLockEnabled,
    (enabled) => {
        if (enabled) {
            options.value = undefined
        } else {
            void prepare()
        }
    }
)

onMounted(async () => {
    await detect()
    void prepare()
})
</script>

<template>
    <div>
        <div class="page-heading">
            <h2>{{ t("dashboard.pwa.settingsTitle") }}</h2>
            <p class="muted">{{ t("dashboard.pwa.settingsHelp") }}</p>
        </div>
        <div class="grid grid-2">
            <section class="card">
                <div class="card-header">
                    <h3 id="dashboard-lock-label">{{ t("dashboard.pwa.lockTitle") }}</h3>
                    <button
                        v-if="supported || auth.appLockEnabled"
                        class="switch"
                        :class="{on: auth.appLockEnabled}"
                        role="switch"
                        type="button"
                        :aria-checked="auth.appLockEnabled"
                        aria-labelledby="dashboard-lock-label"
                        aria-describedby="dashboard-lock-help"
                        :disabled="busy || (!auth.appLockEnabled && !options)"
                        @click="toggle"
                    />
                </div>
                <p v-if="supported === null && !auth.appLockEnabled" class="muted" role="status">{{ t("common.loading") }}</p>
                <p v-else id="dashboard-lock-help" class="muted">
                    {{ t(supported || auth.appLockEnabled ? "dashboard.pwa.lockHelp" : "dashboard.pwa.lockUnsupported") }}
                </p>
                <div v-if="failed" class="row spread">
                    <p class="muted" role="alert">{{ t("dashboard.pwa.lockFailed") }}</p>
                    <button v-if="!options && !auth.appLockEnabled" class="button button-small" type="button" :disabled="busy" @click="prepare">{{ t("dashboard.actions.retry") }}</button>
                </div>
            </section>
            <DashboardPush />
            <DashboardInstall />
        </div>
    </div>
</template>
