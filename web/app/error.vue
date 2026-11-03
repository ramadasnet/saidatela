<template>
    <NuxtLayout name="default">
        <div class="shell page-shell">
            <div class="page-heading">
                <p class="eyebrow">{{ notFound ? "404" : t("site.error.eyebrow") }}</p>
                <h1 style="font-size: clamp(2rem, 4vw, 3rem)">{{ title }}</h1>
                <p>{{ notFound ? t("site.error.notFoundText") : t("site.error.text") }}</p>
            </div>
            <div class="row">
                <button class="button button-primary" type="button" @click="goHome">{{ t("site.error.backHome") }}</button>
                <NuxtLink v-if="!notFound" class="button" to="/support">{{ t("site.error.contactSupport") }}</NuxtLink>
            </div>
        </div>
    </NuxtLayout>
</template>

<script setup lang="ts">
// Fallback page for unknown routes and unexpected errors.
import type {NuxtError} from "#app"

const props = defineProps<{error: NuxtError}>()
const notFound = computed(() => props.error?.statusCode === 404)
const {t, locale} = useI18n()
const title = computed(() => (notFound.value ? t("site.error.notFoundTitle") : t("common.errors.generic")))
// app.vue is not rendered for errors, so the document language is set here too.
useHead({htmlAttrs: {lang: locale}})
useSeoMeta({title: () => title.value})

// Drop the error state and return to the landing page.
function goHome() {
    clearError({redirect: "/"})
}
</script>
