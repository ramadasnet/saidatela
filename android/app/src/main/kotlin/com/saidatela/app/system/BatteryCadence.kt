package com.saidatela.app.system

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import androidx.core.content.ContextCompat

internal class BatteryCadence {
    @Volatile
    var saving: Boolean = false
        private set

    fun start(context: Context, onChanged: () -> Unit) {
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                if (update(intent)) onChanged()
            }
        }
        val sticky = ContextCompat.registerReceiver(context, receiver, IntentFilter(Intent.ACTION_BATTERY_CHANGED), ContextCompat.RECEIVER_NOT_EXPORTED)
        sticky?.let(::update)
    }

    private fun update(intent: Intent): Boolean {
        val level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
        val plugged = intent.getIntExtra(BatteryManager.EXTRA_PLUGGED, -1)
        val status = intent.getIntExtra(BatteryManager.EXTRA_STATUS, BatteryManager.BATTERY_STATUS_UNKNOWN)
        val next = shouldSave(level, scale, plugged, status == BatteryManager.BATTERY_STATUS_CHARGING)
        if (next == saving) return false
        saving = next
        return true
    }

    fun intervalMillis(normalMillis: Long): Long = intervalMillis(normalMillis, saving)

    companion object {
        internal fun shouldSave(level: Int, scale: Int, plugged: Int, charging: Boolean): Boolean =
            scale > 0 && level in 0..scale && level * 10L < scale && plugged == 0 && !charging

        internal fun intervalMillis(normalMillis: Long, saving: Boolean): Long =
            if (saving) normalMillis + normalMillis / 2 else normalMillis
    }
}
