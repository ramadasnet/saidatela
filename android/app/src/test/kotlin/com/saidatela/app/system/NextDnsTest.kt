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
}
