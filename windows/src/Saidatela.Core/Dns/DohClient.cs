using System.Net.Http.Headers;

namespace Saidatela.Core.Dns;

/// <summary>Posts raw DNS messages using an injected client (the service owns bootstrap routing).</summary>
public sealed class DohClient(HttpClient http, string endpointUrl)
{
    public async Task<byte[]> Resolve(byte[] query, CancellationToken ct = default)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, endpointUrl);
        request.Headers.Accept.Add(new("application/dns-message"));
        request.Content = new ByteArrayContent(query);
        request.Content.Headers.ContentType = new MediaTypeHeaderValue("application/dns-message");
        using var response = await http.SendAsync(request, ct);
        response.EnsureSuccessStatusCode();
        var answer = await response.Content.ReadAsByteArrayAsync(ct);
        if (answer.Length < 12) throw new IOException("Invalid DoH response");
        return answer;
    }
    public static string EndpointFor(string baseUrl, string code) => baseUrl.TrimEnd('/') + "/" + Uri.EscapeDataString(code.Trim());
}
