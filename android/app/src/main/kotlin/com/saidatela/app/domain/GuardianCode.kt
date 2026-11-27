package net.ramadasnet.saidatela.domain

import java.nio.ByteBuffer
import java.security.MessageDigest
import java.util.Base64
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
import net.ramadasnet.saidatela.data.model.GuardianCodeConfig

/**
 * Offline verification of the guardian codes (TOTP, RFC 6238 with HMAC-SHA256) described in docs/device-api.md
 * "Guardian codes". Pure: the caller passes the clock and the last accepted counter, and persists the returned one.
 */
object GuardianCode {

    /** Strips spaces and dashes. Returns null when anything else than digits remains (or nothing at all). */
    fun normalize(input: String): String? {
        val code = input.filterNot { it == ' ' || it == '-' }
        return code.takeIf { it.isNotEmpty() && it.all { c -> c in '0'..'9' } }
    }

    /** Code of a counter: HMAC-SHA256 + dynamic truncation, left padded with zeros to `digits` characters. */
    fun generate(key: ByteArray, counter: Long, digits: Int): String {
        val mac = Mac.getInstance(ALGORITHM)
        mac.init(SecretKeySpec(key, ALGORITHM))
        val hash = mac.doFinal(ByteBuffer.allocate(8).putLong(counter).array())
        val offset = hash[hash.size - 1].toInt() and 0x0f
        val value = ((hash[offset].toInt() and 0x7f) shl 24) or
            ((hash[offset + 1].toInt() and 0xff) shl 16) or
            ((hash[offset + 2].toInt() and 0xff) shl 8) or
            (hash[offset + 3].toInt() and 0xff)
        var modulo = 1L
        repeat(digits) { modulo *= 10 }
        return (value % modulo).toString().padStart(digits, '0')
    }

    /**
     * Returns the counter matched by `input` within `[current - toleranceSteps, current + toleranceSteps]` and
     * strictly greater than `lastAcceptedCounter`, or null when the code is wrong, expired, reused or malformed.
     */
    fun verify(input: String, config: GuardianCodeConfig, nowEpochSeconds: Long, lastAcceptedCounter: Long?): Long? {
        val code = normalize(input) ?: return null
        if (config.digits !in 1..18 || config.periodSeconds <= 0 || code.length != config.digits) return null
        val key = try {
            Base64.getUrlDecoder().decode(config.secret)
        } catch (error: IllegalArgumentException) {
            return null
        }
        if (key.isEmpty()) return null

        val current = Math.floorDiv(nowEpochSeconds, config.periodSeconds.toLong())
        val tolerance = config.toleranceSteps.coerceAtLeast(0).toLong()
        val candidate = code.toByteArray()
        var matched: Long? = null
        // Every counter of the window is computed and compared so the timing does not reveal which one matched.
        for (counter in current - tolerance..current + tolerance) {
            val equal = MessageDigest.isEqual(candidate, generate(key, counter, config.digits).toByteArray())
            if (equal && counter > (lastAcceptedCounter ?: Long.MIN_VALUE) && (matched == null || counter > matched)) {
                matched = counter
            }
        }
        return matched
    }

    private const val ALGORITHM = "HmacSHA256"
}
