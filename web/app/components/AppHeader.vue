<script setup lang="ts">
// Top navigation shared by the public site and the dashboard.
import {ArrowRight, LogOut, Menu, X} from "lucide-vue-next"

const props = defineProps<{solid?: boolean}>()
const auth = useAuthStore()
const config = useRuntimeConfig()
const open = ref(false)
const scrolled = ref(false)
const route = useRoute()

watch(
    () => route.fullPath,
    () => (open.value = false)
)

// Show the bottom border only once the page scrolls under the header.
function onScroll() {
    scrolled.value = window.scrollY > 4
}
onMounted(() => {
    onScroll()
    window.addEventListener("scroll", onScroll, {passive: true})
})
onBeforeUnmount(() => window.removeEventListener("scroll", onScroll))

function confirmLogout() {
    if (confirm("Log out of your account?")) {
        void auth.logout()
    }
}
</script>

<template>
    <header class="site-header" :class="{scrolled: scrolled || open, solid: props.solid}">
        <div class="shell header-inner">
            <NuxtLink class="brand" to="/" :aria-label="`${config.public.appName} home`">
                <BrandMark />
                <span>{{ config.public.appName }}</span>
            </NuxtLink>

            <nav class="primary-nav" :class="{open}" aria-label="Primary navigation">
                <NuxtLink to="/features">Features</NuxtLink>
                <NuxtLink to="/pricing">Pricing</NuxtLink>
                <NuxtLink to="/support">Support</NuxtLink>
                <span class="nav-divider" aria-hidden="true" />
                <template v-if="auth.user">
                    <NuxtLink to="/dashboard">Dashboard</NuxtLink>
                    <button class="icon-button nav-logout" type="button" @click="confirmLogout">
                        <LogOut :size="18" />
                        <span>Log out</span>
                    </button>
                </template>
                <NuxtLink v-else class="button button-primary button-small" to="/login">Parents login <ArrowRight class="arrow" :size="15" /></NuxtLink>
            </nav>

            <div v-if="auth.user" class="nav-actions">
                <NotificationsBell />
                <button class="icon-button desktop-logout" type="button" title="Log out" aria-label="Log out" @click="confirmLogout"><LogOut :size="18" /></button>
            </div>
            <button class="icon-button nav-toggle" type="button" :aria-expanded="open" aria-label="Toggle navigation" @click="open = !open">
                <X v-if="open" :size="20" />
                <Menu v-else :size="20" />
            </button>
        </div>
    </header>
</template>
