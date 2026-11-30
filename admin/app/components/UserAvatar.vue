<script setup lang="ts">
// Profile picture, or initials when there is none or it fails to load.
const props = defineProps<{email: string; name?: string; url?: string; large?: boolean}>()
const failed = ref(false)
watch(
    () => props.url,
    () => (failed.value = false)
)
</script>

<template>
    <img v-if="url && !failed" class="avatar" :class="{large}" :src="url" alt="" referrerpolicy="no-referrer" loading="lazy" @error="failed = true" />
    <span v-else class="avatar" :class="{large}" aria-hidden="true">{{ initials(name, email) }}</span>
</template>
