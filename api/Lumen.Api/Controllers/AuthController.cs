using System.Security.Cryptography;
using Lumen.Api.Data;
using Lumen.Api.Domain;
using Lumen.Api.Dtos;
using Lumen.Api.Infrastructure;
using Lumen.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace Lumen.Api.Controllers;

[ApiController, Route("api/auth"), EnableRateLimiting("auth")]
public class AuthController(AppDbContext db, TokenService tokens, ILogger<AuthController> log) : ControllerBase
{
    private const int MaxFailures = 5;
    public static UserDto ToDto(User u) => new(u.Id, u.Email, u.Name, u.AvatarUrl, u.Currency, u.Locale, u.DateFormat, u.TimeZone, u.MonthStartDay, u.Theme, u.Accent, u.TwoFactorEnabled);

    [HttpPost("register")]
    public async Task<ActionResult<AuthResponse>> Register(RegisterRequest r, CancellationToken ct)
    {
        var email = r.Email.Trim().ToLowerInvariant();
        if (await db.Users.AnyAsync(u => u.Email == email, ct)) throw ApiException.Conflict("Email này đã được đăng ký");
        var user = new User { Email = email, Name = r.Name.Trim(), PasswordHash = BCrypt.Net.BCrypt.HashPassword(r.Password, 11) };
        db.Users.Add(user);
        var cats = Seeder.DefaultCategories(user.Id); db.Categories.AddRange(cats);
        if (r.SeedSample) Seeder.Sample(db, user.Id, cats);
        await db.SaveChangesAsync(ct);
        log.LogInformation("User registered {UserId}", user.Id);
        return Created("", await IssueAsync(user, null, ct));
    }

    [HttpPost("login")]
    public async Task<ActionResult<AuthResponse>> Login(LoginRequest r, CancellationToken ct)
    {
        var email = r.Email.Trim().ToLowerInvariant();
        var user = await db.Users.FirstOrDefaultAsync(u => u.Email == email, ct);
        if (user?.LockedUntil > DateTime.UtcNow) throw new ApiException(423, "Tài khoản tạm khóa do đăng nhập sai nhiều lần", "Vui lòng thử lại sau ít phút.");
        if (user is null || !BCrypt.Net.BCrypt.Verify(r.Password, user.PasswordHash))
        {
            if (user is not null) { user.FailedLogins++; if (user.FailedLogins >= MaxFailures) { user.LockedUntil = DateTime.UtcNow.AddMinutes(15); user.FailedLogins = 0; } await db.SaveChangesAsync(ct); }
            throw new ApiException(401, "Email hoặc mật khẩu không đúng");
        }
        user.FailedLogins = 0; user.LockedUntil = null;
        return await IssueAsync(user, r.Device, ct);
    }

    /// <summary>Rotating refresh tokens with reuse detection: replaying a revoked token revokes the whole family.</summary>
    [HttpPost("refresh")]
    public async Task<ActionResult<AuthResponse>> Refresh(RefreshRequest r, CancellationToken ct)
    {
        var hash = TokenService.Hash(r.RefreshToken);
        var token = await db.RefreshTokens.FirstOrDefaultAsync(t => t.TokenHash == hash, ct) ?? throw new ApiException(401, "Phiên đăng nhập không hợp lệ");
        if (token.RevokedAt is not null)
        {
            foreach (var t in await db.RefreshTokens.Where(t => t.UserId == token.UserId && t.RevokedAt == null).ToListAsync(ct)) t.RevokedAt = DateTime.UtcNow;
            await db.SaveChangesAsync(ct); log.LogWarning("Refresh token reuse detected for {UserId}", token.UserId);
            throw new ApiException(401, "Phiên đăng nhập đã bị thu hồi");
        }
        if (token.ExpiresAt <= DateTime.UtcNow) throw new ApiException(401, "Phiên đăng nhập đã hết hạn");
        token.RevokedAt = DateTime.UtcNow;
        var user = await db.Users.FindAsync([token.UserId], ct) ?? throw new ApiException(401, "Người dùng không tồn tại");
        return await IssueAsync(user, token.Device, ct);
    }

