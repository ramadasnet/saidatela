// Switching the edited record must discard a dirty form instead of saving it onto the new record.
import {describe, expect, test} from "bun:test"
import {useFormSync} from "../app/composables/useFormSync"

describe("useFormSync", () => {
    test("reset adopts the new source and clears the dirty flag", () => {
        let name = "Ada"
        const {form, dirty, reset} = useFormSync(() => ({name}))
        form.value.name = "edited"
        expect(dirty.value).toBe(true)
        name = "Bea"
        reset()
        expect(form.value.name).toBe("Bea")
        expect(dirty.value).toBe(false)
    })
})
