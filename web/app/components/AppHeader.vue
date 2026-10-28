<script setup lang="ts">
// Top navigation shared by the public site and the dashboard.
import {LogOut, Menu, ShieldCheck, X} from "lucide-vue-next"

const auth = useAuthStore()
const config = useRuntimeConfig()
const open = ref(false)
const route = useRoute()

watch(
    () => route.fullPath,
    () => (open.value = false)
)

function confirmLogout() {
    if (confirm("Log out of your account?")) {
        void auth.logout()
    }
}
</script>

<template>
    <header class="site-header">
        <div class="shell header-inner">
            <NuxtLink class="brand" to="/" :aria-label="`${config.public.appName} home`">
                <span class="brand-mark" aria-hidden="true"><ShieldCheck :size="18" /></span>
                <span>{{ config.public.appName }}</span>
            </NuxtLink>

            <button class="icon-button nav-toggle" type="button" :aria-expanded="open" aria-label="Toggle navigation" @click="open = !open">
                <X v-if="open" :size="20" />
                <Menu v-else :size="20" />
            </button>

            <nav class="primary-nav" :class="{open}" aria-label="Primary navigation">
                <NuxtLink to="/features">Features</NuxtLink>
                <NuxtLink to="/pricing">Pricing</NuxtLink>
                <NuxtLink to="/support">Support</NuxtLink>
                <template v-if="auth.user">
                    <NuxtLink to="/dashboard">Dashboard</NuxtLink>
                    <NotificationsBell />
                    <button class="icon-button" type="button" title="Log out" aria-label="Log out" @click="confirmLogout">
                        <LogOut :size="18" />
                    </button>
                </template>
                <NuxtLink v-else class="button button-primary button-small" to="/login">Parents login</NuxtLink>
            </nav>
        </div>
    </header>
</template>
