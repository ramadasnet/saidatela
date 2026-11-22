<script setup lang="ts">
// Landing page with the main callout.
import {ArrowRight, BookOpen, Check, Download, Github, KeyRound, ShieldOff, Wifi} from "lucide-vue-next"

const config = useRuntimeConfig()
const auth = useAuthStore()
const {t} = useI18n()

useSeoMeta({title: () => t("site.home.seoTitle"), description: () => t("site.home.seoDescription")})

// Geometry of the 24 hour dial in the hero: angle 0 is midnight at the top.
const point = (hour: number, radius: number) => {
    const angle = ((hour / 24) * 360 - 90) * (Math.PI / 180)
    return {x: 100 + radius * Math.cos(angle), y: 100 + radius * Math.sin(angle)}
}
const ticks = Array.from({length: 48}, (_, index) => {
    const hour = index / 2
    const major = index % 12 === 0
    const inner = point(hour, major ? 89 : index % 2 === 0 ? 91 : 93)
    const outer = point(hour, 96)
    return {key: index, major, x1: inner.x, y1: inner.y, x2: outer.x, y2: outer.y}
})
const labels = [0, 6, 12, 18].map((hour) => ({hour, ...point(hour, 108)}))
const windowRing = {radius: 80, start: 8, end: 21}
const budgetRing = {radius: 64, used: 0.6}
const ringLength = (radius: number) => 2 * Math.PI * radius
const now = point(16.6, windowRing.radius)
const hours = [
    {day: "mon", start: 7.5, end: 20},
    {day: "tue", start: 7.5, end: 20},
    {day: "wed", start: 7.5, end: 20},
    {day: "thu", start: 7.5, end: 20},
    {day: "fri", start: 7.5, end: 21.5},
    {day: "sat", start: 9, end: 22},
    {day: "sun", start: 9, end: 20}
] as const
</script>

