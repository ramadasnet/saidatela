<script setup lang="ts">
// Confirmation dialog for `useConfirm()`, mounted once in the app shell.
const {pending, settle} = useConfirm()
const {t} = useI18n()
const confirmButton = ref<HTMLButtonElement>()
const typeInput = ref<HTMLInputElement>()
const typed = ref("")
let previousFocus: HTMLElement | null = null

// Locked until the requested text is typed, when the request asks for it.
const locked = computed(() => {
    const expected = pending.value?.typeToConfirm?.text
    return Boolean(expected) && typed.value.trim().toLowerCase() !== expected!.trim().toLowerCase()
})

watch(pending, () => (typed.value = ""))

watch(confirmButton, (button) => {
    if (button) {
        previousFocus = document.activeElement as HTMLElement | null
        ;(typeInput.value ?? button).focus()
    } else {
        previousFocus?.focus()
        previousFocus = null
    }
})
</script>

<template>
    <OverlayDialog v-if="pending" :title="pending.title" @close="settle(false)">
        <p class="confirm-message">{{ pending.message }}</p>
        <label v-if="pending.typeToConfirm" class="field" style="margin-top: 16px"
            >{{ pending.typeToConfirm.label }} <input ref="typeInput" v-model="typed" class="input" type="text" autocomplete="off" :placeholder="pending.typeToConfirm.text" @keydown.enter="!locked && settle(true)"
        /></label>
        <div class="form-actions">
            <button ref="confirmButton" class="button" :class="pending.danger ? 'button-danger' : 'button-primary'" type="button" :disabled="locked" @click="settle(true)">{{ pending.action ?? pending.title }}</button>
            <button class="button" type="button" @click="settle(false)">{{ t("dashboard.actions.cancel") }}</button>
        </div>
    </OverlayDialog>
</template>
