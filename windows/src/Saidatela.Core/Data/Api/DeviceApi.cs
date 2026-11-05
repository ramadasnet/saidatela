using System.Globalization;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Saidatela.Core.Data.Model;

namespace Saidatela.Core.Data.Api;

/// <summary>Device API client. Providers are read for every request so pairing may change them.</summary>
public sealed class DeviceApi : IDisposable
{
    private readonly HttpClient http;
    private readonly Func<string> baseUrlProvider;
    private readonly Func<string?> tokenProvider;
    private readonly Func<string> languageProvider;
    private readonly Func<string?>? appVersionProvider;
    private readonly Func<string?>? osVersionProvider;
    public event Action? Unauthorized;

    public DeviceApi(Func<string> baseUrlProvider, Func<string?> tokenProvider, HttpMessageHandler? handler = null,
        Func<string>? languageProvider = null, Func<string?>? appVersionProvider = null, Func<string?>? osVersionProvider = null)
    {
        this.baseUrlProvider = baseUrlProvider;
        this.tokenProvider = tokenProvider;
        this.languageProvider = languageProvider ?? (() => CultureInfo.CurrentUICulture.Name);
        this.appVersionProvider = appVersionProvider;
        this.osVersionProvider = osVersionProvider;
        http = handler is null ? new HttpClient() : new HttpClient(handler);
        http.Timeout = TimeSpan.FromSeconds(30);
    }

    public Task<PairResponse> Pair(PairRequest body, CancellationToken ct = default) => Call<PairResponse>(HttpMethod.Post, "/pair", body, false, ct);
    public Task<DeviceState> GetState(CancellationToken ct = default) => Call<DeviceState>(HttpMethod.Get, "/state", ct: ct);
    public Task<DeviceState> Heartbeat(HeartbeatRequest body, CancellationToken ct = default) => Call<DeviceState>(HttpMethod.Post, "/heartbeat", body, ct: ct);
    public Task<EventsResponse> SendEvents(EventsRequest body, CancellationToken ct = default) => Call<EventsResponse>(HttpMethod.Post, "/events", body, ct: ct);
    public Task<AppsResponse> PutApps(AppsRequest body, CancellationToken ct = default) => Call<AppsResponse>(HttpMethod.Put, "/apps", body, ct: ct);
    public Task<OkResponse> SendLocation(LocationRequest body, CancellationToken ct = default) => Call<OkResponse>(HttpMethod.Post, "/location", body, ct: ct);
    public Task<OkResponse> SendPushToken(PushTokenRequest body, CancellationToken ct = default) => Call<OkResponse>(HttpMethod.Post, "/push-token", body, ct: ct);
    public Task<ProtectionResponse> Deactivate(DeactivateRequest body, CancellationToken ct = default) => Call<ProtectionResponse>(HttpMethod.Post, "/deactivate", body, ct: ct);
    public Task<ProtectionResponse> ReportProtection(ProtectionRequest body, CancellationToken ct = default) => Call<ProtectionResponse>(HttpMethod.Post, "/protection", body, ct: ct);
    public Task<OkResponse> AckCommand(string id, CommandAckRequest body, CancellationToken ct = default) => Call<OkResponse>(HttpMethod.Post, $"/commands/{Uri.EscapeDataString(id)}/ack", body, ct: ct);
    public Task<TimeRequest> RequestTime(TimeRequestBody body, CancellationToken ct = default) => Call<TimeRequest>(HttpMethod.Post, "/time-request", body, ct: ct);
    public async Task<TimeRequest?> CurrentTimeRequest(CancellationToken ct = default) =>
        (await Call<CurrentTimeRequestResponse>(HttpMethod.Get, "/time-requests/current", ct: ct)).Request;

    private async Task<T> Call<T>(HttpMethod method, string path, object? body = null, bool authenticated = true, CancellationToken ct = default)
    {
        var uri = new Uri(baseUrlProvider().TrimEnd('/') + "/api/device" + path);
        if (!BuildConfig.IsAllowedOrigin(uri)) throw new InvalidOperationException("The API origin must use HTTPS");
        using var request = new HttpRequestMessage(method, uri);
        request.Headers.Accept.Add(new("application/json"));
        var language = languageProvider();
        if (!string.IsNullOrWhiteSpace(language)) request.Headers.AcceptLanguage.ParseAdd(language);
        if (appVersionProvider?.Invoke() is { } app) request.Headers.Add("X-App-Version", app);
        if (osVersionProvider?.Invoke() is { } os) request.Headers.Add("X-OS-Version", os);
        if (authenticated)
        {
            var token = tokenProvider();
            if (string.IsNullOrEmpty(token))
            {
                Unauthorized?.Invoke();
                throw new ApiException(401, "Device is not paired");
            }
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }
        if (body is not null) request.Content = new StringContent(JsonSerializer.Serialize(body, JsonConfig.Options), Encoding.UTF8, "application/json");
        using var response = await http.SendAsync(request, ct);
        var text = await response.Content.ReadAsStringAsync(ct);
        if (!response.IsSuccessStatusCode)
        {
            var code = (int)response.StatusCode;
            if (code == 401) Unauthorized?.Invoke();
            var message = $"HTTP {code}";
            try
            {
                var error = JsonSerializer.Deserialize<ApiErrorBody>(text, JsonConfig.Options);
                message = !string.IsNullOrWhiteSpace(error?.Message) ? error.Message :
                    !string.IsNullOrWhiteSpace(error?.StatusMessage) ? error.StatusMessage : message;
            }
            catch (JsonException) { }
            var retry = response.Headers.RetryAfter;
            var delay = retry?.Delta ?? (retry?.Date is { } date ? date - DateTimeOffset.UtcNow : (TimeSpan?)null);
            throw new ApiException(code, message, delay is { } d ? (int)Math.Max(0, Math.Ceiling(d.TotalSeconds)) : null);
        }
        return JsonSerializer.Deserialize<T>(string.IsNullOrWhiteSpace(text) ? "{}" : text, JsonConfig.Options)
            ?? throw new JsonException("Empty device API response");
    }
    public static bool IsNetworkError(Exception error) => error is HttpRequestException or IOException;
    public void Dispose() => http.Dispose();
}
