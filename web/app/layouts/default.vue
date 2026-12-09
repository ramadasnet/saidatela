<template>
    <div class="app-frame">
        <AppHeader />
        <main>
            <slot />
        </main>
        <footer class="site-footer">
            <div class="shell">
                <div class="footer-inner">
                    <div>
                        <NuxtLink class="brand" to="/" :aria-label="config.public.appName"><BrandMark /><BrandWordmark /></NuxtLink>
                        <p>{{ t("site.footer.about") }}</p>
                    </div>
                    <nav :aria-label="t('site.footer.navigation')">
                        <NuxtLink to="/features">{{ t("site.nav.features") }}</NuxtLink>
                        <NuxtLink to="/pricing">{{ t("site.nav.pricing") }}</NuxtLink>
                        <NuxtLink to="/downloads">{{ t("site.nav.downloads") }}</NuxtLink>
                        <NuxtLink to="/help">{{ t("site.nav.support") }}</NuxtLink>
                        <NuxtLink to="/login">{{ t("site.nav.login") }}</NuxtLink>
                    </nav>
                </div>
                <nav class="footer-compare" :aria-label="t('site.compare.footerNavigation')">
                    <NuxtLink class="footer-compare-label" to="/compare">{{ t("site.compare.footerLabel", {app: config.public.appName}) }}</NuxtLink>
                    <NuxtLink v-for="competitor in competitors" :key="competitor.slug" :to="`/compare/${competitor.slug}`">{{ competitor.name }}</NuxtLink>
                </nav>
                <nav class="footer-compare" :aria-label="t('site.legal.navigation')">
                    <NuxtLink to="/terms">{{ t("site.legal.terms") }}</NuxtLink>
                    <NuxtLink to="/privacy">{{ t("site.legal.privacy") }}</NuxtLink>
                    <NuxtLink v-if="showImpressum" to="/impressum">{{ t("site.legal.impressum") }}</NuxtLink>
                </nav>
                <div class="footer-base">
                    <span>© {{ new Date().getFullYear() }} {{ config.public.appName }}</span>
                    <a :href="`mailto:${config.public.supportEmail}`">{{ config.public.supportEmail }}</a>
                    <LanguageSelect />
                </div>
            </div>
        </footer>
    </div>
</template>

<script setup lang="ts">
import {competitors} from "~~/shared/competitors"

const config = useRuntimeConfig()
const {t} = useI18n()
const showImpressum = useImpressum()
</script>
