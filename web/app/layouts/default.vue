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
                        <NuxtLink class="brand" to="/"><BrandMark /> {{ config.public.appName }}</NuxtLink>
                        <p>Screen time, app rules and peace of mind for families with Android and iOS devices.</p>
                    </div>
                    <nav aria-label="Footer navigation">
                        <NuxtLink to="/features">Features</NuxtLink>
                        <NuxtLink to="/pricing">Pricing</NuxtLink>
                        <NuxtLink to="/support">Support</NuxtLink>
                        <NuxtLink to="/login">Parents login</NuxtLink>
                    </nav>
                </div>
                <div class="footer-base">
                    <span>© {{ new Date().getFullYear() }} {{ config.public.appName }}</span>
                    <a :href="`mailto:${config.public.supportEmail}`">{{ config.public.supportEmail }}</a>
                </div>
            </div>
        </footer>
    </div>
</template>

<script setup lang="ts">
const config = useRuntimeConfig()
</script>
