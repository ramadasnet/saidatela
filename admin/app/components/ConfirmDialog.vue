<script setup lang="ts">
// Native modal <dialog> answering useConfirm() requests; Escape and the backdrop cancel.
const {request, settle} = useConfirm()
const dialog = ref<HTMLDialogElement | null>(null)
const typed = ref("")
const allowed = computed(() => !request.value?.typeToConfirm || typed.value.trim() === request.value.typeToConfirm)

watch(request, async (current) => {
    typed.value = ""
    await nextTick()
    if (current && !dialog.value?.open) dialog.value?.showModal()
    if (!current && dialog.value?.open) dialog.value.close()
})

function backdrop(event: MouseEvent) {
    if (event.target === dialog.value) settle(false)
}
</script>

<template>
    <dialog ref="dialog" aria-labelledby="confirm-title" aria-describedby="confirm-message" @cancel.prevent="settle(false)" @click="backdrop">
        <form v-if="request" method="dialog" class="confirm" @submit.prevent="allowed && settle(true)">
            <h2 id="confirm-title">{{ request.title }}</h2>
            <p id="confirm-message" class="muted">{{ request.message }}</p>
            <label v-if="request.typeToConfirm" class="field">
                <span
                    >Type <strong class="mono">{{ request.typeToConfirm }}</strong> to confirm</span
                >
                <input v-model="typed" class="input" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" autofocus />
            </label>
            <div class="actions confirm-actions">
                <button type="button" class="button" @click="settle(false)">Cancel</button>
                <button type="submit" class="button" :class="request.danger ? 'danger solid' : 'primary'" :disabled="!allowed">{{ request.confirmLabel ?? "Confirm" }}</button>
            </div>
        </form>
    </dialog>
</template>

<style scoped>
.confirm {
    display: grid;
    gap: 16px;
    padding: 22px;
}
.confirm h2,
.confirm p {
    margin: 0;
}
.confirm-actions {
    justify-content: flex-end;
}
</style>
