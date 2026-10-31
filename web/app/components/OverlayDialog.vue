<script setup lang="ts">
// Simple modal dialog. Closes on Escape and on backdrop click; a bottom sheet on small screens.
import {X} from "lucide-vue-next"

defineProps<{title: string}>()
const emit = defineEmits<{close: []}>()

function onKey(event: KeyboardEvent) {
    if (event.key === "Escape") {
        emit("close")
    }
}
onMounted(() => window.addEventListener("keydown", onKey))
onBeforeUnmount(() => window.removeEventListener("keydown", onKey))
</script>

<template>
    <div class="overlay" @click.self="emit('close')">
        <div class="dialog" role="dialog" aria-modal="true" :aria-label="title">
            <div class="dialog-head">
                <h3>{{ title }}</h3>
                <button class="icon-button" type="button" aria-label="Close" @click="emit('close')"><X :size="18" /></button>
            </div>
            <slot />
        </div>
    </div>
</template>
