package net.ramadasnet.chapperone.dns

/** Internet checksum (RFC 1071) helpers for IPv4 headers and UDP segments. */
object Checksums {

    /** Sums 16 bit big endian words of `data[offset, offset+length)`, padding an odd trailing byte with zero. */
    private fun sumWords(data: ByteArray, offset: Int, length: Int, initial: Long = 0L): Long {
        var sum = initial
        var index = offset
        val end = offset + length
        while (index + 1 < end) {
            sum += ((data[index].toInt() and 0xFF) shl 8) or (data[index + 1].toInt() and 0xFF)
            index += 2
        }
        if (index < end) {
            sum += (data[index].toInt() and 0xFF) shl 8
        }
        return sum
    }

    /** Folds the carries and returns the one's complement as an unsigned 16 bit value. */
    private fun fold(sum: Long): Int {
        var folded = sum
        while (folded shr 16 != 0L) {
            folded = (folded and 0xFFFF) + (folded shr 16)
        }
        return (folded.inv() and 0xFFFF).toInt()
    }

    /** Checksum of an IPv4 header (the checksum field itself must be zero while computing). */
    fun ipv4Header(header: ByteArray, offset: Int = 0, length: Int = 20): Int = fold(sumWords(header, offset, length))

    /**
     * UDP checksum over the IPv4 pseudo header (source, destination, zero, protocol 17, UDP length) and the UDP
     * segment (header with a zero checksum field plus payload). A computed value of zero is transmitted as 0xFFFF.
     */
    fun udp(source: ByteArray, destination: ByteArray, segment: ByteArray, offset: Int = 0, length: Int = segment.size - offset): Int {
        var sum = sumWords(source, 0, 4)
        sum = sumWords(destination, 0, 4, sum)
        sum += 17
        sum += length
        sum = sumWords(segment, offset, length, sum)
        val checksum = fold(sum)
        return if (checksum == 0) 0xFFFF else checksum
    }
}
