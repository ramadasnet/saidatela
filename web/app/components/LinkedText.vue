<script setup lang="ts">
// Renders `text` with every `link` substring turned into an external link; defaults link NextDNS to the affiliate URL.
const props = withDefaults(defineProps<{text: string; link?: string; href?: string}>(), {link: "NextDNS", href: nextDnsUrl})
const parts = computed(() => props.text.split(props.link))
</script>

<template>
    <template v-for="(part, index) in parts" :key="index"
        >{{ part }}<a v-if="index + 1 < parts.length" :href="href" target="_blank" rel="noopener noreferrer" style="text-decoration: underline">{{ link }}</a></template
    >
</template>
