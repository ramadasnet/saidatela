package net.ramadasnet.chapperone.data.store

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.preferencesDataStore

/** Single Preferences DataStore instance shared by all the stores of the app. */
val Context.chapperoneDataStore: DataStore<Preferences> by preferencesDataStore(name = "chapperone_state")
