<template>
    <div class="app-frame">
        <AppHeader />
        <div class="dashboard-frame">
            <nav class="dashboard-nav" aria-label="Dashboard navigation">
                <NuxtLink to="/dashboard"><LayoutDashboard :size="18" /> Overview</NuxtLink>
                <NuxtLink to="/dashboard/map"><MapPin :size="18" /> Map</NuxtLink>
                <NuxtLink to="/dashboard/timeline"><Activity :size="18" /> Timeline</NuxtLink>
                <NuxtLink to="/dashboard/family"><Users :size="18" /> Family &amp; plan</NuxtLink>
                <NuxtLink to="/dashboard/account"><UserRound :size="18" /> Account</NuxtLink>
                <span class="nav-section">Children</span>
                <NuxtLink v-for="child in children.list" :key="child.id" :to="`/dashboard/children/${child.id}`">
                    <span class="avatar" :style="{background: child.color, width: '22px', height: '22px', fontSize: '0.65rem'}">{{ initials(child.name) }}</span>
                    {{ child.name }}
                </NuxtLink>
            </nav>
            <main class="dashboard-main">
                <p v-if="childrenFailed" class="alert alert-warn" style="margin-bottom: 20px" role="status">Could not load your children. <button class="button" type="button" style="margin-left: 12px" @click="loadChildren">Retry</button></p>
                <p v-if="timeRequestBanner" class="alert" :class="`alert-${timeRequestBanner.tone}`" style="margin-bottom: 20px" role="status">
                    {{ timeRequestBanner.message }}
                    <button class="button" type="button" style="margin-left: 12px" @click="dismissTimeRequestBanner">Dismiss</button>
                </p>
                <slot />
            </main>
        </div>
    </div>
</template>

<script setup lang="ts">
// Dashboard shell with the side navigation; children are loaded once and shared through the store.
import {Activity, LayoutDashboard, MapPin, UserRound, Users} from "lucide-vue-next"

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
