package com.saidatela.app.system

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class WifiTimelineTest {

    private val home = WifiTimeline.Connection("wifi", "Home")
    private val hidden = WifiTimeline.Connection("wifi", null)
    private val cafe = WifiTimeline.Connection("wifi", "Cafe")
    private val cellular = WifiTimeline.Connection("cellular", null)
    private val none = WifiTimeline.Connection("none", null)
    private val timeline = WifiTimeline()

    private fun WifiTimeline.observe(connection: WifiTimeline.Connection, now: Long) =
        observe(connection, now, 1_700_000_000_000 + now)

    @Test
    fun briefDefaultNetworkLossDoesNotReportAReturnToTheSameSsid() {
        assertEquals("Home", timeline.observe(home, 0).connectedSsid)
        assertNull(timeline.observe(none, 1_000).heartbeat)
        assertNull(timeline.observe(cellular, 59_000).heartbeat)
        val recovered = timeline.observe(home, 60_000)
        assertEquals(home, recovered.heartbeat)
        assertNull(recovered.connectedSsid)
        assertFalse(recovered.lostWifi)
    }

    @Test
    fun sustainedLossIsReportedOnceAndPreservesSameSsidReconnection() {
        timeline.observe(home, 0)
        timeline.observe(none, 1_000)
        val lost = timeline.observe(cellular, 61_000)
        assertEquals(cellular, lost.heartbeat)
        assertTrue(lost.lostWifi)
        assertEquals(1_700_000_001_000, lost.wifiAwaySince)
        assertFalse(timeline.observe(cellular, 62_000).lostWifi)
        assertEquals(lost.wifiAwaySince, timeline.observe(cellular, 63_000).wifiAwaySince)
        val returned = timeline.observe(home, 70_000)
        assertEquals("Home", returned.connectedSsid)
        assertNull(returned.wifiAwaySince)
    }

    @Test
    fun switchingSsidsRequiresAStableObservation() {
        timeline.observe(home, 0)
        assertNull(timeline.observe(cafe, 1_000).heartbeat)
        assertNull(timeline.observe(home, 60_000).connectedSsid)
        assertNull(timeline.observe(cafe, 61_000).heartbeat)
        val switched = timeline.observe(cafe, 121_000)
        assertEquals(cafe, switched.heartbeat)
        assertEquals("Cafe", switched.connectedSsid)
        assertEquals(1_700_000_061_000, switched.connectedAt)
        assertNull(timeline.observe(cafe, 122_000).connectedSsid)
    }

    @Test
    fun aRepeatedObservationAfterSleepCommitsTheElapsedLoss() {
        timeline.observe(home, 0)
        assertNull(timeline.observe(cellular, 1_000).heartbeat)
        // A heartbeat after a long doze re-reads the same network: the elapsed-realtime window has passed.
        val lost = timeline.observe(cellular, 600_000)
        assertEquals(cellular, lost.heartbeat)
        assertTrue(lost.lostWifi)
        assertNull(lost.recheckInMillis)
    }

    @Test
    fun aLossThatOutlastedTheWindowWhileAsleepIsCommittedBeforeTheReturn() {
        timeline.observe(home, 0)
        timeline.observe(cellular, 1_000)
        val back = timeline.observe(home, 300_000)
        assertEquals(home, back.heartbeat)
        assertTrue(back.lostWifi)
        assertEquals("Home", back.connectedSsid)
    }

    @Test
    fun aSwitchThatOutlastedTheWindowWhileAsleepIsReportedBeforeTheNextPendingChange() {
        timeline.observe(home, 0)
        timeline.observe(cafe, 1_000)
        val leaving = timeline.observe(none, 300_000)
        assertEquals("Cafe", leaving.connectedSsid)
        assertEquals(1_700_000_001_000, leaving.connectedAt)
        assertFalse(leaving.lostWifi)
        assertNull(leaving.heartbeat)
        assertEquals(60_000, leaving.recheckInMillis)
        assertNull(timeline.observe(cafe, 310_000).connectedSsid)
    }

    @Test
    fun unnamedWifiNeverReportsAPlaceholderOrResetsTheLastNamedSsid() {
        assertNull(timeline.observe(hidden, 0).connectedSsid)
        assertEquals("Home", timeline.observe(home, 1_000).connectedSsid)
        assertNull(timeline.observe(hidden, 2_000).connectedSsid)
        assertNull(timeline.observe(home, 3_000).connectedSsid)
    }

    @Test
    fun restartWhileBrieflyOffWifiDoesNotClearThePersistedSsid() {
        val initial = timeline.observe(none, 0)
        assertNull(initial.heartbeat)
        assertFalse(initial.lostWifi)
        assertEquals("Home", timeline.observe(home, 1_000).connectedSsid)
    }

    @Test
    fun androidPlaceholdersAreNotNamesAndSsidWhitespaceIsPreserved() {
        assertNull(WifiTimeline.ssidFromAndroid("<unknown ssid>"))
        assertNull(WifiTimeline.ssidFromAndroid("0x"))
        assertNull(WifiTimeline.ssidFromAndroid("\"\""))
        assertEquals(" Home ", WifiTimeline.ssidFromAndroid("\" Home \""))
        assertEquals("0x", WifiTimeline.ssidFromAndroid("\"0x\""))
    }
}
