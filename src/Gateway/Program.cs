using OpenTelemetry;
using OpenTelemetry.Metrics;
using OpenTelemetry.Trace;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddServiceDiscovery();
builder.Services.AddHttpForwarderWithServiceDiscovery();

builder.Logging.AddOpenTelemetry(o => o.IncludeFormattedMessage = true);
var otel = builder.Services.AddOpenTelemetry()
    // Only API calls: Vite serves every module as its own request, which would flood the traces.
    .WithTracing(t => t
        .AddAspNetCoreInstrumentation(o => o.Filter = c => c.Request.Path.StartsWithSegments("/api"))
        .AddHttpClientInstrumentation())
    .WithMetrics(m => m.AddAspNetCoreInstrumentation());
if (builder.Configuration["OTEL_EXPORTER_OTLP_ENDPOINT"] is { Length: > 0 }) otel.UseOtlpExporter();

var app = builder.Build();

app.MapGet("/health", () => "ok");
app.MapGet("/info", (IConfiguration config) => new { source = config["SERVICE_SOURCE"] ?? "standalone" });

app.MapForwarder("/api/{**path}", builder.Configuration["ApiUrl"]
    ?? throw new InvalidOperationException("ApiUrl is not configured."));

if (builder.Configuration["DevServerUrl"] is { Length: > 0 } devServerUrl)
{
    // Development: everything else, including the HMR websocket, goes to the Vite dev server.
    app.MapForwarder("/{**path}", devServerUrl);
}
else
{
    // Container: serve the built React app from wwwroot.
    app.UseDefaultFiles();
    app.UseStaticFiles();
    app.MapFallbackToFile("index.html");
}

app.Run();
