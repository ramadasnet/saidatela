<script setup lang="ts">
// Sticky bar with a single "Save changes" button, shown while any dashboard form has unsaved edits.
// Successful feedback fades out; failed feedback stays until another save attempt.
const {saving, hasUnsavedChanges, saveAll} = useUnsavedChanges()
const {t} = useI18n()
const dirty = computed(() => hasUnsavedChanges())
const result = ref<{ok: boolean; message: string} | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined

async function save() {
    clearTimeout(timer)
    result.value = null
    const {ok, error} = await saveAll()
    result.value = {ok, message: ok ? t("dashboard.saveBar.saved") : error || t("dashboard.saveBar.failed")}
    if (ok) {
        timer = setTimeout(() => (result.value = null), 1000)
    }
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
    <Transition name="save-bar">
        <div v-if="dirty || saving || result" class="save-bar">
            <Transition name="fade">
                <span v-if="result" class="alert" :class="result.ok ? 'alert-success' : 'alert-error'" role="status">{{ result.message }}</span>
            </Transition>
            <button class="button button-primary" type="button" :disabled="saving || !dirty" @click="save">{{ t("dashboard.saveBar.save") }}</button>
        </div>
    </Transition>
</template>

<style scoped>
/* Sticks to the bottom of the dashboard content column (pushed down by `margin-top: auto` on short pages), bleeding over its side padding. */
.save-bar {
    position: sticky;
    bottom: 0;
    z-index: 20;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 10px 14px;
    margin: auto -40px -96px;
    padding: 12px 40px;
    background: color-mix(in srgb, var(--surface) 92%, transparent);
    backdrop-filter: saturate(1.4) blur(14px);
    -webkit-backdrop-filter: saturate(1.4) blur(14px);
    border-top: 1px solid var(--line);
}
.save-bar .alert {
    padding-block: 7px;
}
/* Phones: full width, right above the bottom tab bar. */
@media (max-width: 920px) {
    .save-bar {
        bottom: calc(64px + env(safe-area-inset-bottom));
        margin: auto -16px -32px;
        padding: 10px 16px;
    }
}
.save-bar-enter-active,
.save-bar-leave-active {
    transition:
        transform 0.2s,
        opacity 0.2s;
}
.save-bar-enter-from,
.save-bar-leave-to {
    transform: translateY(100%);
    opacity: 0;
}
.fade-leave-active {
    transition: opacity 0.4s;
}
.fade-leave-to {
    opacity: 0;
}
</style>
