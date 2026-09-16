<template>
    <div class="app-frame">
        <AppHeader />
        <div class="dashboard-frame">
            <nav class="dashboard-nav" aria-label="Dashboard navigation">
                <NuxtLink to="/dashboard"><LayoutDashboard :size="18" /> Overview</NuxtLink>
                <NuxtLink to="/dashboard/map"><MapPin :size="18" /> Map</NuxtLink>
                <NuxtLink to="/dashboard/timeline"><Activity :size="18" /> Timeline</NuxtLink>
                <NuxtLink to="/dashboard/family"><Users :size="18" /> Family &amp; plan</NuxtLink>
                <span class="nav-section">Children</span>
                <NuxtLink v-for="child in children.list" :key="child.id" :to="`/dashboard/children/${child.id}`">
                    <span class="avatar" :style="{background: child.color, width: '22px', height: '22px', fontSize: '0.65rem'}">{{ initials(child.name) }}</span>
                    {{ child.name }}
                </NuxtLink>
            </nav>
            <main class="dashboard-main">
                <slot />
            </main>
        </div>
    </div>
</template>

<script setup lang="ts">
// Dashboard shell with the side navigation; children are loaded once and shared through the store.
import {Activity, LayoutDashboard, MapPin, Users} from "lucide-vue-next"

const children = useChildrenStore()
const auth = useAuthStore()
if (auth.user) {
    await children.load()
}
</script>
