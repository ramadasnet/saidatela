<script setup lang="ts">
import mapboxgl from "mapbox-gl"
import "mapbox-gl/dist/mapbox-gl.css"
import {locationScheduleRadius} from "~~/shared/types/domain"

const props = defineProps<{center: [number, number] | null; radius: number}>()
const emit = defineEmits<{center: [value: [number, number]]; radius: [value: number]}>()
const {t} = useI18n()
const config = useRuntimeConfig()
const {mapboxDefaultCenter} = useAppConfig()
const container = ref<HTMLDivElement>()
const ready = ref(false)
const unavailable = ref(false)
let map: mapboxgl.Map | undefined
let pin: mapboxgl.Marker | undefined
let handle: mapboxgl.Marker | undefined
let dragging = false
const radians = Math.PI / 180

function pointAt([lng, lat]: [number, number], radius: number, bearing: number): [number, number] {
    const arc = radius / 6371008.8
    const phi = lat * radians
    const targetPhi = Math.asin(Math.sin(phi) * Math.cos(arc) + Math.cos(phi) * Math.sin(arc) * Math.cos(bearing))
    const delta = Math.atan2(Math.sin(bearing) * Math.sin(arc) * Math.cos(phi), Math.cos(arc) - Math.sin(phi) * Math.sin(targetPhi))
    return [lng + delta / radians, targetPhi / radians]
}

function refresh() {
    if (!map || !props.center || !ready.value) return
    const radius = Math.min(locationScheduleRadius.max, Math.max(locationScheduleRadius.min, props.radius || 0))
    const coordinates = Array.from({length: 65}, (_, i) => pointAt(props.center!, radius, (i % 64) * (Math.PI / 32)))
    map.getSource<mapboxgl.GeoJSONSource>("area")?.setData({type: "Polygon", coordinates: [coordinates]})
    pin?.setLngLat(props.center).addTo(map)
    if (!dragging) handle?.setLngLat(pointAt(props.center, radius, Math.PI / 2)).addTo(map)
}

function select(point: mapboxgl.LngLat) {
    if (!props.center) map?.easeTo({center: point, zoom: Math.max(map.getZoom(), 14)})
    emit("center", point.wrap().toArray())
}

onMounted(() => {
    if (!config.public.mapboxToken || !container.value) return
    if (!mapboxgl.supported()) {
        unavailable.value = true
        return
    }
    map = new mapboxgl.Map({
        accessToken: config.public.mapboxToken,
        container: container.value,
        style: config.public.mapboxStyle,
        center: props.center ?? [mapboxDefaultCenter.longitude, mapboxDefaultCenter.latitude],
        zoom: props.center ? 14 : 11
    })
    map.addControl(new mapboxgl.NavigationControl())
    map.on("click", (event) => select(event.lngLat))
    pin = new mapboxgl.Marker()
    const element = document.createElement("div")
    element.className = "location-radius-handle"
    handle = new mapboxgl.Marker({element, draggable: true})
    handle.on("dragstart", () => (dragging = true))
    handle.on("drag", () => {
        if (!props.center || !handle) return
        const distance = handle.getLngLat().distanceTo(mapboxgl.LngLat.convert(props.center))
        emit("radius", Math.min(locationScheduleRadius.max, Math.max(locationScheduleRadius.min, Math.round(distance))))
    })
    handle.on("dragend", () => {
        dragging = false
        refresh()
    })
    map.on("load", () => {
        if (!map) return
        map.addSource("area", {type: "geojson", data: {type: "FeatureCollection", features: []}})
        map.addLayer({id: "area-fill", source: "area", type: "fill", paint: {"fill-color": "#2563eb", "fill-opacity": 0.2}})
        map.addLayer({id: "area-outline", source: "area", type: "line", paint: {"line-color": "#2563eb", "line-width": 2}})
        ready.value = true
        refresh()
    })
})

watch(() => [props.center, props.radius], refresh)
onBeforeUnmount(() => map?.remove())
</script>

<template>
    <div v-if="config.public.mapboxToken && !unavailable" class="stack">
        <div ref="container" class="location-picker-map" />
        <div class="row spread">
            <small class="muted">{{ t("dashboard.locationSchedules.mapHelp") }}</small>
            <button class="button button-small" type="button" :disabled="!ready" @click="map && select(map.getCenter())">{{ t("dashboard.locationSchedules.useCenter") }}</button>
        </div>
    </div>
    <p v-else class="alert alert-warn">{{ t(unavailable ? "dashboard.locationSchedules.mapUnavailable" : "dashboard.map.noToken") }}</p>
</template>

<style scoped>
.location-picker-map {
    min-height: 280px;
    border-radius: 8px;
    overflow: hidden;
}
:global(.location-radius-handle) {
    width: 22px;
    height: 22px;
    border: 3px solid white;
    border-radius: 50%;
    background: #2563eb;
    box-shadow: 0 1px 5px #0006;
    cursor: grab;
}
</style>
