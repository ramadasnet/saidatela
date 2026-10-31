<script setup lang="ts">
// Support page embedding the ChatLab chat app.
useSeoMeta({title: "Support", description: "Get help with Saidatela."})
const config = useRuntimeConfig()
</script>

<template>
    <div class="shell page-shell">
        <div class="page-heading">
            <p class="eyebrow">Support</p>
            <h1 style="font-size: clamp(2rem, 4vw, 3rem)">How can we help?</h1>
            <p>Ask our assistant anything about setting up devices, plans or the rules you can configure. If it cannot help, it will point you to us.</p>
        </div>
        <iframe v-if="config.public.chatlabEmbedUrl" class="support-frame" :src="config.public.chatlabEmbedUrl" title="Saidatela support chat" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="clipboard-write" />
        <div v-else class="card">
            <h3>Contact us</h3>
            <p class="muted">
                The chat assistant is not configured yet. Send an email to
                <a :href="`mailto:${config.public.supportEmail}`" style="color: var(--accent-deep); text-decoration: underline; text-underline-offset: 3px">{{ config.public.supportEmail }}</a> and we will get back to you.
            </p>
        </div>
    </div>
</template>
