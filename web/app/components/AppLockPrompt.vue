<script setup lang="ts">
const {t} = useI18n()
const auth = useAuthStore()
const {supported, busy, failed, options, detect, prepare, toggle} = useAppLockSetup()
const open = ref(false)

function dismiss() {
    if (busy.value && options.value) {
        return
    }
    open.value = false
    if (!auth.user) {
        return
    }
    try {
        localStorage.setItem(appLockPromptKey, auth.user.id)
    } catch {}
}

async function enable() {
    await toggle()
    if (auth.appLockEnabled) {
        dismiss()
    }
}

// Enrolling in another tab closes this prompt, so its button cannot act on the changed state.
watch(
    () => auth.appLockEnabled,
    (enabled) => {
        if (enabled) {
            open.value = false
        }
    }
)

onMounted(async () => {
    await detect()
    if (!supported.value || auth.appLockEnabled || !auth.user) {
        return
    }
    try {
        if (localStorage.getItem(appLockPromptKey) === auth.user.id) {
            return
        }
    } catch {}
    open.value = true
    void prepare()
})
</script>

<template>
    <OverlayDialog v-if="open" :title="t('dashboard.pwa.lockPrompt')" @close="dismiss">
        <p class="muted">{{ t("dashboard.pwa.lockHelp") }}</p>
        <p v-if="failed" class="alert alert-warn" role="alert">{{ t("dashboard.pwa.lockFailed") }}</p>
        <div class="form-actions">
            <button class="button button-primary" type="button" :disabled="busy" @click="enable">
                {{ t(options || !failed ? "dashboard.pwa.lockEnable" : "dashboard.actions.retry") }}
            </button>
            <button class="button" type="button" :disabled="busy && Boolean(options)" @click="dismiss">{{ t("dashboard.pwa.lockNotNow") }}</button>
        </div>
    </OverlayDialog>
</template>
