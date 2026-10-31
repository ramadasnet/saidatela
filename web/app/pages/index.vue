<script setup lang="ts">
// Landing page with the main callout.
import {ArrowRight, BookOpen, Check, Download, KeyRound, ShieldOff, Wifi} from "lucide-vue-next"

const config = useRuntimeConfig()
const auth = useAuthStore()

useSeoMeta({
    title: "Screen time and app control for your kids' devices",
    description: "Saidatela pairs a child app for Android and iOS with a parents dashboard: screen time limits synced across devices, allowed hours, app policies, schedules, holiday mode, location and an activity timeline."
})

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
    {day: "Mo", start: 7.5, end: 20},
    {day: "Tu", start: 7.5, end: 20},
    {day: "We", start: 7.5, end: 20},
    {day: "Th", start: 7.5, end: 20},
    {day: "Fr", start: 7.5, end: 21.5},
    {day: "Sa", start: 9, end: 22},
    {day: "Su", start: 9, end: 20}
]
</script>

<template>
    <section class="hero">
        <div class="shell hero-content">
            <div>
                <p class="eyebrow">Parental controls for Android &amp; iOS</p>
                <h1>Less screen, more <em>everything else.</em></h1>
                <p class="hero-copy">
                    {{ config.public.appName }} keeps an eye on the screens, so you can keep an eye on the kids. One daily time budget per child, shared across every phone and tablet they own, plus allowed hours, app rules and schedules you set in a
                    minute.
                </p>
                <div class="hero-actions">
                    <NuxtLink class="button button-accent button-large" :to="auth.user ? '/dashboard' : '/login'">{{ auth.user ? "Open the dashboard" : "Start for free" }} <ArrowRight class="arrow" :size="18" /></NuxtLink>
                    <NuxtLink class="button button-link" to="/features">See what it does</NuxtLink>
                </div>
                <ul class="hero-meta">
                    <li><Check :size="16" /> Free for one child and one device</li>
                    <li><Check :size="16" /> No credit card</li>
                    <li><Check :size="16" /> Works offline on the device</li>
                </ul>
            </div>

            <div class="hero-visual" aria-hidden="true">
                <div class="dial">
                    <svg viewBox="-16 -16 232 232">
                        <line v-for="tick in ticks" :key="tick.key" :x1="tick.x1" :y1="tick.y1" :x2="tick.x2" :y2="tick.y2" :stroke="tick.major ? '#1b1e1a' : '#d2c9b8'" :stroke-width="tick.major ? 1.6 : 1" stroke-linecap="round" />
                        <text v-for="label in labels" :key="label.hour" :x="label.x" :y="label.y" text-anchor="middle" dominant-baseline="central" font-family="Geist Mono, monospace" font-size="8" fill="#85847a">
                            {{ String(label.hour).padStart(2, "0") }}
                        </text>
                        <circle cx="100" cy="100" :r="windowRing.radius" fill="none" stroke="#ece6db" stroke-width="7" />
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
                        <circle cx="100" cy="100" :r="budgetRing.radius" fill="none" stroke="#ece6db" stroke-width="12" />
                        <circle
                            class="dial-budget"
                            cx="100"
                            cy="100"
                            :r="budgetRing.radius"
                            fill="none"
                            stroke="#e0562b"
                            stroke-width="12"
                            stroke-linecap="round"
                            :stroke-dasharray="`${budgetRing.used * ringLength(budgetRing.radius)} ${ringLength(budgetRing.radius)}`"
                            transform="rotate(-90 100 100)"
                        />
                        <circle :cx="now.x" :cy="now.y" r="6" fill="#fffdf9" stroke="#1b1e1a" stroke-width="2.4" />
                    </svg>
                    <div class="dial-center">
                        <small>Lucas · today</small>
                        <strong>1h 12m</strong>
                        <span>left of 3h</span>
                    </div>
                </div>
                <div class="float-card float-request">
                    <span class="avatar" style="background: #3d6fb6">M</span>
                    <div>
                        <strong>Mia asks for 20 minutes</strong>
                        <span>From the block screen</span>
                    </div>
                    <div class="mini-actions"><span>Approve</span><span>Deny</span></div>
                </div>
                <div class="float-card float-schedule">
                    <span class="icon-chip"><BookOpen :size="16" /></span>
                    <div>
                        <strong>Homework, 15:00 – 17:00</strong>
                        <span>Only school apps are open</span>
                    </div>
                </div>
            </div>
        </div>
    </section>

    <section class="band band-alt">
        <div class="shell">
            <div class="section-intro">
                <p class="eyebrow">Everything in one place</p>
                <h2>The rules you already have in your head, <em>written down once.</em></h2>
                <p class="muted">The controls you expect from Qustodio or Xbox Family Settings, for phones and tablets, with one screen time budget per child no matter how many devices they use.</p>
            </div>
            <div class="feature-grid">
                <article class="feature wide">
                    <div class="vignette v-budget">
                        <div class="v-row">
                            <span>Phone</span>
                            <div class="v-track"><i style="width: 38%" /></div>
                            <span>1h 08m</span>
                        </div>
                        <div class="v-row">
                            <span>Tablet</span>
                            <div class="v-track"><i style="width: 22%" /></div>
                            <span>0h 40m</span>
                        </div>
                        <div class="v-row">
                            <strong>Together</strong>
                            <div class="v-track"><i style="width: 60%; background: var(--accent)" /></div>
                            <span>1h 48m</span>
                        </div>
                    </div>
                    <h3>One time budget per child</h3>
                    <p>Daily limits are shared across all of a child's devices. Extend with 10 to 60 extra minutes in one tap, or answer their request by email.</p>
                </article>
                <article class="feature wide">
                    <div class="vignette v-hours">
                        <div v-for="entry in hours" :key="entry.day" class="v-row">
                            <span>{{ entry.day }}</span>
                            <div class="v-track"><i :style="{left: `${(entry.start / 24) * 100}%`, width: `${((entry.end - entry.start) / 24) * 100}%`}" /></div>
                        </div>
                    </div>
                    <h3>Allowed hours</h3>
                    <p>Devices are fully blocked outside the hours you set, per weekday. Holiday mode relaxes the rules between two dates and switches itself off.</p>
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
                    <h3>App policies</h3>
                    <p>Always allow, always block, or follow the budget. Block Settings and the app store, and route DNS through NextDNS.</p>
                </article>
                <article class="feature">
                    <div class="vignette v-map">
                        <span class="pin" />
                        <span class="pin-label">Mia · 3 min ago</span>
                    </div>
                    <h3>Where are they?</h3>
                    <p>Ask any paired device for its position and see it on the map, with its accuracy and when it answered.</p>
                </article>
                <article class="feature">
                    <div class="vignette">
                        <div class="v-pills">
                            <span class="v-pill"><BookOpen :size="13" /> Homework</span>
                            <span class="v-pill">Mon – Fri</span>
                            <span class="v-pill">15:00 – 17:00</span>
                        </div>
                        <div class="v-pills">
                            <span class="v-pill block" style="text-decoration: none">Block all</span>
                            <span class="v-pill">Sunday</span>
                            <span class="v-pill">19:00 – 21:00</span>
                        </div>
                    </div>
                    <h3>Schedules</h3>
                    <p>Homework time with only school apps, or no screens at all on Sunday evenings. Pick the days and hours, done.</p>
                </article>
                <article class="feature wide">
                    <div class="vignette v-feed">
                        <div>
                            <span class="icon-chip"><Download :size="14" /></span><span>Installed <strong>Minecraft</strong></span
                            ><time>16:42</time>
                        </div>
                        <div>
                            <span class="icon-chip"><Wifi :size="14" /></span><span>Joined Wi-Fi <strong>Grandma's house</strong></span
                            ><time>14:05</time>
                        </div>
                        <div>
                            <span class="icon-chip" style="background: var(--sun-soft); color: #8a5a0c"><ShieldOff :size="14" /></span><span>VPN connected</span><time>11:30</time>
                        </div>
                    </div>
                    <h3>Activity timeline</h3>
                    <p>New apps, Wi-Fi networks, VPNs, protection pauses and extra time, all in one feed per device.</p>
                </article>
                <article class="feature wide">
                    <div class="vignette" style="justify-items: start">
                        <span class="pair-code">482913</span>
                        <span class="muted"><KeyRound :size="13" style="vertical-align: -2px" /> One time code · protection resumes at 18:30</span>
                    </div>
                    <h3>Pause with a PIN or a code</h3>
                    <p>Unlock a device with its offline PIN or a one time code from the dashboard. PIN unlocks always switch protection back on by themselves, and you get notified.</p>
                </article>
            </div>
        </div>
    </section>

    <section class="band">
        <div class="shell">
            <div class="section-intro">
                <p class="eyebrow">Up and running in minutes</p>
                <h2>How it works</h2>
            </div>
            <ol class="steps">
                <li>
                    <span>01</span>
                    <strong>Add your child</strong>
                    <p class="muted">Sign in with Google, Microsoft, Apple or an email link, add a child and pick their daily limits and hours.</p>
                </li>
                <li>
                    <span>02</span>
                    <strong>Pair the device</strong>
                    <p class="muted">Install the app on the child's Android or iOS device and scan the QR code shown in your dashboard.</p>
                </li>
                <li>
                    <span>03</span>
                    <strong>Get on with your day</strong>
                    <p class="muted">Rules apply instantly. Adjust anything from the dashboard, give extra time, or pause protection with a code.</p>
                </li>
            </ol>
        </div>
    </section>

    <section class="band band-dark">
        <div class="shell cta-band">
            <div>
                <p class="eyebrow light">Free to start</p>
                <h2>One child, one device, <em>zero cost.</em> Upgrade when the family grows.</h2>
            </div>
            <div class="hero-actions">
                <NuxtLink class="button button-accent button-large" :to="auth.user ? '/dashboard' : '/login'">{{ auth.user ? "Open the dashboard" : "Create your family" }} <ArrowRight class="arrow" :size="18" /></NuxtLink>
                <NuxtLink class="button button-ghost-light button-large" to="/pricing">Compare plans</NuxtLink>
            </div>
        </div>
    </section>
</template>
