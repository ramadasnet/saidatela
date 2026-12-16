<template>
    <div class="app-frame">
        <AppHeader solid />
        <div class="dashboard-frame">
            <nav class="dashboard-nav" :aria-label="t('dashboard.nav.label')">
                <NuxtLink v-for="item in navItems" :key="item.to" :to="item.to"><component :is="item.icon" :size="18" /> {{ t(item.label) }}</NuxtLink>
                <template v-if="children.list.length || canAddChild">
                    <span class="nav-section"
                        >{{ t("dashboard.nav.children") }} <span v-if="children.list.length" class="num">{{ children.list.length }}</span></span
                    >
                    <NuxtLink v-for="child in children.list" :key="child.id" class="nav-child" :to="{path: `/dashboard/children/${child.id}`, query: childTabQuery}">
                        <ChildAvatar :name="child.name" :color="child.color" />
                        <span class="nav-child-name">{{ child.name }}</span>
                        <span v-if="child.config.privacyMode" class="privacy-icon" :title="t('dashboard.privacy.enabled')" :aria-label="t('dashboard.privacy.enabled')"><EyeOff :size="14" /></span>
                        <span class="dot" :class="{online: child.devices.some((device) => device.online)}" :title="t(child.devices.some((device) => device.online) ? 'dashboard.nav.someOnline' : 'dashboard.nav.allOffline')" />
                    </NuxtLink>
                    <button v-if="canAddChild" type="button" class="nav-add-child" @click="addingChild = true"><Plus :size="16" /> {{ t("dashboard.nav.addNew") }}</button>
                </template>
            </nav>
            <main class="dashboard-main">
                <div v-if="childrenFailed || timeRequestBanner" class="alerts">
                    <div v-if="childrenFailed" class="alert alert-warn alert-row" role="status">
                        {{ t("dashboard.layout.childrenFailed") }}
                        <button class="button button-small" type="button" @click="loadChildren">{{ t("dashboard.actions.retry") }}</button>
                    </div>
                    <div v-if="timeRequestBanner" class="alert alert-row" :class="`alert-${timeRequestBanner.tone}`" role="status">
                        {{ t(timeRequestBanner.message) }}
                        <button class="button button-small" type="button" @click="dismissTimeRequestBanner">{{ t("dashboard.actions.dismiss") }}</button>
                    </div>
                </div>
                <slot />
                <SaveBar />
            </main>
        </div>
        <AddChildDialog v-if="addingChild" :timezone="family?.timezone" @close="addingChild = false" @created="refreshFamily()" />
        <AppLockPrompt />
        <nav class="mobile-tabs" :aria-label="t('dashboard.nav.mobileLabel')">
            <NuxtLink v-for="item in navItems" :key="item.to" :to="item.to" :class="{'child-active': item.to === '/dashboard' && route.path.startsWith('/dashboard/children')}">
                <component :is="item.icon" :size="20" />
                {{ t(item.short) }}
            </NuxtLink>
        </nav>
    </div>
</template>

<script setup lang="ts">
// Dashboard shell with the side navigation; children are loaded once and shared through the store.
import {Activity, EyeOff, LayoutDashboard, MapPin, Plus, Settings, UserRound, Users} from "lucide-vue-next"
import type {Component} from "vue"
import type {MessageKey} from "~~/shared/i18n"

const {t} = useI18n()
const {$registerDashboardWorker, $restoreDashboardPush} = useNuxtApp()
useHead({link: [{rel: "manifest", href: "/dashboard.webmanifest"}]})
onMounted(() => {
    if ("serviceWorker" in navigator) {
        void $registerDashboardWorker().catch(() => {})
        void $restoreDashboardPush()
    }
})

// The mobile bottom bar uses the short labels.
const navItems: {to: string; label: MessageKey; short: MessageKey; icon: Component}[] = [
    {to: "/dashboard", label: "dashboard.nav.overview", short: "dashboard.nav.overviewShort", icon: LayoutDashboard},
    {to: "/dashboard/map", label: "dashboard.nav.map", short: "dashboard.nav.mapShort", icon: MapPin},
    {to: "/dashboard/timeline", label: "dashboard.nav.timeline", short: "dashboard.nav.timelineShort", icon: Activity},
    {to: "/dashboard/family", label: "dashboard.nav.family", short: "dashboard.nav.familyShort", icon: Users},
    {to: "/dashboard/account", label: "dashboard.nav.account", short: "dashboard.nav.accountShort", icon: UserRound},
    {to: "/dashboard/app-settings", label: "dashboard.pwa.settingsTitle", short: "dashboard.pwa.settingsShort", icon: Settings}
]
const children = useChildrenStore()
const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
const {data: family, refresh: refreshFamily} = await useFamily()
const canAddChild = computed(() => Boolean(family.value && children.list.length < family.value.limits.children))
// Switching between children keeps the open tab of the child page.
const childTabQuery = computed(() => (route.path.startsWith("/dashboard/children/") && typeof route.query.tab === "string" ? {tab: route.query.tab} : {}))
const addingChild = ref(false)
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

// Banner for one-click email decisions: the email links land on ?timeRequest=approved / already-approved / ...
const timeRequestMessages: Record<string, {tone: string; message: MessageKey}> = {
    approved: {tone: "success", message: "dashboard.timeRequestBanner.approved"},
    denied: {tone: "info", message: "dashboard.timeRequestBanner.denied"},
    "already-approved": {tone: "info", message: "dashboard.timeRequestBanner.alreadyApproved"},
    "already-denied": {tone: "info", message: "dashboard.timeRequestBanner.alreadyDenied"},
    expired: {tone: "error", message: "dashboard.timeRequestBanner.expired"},
    invalid: {tone: "error", message: "dashboard.timeRequestBanner.invalid"}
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
