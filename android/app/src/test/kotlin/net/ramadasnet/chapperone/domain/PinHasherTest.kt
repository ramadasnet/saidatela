package net.ramadasnet.chapperone.domain

import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue
import org.junit.Test

/** Salted PIN hashing and validation. */
class PinHasherTest {

    @Test
    fun `pin validation accepts 4 to 8 digits only`() {
        assertTrue(PinHasher.isValidPin("1234"))
        assertTrue(PinHasher.isValidPin("12345678"))
        assertFalse(PinHasher.isValidPin("123"))
        assertFalse(PinHasher.isValidPin("123456789"))
        assertFalse(PinHasher.isValidPin("12a4"))
    }

    @Test
    fun `hash is deterministic per salt and verification works`() {
        val salt = PinHasher.newSalt()
        val hash = PinHasher.hash("2468", salt)
        assertEquals(64, hash.length)
        assertEquals(hash, PinHasher.hash("2468", salt))
        assertNotEquals(hash, PinHasher.hash("2468", PinHasher.newSalt()))
        assertTrue(PinHasher.verify("2468", salt, hash))
        assertFalse(PinHasher.verify("2469", salt, hash))
    }
}
