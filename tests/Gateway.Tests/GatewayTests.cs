using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace Gateway.Tests;

public sealed class GatewayTests : IAsyncLifetime
{
    private readonly WebApplication _api = Echo("api");
    private readonly WebApplication _vite = Echo("vite");
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Health_is_answered_by_the_gateway()
    {
        await using var gateway = Gateway();
        Assert.Equal("ok", await gateway.CreateClient().GetStringAsync("/health", Ct));
    }

    [Fact]
    public async Task Api_calls_are_forwarded_unchanged()
    {
        await using var gateway = Gateway();
        var response = await gateway.CreateClient().DeleteAsync("/api/todos/1?archived=true", Ct);
        Assert.Equal("api DELETE /api/todos/1?archived=true", await response.Content.ReadAsStringAsync(Ct));
    }

    [Fact]
    public async Task Everything_else_goes_to_the_dev_server_when_there_is_one()
    {
        await using var gateway = Gateway(devServer: true);
        var client = gateway.CreateClient();
        Assert.Equal("vite GET /src/main.tsx", await client.GetStringAsync("/src/main.tsx", Ct));
        Assert.Equal("api GET /api/todos", await client.GetStringAsync("/api/todos", Ct));
    }

    [Fact]
    public async Task Without_a_dev_server_unknown_paths_get_the_built_app()
    {
        var root = Directory.CreateTempSubdirectory();
        try
        {
            await File.WriteAllTextAsync(Path.Combine(root.FullName, "index.html"), "the app", Ct);
            await using var gateway = Gateway(webRoot: root.FullName);
            Assert.Equal("the app", await gateway.CreateClient().GetStringAsync("/some/page", Ct));
        }
        finally
        {
            root.Delete(recursive: true);
        }
    }

    private WebApplicationFactory<Program> Gateway(bool devServer = false, string? webRoot = null) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(b =>
        {
            b.UseSetting("ApiUrl", _api.Urls.First());
            if (devServer) b.UseSetting("DevServerUrl", _vite.Urls.First());
            if (webRoot is not null) b.UseWebRoot(webRoot);
        });

    // Answers every request with its own name and what it received.
    private static WebApplication Echo(string name)
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        var app = builder.Build();
        app.Run(c => c.Response.WriteAsync($"{name} {c.Request.Method} {c.Request.Path}{c.Request.QueryString}"));
        return app;
    }

    public async ValueTask InitializeAsync()
    {
        await _api.StartAsync();
        await _vite.StartAsync();
    }

    public async ValueTask DisposeAsync()
    {
        await _api.DisposeAsync();
        await _vite.DisposeAsync();
    }
}
