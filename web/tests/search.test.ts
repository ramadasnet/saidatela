// The app search filters long app lists by name or ID, with `*` and `?` wildcards.
import {describe, expect, test} from "bun:test"
import {wildcardMatcher} from "../app/utils/search"

describe("wildcardMatcher", () => {
    test("an empty term matches everything", () => {
        expect(wildcardMatcher("  ")("WhatsApp")).toBe(true)
    })

    test("a plain term matches anywhere, ignoring case", () => {
        const match = wildcardMatcher("TOK")
        expect(match("TikTok")).toBe(true)
        expect(match("com.zhiliaoapp.musically")).toBe(false)
    })

    test("* matches any run of characters and anchors the whole text", () => {
        expect(wildcardMatcher("com.google.*")("com.google.android.youtube")).toBe(true)
        expect(wildcardMatcher("com.google.*")("org.com.google.maps")).toBe(false)
        expect(wildcardMatcher("*tube")("YouTube")).toBe(true)
        expect(wildcardMatcher("*tube")("YouTube Kids")).toBe(false)
        expect(wildcardMatcher("*o*k*")("Roblox Kids")).toBe(true)
    })

    test("? matches exactly one character", () => {
        expect(wildcardMatcher("ti?tok")("TikTok")).toBe(true)
        expect(wildcardMatcher("ti?tok")("Titok")).toBe(false)
    })

    test("regex characters in the term are literal", () => {
        expect(wildcardMatcher("com.x*")("com.xbox")).toBe(true)
        expect(wildcardMatcher("com.x*")("comaxbox")).toBe(false)
        expect(wildcardMatcher("(beta)*")("(beta) app")).toBe(true)
    })
})
