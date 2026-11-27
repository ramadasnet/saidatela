package net.ramadasnet.saidatela.domain

import kotlin.test.assertEquals
import kotlin.test.assertNull
import net.ramadasnet.saidatela.data.model.GuardianCodeConfig
import org.junit.Test

/** Offline guardian code verification (RFC 6238, HMAC-SHA256) with the vectors of docs/device-api.md. */
class GuardianCodeTest {

    private val config = GuardianCodeConfig(secret = SECRET, digits = 8, periodSeconds = 60, toleranceSteps = 3)
    private val key = "12345678901234567890123456789012".toByteArray()

    @Test
    fun `accepts the RFC 6238 SHA-256 vectors`() {
        val thirty = config.copy(periodSeconds = 30, toleranceSteps = 0)
        assertEquals(1L, GuardianCode.verify("46119246", thirty, 59, null))
        assertEquals(1111111109L / 30, GuardianCode.verify("68084774", thirty, 1111111109, null))
        assertEquals(2000000000L / 30, GuardianCode.verify("90698825", thirty, 2000000000, null))

        val sixty = config.copy(toleranceSteps = 0)
        assertEquals(0L, GuardianCode.verify("18920136", sixty, 59, null))
        assertEquals(1234567890L / 60, GuardianCode.verify("16450756", sixty, 1234567890, null))
    }

    @Test
    fun `accepts codes up to the tolerance window edges only`() {
        val now = 1234567890L
        val current = now / 60
        assertEquals(current + 3, GuardianCode.verify(code(current + 3), config, now, null))
        assertEquals(current - 3, GuardianCode.verify(code(current - 3), config, now, null))
        assertNull(GuardianCode.verify(code(current + 4), config, now, null))
        assertNull(GuardianCode.verify(code(current - 4), config, now, null))
    }

    @Test
    fun `rejects a code whose counter is not after the last accepted one`() {
        val now = 1234567890L
        val current = now / 60
        assertNull(GuardianCode.verify(code(current), config, now, current))
        assertNull(GuardianCode.verify(code(current - 1), config, now, current))
        assertEquals(current + 1, GuardianCode.verify(code(current + 1), config, now, current))
    }

    @Test
    fun `rejects wrong and malformed codes and ignores spaces and dashes`() {
        assertNull(GuardianCode.verify("18920137", config, 59, null))
        assertNull(GuardianCode.verify("1892013", config, 59, null))
        assertNull(GuardianCode.verify("1892a136", config, 59, null))
        assertNull(GuardianCode.verify("", config, 59, null))
        assertEquals(0L, GuardianCode.verify(" 1892-0136 ", config, 59, null))
    }

    private fun code(counter: Long): String = GuardianCode.generate(key, counter, 8)

    companion object {
        private const val SECRET = "MTIzNDU2Nzg5MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTI"
    }
}
