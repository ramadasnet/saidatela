package net.ramadasnet.chapperone.dns

import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import org.junit.Test

/** IPv4/UDP DNS packet parsing, response building and checksums. */
class DnsPacketTest {

    private val client = byteArrayOf(10, 111, (222).toByte(), 1)
    private val server = byteArrayOf(10, 111, (222).toByte(), 3)

    /** Minimal DNS query for "example.com" A record: header (12 bytes) + question. */
    private val dnsQuery: ByteArray = byteArrayOf(
        0x12, 0x34, // transaction id
        0x01, 0x00, // flags: standard query, recursion desired
        0x00, 0x01, // 1 question
        0x00, 0x00, 0x00, 0x00, 0x00, 0x00, // no answers / authority / additional
        7, 'e'.code.toByte(), 'x'.code.toByte(), 'a'.code.toByte(), 'm'.code.toByte(), 'p'.code.toByte(), 'l'.code.toByte(), 'e'.code.toByte(),
        3, 'c'.code.toByte(), 'o'.code.toByte(), 'm'.code.toByte(),
        0, // end of name
        0x00, 0x01, // type A
        0x00, 0x01 // class IN
    )

    /** Builds a raw IPv4/UDP packet around a payload with valid checksums. */
    private fun rawPacket(source: ByteArray, destination: ByteArray, sourcePort: Int, destinationPort: Int, payload: ByteArray, identification: Int = 0x4321, protocol: Int = 17): ByteArray {
        val udpLength = 8 + payload.size
        val packet = ByteArray(20 + udpLength)
        packet[0] = 0x45
        DnsPacket.writeShort(packet, 2, packet.size)
        DnsPacket.writeShort(packet, 4, identification)
        DnsPacket.writeShort(packet, 6, 0x4000)
        packet[8] = 64
        packet[9] = protocol.toByte()
        source.copyInto(packet, 12)
        destination.copyInto(packet, 16)
        DnsPacket.writeShort(packet, 10, Checksums.ipv4Header(packet, 0, 20))
        DnsPacket.writeShort(packet, 20, sourcePort)
        DnsPacket.writeShort(packet, 22, destinationPort)
        DnsPacket.writeShort(packet, 24, udpLength)
        payload.copyInto(packet, 28)
        DnsPacket.writeShort(packet, 26, Checksums.udp(source, destination, packet, 20, udpLength))
        return packet
    }

    @Test
    fun `parses a DNS query addressed to port 53`() {
        val raw = rawPacket(client, server, 40000, 53, dnsQuery)
        val packet = assertNotNull(DnsPacket.parse(raw, raw.size))
        assertContentEquals(client, packet.sourceAddress)
        assertContentEquals(server, packet.destinationAddress)
        assertEquals(40000, packet.sourcePort)
        assertEquals(53, packet.destinationPort)
        assertEquals(0x4321, packet.identification)
        assertEquals(0x1234, packet.transactionId)
        assertContentEquals(dnsQuery, packet.payload)
    }

    @Test
    fun `parse uses the given length and ignores trailing buffer bytes`() {
        val raw = rawPacket(client, server, 40000, 53, dnsQuery)
        val buffer = raw.copyOf(1500)
        val packet = assertNotNull(DnsPacket.parse(buffer, raw.size))
        assertContentEquals(dnsQuery, packet.payload)
    }

    @Test
    fun `ignores non DNS, non UDP, IPv6, fragments and truncated packets`() {
        assertNull(DnsPacket.parse(rawPacket(client, server, 40000, 443, dnsQuery)), "other destination port")
        assertNull(DnsPacket.parse(rawPacket(client, server, 40000, 53, dnsQuery, protocol = 6)), "tcp")

        val ipv6 = rawPacket(client, server, 40000, 53, dnsQuery).also { it[0] = 0x60 }
        assertNull(DnsPacket.parse(ipv6), "ipv6")

        val fragment = rawPacket(client, server, 40000, 53, dnsQuery).also { DnsPacket.writeShort(it, 6, 0x2000) }
        assertNull(DnsPacket.parse(fragment), "more fragments flag")

        val truncated = rawPacket(client, server, 40000, 53, dnsQuery)
        assertNull(DnsPacket.parse(truncated, 20), "truncated")

        val tinyPayload = rawPacket(client, server, 40000, 53, byteArrayOf(1, 2, 3))
        assertNull(DnsPacket.parse(tinyPayload), "payload shorter than a DNS header")
    }

    @Test
    fun `response swaps addresses and ports and carries valid checksums`() {
        val raw = rawPacket(client, server, 40000, 53, dnsQuery)
        val query = assertNotNull(DnsPacket.parse(raw))
        val answer = dnsQuery.copyOf().also { it[2] = 0x81.toByte(); it[3] = 0x80.toByte() } // response flags
        val response = query.buildResponse(answer)

        assertEquals(20 + 8 + answer.size, response.size)
        assertEquals(0x45, response[0].toInt() and 0xFF)
        assertEquals(response.size, DnsPacket.readShort(response, 2))
        assertEquals(17, response[9].toInt() and 0xFF)
        assertContentEquals(server, response.copyOfRange(12, 16))
        assertContentEquals(client, response.copyOfRange(16, 20))
        assertEquals(53, DnsPacket.readShort(response, 20))
        assertEquals(40000, DnsPacket.readShort(response, 22))
        assertEquals(8 + answer.size, DnsPacket.readShort(response, 24))
        assertContentEquals(answer, response.copyOfRange(28, response.size))

        // Verifying a checksum over data that includes the checksum field must yield zero.
        assertEquals(0, Checksums.ipv4Header(response, 0, 20))
        val udpVerify = Checksums.udp(server, client, response, 20, 8 + answer.size)
        assertEquals(0xFFFF, udpVerify) // zero folded result is reported as 0xFFFF by the helper

        // The response itself parses as a DNS packet in the other direction (port 53 as destination is not the case, so null).
        assertNull(DnsPacket.parse(response))
    }

    @Test
    fun `ipv4 header checksum matches a known vector`() {
        // Example header from RFC 1071 style tutorials: checksum must be 0xB861.
        val header = byteArrayOf(
            0x45, 0x00, 0x00, 0x73, 0x00, 0x00, 0x40, 0x00,
            0x40, 0x11, 0x00, 0x00, 0xC0.toByte(), 0xA8.toByte(), 0x00, 0x01,
            0xC0.toByte(), 0xA8.toByte(), 0x00, 0xC7.toByte()
        )
        assertEquals(0xB861, Checksums.ipv4Header(header))
    }
}
