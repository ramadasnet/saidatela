<script setup lang="ts">
// Sticky bar with a single "Save changes" button, shown while any dashboard form has unsaved edits.
// Successful feedback fades out; failed feedback stays until another save attempt or the forms are no longer dirty.
const {saving, hasUnsavedChanges, saveAll} = useUnsavedChanges()
const {t} = useI18n()
const dirty = computed(() => hasUnsavedChanges())
const submitting = ref(false)
const result = ref<{ok: boolean; message: string} | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined

watch(dirty, (isDirty) => {
    if (!isDirty && result.value && !result.value.ok) {
        result.value = null
    }
})

async function save() {
    submitting.value = true
    clearTimeout(timer)
    result.value = null
    try {
        const {ok, error} = await saveAll()
        if (ok) {
            result.value = {ok: true, message: t("dashboard.saveBar.saved")}
            timer = setTimeout(() => (result.value = null), 1000)
        } else if (dirty.value) {
            result.value = {ok: false, message: error || t("dashboard.saveBar.failed")}
        }
    } finally {
        submitting.value = false
    }
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
    <Transition name="save-bar">
        <div v-if="dirty || saving || submitting || result" class="save-bar">
            <Transition name="fade">
                <span v-if="result" class="alert" :class="result.ok ? 'alert-success' : 'alert-error'" role="status">{{ result.message }}</span>
            </Transition>
            <button class="button button-primary" type="button" :disabled="saving || submitting || !dirty" @click="save">{{ t("dashboard.saveBar.save") }}</button>
        </div>
    </Transition>
</template>

<style scoped>
.save-bar {
    position: sticky;
    bottom: calc(20px + env(safe-area-inset-bottom));
    z-index: 20;
    display: flex;
    align-self: flex-end;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 10px 14px;
    max-width: 100%;
    margin: auto 0 calc(-76px + env(safe-area-inset-bottom));
    padding: 10px 12px;
    background: color-mix(in srgb, var(--surface) 92%, transparent);
    backdrop-filter: saturate(1.4) blur(14px);
    -webkit-backdrop-filter: saturate(1.4) blur(14px);
    border: 1px solid var(--line);
    border-radius: var(--radius);
    box-shadow: var(--shadow-2);
}
.save-bar .alert {
    padding-block: 7px;
    overflow-wrap: anywhere;
}
/* Keep the bar clear of the mobile tabs. */
@media (max-width: 920px) {
    .save-bar {
        bottom: calc(76px + env(safe-area-inset-bottom));
        margin-bottom: -20px;
    }
}
.save-bar-enter-active,
.save-bar-leave-active {
    transition: opacity 0.2s;
}
.save-bar-enter-from,
.save-bar-leave-to {
    opacity: 0;
}
.fade-leave-active {
    transition: opacity 0.4s;
}
.fade-leave-to {
    opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
    .save-bar-enter-active,
    .save-bar-leave-active,
    .fade-leave-active {
        transition: none;
    }
}
</style>
