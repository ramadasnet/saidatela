package com.saidatela.app.service

import android.content.Context
import android.content.Intent
import android.net.VpnService
import android.os.ParcelFileDescriptor
import android.util.Log
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import com.saidatela.app.AppGraph
import com.saidatela.app.BuildConfig
import com.saidatela.app.dns.DnsPacket
import com.saidatela.app.dns.DohClient
import com.saidatela.app.system.NextDns

/**
 * Local VPN that captures only DNS traffic: the TUN interface advertises a fake DNS server and routes solely that
 * address, so every system DNS query lands in the tunnel. Each UDP DNS query is parsed, forwarded to NextDNS over
 * DNS-over-HTTPS and the answer is written back as a UDP/IP packet. All other traffic bypasses the VPN.
 */
class DnsVpnService : VpnService() {

    private var tunnel: ParcelFileDescriptor? = null
    private var readerThread: Thread? = null
    private var executor: ExecutorService? = null
    private var doh: DohClient? = null
    private val running = AtomicBoolean(false)
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var startRequest = 0

    @Volatile
    private var activeCode: String? = null

    override fun onCreate() {
        super.onCreate()
        isServiceAlive = true
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                ++startRequest
                shutdown()
                stopSelf()
                return START_NOT_STICKY
            }
            else -> {
                val code = intent?.getStringExtra(EXTRA_CODE)?.trim().orEmpty()
                val request = ++startRequest
                if (code.isNotEmpty()) {
                    if (isLinked() && !stopRequested) {
                        start(code, startId)
                    } else {
                        // Never (re-)establish the tunnel on an unlinked device or after a stop raced with this start.
                        shutdown()
                        stopSelfResult(startId)
                    }
                } else if (AppGraph.isInitialized) {
                    recoverPersistedConfiguration(request, startId)
                } else {
                    stopSelfResult(startId)
                }
                return START_STICKY
            }
        }
    }

    override fun onRevoke() {
        // The user (or another VPN app) revoked our VPN permission.
        shutdown()
        super.onRevoke()
    }

    override fun onDestroy() {
        serviceScope.cancel()
        shutdown()
        isServiceAlive = false
        super.onDestroy()
    }

    /** True while the device is paired (or the graph is not up yet), i.e. the tunnel may exist at all. */
    private fun isLinked(): Boolean = !AppGraph.isInitialized || AppGraph.secureStore.isPaired

    /** Loads the persisted NextDNS configuration before handling a sticky restart. */
    private fun recoverPersistedConfiguration(request: Int, startId: Int) {
        serviceScope.launch {
            val code = NextDns.enabledCode(AppGraph.stateStore.read()?.config?.nextDns)
            if (request != startRequest) return@launch
            if (code == null || !isLinked() || stopRequested) {
                // Disabled by the parents or unlinked meanwhile: tear down and refuse to re-establish.
                shutdown()
                stopSelfResult(startId)
            } else {
                start(code, startId)
            }
        }
    }

    /** Starts the tunnel for a validated configuration code. */
    private fun start(code: String, startId: Int) {
        when (NextDns.tunnelAction(code, NextDns.privateDnsNetwork(this))) {
            NextDns.TunnelAction.KEEP -> {
                if (!running.get()) stopSelfResult(startId)
                return
            }
            NextDns.TunnelAction.STOP -> {
                shutdown()
                stopSelfResult(startId)
                return
            }
            NextDns.TunnelAction.START -> Unit
        }
        if (running.get() && code == activeCode) return
        shutdown()
        if (!establish(code)) stopSelfResult(startId)
    }

    /** Builds the TUN interface and starts the reader thread. */
    private fun establish(code: String): Boolean {
        if (VpnService.prepare(this) != null) {
            Log.w(TAG, "VPN consent missing, cannot start the DNS tunnel")
            return false
        }
        val descriptor = try {
            Builder()
                .setSession(SESSION_NAME)
                .setMtu(MTU)
                .addAddress(BuildConfig.DNS_TUN_ADDRESS, 32)
                .addDnsServer(BuildConfig.DNS_FAKE_SERVER)
                .addRoute(BuildConfig.DNS_FAKE_SERVER, 32)
                .addDisallowedApplication(packageName) // our own DoH traffic must not loop into the tunnel
                .setBlocking(true)
                .establish()
        } catch (error: Exception) {
            Log.e(TAG, "Failed to establish the DNS tunnel: ${error.message}")
            null
        } ?: return false

        tunnel = descriptor
        doh = DohClient(DohClient.endpointFor(BuildConfig.DOH_BASE_URL, code))
        executor = Executors.newFixedThreadPool(WORKERS)
        activeCode = code
        running.set(true)
        isRunning = true

        readerThread = Thread({ readLoop(descriptor) }, "saidatela-dns").apply {
            isDaemon = true
            start()
        }
        Log.i(TAG, "DNS tunnel established for NextDNS profile")
        return true
    }

    /** Reads packets from the TUN and dispatches DNS queries to the worker pool. */
    private fun readLoop(descriptor: ParcelFileDescriptor) {
        val input = FileInputStream(descriptor.fileDescriptor)
        val output = FileOutputStream(descriptor.fileDescriptor)
        val buffer = ByteArray(MTU)
        while (running.get()) {
            val length = try {
                input.read(buffer)
            } catch (error: IOException) {
                if (running.get()) Log.d(TAG, "TUN read failed: ${error.message}")
                break
            }
            if (length <= 0) continue
            val packet = DnsPacket.parse(buffer, length) ?: continue
            val resolver = doh ?: break
            executor?.execute { forward(packet, resolver, output) }
        }
    }

    /** Resolves one query over DoH and writes the answer back to the TUN. */
    private fun forward(packet: DnsPacket, resolver: DohClient, output: FileOutputStream) {
        try {
            val answer = resolver.resolve(packet.payload)
            val response = packet.buildResponse(answer)
            synchronized(output) {
                output.write(response)
            }
        } catch (error: Exception) {
            Log.d(TAG, "DNS query ${packet.transactionId} failed: ${error.message}")
        }
    }

    /** Stops the reader, the workers and closes the tunnel. */
    private fun shutdown() {
        if (!running.getAndSet(false) && tunnel == null) return
        isRunning = false
        activeCode = null
        executor?.shutdownNow()
        executor = null
        doh?.close()
        doh = null
        try {
            tunnel?.close()
        } catch (error: IOException) {
            Log.d(TAG, "Closing tunnel failed: ${error.message}")
        }
        tunnel = null
        readerThread?.interrupt()
        readerThread = null
    }

    companion object {
        internal const val SESSION_NAME = "Saidatela DNS"
        private const val TAG = "DnsVpnService"
        private const val MTU = 1500
        private const val WORKERS = 4
        private const val ACTION_STOP = "com.saidatela.app.action.DNS_STOP"
        private const val EXTRA_CODE = "code"

        /** True while the tunnel is up (used to tell our VPN apart from third party VPNs). */
        @Volatile
        var isRunning: Boolean = false
            private set

        /** True while the service instance exists (the tunnel may still be starting or stopping). */
        @Volatile
        private var isServiceAlive: Boolean = false

        /** True after `stop` until the next `start`: an in flight or new start must not re-establish the tunnel. */
        @Volatile
        private var stopRequested: Boolean = false

        /** Starts (or reconfigures) the tunnel for a NextDNS configuration code. Requires prior VPN consent. */
        fun start(context: Context, code: String) {
            if (VpnService.prepare(context) != null) {
                Log.w(TAG, "VPN consent missing, skipping DNS tunnel start")
                return
            }
            stopRequested = false
            val intent = Intent(context, DnsVpnService::class.java).putExtra(EXTRA_CODE, code)
            try {
                context.startService(intent)
            } catch (error: Exception) {
                Log.w(TAG, "Could not start the DNS tunnel: ${error.message}")
            }
        }

        /** Stops the tunnel and blocks any re-establishment until `start` is called again. */
        fun stop(context: Context) {
            // Set the latch first: a start already queued must not win against this stop.
            stopRequested = true
            if (!isRunning && !isServiceAlive) return
            val intent = Intent(context, DnsVpnService::class.java).setAction(ACTION_STOP)
            try {
                // Always deliver the stop when a service instance exists: `isRunning` is false while the tunnel is
                // still starting, and a sticky restart must not re-establish it after a disable / unlink.
                context.startService(intent)
            } catch (error: Exception) {
                Log.w(TAG, "Could not stop the DNS tunnel: ${error.message}")
                runCatching { context.stopService(Intent(context, DnsVpnService::class.java)) }
            }
        }
    }
}
