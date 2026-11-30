<script setup lang="ts">
// NuxtTime formats in the browser's locale and timezone without hydration mismatches.
withDefaults(defineProps<{value?: string | null; empty?: string; relative?: boolean; dateOnly?: boolean}>(), {value: null, empty: "—", relative: false, dateOnly: false})
</script>

<template>
    <NuxtTime v-if="value && relative" :datetime="value" relative :title="value" />
    <NuxtTime v-else-if="value" :datetime="value" date-style="medium" :time-style="dateOnly ? undefined : 'short'" />
    <span v-else class="muted">{{ empty }}</span>
</template>
