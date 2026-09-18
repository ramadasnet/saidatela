package net.ramadasnet.chapperone.service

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
import net.ramadasnet.chapperone.AppGraph
import net.ramadasnet.chapperone.BuildConfig
import net.ramadasnet.chapperone.dns.DnsPacket
import net.ramadasnet.chapperone.dns.DohClient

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
                    start(code, startId)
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
        super.onDestroy()
    }

    /** Loads the persisted NextDNS configuration before handling a sticky restart. */
    private fun recoverPersistedConfiguration(request: Int, startId: Int) {
        serviceScope.launch {
            val code = AppGraph.stateStore.read()?.config?.nextDns
                ?.takeIf { it.enabled }
                ?.code
                ?.trim()
                .orEmpty()
            if (request != startRequest) return@launch
            if (code.isEmpty()) {
                stopSelfResult(startId)
            } else {
                start(code, startId)
            }
        }
    }

    /** Starts the tunnel for a validated configuration code. */
    private fun start(code: String, startId: Int) {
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
                .setSession("Chapperone DNS")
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

        readerThread = Thread({ readLoop(descriptor) }, "chapperone-dns").apply {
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
        private const val TAG = "DnsVpnService"
        private const val MTU = 1500
        private const val WORKERS = 4
        private const val ACTION_STOP = "net.ramadasnet.chapperone.action.DNS_STOP"
        private const val EXTRA_CODE = "code"

        /** True while the tunnel is up (used to tell our VPN apart from third party VPNs). */
        @Volatile
        var isRunning: Boolean = false
            private set

        /** Starts (or reconfigures) the tunnel for a NextDNS configuration code. Requires prior VPN consent. */
        fun start(context: Context, code: String) {
            if (VpnService.prepare(context) != null) {
                Log.w(TAG, "VPN consent missing, skipping DNS tunnel start")
                return
            }
            val intent = Intent(context, DnsVpnService::class.java).putExtra(EXTRA_CODE, code)
            try {
                context.startService(intent)
            } catch (error: Exception) {
                Log.w(TAG, "Could not start the DNS tunnel: ${error.message}")
            }
        }

        /** Stops the tunnel if it is running. */
        fun stop(context: Context) {
            if (!isRunning) return
            val intent = Intent(context, DnsVpnService::class.java).setAction(ACTION_STOP)
            try {
                context.startService(intent)
            } catch (error: Exception) {
                Log.w(TAG, "Could not stop the DNS tunnel: ${error.message}")
            }
        }
    }
}
