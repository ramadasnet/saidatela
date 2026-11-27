package net.ramadasnet.saidatela.service

import android.os.SystemClock
import android.util.Log
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.launch
import net.ramadasnet.saidatela.AppGraph
import net.ramadasnet.saidatela.work.WorkScheduler

/** Receives FCM data messages (`type` = sync / locate / extra_time / reactivate) and triggers an immediate heartbeat. */
class SaidatelaMessagingService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        if (!AppGraph.isInitialized || !AppGraph.secureStore.isPaired) return
        AppGraph.scope.launch { AppGraph.sync.registerPushToken(token, force = true) }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        if (!AppGraph.isInitialized || !AppGraph.secureStore.isPaired) return
        val type = message.data["type"] ?: "sync"
        val receivedAt = SystemClock.elapsedRealtimeNanos()
        Log.d(TAG, "Push received: $type")

        // Pushes are delivery hints: heartbeat right away (commands come back in the state). The expedited worker
        // guarantees the sync completes even when the process is killed shortly after.
        WorkScheduler.enqueueImmediateSync(this, "push:$type", receivedAt)
        AppGraph.scope.launch { AppGraph.sync.heartbeat("push:$type", pushReceivedAt = receivedAt) }
    }

    companion object {
        private const val TAG = "Messaging"
    }
}
