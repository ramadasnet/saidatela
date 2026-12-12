using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Saidatela.Core;
using Saidatela.Core.Data.Api;
using Saidatela.Core.Data.Model;

namespace Saidatela.Core.Tests;

internal sealed class FakeHandler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
{
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
        Task.FromResult(respond(request));
}
public class DeviceApiTest
{
    [Fact]
    public async Task UnauthorizedSignalsUnlinkAndPrefersLocalizedMessage()
    {
        using var api = new DeviceApi(() => "https://example.test", () => "token",
            new FakeHandler(request =>
            {
                Assert.Equal("Bearer token", request.Headers.Authorization!.ToString());
                Assert.Equal("de", request.Headers.AcceptLanguage.ToString());
                return new(HttpStatusCode.Unauthorized) { Content = new StringContent("""{"statusMessage":"Unlinked","message":"Gerät getrennt"}""") };
            }), () => "de");
        var unlinked = 0;
        api.Unauthorized += () => unlinked++;
        var error = await Assert.ThrowsAsync<ApiException>(() => api.GetState());
        Assert.Equal(401, error.StatusCode);
        Assert.True(error.IsUnauthorized);
        Assert.Equal("Gerät getrennt", error.Message);
        Assert.Equal(1, unlinked);
    }
    [Theory]
    [InlineData("""{"statusMessage":"Try later","message":""}""", "Try later")]
    [InlineData("not-json", "HTTP 429")]
    [InlineData("", "HTTP 429")]
    public async Task ErrorFallbackAndRetryAfter(string body, string expected)
    {
        using var api = new DeviceApi(() => "https://example.test", () => "t", new FakeHandler(_ =>
        {
            var response = new HttpResponseMessage(HttpStatusCode.TooManyRequests) { Content = new StringContent(body) };
            response.Headers.RetryAfter = new RetryConditionHeaderValue(TimeSpan.FromSeconds(90));
            return response;
        }));
        var error = await Assert.ThrowsAsync<ApiException>(() => api.GetState());
        Assert.Equal(expected, error.Message);
        Assert.Equal(90, error.RetryAfterSeconds);
    }
    [Fact]
    public async Task MissingTokenSignalsUnlinkWithoutRequest()
    {
        using var api = new DeviceApi(() => "https://example.test", () => null, new FakeHandler(_ => throw new InvalidOperationException()));
        var unlinked = false;
        api.Unauthorized += () => unlinked = true;
        Assert.True((await Assert.ThrowsAsync<ApiException>(() => api.GetState())).IsUnauthorized);
        Assert.True(unlinked);
    }
    [Fact]
    public async Task PairIsUnauthenticatedAndUsesWindowsCamelCase()
    {
        using var api = new DeviceApi(() => "https://example.test/", () => null, new FakeHandler(request =>
        {
            Assert.Equal("/api/device/pair", request.RequestUri!.AbsolutePath);
            Assert.Null(request.Headers.Authorization);
            var body = JsonDocument.Parse(request.Content!.ReadAsStringAsync().GetAwaiter().GetResult());
            Assert.Equal("windows", body.RootElement.GetProperty("platform").GetString());
            return new(HttpStatusCode.Created) { Content = new StringContent("""{"deviceToken":"new-token","state":{"revision":"r1","unknown":true}}""") };
        }));
        var response = await api.Pair(new("CODE", "PC", "Model", "11", "1.0"));
        Assert.Equal("new-token", response.DeviceToken);
        Assert.Equal("r1", response.State.Revision);
        Assert.True(response.State.Protection.Active);
    }
    [Fact]
    public async Task HeartbeatUsesArrayAppUsageAndDynamicProviders()
    {
        var origin = "https://one.test";
        var token = "old";
        using var api = new DeviceApi(() => origin, () => token, new FakeHandler(request =>
        {
            Assert.Equal("two.test", request.RequestUri!.Host);
            Assert.Equal("new", request.Headers.Authorization!.Parameter);
            var json = JsonDocument.Parse(request.Content!.ReadAsStringAsync().GetAwaiter().GetResult());
            Assert.Equal("chrome.exe", json.RootElement.GetProperty("appUsage")[0].GetProperty("appId").GetString());
            return new(HttpStatusCode.OK) { Content = new StringContent("{}") };
        }));
        origin = "https://two.test";
        token = "new";
        await api.Heartbeat(new("2026-09-16", 10) { AppUsage = [new("chrome.exe", 10)] });
    }
    [Fact]
    public async Task EmptySuccessDecodesDefaultsAndMalformedJsonFails()
    {
        var body = "";
        using var api = new DeviceApi(() => "https://example.test", () => "t", new FakeHandler(_ =>
            new(HttpStatusCode.OK) { Content = new StringContent(body, Encoding.UTF8, "application/json") }));
        Assert.Equal("UTC", (await api.GetState()).Timezone);
        body = "{broken";
        await Assert.ThrowsAsync<JsonException>(() => api.GetState());
    }
    [Fact]
    public async Task UseBonusPostsEmptyBodyAndDecodesBonuses()
    {
        var body = """{"config":{"bonuses":{"count":5,"period":"week","minutes":30,"maxPerDay":2}},"bonuses":{"count":5,"period":"week","minutes":30,"maxPerDay":2,"periodStart":"2026-09-14","periodEnd":"2026-09-20","usedInPeriod":3,"usedToday":1,"remaining":2,"availableToday":1}}""";
        using var api = new DeviceApi(() => "https://example.test", () => "t", new FakeHandler(request =>
        {
            Assert.Equal(HttpMethod.Post, request.Method);
            Assert.Equal("/api/device/bonus", request.RequestUri!.AbsolutePath);
            Assert.Equal("{}", request.Content!.ReadAsStringAsync().GetAwaiter().GetResult());
            return new(HttpStatusCode.Created) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        }));
        var state = await api.UseBonus();
        Assert.Equal(new BonusConfig(5, "week", 30, 2), state.Config.Bonuses);
        Assert.True(state.Config.Bonuses!.TimeRequests);
        var disabled = JsonSerializer.Deserialize<DeviceState>("""{"config":{"bonuses":{"count":5,"period":"week","minutes":30,"maxPerDay":2,"timeRequests":false}}}""", JsonConfig.Options)!;
        Assert.False(disabled.Config.Bonuses!.TimeRequests);
        Assert.Equal(new BonusStatus(5, "week", 30, 2, "2026-09-14", "2026-09-20", 3, 1, 2, 1), state.Bonuses);
        var legacy = JsonSerializer.Deserialize<DeviceState>("""{"config":{"bonuses":null},"bonuses":null}""", JsonConfig.Options)!;
        Assert.Null(legacy.Config.Bonuses);
        Assert.Null(legacy.Bonuses);
        Assert.Null(JsonSerializer.Deserialize<DeviceState>("{}", JsonConfig.Options)!.Bonuses);
    }
    [Fact]
    public void HeartbeatMissingPermissionsEncoding()
    {
        var missing = JsonSerializer.Serialize(new HeartbeatRequest("2026-09-16", 60) { MissingPermissions = ["location", "notifications"] }, JsonConfig.Options);
        Assert.Contains("\"missingPermissions\":[\"location\",\"notifications\"]", missing);
        var cleared = JsonSerializer.Serialize(new HeartbeatRequest("2026-09-16", 60) { MissingPermissions = [] }, JsonConfig.Options);
        Assert.Contains("\"missingPermissions\":[]", cleared);
        var minimal = JsonSerializer.Serialize(new HeartbeatRequest("2026-09-16", 60), JsonConfig.Options);
        Assert.DoesNotContain("missingPermissions", minimal);
    }
    [Fact]
    public void LocationRequestDefaultsLegacyTriggerToManual()
    {
        var legacy = JsonSerializer.Deserialize<LocationRequest>("""{"latitude":1,"longitude":2,"at":"2026-09-16T00:00:00Z"}""", JsonConfig.Options)!;
        Assert.Equal("manual", legacy.Trigger);
        Assert.Null(legacy.Address);
        var addressed = legacy with { Address = "Main Street 12, Berlin" };
        Assert.Equal(addressed, JsonSerializer.Deserialize<LocationRequest>(JsonSerializer.Serialize(addressed, JsonConfig.Options), JsonConfig.Options));
        var ignored = JsonSerializer.Deserialize<OkResponse>("""{"ok":true,"ignored":true,"reason":"plan"}""", JsonConfig.Options)!;
        Assert.True(ignored.Ignored);
        Assert.Equal("plan", ignored.Reason);
        var automatic = JsonSerializer.Serialize(new LocationRequest(1, 2, "2026-09-16T00:00:00Z", Trigger: "auto"), JsonConfig.Options);
        Assert.Equal("auto", JsonDocument.Parse(automatic).RootElement.GetProperty("trigger").GetString());
    }
    [Fact]
    public void PrivacyModeDefaultsOffAndDecodesFromState()
    {
        Assert.False(JsonSerializer.Deserialize<DeviceState>("{}", JsonConfig.Options)!.Config.PrivacyMode);
        Assert.False(JsonSerializer.Deserialize<DeviceState>("{}", JsonConfig.Options)!.Config.AutoLocation);
        Assert.True(JsonSerializer.Deserialize<DeviceState>("""{"config":{"autoLocation":true}}""", JsonConfig.Options)!.Config.AutoLocation);
        Assert.True(JsonSerializer.Deserialize<DeviceState>("""{"config":{"privacyMode":true}}""", JsonConfig.Options)!.Config.PrivacyMode);
    }
    [Fact]
    public void BuildDefaultsAndOriginPolicy()
    {
        Assert.Equal("saidatela", BuildConfig.PairScheme);
        Assert.True(BuildConfig.HeartbeatActiveSeconds > 0);
        Assert.True(BuildConfig.IsAllowedOrigin(new("https://example.test")));
        Assert.False(BuildConfig.IsAllowedOrigin(new("ftp://example.test")));
#if DEBUG
        Assert.True(BuildConfig.IsAllowedOrigin(new("http://localhost:3010")));
#else
        Assert.False(BuildConfig.IsAllowedOrigin(new("http://localhost:3010")));
#endif
    }
}
