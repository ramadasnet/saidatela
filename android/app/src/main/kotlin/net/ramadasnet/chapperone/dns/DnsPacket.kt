package net.ramadasnet.chapperone.dns

/**
 * Minimal IPv4 + UDP packet model for the DNS tunnel. Parses a raw packet read from the TUN interface and builds the
 * matching response packet (addresses and ports swapped, checksums recomputed) around a DNS answer.
 */
class DnsPacket private constructor(
    val sourceAddress: ByteArray,
    val destinationAddress: ByteArray,
    val sourcePort: Int,
    val destinationPort: Int,
    val identification: Int,
    val payload: ByteArray
) {

    /** DNS transaction id from the payload, useful for logging and matching. */
    val transactionId: Int
        get() = if (payload.size >= 2) ((payload[0].toInt() and 0xFF) shl 8) or (payload[1].toInt() and 0xFF) else -1

    /**
     * Builds the IPv4/UDP packet carrying `answer` back to the sender of this query.
     * The IPv4 header has no options (20 bytes), TTL 64, DF flag set.
     */
    fun buildResponse(answer: ByteArray): ByteArray {
        val udpLength = UDP_HEADER_LENGTH + answer.size
        val totalLength = IPV4_HEADER_LENGTH + udpLength
        val packet = ByteArray(totalLength)

        // IPv4 header
        packet[0] = 0x45 // version 4, IHL 5
        packet[1] = 0 // DSCP / ECN
        writeShort(packet, 2, totalLength)
        writeShort(packet, 4, identification)
        writeShort(packet, 6, 0x4000) // flags: don't fragment, offset 0
        packet[8] = 64 // TTL
        packet[9] = PROTOCOL_UDP.toByte()
        writeShort(packet, 10, 0) // checksum placeholder
        destinationAddress.copyInto(packet, 12) // response source = query destination
        sourceAddress.copyInto(packet, 16) // response destination = query source
        writeShort(packet, 10, Checksums.ipv4Header(packet, 0, IPV4_HEADER_LENGTH))

        // UDP header
        val udpOffset = IPV4_HEADER_LENGTH
        writeShort(packet, udpOffset, destinationPort)
        writeShort(packet, udpOffset + 2, sourcePort)
        writeShort(packet, udpOffset + 4, udpLength)
        writeShort(packet, udpOffset + 6, 0) // checksum placeholder
        answer.copyInto(packet, udpOffset + UDP_HEADER_LENGTH)
        writeShort(packet, udpOffset + 6, Checksums.udp(destinationAddress, sourceAddress, packet, udpOffset, udpLength))

        return packet
    }

    companion object {
        const val IPV4_HEADER_LENGTH = 20
        const val UDP_HEADER_LENGTH = 8
        const val PROTOCOL_UDP = 17
        const val DNS_PORT = 53

        /**
         * Parses `length` bytes of `buffer`. Returns null for anything that is not an IPv4 UDP datagram addressed to
         * port 53 (IPv6, TCP, fragments and malformed packets are ignored by the tunnel).
         */
        fun parse(buffer: ByteArray, length: Int = buffer.size): DnsPacket? {
            if (length < IPV4_HEADER_LENGTH + UDP_HEADER_LENGTH) return null

            val versionAndIhl = buffer[0].toInt() and 0xFF
            if (versionAndIhl shr 4 != 4) return null
            val headerLength = (versionAndIhl and 0x0F) * 4
            if (headerLength < IPV4_HEADER_LENGTH || length < headerLength + UDP_HEADER_LENGTH) return null

            val totalLength = readShort(buffer, 2)
            if (totalLength > length || totalLength < headerLength + UDP_HEADER_LENGTH) return null

            // Reject fragments: more-fragments flag or a non zero fragment offset.
            val flagsAndOffset = readShort(buffer, 6)
            if (flagsAndOffset and 0x3FFF != 0) return null

            if ((buffer[9].toInt() and 0xFF) != PROTOCOL_UDP) return null

            val udpOffset = headerLength
            val sourcePort = readShort(buffer, udpOffset)
            val destinationPort = readShort(buffer, udpOffset + 2)
            if (destinationPort != DNS_PORT) return null

            val udpLength = readShort(buffer, udpOffset + 4)
            if (udpLength < UDP_HEADER_LENGTH || udpOffset + udpLength > totalLength) return null

            val payload = buffer.copyOfRange(udpOffset + UDP_HEADER_LENGTH, udpOffset + udpLength)
            if (payload.size < 12) return null // shorter than a DNS header

            return DnsPacket(
                sourceAddress = buffer.copyOfRange(12, 16),
                destinationAddress = buffer.copyOfRange(16, 20),
                sourcePort = sourcePort,
                destinationPort = destinationPort,
                identification = readShort(buffer, 4),
                payload = payload
            )
        }

        /** Reads a big endian unsigned 16 bit value. */
        fun readShort(buffer: ByteArray, offset: Int): Int = ((buffer[offset].toInt() and 0xFF) shl 8) or (buffer[offset + 1].toInt() and 0xFF)

        /** Writes a big endian unsigned 16 bit value. */
        fun writeShort(buffer: ByteArray, offset: Int, value: Int) {
            buffer[offset] = (value shr 8 and 0xFF).toByte()
            buffer[offset + 1] = (value and 0xFF).toByte()
        }
    }
}
