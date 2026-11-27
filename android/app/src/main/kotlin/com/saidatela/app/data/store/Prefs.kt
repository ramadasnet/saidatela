package net.ramadasnet.saidatela.data.store

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.preferencesDataStore

/** Single Preferences DataStore instance shared by all the stores of the app. */
val Context.saidatelaDataStore: DataStore<Preferences> by preferencesDataStore(name = "saidatela_state")
