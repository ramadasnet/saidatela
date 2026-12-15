<script setup lang="ts">
// Sticky bar with a single "Save changes" button, shown while any dashboard form has unsaved edits.
// Successful feedback fades out; failed feedback stays until another save attempt or the forms are no longer dirty.
import {Check, LoaderCircle, TriangleAlert} from "lucide-vue-next"

const {saving, hasUnsavedChanges, saveAll} = useUnsavedChanges()
const {t} = useI18n()
const dirty = computed(() => hasUnsavedChanges())
const submitting = ref(false)
const busy = computed(() => saving.value || submitting.value)
const result = ref<"saved" | "failed" | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined

watch(dirty, (isDirty) => {
    if (!isDirty && result.value === "failed") {
        result.value = null
    }
})

async function save() {
    submitting.value = true
    clearTimeout(timer)
    result.value = null
    try {
        const {ok} = await saveAll()
        if (ok) {
            result.value = "saved"
            timer = setTimeout(() => (result.value = null), 1600)
        } else if (dirty.value) {
            result.value = "failed"
        }
    } finally {
        submitting.value = false
    }
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
    <Transition name="save-bar">
        <div v-if="dirty || busy || result" class="save-bar">
            <span class="save-status" :class="{'save-status-saved': result === 'saved', 'save-status-error': result === 'failed'}" role="status" aria-live="polite">
                <span v-if="busy" class="sr-only">{{ t("dashboard.saveBar.saving") }}</span>
                <template v-else-if="result === 'saved'"><Check :size="18" aria-hidden="true" />{{ t("dashboard.saveBar.saved") }}</template>
                <template v-else-if="result === 'failed'"><TriangleAlert :size="18" aria-hidden="true" />{{ t("dashboard.saveBar.failed") }}</template>
            </span>
            <button v-if="dirty || busy" class="button button-primary" :class="{'save-button-busy': busy}" type="button" :disabled="busy" @click="save">
                <LoaderCircle v-if="busy" class="save-spinner" :size="16" aria-hidden="true" />
                {{ t(busy ? "dashboard.saveBar.saving" : result === "failed" ? "dashboard.actions.retry" : "dashboard.saveBar.save") }}
            </button>
        </div>
    </Transition>
</template>

<style scoped>
.save-bar {
    --save-bar-gap: 20px;
    position: sticky;
    bottom: calc(var(--save-bar-gap) + env(safe-area-inset-bottom));
    z-index: 20;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 10px 14px;
    margin: auto var(--save-bar-gap) calc(var(--save-bar-gap) - 96px + env(safe-area-inset-bottom));
    padding: 10px 12px;
    background: color-mix(in srgb, var(--surface) 92%, transparent);
    backdrop-filter: saturate(1.4) blur(14px);
    -webkit-backdrop-filter: saturate(1.4) blur(14px);
    border: 1px solid var(--line);
    border-radius: var(--radius);
    box-shadow: var(--shadow-2);
}
.save-status {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    font-size: 0.93rem;
    font-weight: 560;
    overflow-wrap: anywhere;
}
.save-status:empty {
    position: absolute;
}
.save-status svg {
    flex: none;
}
.save-status-saved {
    min-height: 42px;
    margin-inline: auto;
    color: var(--moss);
}
.save-status-error {
    flex: 1 1 140px;
    color: var(--danger);
}
.save-bar .save-button-busy:disabled {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--paper);
    cursor: progress;
}
.save-spinner {
    animation: save-spin 0.8s linear infinite;
}
@keyframes save-spin {
    to {
        transform: rotate(1turn);
    }
}
/* Keep the bar clear of the mobile tabs. */
@media (max-width: 920px) {
    .save-bar {
        --save-bar-gap: 12px;
        bottom: calc(64px + var(--save-bar-gap) + env(safe-area-inset-bottom));
        margin-bottom: calc(64px + var(--save-bar-gap) - 96px);
    }
}
.save-bar-enter-active,
.save-bar-leave-active {
    transition:
        opacity 0.2s var(--ease),
        transform 0.2s var(--ease);
}
.save-bar-enter-from,
.save-bar-leave-to {
    opacity: 0;
}
.save-bar-leave-to {
    transform: translateY(6px);
}
@media (prefers-reduced-motion: reduce) {
    .save-bar-enter-active,
    .save-bar-leave-active {
        transition: none;
    }
    .save-spinner {
        animation: none;
    }
}
</style>
