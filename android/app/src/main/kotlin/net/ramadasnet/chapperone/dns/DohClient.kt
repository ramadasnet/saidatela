package net.ramadasnet.chapperone.dns

import java.io.IOException
import java.util.concurrent.TimeUnit
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/**
 * DNS-over-HTTPS resolver (RFC 8484, POST with `application/dns-message`) used to forward the queries captured by
 * the tunnel to `https://dns.nextdns.io/<code>`.
 */
class DohClient(
    private val endpointUrl: String,
    client: OkHttpClient? = null
) {
    private val mediaType = "application/dns-message".toMediaType()
    private val http: OkHttpClient = client ?: OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(5, TimeUnit.SECONDS)
        .writeTimeout(5, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    /** Sends the raw DNS query and returns the raw DNS answer. Blocking, meant to be called from a worker thread. */
    @Throws(IOException::class)
    fun resolve(query: ByteArray): ByteArray {
        val request = Request.Builder()
            .url(endpointUrl)
            .header("Accept", "application/dns-message")
            .post(query.toRequestBody(mediaType))
            .build()
        http.newCall(request).execute().use { response ->
            if (!response.isSuccessful) throw IOException("DoH request failed with HTTP ${response.code}")
            return response.body?.bytes() ?: throw IOException("Empty DoH response")
        }
    }

    /** Closes the connection pool. */
    fun close() {
        http.dispatcher.executorService.shutdown()
        http.connectionPool.evictAll()
    }

    companion object {
        /** Builds the NextDNS endpoint for a configuration code. */
        fun endpointFor(baseUrl: String, code: String): String = baseUrl.trimEnd('/') + "/" + code.trim()
    }
}
