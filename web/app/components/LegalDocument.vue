<script setup lang="ts">
// Renders one of the legal documents in the visitor's language, filled in with the operator details.
import type {LegalDocumentId} from "~~/shared/legal"
import {legalLoaders} from "~~/shared/legal"

const props = defineProps<{document: LegalDocumentId}>()
const {locale, dateTime, t} = useI18n()
const config = useRuntimeConfig()
const {data, error, refresh} = await useAsyncData(
    () => `legal-${props.document}-${locale.value}`,
    async () => (await legalLoaders[locale.value]())[props.document]
)

const values: Record<string, string> = {...config.public.operator, app: config.public.appName, url: config.public.siteUrl, email: config.public.supportEmail}
const fill = (text: string) => text.replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match)

useSeoMeta({title: () => data.value?.title ?? ""})
</script>

<template>
    <div v-if="data" class="shell page-shell legal">
        <div class="page-heading">
            <h1 style="font-size: clamp(2rem, 4vw, 3rem)">{{ data.title }}</h1>
            <p v-if="data.updated">{{ t("site.legal.updated", {date: dateTime(data.updated, {dateStyle: "long", timeZone: "UTC"})}) }}</p>
        </div>
        <p v-if="data.intro">{{ fill(data.intro) }}</p>
        <section v-for="section in data.sections" :key="section.title">
            <h2>{{ section.title }}</h2>
            <template v-for="(block, index) in section.blocks" :key="index">
                <ul v-if="Array.isArray(block)">
                    <li v-for="line in block" :key="line">{{ fill(line) }}</li>
                </ul>
                <p v-else>{{ fill(block) }}</p>
            </template>
        </section>
    </div>
    <div v-else-if="error" class="shell page-shell">
        <div class="alert alert-error alert-row" role="alert">
            {{ t("site.legal.failed") }}
            <button class="button button-small" type="button" @click="refresh()">{{ t("dashboard.actions.retry") }}</button>
        </div>
    </div>
</template>

<style scoped>
.legal > p,
.legal section {
    max-width: 760px;
}
.legal section {
    margin-top: 36px;
}
.legal h2 {
    margin-bottom: 10px;
    font-size: 1.25rem;
}
.legal section p {
    margin: 0 0 12px;
    white-space: pre-line;
    overflow-wrap: anywhere;
}
.legal ul {
    margin: 0 0 12px;
    padding-left: 22px;
    list-style: disc;
    line-height: 1.6;
}
.legal li {
    margin-bottom: 6px;
}
</style>
