<template>
    <NuxtRouteAnnouncer />
    <NuxtLayout>
        <NuxtPage />
    </NuxtLayout>
    <ConfirmDialog />
</template>

<script setup lang="ts">
// Application shell. The session itself is loaded by the session plugin.
import {locales} from "~~/shared/i18n"

const {locale, t} = useI18n()
const config = useRuntimeConfig()
const route = useRoute()

// Every language of a public page, so search engines can index and offer each one.
const alternates = computed(() => {
    if (route.path.startsWith("/dashboard")) {
        return []
    }
    const url = (lang?: string) => `${config.public.siteUrl}${route.path}${lang ? `?lang=${lang}` : ""}`
    return [...locales.map((code) => ({rel: "alternate" as const, hreflang: code, href: url(code)})), {rel: "alternate" as const, hreflang: "x-default", href: url()}]
})

useHead({
    titleTemplate: (title) => (title ? `${title} · Saidatela` : `Saidatela - ${t("common.tagline")}`),
    htmlAttrs: {lang: locale},
    meta: [{name: "theme-color", content: "#f5f1ea"}],
    link: () => [
        ...alternates.value,
        {rel: "icon", type: "image/svg+xml", href: "/favicon.svg"},
        {rel: "preconnect", href: "https://fonts.googleapis.com"},
        {rel: "preconnect", href: "https://fonts.gstatic.com", crossorigin: ""},
        {rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght,SOFT@0,9..144,400..700,0..100;1,9..144,400..700,0..100&family=Geist:wght@400..700&family=Geist+Mono:wght@400..600&display=swap"}
    ]
})
</script>
