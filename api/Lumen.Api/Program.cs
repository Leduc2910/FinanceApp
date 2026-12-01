using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Lumen.Api.Controllers;
using Lumen.Api.Data;
using Lumen.Api.Infrastructure;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);
var cfg = builder.Configuration;

// ───── configuration & security guard ─────
var jwt = cfg.GetSection("Jwt").Get<JwtOptions>() ?? new JwtOptions();
if (string.IsNullOrWhiteSpace(jwt.Key) || jwt.Key.Length < 32) throw new InvalidOperationException("Jwt:Key must be set (>= 32 chars). Use user-secrets or the Jwt__Key environment variable.");
builder.Services.Configure<JwtOptions>(cfg.GetSection("Jwt"));

// ───── data (provider switchable: Sqlite for dev, Postgres / SqlServer for production) ─────
var provider = cfg["Database:Provider"] ?? "Sqlite"; var conn = cfg.GetConnectionString("Default") ?? "Data Source=data/lumen.db";
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<ICurrentUser, CurrentUser>();
builder.Services.AddDbContext<AppDbContext>(o =>
{
    switch (provider.ToLowerInvariant())
    {
        case "postgres": case "postgresql": o.UseNpgsql(conn); break;
        case "sqlserver": o.UseSqlServer(conn); break;
        default: o.UseSqlite(conn); break;
    }
    if (builder.Environment.IsDevelopment()) o.EnableSensitiveDataLogging(false);
});
builder.Services.AddScoped<Lumen.Api.Services.Ledger>();
builder.Services.AddSingleton<TokenService>();
builder.Services.AddHostedService<RecurringWorker>();

// ───── auth ─────
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
{
    o.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true, ValidIssuer = jwt.Issuer, ValidateAudience = true, ValidAudience = jwt.Audience, ValidateLifetime = true, ClockSkew = TimeSpan.FromSeconds(20),
        ValidateIssuerSigningKey = true, IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt.Key)),
    };
    o.MapInboundClaims = false;
});
builder.Services.AddAuthorization();

// ───── web ─────
builder.Services.AddControllers().AddJsonOptions(o =>
{
    o.JsonSerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
    o.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.SnakeCaseLower));
    o.JsonSerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.Never;
});
builder.Services.AddOpenApi();
var origins = cfg.GetSection("Cors:Origins").Get<string[]>() ?? ["http://localhost:4200"];
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p.WithOrigins(origins).AllowAnyHeader().AllowAnyMethod().SetPreflightMaxAge(TimeSpan.FromHours(2))));
// JSON compresses ~10x: the full ledger goes from megabytes to a few hundred KB on the wire.
builder.Services.AddResponseCompression(o => { o.EnableForHttps = true; o.Providers.Add<Microsoft.AspNetCore.ResponseCompression.BrotliCompressionProvider>(); o.Providers.Add<Microsoft.AspNetCore.ResponseCompression.GzipCompressionProvider>(); });
builder.Services.Configure<Microsoft.AspNetCore.ResponseCompression.BrotliCompressionProviderOptions>(o => o.Level = System.IO.Compression.CompressionLevel.Fastest);
builder.Services.Configure<Microsoft.AspNetCore.ResponseCompression.GzipCompressionProviderOptions>(o => o.Level = System.IO.Compression.CompressionLevel.Fastest);
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = 429;
    o.AddPolicy("auth", ctx => RateLimitPartition.GetFixedWindowLimiter(ctx.Connection.RemoteIpAddress?.ToString() ?? "anon", _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(1) }));
});
builder.Services.AddHealthChecks();

var app = builder.Build();

app.UseResponseCompression();
app.UseMiddleware<ErrorMiddleware>();
app.UseCors();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
app.MapHealthChecks("/health");
if (app.Environment.IsDevelopment()) app.MapOpenApi();

// Schema: SQL Server / Postgres use EF migrations (Data/Migrations, SQL Server model); SQLite dev fallback uses EnsureCreated.
using (var scope = app.Services.CreateScope())
{
    var sqlite = provider.Equals("Sqlite", StringComparison.OrdinalIgnoreCase);
    if (sqlite) Directory.CreateDirectory(Path.GetDirectoryName(conn.Replace("Data Source=", "")) is { Length: > 0 } d ? d : ".");
    if (cfg.GetValue("Database:AutoCreate", true))
    {
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        if (sqlite)
        {
            await db.Database.EnsureCreatedAsync();
            await db.Database.ExecuteSqlRawAsync("CREATE INDEX IF NOT EXISTS \"IX_Transactions_UserId_Type_Date\" ON \"Transactions\" (\"UserId\", \"Type\", \"Date\")");
        }
        else await db.Database.MigrateAsync();
    }
}

app.Run();

public partial class Program;

/// <summary>Hourly job creating due auto-recurring transactions for every user.</summary>
public class RecurringWorker(IServiceScopeFactory scopes, ILogger<RecurringWorker> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1));
        do
        {
            try
            {
                using var scope = scopes.CreateScope();
                var db = new AppDbContext(scope.ServiceProvider.GetRequiredService<DbContextOptions<AppDbContext>>(), new SystemUser());
                var n = await RecurringService.ProcessAsync(db, ct); if (n > 0) log.LogInformation("Created {Count} recurring transactions", n);
            }
            catch (Exception e) when (e is not OperationCanceledException) { log.LogError(e, "Recurring worker failed"); }
        } while (await timer.WaitForNextTickAsync(ct));
    }
}
