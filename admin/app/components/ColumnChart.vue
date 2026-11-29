<script setup lang="ts">
/**
 * Daily single-series column chart in plain CSS. Hover or arrow keys move the readout above the plot,
 * which doubles as the tooltip; the page offers the same values in a table.
 */
const props = defineProps<{title: string; unit: string; points: {date: string; value: number}[]; color?: string}>()

const dayFormat = new Intl.DateTimeFormat("en-US", {month: "short", day: "numeric", timeZone: "UTC"})
const day = (date: string) => dayFormat.format(new Date(`${date.slice(0, 10)}T00:00:00Z`))

// Rounds the axis top to 1, 2 or 5 times a power of ten.
const top = computed(() => {
    const max = Math.max(0, ...props.points.map((point) => point.value))
    if (max <= 4) return 4
    const power = 10 ** Math.floor(Math.log10(max))
    return ([1, 2, 5, 10].find((step) => step * power >= max) ?? 10) * power
})
const ticks = computed(() => [top.value, top.value / 2, 0])
const total = computed(() => props.points.reduce((sum, point) => sum + point.value, 0))
const active = ref<number | null>(null)
const shown = computed(() => props.points[active.value ?? props.points.length - 1])
const labels = computed(() => {
    const count = props.points.length
    return count ? [0, Math.floor((count - 1) / 2), count - 1].map((index) => ({index, text: day(props.points[index]!.date)})) : []
})

function move(event: KeyboardEvent) {
    const last = props.points.length - 1
    const current = active.value ?? last
    const next = {ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: last}[event.key]
    if (next === undefined) return
    event.preventDefault()
    active.value = Math.min(last, Math.max(0, next))
}
</script>

<template>
    <figure class="column-chart" :style="{'--bar': color ?? 'var(--series-1)'}">
        <figcaption class="card-heading">
            <h3>{{ title }}</h3>
            <span class="muted small num">{{ formatNumber(total) }} in {{ points.length }} days</span>
        </figcaption>
        <p class="readout" aria-live="polite">
            <template v-if="shown"
                ><strong class="num">{{ formatNumber(shown.value) }}</strong> {{ unit }} <span class="muted">on {{ day(shown.date) }}</span></template
            >
        </p>
        <div class="plot-frame">
            <div class="y-axis" aria-hidden="true">
                <span v-for="tick in ticks" :key="tick" class="num">{{ formatNumber(tick) }}</span>
            </div>
            <div class="plot" tabindex="0" role="img" :aria-label="`${title}: ${formatNumber(total)} ${unit} over ${points.length} days. Use the arrow keys to read each day.`" @keydown="move" @mouseleave="active = null" @blur="active = null">
                <span v-for="(point, index) in points" :key="point.date" class="column" :class="{active: active === index}" @mouseenter="active = index">
                    <span class="column-fill" :style="{height: `${(point.value / top) * 100}%`}"></span>
                </span>
            </div>
            <div class="x-axis" aria-hidden="true">
                <span v-for="label in labels" :key="label.index">{{ label.text }}</span>
            </div>
        </div>
    </figure>
</template>

<style scoped>
.column-chart {
    margin: 0;
    min-width: 0;
}
.column-chart h3 {
    margin: 0;
}
.readout {
    min-height: 1.5em;
    margin: 0 0 8px;
    font-size: 0.9rem;
}
.plot-frame {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-rows: 160px auto;
    gap: 6px 8px;
}
.y-axis {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    color: var(--ink-3);
    font-size: 0.72rem;
    text-align: right;
    line-height: 1;
}
.plot {
    position: relative;
    display: flex;
    align-items: flex-end;
    gap: 2px;
    border-bottom: 1px solid var(--line-strong);
    background:
        linear-gradient(var(--line), var(--line)) 0 0 / 100% 1px no-repeat,
        linear-gradient(var(--line), var(--line)) 0 50% / 100% 1px no-repeat;
}
.column {
    flex: 1;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    height: 100%;
    min-width: 0;
    cursor: crosshair;
}
.column.active {
    background: color-mix(in srgb, var(--bar) 10%, transparent);
}
.column-fill {
    display: block;
    width: 100%;
    max-width: 24px;
    min-height: 1px;
    border-radius: 4px 4px 0 0;
    background: var(--bar);
}
.column.active .column-fill {
    filter: brightness(1.15);
}
.x-axis {
    display: flex;
    justify-content: space-between;
    grid-column: 2;
    color: var(--ink-3);
    font-size: 0.72rem;
}
</style>
