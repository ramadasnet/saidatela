using System.Text;
using System.Text.Json;
using Saidatela.Core.Data.Api;
using Saidatela.Core.Data.Model;
using Saidatela.Core.Ipc;

namespace Saidatela.Core.Tests;

public class IpcFramingTest
{
    [Fact]
    public async Task EmptyHeartbeatPayloadRoundTrips()
    {
        using var stream = new MemoryStream();
        using var framing = new JsonFraming(stream);
        await framing.Write(new IpcRequest("open", "heartbeat", JsonSerializer.SerializeToElement(new HeartbeatIpcRequest(), JsonConfig.Options)));
        stream.Position = 0;
        var request = await framing.Read<IpcRequest>();
        Assert.Equal("heartbeat", request!.Type);
        Assert.NotNull(request.Payload.Deserialize<HeartbeatIpcRequest>(JsonConfig.Options));
    }
    [Fact]
    public async Task RequestResponseRoundTripPreservesIdAndEscapesNewlines()
    {
        using var stream = new MemoryStream();
        using var framing = new JsonFraming(stream);
        var payload = JsonSerializer.SerializeToElement(new TickRequest(new("chrome.exe", "Chrome\nBrowser", 12, 99), 0, false, "de"), JsonConfig.Options);
        await framing.Write(new IpcRequest("r1", "tick", payload));
        await framing.Write(new IpcResponse("r1", true, JsonSerializer.SerializeToElement(new AgentView { Paired = true }, JsonConfig.Options)));
        stream.Position = 0;
        var request = await framing.Read<IpcRequest>();
        Assert.Equal("r1", request!.Id);
        Assert.Equal("tick", request.Type);
        var tick = request.Payload.Deserialize<TickRequest>(JsonConfig.Options);
        Assert.Equal("Chrome\nBrowser", tick!.Foreground!.Name);
        var response = await framing.Read<IpcResponse>();
        Assert.Equal(request.Id, response!.Id);
        Assert.True(response.Ok);
        Assert.True(response.Payload!.Value.GetProperty("paired").GetBoolean());
        Assert.Null(await framing.Read<IpcResponse>());
    }
    [Fact]
    public async Task UseBonusRequestAndBonusViewRoundTrip()
    {
        using var stream = new MemoryStream();
        using var framing = new JsonFraming(stream);
        var bonuses = new BonusStatus(5, "month", 30, 2, "2026-09-01", "2026-09-30", 5, 1, 0, 0);
        await framing.Write(new IpcRequest("b1", "useBonus", JsonSerializer.SerializeToElement(new UseBonusRequest(), JsonConfig.Options)));
        await framing.Write(new IpcResponse("b1", true, JsonSerializer.SerializeToElement(new AgentView { Paired = true, Bonuses = bonuses }, JsonConfig.Options)));
        stream.Position = 0;
        var request = await framing.Read<IpcRequest>();
        Assert.Equal("useBonus", request!.Type);
        Assert.NotNull(request.Payload.Deserialize<UseBonusRequest>(JsonConfig.Options));
        var response = await framing.Read<IpcResponse>();
        Assert.Equal(bonuses, response!.Payload!.Value.Deserialize<AgentView>(JsonConfig.Options)!.Bonuses);
    }
    [Fact]
    public async Task MalformedFrameFails()
    {
        using var stream = new MemoryStream(Encoding.UTF8.GetBytes("{broken\n"));
        using var framing = new JsonFraming(stream);
        await Assert.ThrowsAsync<JsonException>(() => framing.Read<IpcRequest>());
    }
    [Fact]
    public async Task ErrorResponseRoundTrip()
    {
        using var stream = new MemoryStream();
        using var framing = new JsonFraming(stream);
        await framing.Write(new IpcResponse("bad", false, Error: "wrong_guardian_code"));
        stream.Position = 0;
        var response = await framing.Read<IpcResponse>();
        Assert.False(response!.Ok);
        Assert.Equal("wrong_guardian_code", response.Error);
    }
    [Theory]
    [InlineData("{\"id\":\"a\"}", 100)]
    [InlineData("{\"id\":\"a\"}\n", 4)]
    [InlineData("null\n", 100)]
    public async Task TruncatedOversizedAndNullFramesFail(string text, int limit)
    {
        using var stream = new MemoryStream(Encoding.UTF8.GetBytes(text));
        using var framing = new JsonFraming(stream, limit);
        await Assert.ThrowsAsync<JsonException>(() => framing.Read<IpcRequest>());
    }
}
