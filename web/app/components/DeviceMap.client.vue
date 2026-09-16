<script setup lang="ts">
// Mapbox map with one marker per device that reported a location.
import mapboxgl from "mapbox-gl"
import "mapbox-gl/dist/mapbox-gl.css"
import type {DeviceSummary} from "~~/shared/types/api"

const props = defineProps<{devices: DeviceSummary[]; colors: Record<string, string>; names: Record<string, string>}>()
const config = useRuntimeConfig()
const container = ref<HTMLDivElement | null>(null)
let map: mapboxgl.Map | undefined
let markers: mapboxgl.Marker[] = []

const located = computed(() => props.devices.filter((device) => device.lastLocation))

// Place markers and fit the viewport around them.
function render() {
    if (!map) {
        return
    }
    markers.forEach((marker) => marker.remove())
    markers = []
    if (!located.value.length) {
        return
    }
    const bounds = new mapboxgl.LngLatBounds()
    for (const device of located.value) {
        const location = device.lastLocation!
        const element = document.createElement("div")
        element.style.cssText = `width:34px;height:34px;border-radius:50%;border:3px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,.3);background:${props.colors[device.childId] || "#2f5bea"};display:grid;place-items:center;color:#fff;font-weight:900;font-size:12px`
        element.textContent = initials(props.names[device.childId] || device.name)
        const popup = new mapboxgl.Popup({offset: 20}).setHTML(`<strong>${device.name}</strong><br/>${props.names[device.childId] || ""}<br/><small>${formatDateTime(location.at)} · ±${Math.round(location.accuracyMeters)} m</small>`)
        markers.push(new mapboxgl.Marker({element}).setLngLat([location.longitude, location.latitude]).setPopup(popup).addTo(map))
        bounds.extend([location.longitude, location.latitude])
    }
    if (located.value.length === 1) {
        map.easeTo({center: bounds.getCenter(), zoom: 14})
    } else {
        map.fitBounds(bounds, {padding: 60, maxZoom: 15})
    }
}

onMounted(() => {
    if (!config.public.mapboxToken || !container.value) {
        return
    }
    mapboxgl.accessToken = config.public.mapboxToken
    map = new mapboxgl.Map({container: container.value, style: config.public.mapboxStyle, center: [13.405, 52.52], zoom: 3})
    map.addControl(new mapboxgl.NavigationControl())
    map.on("load", render)
})

watch(located, render, {deep: true})
onBeforeUnmount(() => map?.remove())
</script>

<template>
    <div class="map-frame">
        <div v-if="!config.public.mapboxToken" class="empty" style="height: 100%; display: grid; place-items: center">Configure the Mapbox token (mapbox.token) to display the map.</div>
        <div v-else ref="container" class="map-inner" />
    </div>
</template>
