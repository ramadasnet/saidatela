using System.Net;
using System.Text;
using Saidatela.Core.Dns;

namespace Saidatela.Core.Tests;

/// <summary>DNS-payload equivalents of the Android TUN tests; Windows uses UDP sockets, not IPv4 packets.</summary>
public class DnsPacketTest
{
    private static byte[] Query => [0x12, 0x34, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0,
        7, (byte)'e', (byte)'x', (byte)'a', (byte)'m', (byte)'p', (byte)'l', (byte)'e',
        3, (byte)'c', (byte)'o', (byte)'m', 0, 0, 1, 0, 1];
    [Fact]
    public void ParsesTransactionAndQuestion()
    {
        var packet = DnsPacket.Parse(Query);
        Assert.NotNull(packet);
        Assert.Equal(0x1234, packet.TransactionId);
        Assert.Equal("example.com", packet.Question);
        Assert.Equal(1, packet.QuestionType);
        Assert.Equal(1, packet.QuestionClass);
        Assert.Equal(Query, packet.Payload);
    }
    [Fact]
    public void GivenLengthIgnoresTrailingBuffer()
    {
        var query = Query;
        var buffer = new byte[1500];
        query.CopyTo(buffer, 0);
        Assert.Equal(query, DnsPacket.Parse(buffer, query.Length)!.Payload);
    }
    [Fact]
    public void MalformedTruncatedAndNonQueryIgnored()
    {
        Assert.Null(DnsPacket.Parse([]));
        Assert.Null(DnsPacket.Parse(Query, 11));
        Assert.Null(DnsPacket.Parse(Query, 1500));
        Assert.Null(DnsPacket.Parse(Query[..^1]));
        var response = Query;
        response[2] = 0x81;
        Assert.Null(DnsPacket.Parse(response));
        var pointer = Query;
        pointer[12] = 0xc0;
        Assert.Null(DnsPacket.Parse(pointer));
        var oversized = Query;
        oversized[12] = 64;
        Assert.Null(DnsPacket.Parse(oversized));
    }
    [Fact]
    public void ServFailPreservesIdAndQuestionClearsRecordCounts()
    {
        var query = Query;
        query[11] = 1;
        var answer = DnsPacket.Parse(query)!.BuildServFail();
        Assert.Equal(0x1234, DnsPacket.ReadShort(answer, 0));
        Assert.Equal(0x8182, DnsPacket.ReadShort(answer, 2));
        Assert.Equal(1, DnsPacket.ReadShort(answer, 4));
        Assert.Equal(new byte[6], answer[6..12]);
        Assert.Equal(query[12..], answer[12..]);
        Assert.Null(DnsPacket.Parse(answer));
    }
    [Fact]
    public async Task DohPostsDnsMessageAndReturnsRawAnswer()
    {
        using var http = new HttpClient(new FakeHandler(request =>
        {
            Assert.Equal(HttpMethod.Post, request.Method);
            Assert.Equal("application/dns-message", request.Content!.Headers.ContentType!.MediaType);
            Assert.Equal("application/dns-message", request.Headers.Accept.ToString());
            Assert.Equal(Query, request.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult());
            return new(HttpStatusCode.OK) { Content = new ByteArrayContent(Query) };
        }));
        var client = new DohClient(http, DohClient.EndpointFor("https://dns.nextdns.io/", " abc123 "));
        Assert.Equal(Query, await client.Resolve(Query));
        Assert.Equal("https://dns.nextdns.io/abc123", DohClient.EndpointFor("https://dns.nextdns.io/", " abc123 "));
    }
    [Fact]
    public async Task DohRejectsHttpFailureAndEmptyAnswer()
    {
        var status = HttpStatusCode.BadGateway;
        using var http = new HttpClient(new FakeHandler(_ => new(status) { Content = new ByteArrayContent([]) }));
        var client = new DohClient(http, "https://dns.nextdns.io/code");
        await Assert.ThrowsAsync<HttpRequestException>(() => client.Resolve(Query));
        status = HttpStatusCode.OK;
        await Assert.ThrowsAsync<IOException>(() => client.Resolve(Query));
    }
}
