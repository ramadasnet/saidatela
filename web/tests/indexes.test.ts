// Dropping a retired index must ignore "already gone" and surface every other failure.
import {describe, expect, test} from "bun:test"
import {dropIndexIfPresent, isMissingIndexError} from "../server/data/collections"

describe("index drops", () => {
    test("treats only IndexNotFound as ignorable", () => {
        expect(isMissingIndexError({code: 27})).toBe(true)
        expect(isMissingIndexError({codeName: "IndexNotFound"})).toBe(true)
        expect(isMissingIndexError({code: 13, codeName: "Unauthorized"})).toBe(false)
        expect(isMissingIndexError(new Error("socket hang up"))).toBe(false)
    })

    test("propagates unexpected drop errors", async () => {
        await expect(dropIndexIfPresent(async () => {
            throw {code: 13, codeName: "Unauthorized"}
        })).rejects.toEqual({code: 13, codeName: "Unauthorized"})
    })

    test("ignores a missing index", async () => {
        await dropIndexIfPresent(async () => {
            throw {code: 27, codeName: "IndexNotFound"}
        })
    })
})
