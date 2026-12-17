package com.saidatela.app.system

import android.content.SharedPreferences
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import org.junit.Test

class AccessibilityConsentResetTest {

    @Test
    fun `reset clears the accepted version, the guardian revocation and the legacy key`() {
        val prefs = InMemoryPreferences(mutableMapOf("accepted_version" to 1, "revoked_by_guardian" to true, "agreed" to true))

        resetAccessibilityConsent(prefs)

        assertTrue(prefs.all.isEmpty())
    }

    @Test
    fun `after a reset a revoked consent is missing, so onboarding shows Review again`() {
        val prefs = InMemoryPreferences(mutableMapOf("revoked_by_guardian" to true))
        assertEquals(AccessibilityConsent.REVOKED, readAccessibilityConsent(prefs))
        assertFalse(canReviewAccessibilityDisclosure(readAccessibilityConsent(prefs), guardian = false))

        resetAccessibilityConsent(prefs)

        assertEquals(AccessibilityConsent.MISSING, readAccessibilityConsent(prefs))
        assertTrue(canReviewAccessibilityDisclosure(readAccessibilityConsent(prefs), guardian = false))
        // The child-facing flow can give consent again after a new pairing.
        assertEquals(AccessibilityConsent.ACCEPTED, accessibilityConsentAfterResponse(readAccessibilityConsent(prefs), agreed = true, byGuardian = false))
    }

    @Test
    fun `after a reset an accepted consent is missing and the accessibility service is told`() {
        val prefs = InMemoryPreferences(mutableMapOf("accepted_version" to 1))
        val changedKeys = mutableListOf<String?>()
        prefs.registerOnSharedPreferenceChangeListener { _, key -> changedKeys += key }
        assertEquals(AccessibilityConsent.ACCEPTED, readAccessibilityConsent(prefs))

        resetAccessibilityConsent(prefs)

        // AppAccessibilityService listens to these preferences and stops monitoring when consent is not accepted.
        assertEquals(listOf<String?>("accepted_version"), changedKeys)
        assertEquals(AccessibilityConsent.MISSING, readAccessibilityConsent(prefs))
    }

    @Test
    fun `only a guardian revocation hides Review outside the guardian area`() {
        assertTrue(canReviewAccessibilityDisclosure(AccessibilityConsent.MISSING, guardian = false))
        assertTrue(canReviewAccessibilityDisclosure(AccessibilityConsent.ACCEPTED, guardian = false))
        assertFalse(canReviewAccessibilityDisclosure(AccessibilityConsent.REVOKED, guardian = false))
        assertTrue(canReviewAccessibilityDisclosure(AccessibilityConsent.REVOKED, guardian = true))
    }
}

/** In-memory `SharedPreferences` that, like Android, notifies listeners only for keys that actually changed. */
private class InMemoryPreferences(private val values: MutableMap<String, Any?> = mutableMapOf()) : SharedPreferences {

    private val listeners = mutableListOf<SharedPreferences.OnSharedPreferenceChangeListener>()

    override fun getAll(): Map<String, *> = values.toMap()
    override fun getString(key: String, defValue: String?): String? = values[key] as String? ?: defValue
    @Suppress("UNCHECKED_CAST")
    override fun getStringSet(key: String, defValues: Set<String>?): Set<String>? = values[key] as Set<String>? ?: defValues
    override fun getInt(key: String, defValue: Int): Int = values[key] as Int? ?: defValue
    override fun getLong(key: String, defValue: Long): Long = values[key] as Long? ?: defValue
    override fun getFloat(key: String, defValue: Float): Float = values[key] as Float? ?: defValue
    override fun getBoolean(key: String, defValue: Boolean): Boolean = values[key] as Boolean? ?: defValue
    override fun contains(key: String): Boolean = values.containsKey(key)
    override fun edit(): SharedPreferences.Editor = Editor()
    override fun registerOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener) {
        listeners += listener
    }
    override fun unregisterOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener) {
        listeners -= listener
    }

    private inner class Editor : SharedPreferences.Editor {
        private val puts = mutableMapOf<String, Any?>()
        private val removals = mutableSetOf<String>()
        private var clear = false

        override fun putString(key: String, value: String?) = apply { puts[key] = value }
        override fun putStringSet(key: String, values: Set<String>?) = apply { puts[key] = values }
        override fun putInt(key: String, value: Int) = apply { puts[key] = value }
        override fun putLong(key: String, value: Long) = apply { puts[key] = value }
        override fun putFloat(key: String, value: Float) = apply { puts[key] = value }
        override fun putBoolean(key: String, value: Boolean) = apply { puts[key] = value }
        override fun remove(key: String) = apply { removals += key }
        override fun clear() = apply { clear = true }

        override fun commit(): Boolean {
            val changed = mutableListOf<String>()
            if (clear) values.clear()
            removals.forEach { key -> if (values.remove(key) != null) changed += key }
            puts.forEach { (key, value) ->
                if (values[key] != value) changed += key
                values[key] = value
            }
            changed.forEach { key -> listeners.forEach { it.onSharedPreferenceChanged(this@InMemoryPreferences, key) } }
            return true
        }

        override fun apply() {
            commit()
        }
    }
}