    [HttpPost("logout")]
    public async Task<IActionResult> Logout(RefreshRequest r, CancellationToken ct)
    {
        var hash = TokenService.Hash(r.RefreshToken);
        var t = await db.RefreshTokens.FirstOrDefaultAsync(x => x.TokenHash == hash, ct);
        if (t is { RevokedAt: null }) { t.RevokedAt = DateTime.UtcNow; await db.SaveChangesAsync(ct); }
        return NoContent();
    }

    private async Task<AuthResponse> IssueAsync(User user, string? device, CancellationToken ct)
    {
        var (access, exp) = tokens.CreateAccessToken(user); var (raw, hash, rexp) = tokens.CreateRefreshToken();
        db.RefreshTokens.Add(new RefreshToken { UserId = user.Id, TokenHash = hash, ExpiresAt = rexp, Device = device ?? Request.Headers.UserAgent.ToString()[..Math.Min(120, Request.Headers.UserAgent.ToString().Length)] });
        // prune old tokens
        var old = await db.RefreshTokens.Where(t => t.UserId == user.Id && (t.ExpiresAt < DateTime.UtcNow || t.RevokedAt < DateTime.UtcNow.AddDays(-7))).ToListAsync(ct);
        db.RefreshTokens.RemoveRange(old);
        await db.SaveChangesAsync(ct);
        return new AuthResponse(access, exp, raw, ToDto(user));
    }
}

[ApiController, Authorize, Route("api/me")]
public class MeController(AppDbContext db, ICurrentUser cu, IConfiguration cfg) : ControllerBase
{
    private async Task<User> Me(CancellationToken ct) => await db.Users.FindAsync([cu.Id], ct) ?? throw new ApiException(401, "Người dùng không tồn tại");

    [HttpGet] public async Task<UserDto> Get(CancellationToken ct) => AuthController.ToDto(await Me(ct));

    [HttpPut]
    public async Task<UserDto> Update(UpdateProfileRequest r, CancellationToken ct)
    {
        var u = await Me(ct);
        if (r.Name is { Length: > 0 }) u.Name = r.Name.Trim();
        u.AvatarUrl = r.AvatarUrl ?? u.AvatarUrl; u.Currency = r.Currency?.ToUpperInvariant() ?? u.Currency; u.Locale = r.Locale ?? u.Locale; u.DateFormat = r.DateFormat ?? u.DateFormat;
        u.TimeZone = r.TimeZone ?? u.TimeZone; u.MonthStartDay = r.MonthStartDay ?? u.MonthStartDay; u.Theme = r.Theme ?? u.Theme; u.Accent = r.Accent ?? u.Accent; u.TwoFactorEnabled = r.TwoFactorEnabled ?? u.TwoFactorEnabled;
        await db.SaveChangesAsync(ct); return AuthController.ToDto(u);
    }

    [HttpPost("password")]
    public async Task<IActionResult> ChangePassword(ChangePasswordRequest r, CancellationToken ct)
    {
        var u = await Me(ct);
        if (!BCrypt.Net.BCrypt.Verify(r.CurrentPassword, u.PasswordHash)) throw ApiException.Bad("Mật khẩu hiện tại không đúng");
        u.PasswordHash = BCrypt.Net.BCrypt.HashPassword(r.NewPassword, 11);
        foreach (var t in await db.RefreshTokens.Where(t => t.UserId == u.Id && t.RevokedAt == null).ToListAsync(ct)) t.RevokedAt = DateTime.UtcNow; // sign out everywhere
        await db.SaveChangesAsync(ct); return NoContent();
    }

    [HttpGet("sessions")]
    public async Task<object> Sessions(CancellationToken ct) =>
        (await db.RefreshTokens.AsNoTracking().Where(t => t.UserId == cu.Id && t.RevokedAt == null && t.ExpiresAt > DateTime.UtcNow).OrderByDescending(t => t.CreatedAt).ToListAsync(ct))
        .Select(t => new { t.Id, t.Device, t.CreatedAt, t.ExpiresAt });

