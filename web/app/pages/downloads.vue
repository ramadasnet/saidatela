<script setup lang="ts">
// Download links for the child apps: iOS on TestFlight, Android on Google Play (or APK), Windows installer and macOS app (settings app.downloads).
import {ArrowRight, Download, Laptop, Monitor, Smartphone, TabletSmartphone} from "lucide-vue-next"

const config = useRuntimeConfig()
const {t} = useI18n()
// Live links resolved on the server (they can be set at runtime through SDT_app_downloads_*); baked config is the fallback.
const {data: downloads} = await useFetch<Record<"android" | "ios" | "macos" | "windows", string>>("/api/downloads", {default: () => config.public.downloads})

useSeoMeta({title: () => t("site.downloads.seoTitle"), description: () => t("site.downloads.seoDescription", {app: config.public.appName})})

// Detect Google Play links so the Android card shows Play Store copy instead of APK sideload instructions.
function isPlayStoreUrl(url: string): boolean {
    if (!url) return false
    try {
        return new URL(url).hostname === "play.google.com"
    } catch {
        return false
    }
}

const platforms = computed(() => {
    const androidOnPlay = isPlayStoreUrl(downloads.value.android)
    return [
        {id: "ios", name: "iOS", icon: Smartphone, url: downloads.value.ios, text: t("site.downloads.ios.text"), action: t("site.downloads.ios.action"), note: t("site.downloads.ios.note")},
        {
            id: "android",
            name: "Android",
            icon: TabletSmartphone,
            url: downloads.value.android,
            text: t("site.downloads.android.text"),
            action: t(androidOnPlay ? "site.downloads.android.playAction" : "site.downloads.android.action"),
            note: t(androidOnPlay ? "site.downloads.android.playNote" : "site.downloads.android.note")
        },
        {id: "windows", name: "Windows", icon: Monitor, url: downloads.value.windows, text: t("site.downloads.windows.text"), action: t("site.downloads.windows.action"), note: t("site.downloads.windows.note")},
        {id: "macos", name: "macOS", icon: Laptop, url: downloads.value.macos, text: t("site.downloads.macos.text"), action: t("site.downloads.macos.action"), note: t("site.downloads.macos.note")}
    ]
})
</script>

<template>
    <div class="shell page-shell">
        <div class="page-heading">
            <p class="eyebrow">{{ t("site.downloads.eyebrow") }}</p>
            <h1>
                {{ t("site.downloads.titleLead") }} <em>{{ t("site.downloads.titleEmphasis") }}</em>
            </h1>
            <p>{{ t("site.downloads.intro", {app: config.public.appName}) }}</p>
        </div>
        <div class="downloads">
            <article v-for="platform in platforms" :key="platform.id" class="card download" :data-platform="platform.id">
                <div class="download-head">
                    <span class="icon-chip"><component :is="platform.icon" :size="18" /></span>
                    <h3>{{ platform.name }}</h3>
                </div>
                <p class="muted">{{ platform.text }}</p>
                <a v-if="platform.url" class="button button-primary button-large" :href="platform.url" target="_blank" rel="noopener"><Download :size="16" /> {{ platform.action }}</a>
                <span v-else class="button button-large" aria-disabled="true">{{ t("site.downloads.comingSoon") }}</span>
                <p class="fine-print">{{ platform.note }}</p>
            </article>
        </div>
        <div class="card download-next">
            <p>{{ t("site.downloads.nextStep") }}</p>
            <NuxtLink class="button button-small" to="/login">{{ t("site.downloads.openDashboard") }} <ArrowRight class="arrow" :size="15" /></NuxtLink>
        </div>
    </div>
</template>
