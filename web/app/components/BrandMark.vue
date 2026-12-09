<script setup lang="ts">
// Peeking-sun app icon, the same artwork as the Android launcher icon.
const id = useId()
</script>

<template>
    <svg class="brand-mark" viewBox="0 0 108 108" aria-hidden="true">
        <defs>
            <linearGradient :id="`${id}-bg`" x1="0" y1="0" x2="0.35" y2="1">
                <stop offset="0" stop-color="#2a82d8" />
                <stop offset="1" stop-color="#1668b0" />
            </linearGradient>
            <linearGradient :id="`${id}-sun`" gradientUnits="userSpaceOnUse" x1="54" y1="29.6" x2="54" y2="65.6">
                <stop offset="0" stop-color="#ffd25a" />
                <stop offset="1" stop-color="#ff8f3d" />
            </linearGradient>
            <clipPath :id="`${id}-tile`"><rect width="108" height="108" rx="26" /></clipPath>
        </defs>
        <g :clip-path="`url(#${id}-tile)`">
            <rect width="108" height="108" :fill="`url(#${id}-bg)`" />
            <g transform="translate(54 54) scale(1.5) translate(-54 -54)">
                <path d="M36,48.4 A18,18 0 1,1 72,48.4 A18,18 0 1,1 36,48.4 Z" :fill="`url(#${id}-sun)`" />
                <path d="M45.36,42.55 A2.34,2.34 0 1,1 50.04,42.55 A2.34,2.34 0 1,1 45.36,42.55 Z M57.96,42.55 A2.34,2.34 0 1,1 62.64,42.55 A2.34,2.34 0 1,1 57.96,42.55 Z" fill="#0e1f4d" />
                <path d="M49.05,47.95 Q54.0,52.0 58.95,47.95" fill="none" stroke="#0e1f4d" stroke-width="2.34" stroke-linecap="round" />
                <path d="M45,53.8 H63 A6.3,6.3 0 0 1 69.3,60.1 V94.3 A6.3,6.3 0 0 1 63,100.6 H45 A6.3,6.3 0 0 1 38.7,94.3 V60.1 A6.3,6.3 0 0 1 45,53.8 Z" fill="#ffffff" />
                <path d="M45,58.75 H63 A2.7,2.7 0 0 1 65.7,61.45 V93.85 A2.7,2.7 0 0 1 63,96.55 H45 A2.7,2.7 0 0 1 42.3,93.85 V61.45 A2.7,2.7 0 0 1 45,58.75 Z" fill="#16348f" />
                <path d="M36.63,55.15 A4.32,4.32 0 1,1 45.27,55.15 A4.32,4.32 0 1,1 36.63,55.15 Z M62.73,55.15 A4.32,4.32 0 1,1 71.37,55.15 A4.32,4.32 0 1,1 62.73,55.15 Z" :fill="`url(#${id}-sun)`" />
            </g>
        </g>
    </svg>
</template>
