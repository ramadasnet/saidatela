package com.saidatela.app.sync

import android.content.ContextWrapper
import android.content.Intent
import android.content.SharedPreferences
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue
import kotlinx.coroutines.test.runTest
import com.saidatela.app.service.SaidatelaDeviceAdminReceiver
import com.saidatela.app.system.deactivateDeviceAdmin
import org.junit.Test

class UnlinkerCleanupTest {

    @Test
    fun `successful device admin removal clears the pending retry marker`() {
        val prefs = InMemoryUnlinkPreferences()
        markPendingDeviceAdminRemoval(prefs)
        assertTrue(hasPendingDeviceAdminRemoval(prefs))

        var failures = 0
        val removed = attemptDeviceAdminRemoval(prefs, removeDeviceAdmin = { true }) { failures++ }

        assertTrue(removed)
        assertEquals(0, failures)
        assertFalse(hasPendingDeviceAdminRemoval(prefs))
    }

    @Test
    fun `exception during device admin removal preserves pending marker and reports failure`() {
        val prefs = InMemoryUnlinkPreferences()
        val boom = SecurityException("DPM unavailable")
        var reported: Throwable? = null

        val removed = attemptDeviceAdminRemoval(prefs, removeDeviceAdmin = { throw boom }) { reported = it }

        assertFalse(removed)
        assertSame(boom, reported)
        assertTrue(hasPendingDeviceAdminRemoval(prefs))
    }

    @Test
    fun `false return from device admin removal preserves pending marker and reports failure`() {
        val prefs = InMemoryUnlinkPreferences()
        var failureCalled = false
        var reported: Throwable? = IllegalStateException("sentinel")

        val removed = attemptDeviceAdminRemoval(prefs, removeDeviceAdmin = { false }) {
            failureCalled = true
            reported = it
        }

        assertFalse(removed)
        assertTrue(failureCalled)
        assertNull(reported)
        assertTrue(hasPendingDeviceAdminRemoval(prefs))
    }

    @Test
    fun `retry succeeds later when unpaired and clears pending marker`() {
        val prefs = InMemoryUnlinkPreferences()
        var attempts = 0

        assertFalse(attemptDeviceAdminRemoval(prefs, removeDeviceAdmin = {
            attempts++
            throw IllegalStateException("transient failure")
        }))
        assertTrue(hasPendingDeviceAdminRemoval(prefs))

        val retried = retryPendingDeviceAdminRemoval(prefs, isPaired = false, removeDeviceAdmin = {
            attempts++
            true
        })

        assertTrue(retried)
        assertEquals(2, attempts)
        assertFalse(hasPendingDeviceAdminRemoval(prefs))

        // Further retries are no-ops once cleared.
        assertTrue(retryPendingDeviceAdminRemoval(prefs, isPaired = false, removeDeviceAdmin = {
            attempts++
            true
        }))
        assertEquals(2, attempts)
    }

    @Test
    fun `retry never removes device admin while paired and markPaired clears stale marker`() {
        val prefs = InMemoryUnlinkPreferences()
        markPendingDeviceAdminRemoval(prefs)
        var pairedInStore = false
        var calls = 0
        val unlinker = Unlinker(
            cleanupPrefs = prefs,
            isPairedProvider = { pairedInStore },
            isStateEmpty = { true },
            clearSecureStore = { pairedInStore = false },
            resetAccessibilityConsent = {},
            removeDeviceAdmin = {
                calls++
                true
            }
        )

        assertFalse(unlinker.paired.value)
        assertTrue(hasPendingDeviceAdminRemoval(prefs))

        // Pairing clears the stale marker and updates paired state directly through Unlinker.markPaired().
        pairedInStore = true
        unlinker.markPaired()
        assertTrue(unlinker.paired.value)
        assertFalse(hasPendingDeviceAdminRemoval(prefs))

        // Even if a marker were present while paired, retry never deactivates the admin.
        markPendingDeviceAdminRemoval(prefs)
        assertTrue(unlinker.retryPendingDeviceAdminRemoval())
        assertEquals(0, calls)
        assertTrue(hasPendingDeviceAdminRemoval(prefs))

        // Calling markPaired() again clears it.
        unlinker.markPaired()
        assertFalse(hasPendingDeviceAdminRemoval(prefs))
    }

    @Test
    fun `async device admin deactivation keeps pending marker until confirmed by onDisabled or retry`() = runTest {
        val prefs = InMemoryUnlinkPreferences()
        var pairedInStore = true
        var adminActive = true
        var removeCalls = 0
        val unlinker = Unlinker(
            cleanupPrefs = prefs,
            isPairedProvider = { pairedInStore },
            isStateEmpty = { false },
            clearSecureStore = { pairedInStore = false },
            resetAccessibilityConsent = {},
            removeDeviceAdmin = {
                deactivateDeviceAdmin(
                    isActive = { adminActive },
                    removeActiveAdmin = { removeCalls++ }
                )
            }
        )

        // During unlink, removeActiveAdmin returns asynchronously while admin is still active: marker stays pending.
        unlinker.unlink("test")
        assertFalse(unlinker.paired.value)
        assertEquals(1, removeCalls)
        assertTrue(hasPendingDeviceAdminRemoval(prefs))

        // While admin is still active, retry tries again and keeps the marker set.
        assertFalse(unlinker.retryPendingDeviceAdminRemoval())
        assertEquals(2, removeCalls)
        assertTrue(hasPendingDeviceAdminRemoval(prefs))

        // Once Android completes async deactivation and fires onDisabled, the marker is cleared even while unpaired.
        adminActive = false
        val fakeContext = object : ContextWrapper(null) {
            override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences = prefs
        }
        SaidatelaDeviceAdminReceiver().onDisabled(fakeContext, Intent())
        assertFalse(hasPendingDeviceAdminRemoval(prefs))

        // Subsequent retries are no-ops.
        assertTrue(unlinker.retryPendingDeviceAdminRemoval())
        assertEquals(2, removeCalls)
    }

    @Test
    fun `deactivateDeviceAdmin confirms inactive state before returning true`() {
        var active = false
        var calls = 0
        assertTrue(deactivateDeviceAdmin(isActive = { active }, removeActiveAdmin = { calls++ }))
        assertEquals(0, calls)

        // Synchronous deactivation confirms inactive immediately.
        active = true
        assertTrue(deactivateDeviceAdmin(isActive = { active }, removeActiveAdmin = {
            calls++
            active = false
        }))
        assertEquals(1, calls)

        // Asynchronous deactivation that leaves admin active returns false so the caller keeps retrying.
        active = true
        assertFalse(deactivateDeviceAdmin(isActive = { active }, removeActiveAdmin = { calls++ }))
        assertEquals(2, calls)
    }
}

/** Minimal in-memory `SharedPreferences` fake for pure JVM unit tests. */
private class InMemoryUnlinkPreferences(private val values: MutableMap<String, Any?> = mutableMapOf()) : SharedPreferences {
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
    override fun registerOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener) {}
    override fun unregisterOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener) {}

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
            if (clear) values.clear()
            removals.forEach { values.remove(it) }
            puts.forEach { (key, value) -> values[key] = value }
            return true
        }

        override fun apply() {
            commit()
        }
    }
}
