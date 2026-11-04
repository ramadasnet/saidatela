<script setup lang="ts">
// Child initials on the child's color, in white or dark text depending on which reads better.
const props = defineProps<{name: string; color?: string | null}>()
const background = computed(() => props.color || fallbackChildColor)
</script>

<template>
    <span class="avatar" :style="{background, color: readableTextColor(background)}">{{ initials(name) }}</span>
</template>
