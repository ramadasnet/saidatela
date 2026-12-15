<script lang="ts">
// Open dialogs, innermost last. Only the innermost one handles keys, so a dialog opened over another
// (a confirmation over an editor) does not also close it or trap focus for it.
const openDialogs: symbol[] = []

const focusableSelector = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function focusables(root: HTMLElement): HTMLElement[] {
    return [...root.querySelectorAll<HTMLElement>(focusableSelector)].filter((element) => element.getClientRects().length > 0)
}
</script>

<script setup lang="ts">
// Simple modal dialog. Closes on Escape and on backdrop click; a bottom sheet on small screens.
// Owns keyboard focus for every caller: moves it into the dialog on open (unless the caller already
// focused its own control inside), keeps Tab inside while open and restores it to the opener on close.
import {X} from "lucide-vue-next"

defineProps<{title: string}>()
const emit = defineEmits<{close: []}>()
const {t} = useI18n()
const dialog = ref<HTMLElement>()
const head = ref<HTMLElement>()
const id = Symbol("overlay-dialog")
// Captured during setup, before the dialog or its caller moves focus.
const previousFocus = import.meta.client ? (document.activeElement as HTMLElement | null) : null

function onKey(event: KeyboardEvent) {
    if (openDialogs.at(-1) !== id) {
        return
    }
    if (event.key === "Escape") {
        emit("close")
        return
    }
    if (event.key !== "Tab" || !dialog.value) {
        return
    }
    const elements = focusables(dialog.value)
    const first = elements[0]
    const last = elements.at(-1)
    const active = document.activeElement
    const outside = !dialog.value.contains(active)
    if (!first || !last) {
        event.preventDefault()
        dialog.value.focus()
    } else if (event.shiftKey && (active === first || active === dialog.value || outside)) {
        event.preventDefault()
        last.focus()
    } else if (!event.shiftKey && (active === last || outside)) {
        event.preventDefault()
        first.focus()
    }
}

onMounted(async () => {
    openDialogs.push(id)
    window.addEventListener("keydown", onKey)
    await nextTick()
    // Callers such as ConfirmDialog focus their own primary control; only step in when they did not.
    const element = dialog.value
    if (element && !element.contains(document.activeElement)) {
        const elements = focusables(element)
        ;(elements.find((candidate) => !head.value?.contains(candidate)) ?? elements[0] ?? element).focus()
    }
})

onBeforeUnmount(() => {
    const index = openDialogs.indexOf(id)
    if (index >= 0) openDialogs.splice(index, 1)
    window.removeEventListener("keydown", onKey)
    // Restore focus only while it is still in the dialog (or lost), never taking it from elsewhere.
    const active = document.activeElement
    if (previousFocus?.isConnected && (!active || active === document.body || dialog.value?.contains(active))) {
        previousFocus.focus()
    }
})
</script>

<template>
    <div class="overlay" @click.self="emit('close')">
        <div ref="dialog" class="dialog" role="dialog" aria-modal="true" :aria-label="title" tabindex="-1">
            <div ref="head" class="dialog-head">
                <h3>{{ title }}</h3>
                <button class="icon-button" type="button" :aria-label="t('dashboard.actions.close')" @click="emit('close')"><X :size="18" /></button>
            </div>
            <slot />
        </div>
    </div>
</template>
