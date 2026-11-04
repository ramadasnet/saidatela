// Palette offered when picking a child's color.
export const childColors = ["#e0562b", "#2f6b4f", "#3d6fb6", "#d39a1f", "#8a4fa3", "#c2417a", "#1f8a8a", "#5b5f57"]

// Background for a child without a color, matching --ink-3.
export const fallbackChildColor = "#7a8693"

// Text colors for labels on colored fills, matching --ink and white.
const darkText = "#0e1a26"
const lightText = "#ffffff"

// WCAG relative luminance of a #rgb or #rrggbb color, or null if it cannot be parsed.
function luminance(color: string): number | null {
    const hex = color.trim().replace(/^#/, "")
    const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex
    if (!/^[0-9a-f]{6}$/i.test(full)) {
        return null
    }
    const [r, g, b] = [0, 2, 4].map((start) => {
        const channel = parseInt(full.slice(start, start + 2), 16) / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

// White or dark text for a colored fill. White stays down to a 3.5:1 ratio because bold initials on
// mid tones (orange, teal) read better in white than the strict WCAG winner; lighter fills get dark text.
export function readableTextColor(background: string): string {
    const value = luminance(background)
    if (value === null) {
        return lightText
    }
    return 1.05 / (value + 0.05) >= 3.5 ? lightText : darkText
}