<template>
    <section class="hero">
        <div class="shell hero-content">
            <div>
                <p class="eyebrow">{{ t("site.home.hero.eyebrow") }}</p>
                <h1>
                    {{ t("site.home.hero.titleLead") }} <em>{{ t("site.home.hero.titleEmphasis") }}</em>
                </h1>
                <p class="hero-copy">{{ t("site.home.hero.copy", {app: config.public.appName}) }}</p>
                <div class="hero-actions">
                    <NuxtLink class="button button-accent button-large" :to="auth.user ? '/dashboard' : '/login'">{{ auth.user ? t("site.home.hero.openDashboard") : t("site.home.hero.startFree") }} <ArrowRight class="arrow" :size="18" /></NuxtLink>
                    <NuxtLink class="button button-link" to="/features">{{ t("site.home.hero.seeFeatures") }}</NuxtLink>
                </div>
                <ul class="hero-meta">
                    <li><Check :size="16" /> {{ t("site.home.hero.freePlan") }}</li>
                    <li><Check :size="16" /> {{ t("site.home.hero.noCard") }}</li>
                    <li><Check :size="16" /> {{ t("site.home.hero.offline") }}</li>
                </ul>
            </div>

            <div class="hero-visual" aria-hidden="true">
                <div class="dial">
                    <svg viewBox="-16 -16 232 232">
                        <line v-for="tick in ticks" :key="tick.key" :x1="tick.x1" :y1="tick.y1" :x2="tick.x2" :y2="tick.y2" :stroke="tick.major ? '#0e1a26' : '#c6d0da'" :stroke-width="tick.major ? 1.6 : 1" stroke-linecap="round" />
                        <text v-for="label in labels" :key="label.hour" :x="label.x" :y="label.y" text-anchor="middle" dominant-baseline="central" font-family="JetBrains Mono, monospace" font-size="8" fill="#7a8693">
                            {{ String(label.hour).padStart(2, "0") }}
                        </text>
                        <circle cx="100" cy="100" :r="windowRing.radius" fill="none" stroke="#e7edf2" stroke-width="7" />
                        <circle
                            cx="100"
                            cy="100"
                            :r="windowRing.radius"
                            fill="none"
                            stroke="#2f6b4f"
                            stroke-width="7"
                            stroke-linecap="round"
                            :stroke-dasharray="`${((windowRing.end - windowRing.start) / 24) * ringLength(windowRing.radius)} ${ringLength(windowRing.radius)}`"
                            :transform="`rotate(${(windowRing.start / 24) * 360 - 90} 100 100)`"
                        />
                        <circle cx="100" cy="100" :r="budgetRing.radius" fill="none" stroke="#e7edf2" stroke-width="12" />
                        <circle
                            class="dial-budget"
                            cx="100"
                            cy="100"
                            :r="budgetRing.radius"
                            fill="none"
                            stroke="#8ccdfa"
                            stroke-width="12"
                            stroke-linecap="round"
                            :stroke-dasharray="`${budgetRing.used * ringLength(budgetRing.radius)} ${ringLength(budgetRing.radius)}`"
                            transform="rotate(-90 100 100)"
                        />
                        <circle :cx="now.x" :cy="now.y" r="6" fill="#ffffff" stroke="#0e1a26" stroke-width="2.4" />
                    </svg>
                    <div class="dial-center">
                        <small>{{ t("site.home.dial.child") }}</small>
                        <strong>1h 12m</strong>
                        <span>{{ t("site.home.dial.left", {total: "3h"}) }}</span>
                    </div>
                </div>
                <div class="float-card float-request">
                    <ChildAvatar name="Mia" color="#3d6fb6" />
                    <div>
                        <strong>{{ t("site.home.request.title") }}</strong>
                        <span>{{ t("site.home.request.source") }}</span>
                    </div>
                    <div class="mini-actions">
                        <span>{{ t("site.home.request.approve") }}</span
                        ><span>{{ t("site.home.request.deny") }}</span>
                    </div>
                </div>
                <div class="float-card float-schedule">
                    <span class="icon-chip"><BookOpen :size="16" /></span>
                    <div>
                        <strong>{{ t("site.home.homework.title", {time: "15:00 – 17:00"}) }}</strong>
                        <span>{{ t("site.home.homework.detail") }}</span>
                    </div>
                </div>
            </div>
        </div>
    </section>

    <section class="band band-alt">
        <div class="shell">
            <div class="section-intro">
                <p class="eyebrow">{{ t("site.home.overview.eyebrow") }}</p>
                <h2>
                    {{ t("site.home.overview.titleLead") }} <em>{{ t("site.home.overview.titleEmphasis") }}</em>
                </h2>
                <p class="muted">{{ t("site.home.overview.intro") }}</p>
            </div>
            <div class="feature-grid">
                <article class="feature wide">
                    <div class="vignette v-budget">
                        <div class="v-row">
                            <span>{{ t("site.home.budget.phone") }}</span>
                            <div class="v-track"><i style="width: 38%" /></div>
                            <span>1h 08m</span>
                        </div>
                        <div class="v-row">
                            <span>{{ t("site.home.budget.tablet") }}</span>
                            <div class="v-track"><i style="width: 22%" /></div>
                            <span>0h 40m</span>
                        </div>
                        <div class="v-row">
                            <strong>{{ t("site.home.budget.together") }}</strong>
                            <div class="v-track"><i style="width: 60%; background: var(--accent)" /></div>
                            <span>1h 48m</span>
                        </div>
                    </div>
                    <h3>{{ t("site.home.budget.title") }}</h3>
                    <p>{{ t("site.home.budget.text") }}</p>
                </article>
                <article class="feature wide">
                    <div class="vignette v-hours">
                        <div v-for="entry in hours" :key="entry.day" class="v-row">
                            <span>{{ t(`common.weekdaysShort.${entry.day}`) }}</span>
                            <div class="v-track"><i :style="{left: `${(entry.start / 24) * 100}%`, width: `${((entry.end - entry.start) / 24) * 100}%`}" /></div>
                        </div>
                    </div>
                    <h3>{{ t("site.home.hours.title") }}</h3>
                    <p>{{ t("site.home.hours.text") }}</p>
                </article>
                <article class="feature">
                    <div class="vignette">
                        <div class="v-pills">
                            <span class="v-pill allow"><Check :size="13" /> Duolingo</span>
                            <span class="v-pill allow"><Check :size="13" /> Maps</span>
                            <span class="v-pill block">TikTok</span>
                            <span class="v-pill">YouTube</span>
                            <span class="v-pill block">Roblox</span>
                            <span class="v-pill">Spotify</span>
                        </div>
                    </div>
                    <h3>{{ t("site.home.apps.title") }}</h3>
                    <p>{{ t("site.home.apps.text") }}</p>
                </article>
                <article class="feature">
                    <div class="vignette v-map">
                        <span class="pin" />
                        <span class="pin-label">Mia · {{ t("common.time.minutesAgo", {count: 3}) }}</span>
                    </div>
                    <h3>{{ t("site.home.location.title") }}</h3>
                    <p>{{ t("site.home.location.text") }}</p>
                </article>
                <article class="feature">
                    <div class="vignette">
                        <div class="v-pills">
                            <span class="v-pill"><BookOpen :size="13" /> {{ t("site.home.schedules.homework") }}</span>
                            <span class="v-pill">{{ t("common.weekdaysShort.mon") }} – {{ t("common.weekdaysShort.fri") }}</span>
                            <span class="v-pill">15:00 – 17:00</span>
                        </div>
                        <div class="v-pills">
                            <span class="v-pill block" style="text-decoration: none">{{ t("site.home.schedules.blockAll") }}</span>
                            <span class="v-pill">{{ t("common.weekdays.sun") }}</span>
                            <span class="v-pill">19:00 – 21:00</span>
                        </div>
                    </div>
                    <h3>{{ t("site.home.schedules.title") }}</h3>
                    <p>{{ t("site.home.schedules.text") }}</p>
                </article>
                <article class="feature wide">
                    <div class="vignette v-feed">
                        <div>
                            <span class="icon-chip"><Download :size="14" /></span><span>{{ t("site.home.timeline.installed") }} <strong>Minecraft</strong></span
                            ><time>16:42</time>
                        </div>
                        <div>
                            <span class="icon-chip"><Wifi :size="14" /></span
                            ><span
                                >{{ t("site.home.timeline.wifi") }} <strong>{{ t("site.home.timeline.wifiName") }}</strong></span
                            ><time>14:05</time>
                        </div>
                        <div>
                            <span class="icon-chip" style="background: var(--sun-soft); color: #8a5a0c"><ShieldOff :size="14" /></span><span>{{ t("site.home.timeline.vpn") }}</span
                            ><time>11:30</time>
                        </div>
                    </div>
                    <h3>{{ t("site.home.timeline.title") }}</h3>
                    <p>{{ t("site.home.timeline.text") }}</p>
                </article>
                <article class="feature wide">
                    <div class="vignette" style="justify-items: start">
                        <span class="pair-code">4829 1375</span>
                        <span class="muted"><KeyRound :size="13" style="vertical-align: -2px" /> {{ t("site.home.pause.code", {time: "18:30"}) }}</span>
                    </div>
                    <h3>{{ t("site.home.pause.title") }}</h3>
                    <p>{{ t("site.home.pause.text") }}</p>
                </article>
            </div>
        </div>
    </section>

    <section class="band">
        <div class="shell">
            <div class="section-intro">
                <p class="eyebrow">{{ t("site.home.steps.eyebrow") }}</p>
                <h2>{{ t("site.home.steps.title") }}</h2>
            </div>
            <ol class="steps">
                <li>
                    <span>01</span>
                    <strong>{{ t("site.home.steps.addTitle") }}</strong>
                    <p class="muted">{{ t("site.home.steps.addText") }}</p>
                </li>
                <li>
                    <span>02</span>
                    <strong>{{ t("site.home.steps.pairTitle") }}</strong>
                    <p class="muted">{{ t("site.home.steps.pairText") }}</p>
                </li>
                <li>
                    <span>03</span>
                    <strong>{{ t("site.home.steps.relaxTitle") }}</strong>
                    <p class="muted">{{ t("site.home.steps.relaxText") }}</p>
                </li>
            </ol>
        </div>
    </section>

    <section class="band band-dark">
        <div class="shell cta-band">
            <div>
                <p class="eyebrow light">{{ t("site.home.cta.eyebrow") }}</p>
                <h2>
                    {{ t("site.home.cta.titleLead") }} <em>{{ t("site.home.cta.titleEmphasis") }}</em> {{ t("site.home.cta.titleTail") }}
                </h2>
            </div>
            <div class="hero-actions">
                <NuxtLink class="button button-accent button-large" :to="auth.user ? '/dashboard' : '/login'">{{ auth.user ? t("site.home.hero.openDashboard") : t("site.home.cta.create") }} <ArrowRight class="arrow" :size="18" /></NuxtLink>
                <NuxtLink class="button button-ghost-light button-large" to="/pricing">{{ t("site.home.cta.compare") }}</NuxtLink>
            </div>
        </div>
    </section>

    <section class="band">
        <div class="shell cta-band">
            <div>
                <p class="eyebrow">{{ t("site.home.openSource.eyebrow") }}</p>
                <h2>{{ t("site.openSource.title") }}</h2>
                <p class="muted">{{ t("site.home.openSource.text", {app: config.public.appName}) }}</p>
            </div>
            <a class="button button-large" :href="sourceUrl" target="_blank" rel="noopener"><Github :size="18" /> {{ t("site.home.openSource.button") }}</a>
        </div>
    </section>
</template>
