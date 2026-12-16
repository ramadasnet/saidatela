<template>
    <NuxtRouteAnnouncer />
    <div v-show="!showAppLock">
        <NuxtLayout>
            <NuxtPage />
        </NuxtLayout>
        <ConfirmDialog />
    </div>
    <AppLockScreen v-if="showAppLock" :target="route.fullPath" @unlocked="appLockObscured = false" />
    <UnsavedChangesDialog :obscured="showAppLock" />
</template>

<script setup lang="ts">
// Application shell. The session itself is loaded by the session plugin.
import {locales} from "~~/shared/i18n"

const {locale, t} = useI18n()
const config = useRuntimeConfig()
const route = useRoute()
const auth = useAuthStore()
const appLockObscured = useState("app-lock-obscured", () => false)
const showAppLock = computed(() => appLockObscured.value && auth.appLockEnabled)
watch(
    () => auth.appLockEnabled,
    (enabled) => {
        if (!enabled) {
            appLockObscured.value = false
        }
    }
)
// Stores the visitor country during server rendering for every layout, so client navigation keeps it.
useImpressum()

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
    meta: [{name: "theme-color", content: "#f3f6f9"}],
    link: () => [
        ...alternates.value,
        {rel: "icon", type: "image/svg+xml", href: "/favicon.svg"},
        {rel: "apple-touch-icon", href: "/apple-touch-icon.png"},
        {rel: "preconnect", href: "https://fonts.googleapis.com"},
        {rel: "preconnect", href: "https://fonts.gstatic.com", crossorigin: ""},
        {rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400..700&family=JetBrains+Mono:wght@400..600&display=swap"}
    ]
})
</script>
