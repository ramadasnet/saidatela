<template>
    <NuxtRouteAnnouncer />
    <NuxtLayout>
        <NuxtPage />
    </NuxtLayout>
</template>

<script setup lang="ts">
// Application shell. The session itself is loaded by the session plugin.
useHead({
    titleTemplate: (title) => (title ? `${title} · Chapperone` : "Chapperone - Protect your child devices"),
    link: [{rel: "icon", type: "image/svg+xml", href: "/favicon.svg"}]
})
</script>
