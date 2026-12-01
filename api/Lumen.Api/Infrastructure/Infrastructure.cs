using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Lumen.Api.Domain;
using Microsoft.AspNetCore.Mvc;
using Microsoft.IdentityModel.Tokens;

namespace Lumen.Api.Infrastructure;

public interface ICurrentUser { Guid? Id { get; } bool IsSystem { get; } }

public class CurrentUser(IHttpContextAccessor http) : ICurrentUser
{
    public Guid? Id => Guid.TryParse(http.HttpContext?.User.FindFirstValue(JwtRegisteredClaimNames.Sub) ?? http.HttpContext?.User.FindFirstValue(ClaimTypes.NameIdentifier), out var g) ? g : null;
    public bool IsSystem => false;
}

/// <summary>Used by background workers: sees all tenants.</summary>
public class SystemUser : ICurrentUser { public Guid? Id => null; public bool IsSystem => true; }

public class JwtOptions
{
    public string Issuer { get; set; } = "lumen";
    public string Audience { get; set; } = "lumen-web";
    public string Key { get; set; } = "";
    public int AccessMinutes { get; set; } = 15;
    public int RefreshDays { get; set; } = 30;
}

public class TokenService(Microsoft.Extensions.Options.IOptions<JwtOptions> opt)
{
    private readonly JwtOptions o = opt.Value;

    public (string token, DateTime expires) CreateAccessToken(User u)
    {
        var expires = DateTime.UtcNow.AddMinutes(o.AccessMinutes);
        var creds = new SigningCredentials(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(o.Key)), SecurityAlgorithms.HmacSha256);
        var jwt = new JwtSecurityToken(o.Issuer, o.Audience,
            [new Claim(JwtRegisteredClaimNames.Sub, u.Id.ToString()), new Claim(JwtRegisteredClaimNames.Email, u.Email), new Claim("name", u.Name)],
            expires: expires, signingCredentials: creds);
        return (new JwtSecurityTokenHandler().WriteToken(jwt), expires);
    }

    /// <summary>Opaque random refresh token; only its SHA-256 hash is stored.</summary>
    public (string raw, string hash, DateTime expires) CreateRefreshToken()
    {
        var raw = Convert.ToBase64String(RandomNumberGenerator.GetBytes(48)).Replace('+', '-').Replace('/', '_').TrimEnd('=');
        return (raw, Hash(raw), DateTime.UtcNow.AddDays(o.RefreshDays));
    }
    public static string Hash(string raw) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(raw)));
}

public class ApiException(int status, string title, string? detail = null) : Exception(title)
{
    public int Status { get; } = status;
    public string Title { get; } = title;
    public string? Detail { get; } = detail;
    public static ApiException NotFound(string what = "Không tìm thấy dữ liệu") => new(404, what);
    public static ApiException Bad(string msg) => new(400, "Dữ liệu không hợp lệ", msg);
    public static ApiException Conflict(string msg) => new(409, "Xung đột dữ liệu", msg);
}

public class ErrorMiddleware(RequestDelegate next, ILogger<ErrorMiddleware> log)
{
    public async Task Invoke(HttpContext ctx)
    {
        try { await next(ctx); }
        catch (ApiException e) { await Write(ctx, e.Status, e.Title, e.Detail); }
        catch (Microsoft.EntityFrameworkCore.DbUpdateConcurrencyException) { await Write(ctx, 409, "Dữ liệu đã bị thay đổi bởi nơi khác", null); }
        catch (OperationCanceledException) when (ctx.RequestAborted.IsCancellationRequested) { ctx.Response.StatusCode = 499; }
        catch (Exception e)
        {
            log.LogError(e, "Unhandled error on {Method} {Path}", ctx.Request.Method, ctx.Request.Path);
            await Write(ctx, 500, "Đã có lỗi xảy ra phía máy chủ", ctx.RequestServices.GetRequiredService<IHostEnvironment>().IsDevelopment() ? e.Message : null);
        }
    }
    private static Task Write(HttpContext ctx, int status, string title, string? detail)
    {
        ctx.Response.StatusCode = status; ctx.Response.ContentType = "application/problem+json";
        return ctx.Response.WriteAsJsonAsync(new ProblemDetails { Status = status, Title = title, Detail = detail, Instance = ctx.Request.Path });
    }
}
