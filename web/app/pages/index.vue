<script setup lang="ts">
// Landing page with the main callout.
import {ArrowRight, CalendarClock, Clock, MapPin, ShieldBan, Smartphone, Sun} from "lucide-vue-next"

const config = useRuntimeConfig()
const auth = useAuthStore()

useSeoMeta({
    title: "Screen time and app control for your kids' devices",
    description: "Saidatela pairs a child app for Android and iOS with a parents dashboard: screen time limits synced across devices, allowed hours, app policies, schedules, holiday mode, location and an activity timeline."
})
</script>

<template>
    <section class="hero">
        <div class="shell hero-content">
            <div>
                <p class="eyebrow light">Parental controls, without the drama</p>
                <h1>Saidatela keeps an eye on the screens, so you can keep an eye on the kids.</h1>
                <p class="hero-copy">
                    Install the {{ config.public.appName }} app on your child's phones and tablets, then manage everything from one dashboard: daily screen time shared across all their devices, allowed hours, app rules, schedules, holiday mode,
                    location and a timeline of what happened.
                </p>
                <div class="hero-actions">
                    <NuxtLink class="button button-primary" :to="auth.user ? '/dashboard' : '/login'">{{ auth.user ? "Open the dashboard" : "Start for free" }} <ArrowRight :size="18" /></NuxtLink>
                    <NuxtLink class="button button-ghost-light" to="/features">See all features</NuxtLink>
                </div>
            </div>
            <div class="hero-visual" aria-hidden="true">
                <div class="phone-card">
                    <span>Lucas · today</span>
                    <strong>1h 12m left</strong>
                    <div class="bar"><span style="width: 42%" /></div>
                </div>
                <div class="phone-card">
                    <span>Allowed hours</span>
                    <strong>08:00 → 21:00</strong>
                    <span>Homework schedule active until 17:00</span>
                </div>
            </div>
        </div>
    </section>

    <section class="band">
        <div class="shell">
            <div class="section-intro">
                <p class="eyebrow">Everything in one place</p>
                <h2>Built to replace the tools you already pay for</h2>
                <p class="muted">The same controls you expect from Qustodio or Xbox Family Settings, for phones and tablets, with one screen time budget per child no matter how many devices they use.</p>
            </div>
            <div class="feature-grid">
                <article class="feature">
                    <Clock :size="26" />
                    <h3>One time budget per child</h3>
                    <p>Daily limits are shared across all of a child's devices. Extend with 10 to 60 extra minutes in one tap.</p>
                </article>
                <article class="feature">
                    <Sun :size="26" />
                    <h3>Allowed hours</h3>
                    <p>Devices are fully blocked outside the hours you set, per weekday. Holiday mode relaxes the rules between two dates and switches itself off.</p>
                </article>
                <article class="feature">
                    <ShieldBan :size="26" />
                    <h3>App policies</h3>
                    <p>Always allow, always block, or follow the budget. Block system Settings and the app store. Route DNS through NextDNS.</p>
                </article>
                <article class="feature">
                    <CalendarClock :size="26" />
                    <h3>Schedules</h3>
                    <p>Homework time with only school apps, or block everything on Sunday evenings. Weekdays, start and end time, done.</p>
                </article>
                <article class="feature">
                    <MapPin :size="26" />
                    <h3>Where are they?</h3>
                    <p>Request the location of any device and see it on the map.</p>
                </article>
                <article class="feature">
                    <Smartphone :size="26" />
                    <h3>Activity timeline</h3>
                    <p>New apps, Wi-Fi networks, VPNs, protection pauses and extra time, all in one feed per device.</p>
                </article>
            </div>
        </div>
    </section>

    <section class="band band-alt">
        <div class="shell">
            <div class="section-intro">
                <p class="eyebrow">Up and running in minutes</p>
                <h2>How it works</h2>
            </div>
            <ol class="steps">
                <li>
                    <span>1</span>
                    <strong>Add your child</strong>
                    <p class="muted">Sign in with Google, Microsoft, Apple or an email link, register a child and pick their daily limits and hours.</p>
                </li>
                <li>
                    <span>2</span>
                    <strong>Pair the device</strong>
                    <p class="muted">Install the app on the child's Android or iOS device and scan the QR code shown in your dashboard.</p>
                </li>
                <li>
                    <span>3</span>
                    <strong>Relax</strong>
                    <p class="muted">Rules apply instantly. Adjust anything from the dashboard, give extra time, or pause protection with a code.</p>
                </li>
            </ol>
        </div>
    </section>
</template>
