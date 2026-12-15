<script setup lang="ts">
// Mapbox map with one marker per device that reported a location.
import mapboxgl from "mapbox-gl"
import "mapbox-gl/dist/mapbox-gl.css"
import {defaultMeasurementSystem, formatLocationAccuracy} from "~~/shared/measurement"
import type {DeviceSummary} from "~~/shared/types/api"

const props = defineProps<{devices: DeviceSummary[]; colors: Record<string, string>; names: Record<string, string>}>()
const config = useRuntimeConfig()
const {mapboxDefaultCenter} = useAppConfig()
const auth = useAuthStore()
const {t, dateTime, locale} = useI18n()
const measurementSystem = computed(() => auth.user?.measurementSystem ?? defaultMeasurementSystem)
const container = ref<HTMLDivElement | null>(null)
const tilesUnavailable = ref(false)
let map: mapboxgl.Map | undefined
let scale: mapboxgl.ScaleControl | undefined
let markers: mapboxgl.Marker[] = []
let fittedLocations: string | undefined

const located = computed(() => props.devices.filter((device) => device.lastLocation))

// Popup content built from DOM text nodes: device and child names are user input and must never be parsed as HTML.
function popupFor(device: DeviceSummary): mapboxgl.Popup {
    const location = device.lastLocation!
    const content = document.createElement("div")
    const name = document.createElement("strong")
    name.textContent = device.name
    const child = document.createElement("div")
    child.textContent = props.names[device.childId] || ""
    const meta = document.createElement("small")
    meta.textContent = `${dateTime(location.at)} · ±${formatLocationAccuracy(location.accuracyMeters, measurementSystem.value, locale.value)}`
    content.append(name, document.createElement("br"), child, document.createElement("br"), meta)
    if (location.address) {
        const address = document.createElement("div")
        address.textContent = location.address
        content.append(address)
    }
    return new mapboxgl.Popup({offset: 20}).setDOMContent(content)
}

// Place markers and fit the viewport around them.
function render() {
    if (!map) {
        return
    }
    markers.forEach((marker) => marker.remove())
    markers = []
    if (!located.value.length) {
        fittedLocations = undefined
        return
    }
    const bounds = new mapboxgl.LngLatBounds()
    for (const device of located.value) {
        const location = device.lastLocation!
        const element = document.createElement("div")
        element.style.cssText = "width:34px;height:34px;border-radius:50%;border:3px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,.3);display:grid;place-items:center;font-weight:900;font-size:12px"
        // Set through a style property so the child colour can never inject extra CSS.
        const background = props.colors[device.childId] || fallbackChildColor
        element.style.backgroundColor = background
        element.style.color = readableTextColor(background)
        element.textContent = initials(props.names[device.childId] || device.name)
        markers.push(new mapboxgl.Marker({element}).setLngLat([location.longitude, location.latitude]).setPopup(popupFor(device)).addTo(map))
        bounds.extend([location.longitude, location.latitude])
    }
    const positions = JSON.stringify(located.value.map(({id, lastLocation}) => [id, lastLocation!.longitude, lastLocation!.latitude]))
    if (positions === fittedLocations) return
    fittedLocations = positions
    if (located.value.length === 1) {
        map.jumpTo({center: bounds.getCenter(), zoom: 14})
    } else {
        map.fitBounds(bounds, {padding: 60, maxZoom: 15, duration: 0})
    }
}

onMounted(() => {
    if (!config.public.mapboxToken || !container.value) {
        return
    }
    const {longitude, latitude} = mapboxDefaultCenter
    map = new mapboxgl.Map({accessToken: config.public.mapboxToken, container: container.value, style: config.public.mapboxStyle, center: [longitude, latitude], zoom: 3})
    map.on("error", ({error}) => {
        const status = "status" in error ? error.status : undefined
        if (status === 401 || status === 403) tilesUnavailable.value = true
    })
    map.addControl(new mapboxgl.NavigationControl())
    scale = new mapboxgl.ScaleControl({unit: measurementSystem.value})
    map.addControl(scale)
    render()
})

watch([located, () => props.colors, () => props.names, measurementSystem, locale], render, {deep: true})
watch(measurementSystem, (unit) => scale?.setUnit(unit))
onBeforeUnmount(() => map?.remove())
</script>

<template>
    <div class="map-frame">
        <div v-if="!config.public.mapboxToken" class="empty" style="height: 100%; display: grid; place-items: center">{{ t("dashboard.map.noToken") }}</div>
        <div v-else ref="container" class="map-inner" />
        <div v-if="tilesUnavailable" class="map-toasts" role="status">
            <p class="alert alert-warn">{{ t("dashboard.map.tilesUnavailable") }}</p>
        </div>
    </div>
</template>
