package com.saidatela.app.sync

import com.saidatela.app.data.api.AppJson
import com.saidatela.app.data.api.DeviceApi
import com.saidatela.app.data.model.DeviceEvent
import com.saidatela.app.data.model.EventsRequest
import com.saidatela.app.data.store.InMemoryDataStore
import com.saidatela.app.data.store.QueueStore
import java.time.Instant
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class EventReporterTest {
    @Test
    fun `enqueue preserves an event's observation time`() = runBlocking {
        val queue = QueueStore(InMemoryDataStore())
        val reporter = EventReporter(DeviceApi({ "https://example.com" }, { "token" }), queue) {}
        val at = Instant.parse("2026-06-15T12:00:00Z")
        reporter.enqueue(DeviceEvent.WIFI_CONNECTED, mapOf("ssid" to "Home"), at)
        assertEquals(at.toString(), queue.pendingEvents().single().at)
    }

    @Test
    fun `flush chunks the queue in order and retains unsent events on failure`() = runBlocking {
        val queue = QueueStore(InMemoryDataStore())
        val events = (1..201).map {
            DeviceEvent(DeviceEvent.WIFI_CONNECTED, "2026-06-15T12:00:00Z", mapOf("ssid" to "wifi-$it"))
        }
        events.forEach { queue.enqueueEvent(it) }
        val requests = mutableListOf<List<DeviceEvent>>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val body = Buffer().also { request.body!!.writeTo(it) }.readUtf8()
            requests.add(AppJson.decodeFromString(EventsRequest.serializer(), body).events)
            val code = if (requests.size == 2) 429 else 202
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("Test")
                .body("{}".toResponseBody()).build()
        }.build()
        val reporter = EventReporter(DeviceApi({ "https://example.com" }, { "token" }, client = client), queue) {}

        assertFalse(reporter.flush())
        assertEquals(events.drop(100), queue.pendingEvents())
        assertTrue(reporter.flush(force = true))
        assertEquals(listOf(100, 100, 100, 1), requests.map { it.size })
        assertEquals(events, requests.filterIndexed { index, _ -> index != 1 }.flatten())
        assertTrue(queue.pendingEvents().isEmpty())
    }
}
