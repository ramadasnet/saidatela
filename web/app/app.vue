<template>
    <NuxtRouteAnnouncer />
    <NuxtLayout>
        <NuxtPage />
    </NuxtLayout>
</template>

<script setup lang="ts">
// Application shell. The session itself is loaded by the session plugin.
useHead({
    titleTemplate: (title) => (title ? `${title} · Saidatela` : "Saidatela - Protect your child devices"),
    htmlAttrs: {lang: "en"},
    meta: [{name: "theme-color", content: "#f5f1ea"}],
    link: [
        {rel: "icon", type: "image/svg+xml", href: "/favicon.svg"},
        {rel: "preconnect", href: "https://fonts.googleapis.com"},
        {rel: "preconnect", href: "https://fonts.gstatic.com", crossorigin: ""},
        {rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght,SOFT@0,9..144,400..700,0..100;1,9..144,400..700,0..100&family=Geist:wght@400..700&family=Geist+Mono:wght@400..600&display=swap"}
    ]
})
</script>
