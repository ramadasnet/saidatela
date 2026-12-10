<script setup lang="ts">
// Unsaved-changes modal dialog and navigation/beforeunload guard, mounted once in the app shell.
const {pending, hasUnsavedChanges, confirmLeave, decide} = useUnsavedChanges()
const {t} = useI18n()
const router = useRouter()
const saveButton = ref<HTMLButtonElement>()
let previousFocus: HTMLElement | null = null
let removeRouterGuard: (() => void) | null = null

watch(saveButton, (button) => {
    if (button) {
        previousFocus = document.activeElement as HTMLElement | null
        button.focus()
    } else {
        previousFocus?.focus()
        previousFocus = null
    }
})

function onBeforeUnload(event: BeforeUnloadEvent) {
    if (!hasUnsavedChanges()) {
        return
    }
    event.preventDefault()
    event.returnValue = ""
}

onMounted(() => {
    window.addEventListener("beforeunload", onBeforeUnload)
    removeRouterGuard = router.beforeEach(async (to, from) => {
        if (to.fullPath === from.fullPath || !hasUnsavedChanges()) {
            return true
        }
        return confirmLeave()
    })
})

onBeforeUnmount(() => {
    window.removeEventListener("beforeunload", onBeforeUnload)
    removeRouterGuard?.()
    removeRouterGuard = null
})
</script>

<template>
    <OverlayDialog v-if="pending" :title="t('dashboard.unsaved.title')" @close="decide('cancel')">
        <p class="confirm-message">{{ t("dashboard.unsaved.message") }}</p>
        <div class="form-actions">
            <button ref="saveButton" class="button button-primary" type="button" :disabled="pending.saving" @click="decide('save')">{{ t("dashboard.unsaved.saveAndLeave") }}</button>
            <button class="button button-danger" type="button" :disabled="pending.saving" @click="decide('discard')">{{ t("dashboard.unsaved.discard") }}</button>
            <button class="button" type="button" :disabled="pending.saving" @click="decide('cancel')">{{ t("dashboard.actions.cancel") }}</button>
        </div>
    </OverlayDialog>
</template>
