package net.ramadasnet.chapperone.domain

import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64

/** Salted SHA-256 hashing for the offline PIN. The PIN itself is never stored. */
object PinHasher {

    private val random = SecureRandom()

    /** True when the value is a valid PIN: 4 to 8 digits. */
    fun isValidPin(pin: String): Boolean = pin.length in 4..8 && pin.all { it.isDigit() }

    /** Generates a random 16 byte salt encoded in base64. */
    fun newSalt(): String {
        val bytes = ByteArray(16)
        random.nextBytes(bytes)
        return Base64.getEncoder().encodeToString(bytes)
    }

    /** Hashes `salt:pin` with SHA-256 and returns the hex digest. */
    fun hash(pin: String, salt: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest("$salt:$pin".toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    /** Constant time comparison of the PIN against the stored hash. */
    fun verify(pin: String, salt: String, expectedHash: String): Boolean {
        val actual = hash(pin, salt)
        if (actual.length != expectedHash.length) return false
        var diff = 0
        for (index in actual.indices) {
            diff = diff or (actual[index].code xor expectedHash[index].code)
        }
        return diff == 0
    }
}
