<script setup lang="ts">
// Admin shell: top bar with a scrollable nav on mobile, a sidebar from 1024px.
import {AppWindow, CreditCard, History, LayoutDashboard, LogOut, Settings, Users} from "lucide-vue-next"

const session = useAdminSession()
const {$api} = useNuxtApp()
const {busy, notice, run} = useAction()
const links = [
    {to: "/", label: "Dashboard", icon: LayoutDashboard},
    {to: "/users", label: "Users", icon: Users},
    {to: "/subscriptions", label: "Subscriptions", icon: CreditCard},
    {to: "/apps", label: "Apps", icon: AppWindow},
    {to: "/settings", label: "Settings", icon: Settings},
    {to: "/audit", label: "Audit", icon: History}
]
const route = useRoute()
// "/" would otherwise stay highlighted on every page.
const isActive = (to: string) => (to === "/" ? route.path === "/" : route.path === to || route.path.startsWith(`${to}/`))

async function logout() {
    const done = await run("logout", () => $api("/api/logout", {method: "POST"}).then(() => true))
    if (!done) return
    session.value = null
    await navigateTo("/login")
}
</script>

<template>
    <div class="admin-frame">
        <header class="sidebar">
            <NuxtLink to="/" class="brand" aria-label="Saidatela admin, dashboard"><BrandMark /><span>Saidatela</span><small>Admin</small></NuxtLink>
            <nav class="primary-nav" aria-label="Administration">
                <NuxtLink v-for="link in links" :key="link.to" :to="link.to" :class="{'router-link-active': isActive(link.to)}" :aria-current="isActive(link.to) ? 'page' : undefined"
                    ><component :is="link.icon" :size="18" aria-hidden="true" />{{ link.label }}</NuxtLink
                >
            </nav>
            <div class="identity">
                <span class="identity-email" :title="session?.email">{{ session?.email }}</span>
                <button type="button" class="icon-button sign-out" title="Sign out" aria-label="Sign out" :disabled="busy === 'logout'" @click="logout"><LogOut :size="18" aria-hidden="true" /><span>Sign out</span></button>
            </div>
        </header>
        <main id="main" class="workspace">
            <NoticeBar :notice="notice" />
            <slot />
        </main>
        <ConfirmDialog />
    </div>
</template>
