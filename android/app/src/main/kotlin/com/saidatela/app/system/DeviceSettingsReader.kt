package com.saidatela.app.system

import android.content.Context
import android.content.pm.PackageManager
import android.location.LocationManager
import android.net.wifi.WifiManager
import android.telephony.TelephonyManager
import androidx.core.location.LocationManagerCompat

/** Reads the on / off state of the device settings reported as `setting_changed` timeline events. */
class DeviceSettingsReader(private val context: Context) {

    /** Current state per setting id (`location`, `wifi`, `mobile_data`); settings the device cannot tell are left out. */
    fun read(): Map<String, Boolean> = buildMap {
        runCatching { (context.getSystemService(Context.LOCATION_SERVICE) as LocationManager).let(LocationManagerCompat::isLocationEnabled) }
            .getOrNull()?.let { put(LOCATION, it) }
        runCatching { (context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager).isWifiEnabled }
            .getOrNull()?.let { put(WIFI, it) }
        if (context.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY)) {
            runCatching { (context.getSystemService(Context.TELEPHONY_SERVICE) as TelephonyManager).isDataEnabled }
                .getOrNull()?.let { put(MOBILE_DATA, it) }
        }
    }

    companion object {
        const val LOCATION = "location"
        const val WIFI = "wifi"
        const val MOBILE_DATA = "mobile_data"
        val ALL = listOf(LOCATION, WIFI, MOBILE_DATA)
    }
}
