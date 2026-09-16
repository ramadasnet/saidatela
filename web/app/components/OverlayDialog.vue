<script setup lang="ts">
// Simple modal dialog. Closes on Escape and on backdrop click.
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
            <h3>{{ title }}</h3>
            <slot />
        </div>
    </div>
</template>
