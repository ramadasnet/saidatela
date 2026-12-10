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
    fun `matching private DNS wins and disabling integration reports none`() {
        val host = "abc123.dns.nextdns.io"
        val code = NextDns.enabledCode(NextDnsConfig(enabled = true, code = " abc123 "))
        assertEquals("private_dns", NextDns.mode(code, host, tunnelRunning = true))
        assertEquals("vpn", NextDns.mode(code, null, tunnelRunning = true))
        assertEquals("none", NextDns.mode(code, "other.dns.nextdns.io", tunnelRunning = false))
        val disabled = NextDns.enabledCode(NextDnsConfig(enabled = false, code = "abc123"))
        assertEquals("none", NextDns.mode(disabled, host, tunnelRunning = true))
    }

    @Test
    fun `offline leaves the tunnel unchanged but reconnecting without matching private DNS starts it`() {
        val code = "abc123"
        assertEquals(NextDns.TunnelAction.KEEP, NextDns.tunnelAction(code, null))
        assertEquals(NextDns.TunnelAction.START, NextDns.tunnelAction(code, PrivateDnsNetwork(null)))
        assertEquals(NextDns.TunnelAction.START, NextDns.tunnelAction(code, PrivateDnsNetwork("other.dns.nextdns.io")))
        assertEquals(NextDns.TunnelAction.STOP, NextDns.tunnelAction(code, PrivateDnsNetwork("abc123.dns.nextdns.io")))
        assertEquals(NextDns.TunnelAction.STOP, NextDns.tunnelAction(null, null))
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
