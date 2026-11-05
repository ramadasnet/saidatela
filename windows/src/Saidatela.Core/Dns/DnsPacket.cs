using System.Buffers.Binary;
using System.Text;

namespace Saidatela.Core.Dns;

/// <summary>Raw DNS message helpers for a UDP forwarder (no IP/TUN headers).</summary>
public sealed record DnsPacket(ushort TransactionId, string Question, ushort QuestionType, ushort QuestionClass, byte[] Payload, int QuestionEnd)
{
    public static DnsPacket? Parse(byte[] buffer, int? length = null)
    {
        var size = length ?? buffer.Length;
        if (size < 12 || size > buffer.Length || (buffer[2] & 0x80) != 0 || ReadShort(buffer, 4) != 1) return null;
        var labels = new List<string>();
        var offset = 12;
        var nameLength = 0;
        while (offset < size)
        {
            var count = buffer[offset++];
            if (count == 0) break;
            // A single-question query cannot safely refer to another question.
            if (count > 63 || offset + count >= size || (nameLength += count + 1) > 254) return null;
            labels.Add(Encoding.ASCII.GetString(buffer, offset, count));
            offset += count;
        }
        if (offset == 12 || offset > size || buffer[offset - 1] != 0 || offset + 4 > size) return null;
        return new(ReadShort(buffer, 0), string.Join(".", labels), ReadShort(buffer, offset), ReadShort(buffer, offset + 2), buffer[..size], offset + 4);
    }

    /// <summary>Echoes the question and transaction id with SERVFAIL, discarding answer/additional records.</summary>
    public byte[] BuildServFail()
    {
        var response = Payload[..QuestionEnd];
        response[2] = (byte)(0x80 | (Payload[2] & 0x79));
        response[3] = 0x82;
        Array.Clear(response, 6, 6);
        return response;
    }
    public static ushort ReadShort(byte[] buffer, int offset) => BinaryPrimitives.ReadUInt16BigEndian(buffer.AsSpan(offset, 2));
    public static void WriteShort(byte[] buffer, int offset, ushort value) => BinaryPrimitives.WriteUInt16BigEndian(buffer.AsSpan(offset, 2), value);
}
