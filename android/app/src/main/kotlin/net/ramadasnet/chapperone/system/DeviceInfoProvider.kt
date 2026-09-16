package net.ramadasnet.chapperone.system

import android.content.Context
import android.os.BatteryManager
import android.os.Build
import android.provider.Settings
import net.ramadasnet.chapperone.BuildConfig

/** Static and dynamic facts about the device sent in pairing and heartbeats. */
class DeviceInfoProvider(private val context: Context) {

    /** User visible device name when available, otherwise the model. */
    val deviceName: String
        get() = try {
            Settings.Global.getString(context.contentResolver, "device_name")?.takeIf { it.isNotBlank() } ?: Build.MODEL
        } catch (ignored: Exception) {
            Build.MODEL
        }

    /** Manufacturer and model. */
    val model: String
        get() = "${Build.MANUFACTURER} ${Build.MODEL}".trim()

    /** Android release, for example "15". */
    val osVersion: String
        get() = Build.VERSION.RELEASE ?: Build.VERSION.SDK_INT.toString()

    /** App version name from the build. */
    val appVersion: String
        get() = BuildConfig.VERSION_NAME

    /** Battery percentage or null when unknown. */
    fun batteryLevel(): Int? {
        val battery = context.getSystemService(Context.BATTERY_SERVICE) as? BatteryManager ?: return null
        val level = battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        return if (level in 0..100) level else null
    }
}
