// Overlapping work for one device must not interleave.
import {describe, expect, test} from "bun:test"
import {serializeByKey} from "../server/utils/device-lock"

describe("serializeByKey", () => {
    test("runs tasks for the same key one at a time", async () => {
        let active = 0
        let maxActive = 0
        const task = () =>
            serializeByKey("device-1", async () => {
                active += 1
                maxActive = Math.max(maxActive, active)
                await new Promise((resolve) => setTimeout(resolve, 5))
                active -= 1
            })
        await Promise.all([task(), task(), task()])
        expect(maxActive).toBe(1)
    })

    test("does not hold up a different key", async () => {
        let secondStarted = false
        const first = serializeByKey("device-1", async () => {
            await new Promise((resolve) => setTimeout(resolve, 20))
        })
        const second = serializeByKey("device-2", async () => {
            secondStarted = true
        })
        await second
        expect(secondStarted).toBe(true)
        await first
    })
})
