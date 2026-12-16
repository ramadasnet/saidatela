package com.saidatela.app.system

import com.saidatela.app.data.model.NextDnsConfig
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class NextDnsTest {
    @Test
    fun `only the configured NextDNS profile matches`() {
        assertTrue(NextDns.matches("abc123", "abc123.dns.nextdns.io"))
        assertTrue(NextDns.matches("abc123", "Child-Phone--ABC123.dns.nextdns.io."))
        assertFalse(NextDns.matches("abc123", "xabc123.dns.nextdns.io"))
        assertFalse(NextDns.matches("abc123", "def456.dns.nextdns.io"))
        assertFalse(NextDns.matches("abc123", "abc123.dns.nextdns.io.example.com"))
        assertFalse(NextDns.matches("abc123", null))
    }

    @Test
    fun `matching private DNS wins over an active NextDNS app`() {
        val host = "abc123.dns.nextdns.io"
        val code = NextDns.enabledCode(NextDnsConfig(enabled = true, code = " abc123 "))
        assertEquals("private_dns", NextDns.mode(code, host, nextDnsAppRunning = true))
        assertEquals("vpn", NextDns.mode(code, null, nextDnsAppRunning = true))
        assertEquals("none", NextDns.mode(code, "other.dns.nextdns.io", nextDnsAppRunning = false))
        val disabled = NextDns.enabledCode(NextDnsConfig(enabled = false, code = "abc123"))
        assertEquals("none", NextDns.mode(disabled, host, nextDnsAppRunning = false))
        assertEquals("vpn", NextDns.mode(disabled, host, nextDnsAppRunning = true))
    }

    @Test
    fun `only a VPN owned by the installed NextDNS app is detected`() {
        assertTrue(NextDns.isNextDnsVpn(12345, vpnTransport = true, ownerUid = 12345))
        assertFalse(NextDns.isNextDnsVpn(null, vpnTransport = true, ownerUid = 12345))
        assertFalse(NextDns.isNextDnsVpn(12345, vpnTransport = false, ownerUid = 12345))
        assertFalse(NextDns.isNextDnsVpn(12345, vpnTransport = true, ownerUid = 12346))
        assertFalse(NextDns.isNextDnsVpn(12345, vpnTransport = true, ownerUid = -1))
    }

    @Test
    fun `offline guard only protects the explicitly configured NextDNS profile`() {
        val code = "abc123"
        val hostname = "Child-Phone--abc123.dns.nextdns.io"
        assertTrue(NextDns.protectPrivateDns(code, null) { NextDns.configuredHostname("hostname") { hostname } })
        assertFalse(NextDns.protectPrivateDns(code, null) { NextDns.configuredHostname("hostname") { "other.dns.nextdns.io" } })
        for (mode in listOf("off", "opportunistic", null)) {
            assertFalse(NextDns.protectPrivateDns(code, null) { NextDns.configuredHostname(mode) { hostname } })
        }
        assertFalse(NextDns.protectPrivateDns(null, null) { error("NextDNS is disabled") })
        assertFalse(NextDns.protectPrivateDns(code, PrivateDnsNetwork(null)) { error("Default network is available") })
    }
}
