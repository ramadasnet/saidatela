import {afterEach, expect, test} from "bun:test"
import {geocodedAddress} from "../server/domain/devices/geocode"
import {getSettings} from "../server/utils/settings"

const settings = getSettings()
const originalFetch = globalThis.fetch
const originalMapbox = settings.mapbox.token
const originalMapboxServer = settings.mapbox.serverToken
const originalGoogle = settings.google.geocoding.apiKey

afterEach(() => {
    globalThis.fetch = originalFetch
    settings.mapbox.token = originalMapbox
    settings.mapbox.serverToken = originalMapboxServer
    settings.google.geocoding.apiKey = originalGoogle
})

function providers(responses: Response[]) {
    settings.mapbox.token = "mapbox-test"
    settings.mapbox.serverToken = ""
    settings.google.geocoding.apiKey = "google-test"
    const calls: string[] = []
    globalThis.fetch = (async (input: string | URL | Request) => {
        calls.push(String(input))
        const response = responses.shift()
        if (!response) throw new Error("Unexpected fetch")
        return response
    }) as typeof fetch
    return calls
}

test("client address wins without provider calls", async () => {
    const calls = providers([])
    expect(await geocodedAddress(1, 2, "  Main Street 12, Berlin  ")).toBe("Main Street 12, Berlin")
    expect(calls).toHaveLength(0)
})

test("Mapbox address wins over Google", async () => {
    const calls = providers([Response.json({features: [{properties: {full_address: "Main Street 12, Berlin"}}]})])
    expect(await geocodedAddress(1, 2)).toBe("Main Street 12, Berlin")
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain("api.mapbox.com/search/geocode/v6/reverse")
    expect(new URL(calls[0]!).searchParams.get("access_token")).toBe("mapbox-test")
})

test("Mapbox reverse geocoding prefers the server token over the browser token", async () => {
    const calls = providers([Response.json({features: [{properties: {full_address: "Main Street 12, Berlin"}}]})])
    settings.mapbox.serverToken = "mapbox-server-test"
    expect(await geocodedAddress(1, 2)).toBe("Main Street 12, Berlin")
    expect(calls).toHaveLength(1)
    expect(new URL(calls[0]!).searchParams.get("access_token")).toBe("mapbox-server-test")
})

test("Mapbox failure falls back to Google", async () => {
    const calls = providers([new Response("", {status: 500}), Response.json({results: [{formatted_address: "Main Street 12, Berlin"}]})])
    settings.mapbox.serverToken = "mapbox-server-test"
    expect(await geocodedAddress(1, 2)).toBe("Main Street 12, Berlin")
    expect(calls).toHaveLength(2)
    expect(calls[1]).toContain("maps.googleapis.com/maps/api/geocode/json")
})

test("empty results and failed providers never reject the report", async () => {
    providers([Response.json({features: []}), new Response("", {status: 503})])
    expect(await geocodedAddress(1, 2, " ")).toBeUndefined()
})

test("unconfigured providers are skipped", async () => {
    const calls = providers([])
    settings.mapbox.token = ""
    settings.google.geocoding.apiKey = ""
    expect(await geocodedAddress(1, 2)).toBeUndefined()
    expect(calls).toHaveLength(0)
})
