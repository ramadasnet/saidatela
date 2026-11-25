<script setup lang="ts">
// Overview of how Saidatela compares to the most popular parental control apps.
import {ArrowRight, Info} from "lucide-vue-next"
import type {MessageKey} from "~~/shared/i18n"
import {comparisonRows, competitors, saidatelaNotes, saidatelaSupport} from "~~/shared/competitors"

const config = useRuntimeConfig()
const {t} = useI18n()
const app = config.public.appName

useSeoMeta({title: () => t("site.compare.seoTitle"), description: () => t("site.compare.seoDescription")})
</script>

<template>
    <div class="shell page-shell">
        <div class="page-heading">
            <p class="eyebrow">{{ t("site.compare.eyebrow") }}</p>
            <h1>
                {{ t("site.compare.titleLead", {app}) }} <em>{{ t("site.compare.titleEmphasis") }}</em>
            </h1>
            <p>{{ t("site.compare.intro", {app}) }}</p>
        </div>
        <div class="grid grid-3 compare-cards">
            <NuxtLink v-for="competitor in competitors" :key="competitor.slug" class="card compare-card" :to="`/compare/${competitor.slug}`">
                <h2>{{ t("site.compare.vsLead", {app}) }} {{ competitor.name }}</h2>
                <p class="muted">{{ t(`site.compare.competitors.${competitor.key}.summary` as MessageKey) }}</p>
                <span class="compare-card-link">{{ t("site.compare.readMore") }} <ArrowRight class="arrow" :size="15" /></span>
            </NuxtLink>
        </div>
        <h2 class="compare-section-title">{{ t("site.compare.tableTitle") }}</h2>
        <div class="compare-scroll">
            <table class="compare compare-stacked compare-matrix">
                <thead>
                    <tr>
                        <th>{{ t("site.compare.feature") }}</th>
                        <th class="compare-own">{{ app }}</th>
                        <th v-for="competitor in competitors" :key="competitor.slug">{{ competitor.name }}</th>
                    </tr>
                </thead>
                <tbody>
                    <tr v-for="row in comparisonRows" :key="row">
                        <td>
                            <strong>{{ t(`site.compare.rows.${row}`) }}</strong>
                        </td>
                        <td class="compare-own">
                            <span class="platform-label">{{ app }}</span>
                            <div>
                                <SupportBadge :support="saidatelaSupport[row]" />
                                <p v-if="saidatelaNotes.includes(row)" class="feature-note"><Info :size="14" /> {{ t(`site.compare.saidatelaNotes.${row}` as MessageKey) }}</p>
                            </div>
                        </td>
                        <td v-for="competitor in competitors" :key="competitor.slug">
                            <span class="platform-label">{{ competitor.name }}</span>
                            <SupportBadge :support="competitor.support[row]" />
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>
        <div class="form-actions" style="margin-top: 32px">
            <NuxtLink class="button button-primary button-large" to="/login">{{ t("site.compare.startFree") }} <ArrowRight class="arrow" :size="17" /></NuxtLink>
            <NuxtLink class="button button-large" to="/features">{{ t("site.compare.seeFeatures") }}</NuxtLink>
        </div>
        <p class="compare-disclaimer muted">{{ t("site.compare.disclaimer") }}</p>
    </div>
</template>
