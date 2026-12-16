import {expect, test} from "bun:test"

test("the dashboard manifest provides separate maskable and fallback icons at both install sizes", async () => {
    const manifest = await Bun.file(new URL("../public/dashboard.webmanifest", import.meta.url)).json()
    for (const size of [192, 512]) {
        const sizes = `${size}x${size}`
        const type = "image/png"
        const src = `/dashboard-icon-maskable-${size}.png`
        expect(manifest.icons).toContainEqual({src: `/dashboard-icon-${size}.png`, sizes, type})
        expect(manifest.icons).toContainEqual({src, sizes, type, purpose: "maskable"})

        const png = await Bun.file(new URL(`../public${src}`, import.meta.url)).arrayBuffer()
        const header = new DataView(png)
        expect(header.getBigUint64(0)).toBe(0x89504e470d0a1a0an)
        expect(header.getUint32(16)).toBe(size)
        expect(header.getUint32(20)).toBe(size)
    }
})
