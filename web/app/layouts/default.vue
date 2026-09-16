<template>
    <div class="app-frame">
        <AppHeader />
        <main>
            <slot />
        </main>
        <footer class="site-footer">
            <div class="shell footer-inner">
                <p>
                    <strong>{{ config.public.appName }}</strong> · Protect your child devices
                </p>
                <nav aria-label="Footer navigation">
                    <NuxtLink to="/features">Features</NuxtLink>
                    <NuxtLink to="/pricing">Pricing</NuxtLink>
                    <NuxtLink to="/support">Support</NuxtLink>
                    <span>© {{ new Date().getFullYear() }}</span>
                </nav>
            </div>
        </footer>
    </div>
</template>

<script setup lang="ts">
const config = useRuntimeConfig()
</script>
