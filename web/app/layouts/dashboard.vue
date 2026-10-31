<template>
    <div class="app-frame">
        <AppHeader solid />
        <div class="dashboard-frame">
            <nav class="dashboard-nav" aria-label="Dashboard navigation">
                <NuxtLink v-for="item in navItems" :key="item.to" :to="item.to"><component :is="item.icon" :size="18" /> {{ item.label }}</NuxtLink>
                <template v-if="children.list.length">
                    <span class="nav-section"
                        >Children <span class="num">{{ children.list.length }}</span></span
                    >
                    <NuxtLink v-for="child in children.list" :key="child.id" class="nav-child" :to="`/dashboard/children/${child.id}`">
                        <span class="avatar" :style="{background: child.color}">{{ initials(child.name) }}</span>
                        {{ child.name }}
                        <span class="dot" :class="{online: child.devices.some((device) => device.online)}" :title="child.devices.some((device) => device.online) ? 'A device is online' : 'All devices offline'" />
                    </NuxtLink>
                </template>
            </nav>
            <main class="dashboard-main">
                <div v-if="childrenFailed || timeRequestBanner" class="alerts">
                    <div v-if="childrenFailed" class="alert alert-warn alert-row" role="status">
                        Could not load your children.
                        <button class="button button-small" type="button" @click="loadChildren">Retry</button>
                    </div>
                    <div v-if="timeRequestBanner" class="alert alert-row" :class="`alert-${timeRequestBanner.tone}`" role="status">
                        {{ timeRequestBanner.message }}
                        <button class="button button-small" type="button" @click="dismissTimeRequestBanner">Dismiss</button>
                    </div>
                </div>
                <slot />
            </main>
        </div>
        <nav class="mobile-tabs" aria-label="Dashboard sections">
            <NuxtLink v-for="item in navItems" :key="item.to" :to="item.to" :class="{'child-active': item.to === '/dashboard' && route.path.startsWith('/dashboard/children')}">
                <component :is="item.icon" :size="20" />
                {{ item.short }}
            </NuxtLink>
        </nav>
    </div>
</template>

<script setup lang="ts">
// Dashboard shell with the side navigation; children are loaded once and shared through the store.
import {Activity, LayoutDashboard, MapPin, UserRound, Users} from "lucide-vue-next"

const navItems = [
    {to: "/dashboard", label: "Overview", short: "Overview", icon: LayoutDashboard},
    {to: "/dashboard/map", label: "Map", short: "Map", icon: MapPin},
    {to: "/dashboard/timeline", label: "Timeline", short: "Timeline", icon: Activity},
    {to: "/dashboard/family", label: "Family & plan", short: "Family", icon: Users},
    {to: "/dashboard/account", label: "Account", short: "Account", icon: UserRound}
]
const children = useChildrenStore()
const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
// Children power the side navigation: a failed load must not take the whole dashboard down.
// The flag lives in the payload so a server failure and a client retry cannot disagree during hydration.
const childrenFailed = useState("dashboard-children-failed", () => false)
async function loadChildren() {
    try {
        await children.load()
        childrenFailed.value = false
    } catch {
        childrenFailed.value = true
    }
}
if (import.meta.server && auth.user) {
    await loadChildren()
}
// Retry only after hydration, so a client success cannot erase the warning the server already rendered.
onMounted(() => {
    if (auth.user && (!children.loaded || childrenFailed.value)) {
        loadChildren()
    }
})

// Banner for one-click email decisions (?timeRequest=approved / already-approved / ...).
// Mirrors timeRequestAlert() in server/domain/mail/templates.ts (kept local so no server code ships to the browser).
const timeRequestMessages: Record<string, {tone: string; message: string}> = {
    approved: {tone: "success", message: "Extra time approved and sent to the child's devices."},
    denied: {tone: "info", message: "The extra-time request was denied."},
    "already-approved": {tone: "info", message: "This request was already approved by the other parent."},
    "already-denied": {tone: "info", message: "This request was already denied by the other parent."},
    expired: {tone: "error", message: "This extra-time request has expired."},
    invalid: {tone: "error", message: "This extra-time link is invalid."}
}
const timeRequestBanner = computed(() => {
    const value = route.query.timeRequest
    return typeof value === "string" ? timeRequestMessages[value] : undefined
})

// Dismiss the banner by dropping the query parameter.
async function dismissTimeRequestBanner() {
    const query = {...route.query}
    delete query.timeRequest
    await router.replace({query})
}
</script>
