<script setup lang="ts">
// Confirmation dialog for `useConfirm()`, mounted once in the app shell.
const {pending, settle} = useConfirm()
const {t} = useI18n()
const confirmButton = ref<HTMLButtonElement>()
let previousFocus: HTMLElement | null = null

watch(confirmButton, (button) => {
    if (button) {
        previousFocus = document.activeElement as HTMLElement | null
        button.focus()
    } else {
        previousFocus?.focus()
        previousFocus = null
    }
})
</script>

<template>
    <OverlayDialog v-if="pending" :title="pending.title" @close="settle(false)">
        <p class="confirm-message">{{ pending.message }}</p>
        <div class="form-actions">
            <button ref="confirmButton" class="button" :class="pending.danger ? 'button-danger' : 'button-primary'" type="button" @click="settle(true)">{{ pending.action ?? pending.title }}</button>
            <button class="button" type="button" @click="settle(false)">{{ t("dashboard.actions.cancel") }}</button>
        </div>
    </OverlayDialog>
</template>
