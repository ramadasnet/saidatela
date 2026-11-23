<script setup lang="ts">
// Support page embedding the RAGPulse support chat.
const {t} = useI18n()
useSeoMeta({title: () => t("site.support.seoTitle"), description: () => t("site.support.seoDescription")})
const config = useRuntimeConfig()
</script>

<template>
    <div class="shell page-shell">
        <div class="page-heading">
            <p class="eyebrow">{{ t("site.support.eyebrow") }}</p>
            <h1 style="font-size: clamp(2rem, 4vw, 3rem)">{{ t("site.support.title") }}</h1>
            <p>{{ t("site.support.intro") }}</p>
        </div>
        <iframe
            v-if="config.public.supportChatUrl"
            class="support-frame"
            :src="config.public.supportChatUrl"
            :title="t('site.support.chatTitle', {app: config.public.appName})"
            loading="eager"
            referrerpolicy="strict-origin-when-cross-origin"
            allow="clipboard-write"
        />
        <div v-else class="card">
            <h3>{{ t("site.support.contactTitle") }}</h3>
            <p class="muted">
                {{ t("site.support.contactLead") }}
                <a :href="`mailto:${config.public.supportEmail}`" style="color: var(--accent-deep); text-decoration: underline; text-underline-offset: 3px">{{ config.public.supportEmail }}</a>
                {{ t("site.support.contactTail") }}
            </p>
        </div>
    </div>
</template>
