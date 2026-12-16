<script setup lang="ts">
definePageMeta({
    layout: false,
    middleware: (to) => {
        const auth = useAuthStore()
        if (!auth.appLockEnabled || auth.user) {
            return navigateTo(appUnlockTarget(to.query.redirect), {replace: true})
        }
    }
})

const {t} = useI18n()
const route = useRoute()
const target = computed(() => appUnlockTarget(route.query.redirect))
useHead({link: [{rel: "manifest", href: "/dashboard.webmanifest"}]})
useSeoMeta({title: () => t("dashboard.pwa.lockedTitle"), robots: "noindex"})
</script>

<template>
    <AppLockScreen :target="target" @unlocked="navigateTo(target, {replace: true})" />
</template>