    [HttpDelete("sessions/{id:guid}")]
    public async Task<IActionResult> RevokeSession(Guid id, CancellationToken ct)
    {
        var t = await db.RefreshTokens.FirstOrDefaultAsync(x => x.Id == id && x.UserId == cu.Id, ct) ?? throw ApiException.NotFound();
        t.RevokedAt = DateTime.UtcNow; await db.SaveChangesAsync(ct); return NoContent();
    }

    [HttpGet("audit")]
    public async Task<List<AuditDto>> Audit([FromQuery] int take = 50, CancellationToken ct = default) =>
        await db.AuditLogs.AsNoTracking().Where(a => a.UserId == cu.Id).OrderByDescending(a => a.CreatedAt).Take(Math.Clamp(take, 1, 200)).Select(a => new AuditDto(a.Id, a.Entity, a.EntityId, a.Action, a.Summary, a.CreatedAt)).ToListAsync(ct);

    /// <summary>Permanently erases the account and all of its data (requires password).</summary>
    [HttpDelete]
    public async Task<IActionResult> DeleteAccount([FromBody] DeleteAccountRequest r, CancellationToken ct)
    {
        var u = await Me(ct);
        if (!BCrypt.Net.BCrypt.Verify(r.Password, u.PasswordHash)) throw ApiException.Bad("Mật khẩu không đúng");
        var id = u.Id;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var files = await WipeBusinessDataAsync(id, ct);
        await db.AuditLogs.Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.RefreshTokens.Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.Users.Where(x => x.Id == id).ExecuteDeleteAsync(ct);
        await tx.CommitAsync(ct);
        DeleteFiles(files);
        return NoContent();
    }

    /// <summary>Hard-deletes every business row of the user (FK-safe order; keeps User, RefreshTokens, AuditLogs). Call inside a transaction. Returns attachment storage paths.</summary>
    private async Task<List<string>> WipeBusinessDataAsync(Guid id, CancellationToken ct)
    {
        var files = await db.Attachments.IgnoreQueryFilters().Where(x => x.UserId == id).Select(x => x.StoragePath).ToListAsync(ct);
        await db.TransactionTags.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.Attachments.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.DebtPayments.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.GoalContributions.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.BudgetCategories.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.BalanceAdjustments.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.Notifications.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.Transactions.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.Tags.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.RecurringTransactions.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.Budgets.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.SavingGoals.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.Debts.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.Categories.IgnoreQueryFilters().Where(x => x.UserId == id && x.ParentId != null).ExecuteDeleteAsync(ct); // children first (RESTRICT is immediate in SQLite)
        await db.Categories.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.Accounts.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        return files;
    }

    private void DeleteFiles(List<string> files)
    {
        var root = Path.GetFullPath(cfg["Storage:Path"] ?? "App_Data/attachments");
        foreach (var f in files)
            try { var p = Path.GetFullPath(Path.Combine(root, f)); if (p.StartsWith(root) && System.IO.File.Exists(p)) System.IO.File.Delete(p); } catch { /* best effort */ }
    }

    /// <summary>Wipes all of the user's data, re-creates default categories (and optionally sample data). Keeps the account itself.</summary>
    [HttpPost("reset")]
    public async Task<IActionResult> Reset(ResetDataRequest? r, CancellationToken ct)
    {
        var id = (await Me(ct)).Id; List<string> files;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        files = await WipeBusinessDataAsync(id, ct);
        db.ChangeTracker.Clear();
        var cats = Seeder.DefaultCategories(id); db.Categories.AddRange(cats);
        if (r?.Sample == true) Seeder.Sample(db, id, cats);
        await db.SaveChangesAsync(ct); await tx.CommitAsync(ct);
        DeleteFiles(files);
        return NoContent();
    }
}
