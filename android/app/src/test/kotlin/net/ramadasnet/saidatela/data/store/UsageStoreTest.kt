package net.ramadasnet.saidatela.data.store

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class UsageStoreTest {
    @Test
    fun repeatedNoticeSkipsEditsButNextDayAndClearCanNotifyAgain() = runBlocking {
        val backing = InMemoryDataStore()
        var edits = 0
        val dataStore = object : DataStore<Preferences> by backing {
            override suspend fun updateData(transform: suspend (t: Preferences) -> Preferences): Preferences {
                edits++
                return backing.updateData(transform)
            }
        }
        val store = UsageStore(dataStore)
        val flag = UsageStore.FLAG_ALLOWANCE_15
        assertTrue(store.markNotified("2026-01-01", flag))
        assertFalse(store.markNotified("2026-01-01", flag))
        assertEquals(1, edits)
        assertTrue(store.markNotified("2026-01-02", flag))
        store.clear()
        assertTrue(store.markNotified("2026-01-02", flag))
    }
}
