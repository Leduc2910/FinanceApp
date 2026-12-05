using Lumen.Api.Data;
using Lumen.Api.Domain;
using Lumen.Api.Dtos;
using Lumen.Api.Infrastructure;
using Lumen.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Lumen.Api.Controllers;

// ═════════════════════════ Reports & analytics ═════════════════════════
[Route("api/reports")]
public class ReportsController(AppDbContext db, Ledger ledger, ICurrentUser cu) : ApiBase(db, ledger)
{
    private async Task<int> StartDay(CancellationToken ct) => (await Db.Users.AsNoTracking().FirstAsync(u => u.Id == cu.Id, ct)).MonthStartDay;

    private async Task<PeriodSummary> SummaryAsync(DateOnly from, DateOnly to, CancellationToken ct)
    {
        // Transfers are excluded: moving money between own accounts is neither income nor expense.
        var q = Db.Transactions.AsNoTracking().Where(t => t.Date >= from && t.Date <= to);
        var g = await q.GroupBy(t => t.Type).Select(x => new { x.Key, S = x.Sum(t => (double)t.Amount), C = x.Count() }).ToListAsync(ct);
        decimal Of(TxnType ty) => Ledger.D(g.FirstOrDefault(x => x.Key == ty)?.S ?? 0); var inc = Of(TxnType.Income); var exp = Of(TxnType.Expense);
        return new PeriodSummary(from, to, inc, exp, inc - exp, inc > 0 ? Math.Round((inc - exp) / inc, 4) : 0, g.Sum(x => x.C));
    }

    private static void CheckRange(DateOnly from, DateOnly to) { if (to < from) throw ApiException.Bad("Khoảng ngày không hợp lệ"); if (to.DayNumber - from.DayNumber > 3660) throw ApiException.Bad("Khoảng ngày tối đa 10 năm"); }

    [HttpGet("summary")] public async Task<PeriodSummary> Summary([FromQuery] DateOnly from, [FromQuery] DateOnly to, CancellationToken ct) { CheckRange(from, to); return await SummaryAsync(from, to, ct); }

    [HttpGet("by-category")]
    public async Task<List<CategoryTotal>> ByCategory([FromQuery] DateOnly from, [FromQuery] DateOnly to, [FromQuery] TxnType kind = TxnType.Expense, CancellationToken ct = default)
    {
        CheckRange(from, to); if (kind == TxnType.Transfer) throw ApiException.Bad("kind phải là income hoặc expense");
        var cats = await Db.Categories.AsNoTracking().ToListAsync(ct); var byId = cats.ToDictionary(c => c.Id);
        Category? Top(Guid? id) { if (id is null || !byId.TryGetValue(id.Value, out var c)) return null; while (c.ParentId is { } p && byId.TryGetValue(p, out var pc)) c = pc; return c; }
        var rows = (await Db.Transactions.AsNoTracking().Where(t => t.Type == kind && t.Date >= from && t.Date <= to).GroupBy(t => t.CategoryId).Select(g => new { CategoryId = g.Key, Amount = g.Sum(x => (double)x.Amount) }).ToListAsync(ct)).Select(r => new { r.CategoryId, Amount = Ledger.D(r.Amount) }).ToList();
        var total = rows.Sum(r => r.Amount);
        return rows.GroupBy(r => Top(r.CategoryId)?.Id).Select(g => { var c = g.Key is { } k ? byId[k] : null; var v = g.Sum(x => x.Amount); return new CategoryTotal(g.Key, c?.Name ?? "Chưa phân loại", c?.Color ?? "#8a8f9a", v, total > 0 ? Math.Round(v / total, 4) : 0); }).OrderByDescending(c => c.Total).ToList();
    }

    [HttpGet("series")]
    public async Task<List<BucketPoint>> Series([FromQuery] DateOnly from, [FromQuery] DateOnly to, [FromQuery] string bucket = "month", CancellationToken ct = default)
    {
        CheckRange(from, to); var daily = bucket == "day"; if (daily && to.DayNumber - from.DayNumber > 400) throw ApiException.Bad("Biểu đồ theo ngày tối đa 400 ngày");
        string Key(DateOnly d) => daily ? d.ToString("yyyy-MM-dd") : d.ToString("yyyy-MM");
        var map = new SortedDictionary<string, (decimal i, decimal e)>();
        for (var d = daily ? from : new DateOnly(from.Year, from.Month, 1); d <= to; d = daily ? d.AddDays(1) : d.AddMonths(1)) map[Key(d)] = (0, 0);
        foreach (var t in await Db.Transactions.AsNoTracking().Where(t => t.Type != TxnType.Transfer && t.Date >= from && t.Date <= to).GroupBy(t => new { t.Date, t.Type }).Select(g => new { g.Key.Date, g.Key.Type, Amount = g.Sum(x => (double)x.Amount) }).ToListAsync(ct))
        { var k = Key(t.Date); if (!map.TryGetValue(k, out var v)) continue; var amt = Ledger.D(t.Amount); map[k] = t.Type == TxnType.Income ? (v.i + amt, v.e) : (v.i, v.e + amt); }
        return map.Select(kv => new BucketPoint(kv.Key, kv.Value.i, kv.Value.e, kv.Value.i - kv.Value.e)).ToList();
    }

    /// <summary>Per-account flows in [from,to] plus opening (day before from) and closing balance.</summary>
    [HttpGet("by-account")]
    public async Task<List<AccountPeriodDto>> ByAccount([FromQuery] DateOnly from, [FromQuery] DateOnly to, CancellationToken ct)
    {
        CheckRange(from, to);
        var accs = await Db.Accounts.AsNoTracking().OrderBy(a => a.CreatedAt).Select(a => a.Id).ToListAsync(ct);
        var g = await Db.Transactions.AsNoTracking().Where(t => t.Date >= from && t.Date <= to).GroupBy(t => new { t.Type, t.AccountId, t.ToAccountId }).Select(x => new { x.Key.Type, x.Key.AccountId, x.Key.ToAccountId, S = x.Sum(t => (double)t.Amount) }).ToListAsync(ct);
        var adj = (await Db.BalanceAdjustments.AsNoTracking().Where(a => a.Date >= from && a.Date <= to).GroupBy(a => a.AccountId).Select(x => new { Id = x.Key, S = x.Sum(a => (double)a.Delta) }).ToListAsync(ct)).ToDictionary(x => x.Id, x => Ledger.D(x.S));
        var open = await L.BalancesAsync(from.AddDays(-1), ct); var close = await L.BalancesAsync(to, ct);
        decimal By(TxnType ty, Guid id, bool dest = false) => Ledger.D(g.Where(x => x.Type == ty && (dest ? x.ToAccountId == id : x.AccountId == id)).Sum(x => x.S));
        return accs.Select(id => new AccountPeriodDto(id, By(TxnType.Income, id), By(TxnType.Expense, id), By(TxnType.Transfer, id, true), By(TxnType.Transfer, id), adj.GetValueOrDefault(id), open.GetValueOrDefault(id), close.GetValueOrDefault(id))).ToList();
    }

    [HttpGet("range")]
    public async Task<DateRangeDto> Range(CancellationToken ct) => new(await Db.Transactions.MinAsync(t => (DateOnly?)t.Date, ct), await Db.Transactions.MaxAsync(t => (DateOnly?)t.Date, ct));

    /// <summary>One row per top-level category (children rolled up), expense/income only.</summary>
    [HttpGet("category-detail")]
    public async Task<List<CategoryDetailDto>> CategoryDetail([FromQuery] DateOnly from, [FromQuery] DateOnly to, CancellationToken ct)
    {
        CheckRange(from, to);
        var byId = (await Db.Categories.AsNoTracking().ToListAsync(ct)).ToDictionary(c => c.Id);
        Category Top(Category c) { while (c.ParentId is { } p && byId.TryGetValue(p, out var pc)) c = pc; return c; }
        var rows = await Db.Transactions.AsNoTracking().Where(t => t.Type != TxnType.Transfer && t.CategoryId != null && t.Date >= from && t.Date <= to).GroupBy(t => new { t.CategoryId, t.Type })
            .Select(g => new { g.Key.CategoryId, g.Key.Type, C = g.Count(), S = g.Sum(x => (double)x.Amount), M = g.Max(x => (double)x.Amount) }).ToListAsync(ct);
        return rows.Where(r => byId.ContainsKey(r.CategoryId!.Value)).Select(r => new { Cat = Top(byId[r.CategoryId!.Value]), r.Type, r.C, r.S, r.M })
            .Where(r => r.Type == (r.Cat.Kind == CategoryKind.Income ? TxnType.Income : TxnType.Expense)).GroupBy(r => r.Cat.Id)
            .Select(g => new CategoryDetailDto(g.Key, byId[g.Key].Name, byId[g.Key].Kind, g.Sum(x => x.C), Ledger.D(g.Sum(x => x.S)), Ledger.D(g.Max(x => x.M)))).Where(d => d.Count > 0).OrderByDescending(d => d.Total).ToList();
    }

    [HttpGet("net-worth")]
    public async Task<List<NetWorthPoint>> NetWorth([FromQuery] int months = 12, CancellationToken ct = default)
    {
        months = Math.Clamp(months, 1, 60); var today = Ledger.Today; var debts = await Db.Debts.AsNoTracking().Include(d => d.Payments).ToListAsync(ct); var list = new List<NetWorthPoint>();
        for (var i = months - 1; i >= 0; i--)
        {
            var refDate = today.AddMonths(-i); var end = i == 0 ? today : new DateOnly(refDate.Year, refDate.Month, DateTime.DaysInMonth(refDate.Year, refDate.Month));
            var (a, l) = await L.NetWorthAtAsync(end, debts, ct); list.Add(new NetWorthPoint(refDate.ToString("yyyy-MM"), a, l, a - l));
        }
        return list;
    }

    /// <summary>Everything the overview screen needs in one round trip.</summary>
    [HttpGet("dashboard")]
    public async Task<object> Dashboard(CancellationToken ct)
    {
        var today = Ledger.Today; var sd = await StartDay(ct); var (from, to) = Finance.MonthRange(today, sd); var (pf, pt) = Finance.MonthRange(today.AddMonths(-1), sd);
        var debts = await Db.Debts.AsNoTracking().Include(d => d.Payments).Where(d => !d.Archived).ToListAsync(ct);
        var (assets, liabilities) = await L.NetWorthAtAsync(today, debts, ct);
        var budgets = new List<BudgetDto>(); foreach (var b in await Db.Budgets.AsNoTracking().Include(b => b.Categories).ToListAsync(ct)) budgets.Add(await L.BudgetStatusAsync(b, sd, ct));
        var recent = await L.TxnQuery().OrderByDescending(t => t.Date).ThenByDescending(t => t.Time).Take(6).AsSplitQuery().ToListAsync(ct);
        var horizon = today.AddDays(14);
        var upcoming = (await Db.RecurringTransactions.AsNoTracking().Where(r => r.Active && r.NextDate <= horizon).OrderBy(r => r.NextDate).Take(10).ToListAsync(ct)).Select(r => new { kind = "recurring", r.Id, r.Name, r.Amount, date = r.NextDate, r.AutoCreate });
        return new
        {
            month = await SummaryAsync(from, to, ct), previousMonth = await SummaryAsync(pf, pt, ct),
            totals = new { assets, liabilities, netWorth = assets - liabilities },
            topCategories = (await ByCategory(from, to, TxnType.Expense, ct)).Take(6),
            budgets = budgets.OrderByDescending(b => b.PercentUsed).Take(4), recent = recent.Select(Ledger.ToDto), upcoming,
            goals = (await Db.SavingGoals.AsNoTracking().Include(g => g.Contributions).ToListAsync(ct)).Select(Ledger.GoalDtoOf).Take(3),
        };
    }
}

// ═════════════════════════ Notifications ═════════════════════════
[Route("api/notifications")]
public class NotificationsController(AppDbContext db, Ledger ledger, ICurrentUser cu) : ApiBase(db, ledger)
{
    private static NotificationDto Map(Notification n) => new(n.Id, n.Level, n.Kind, n.Title, n.Body, n.Link, n.ReadAt != null, n.CreatedAt);

    /// <summary>Notifications are generated lazily and de-duplicated by key, so users are never spammed.</summary>
    private async Task GenerateAsync(CancellationToken ct)
    {
        var today = Ledger.Today; var user = await Db.Users.AsNoTracking().FirstAsync(u => u.Id == cu.Id, ct); var have = (await Db.Notifications.Select(n => n.DedupeKey).ToListAsync(ct)).ToHashSet();
        var sym = user.Currency switch { "VND" => "₫", "USD" => "$", "EUR" => "€", "GBP" => "£", "JPY" => "¥", _ => user.Currency };
        string M(decimal v) => v.ToString("N0", new System.Globalization.CultureInfo(user.Locale)) + " " + sym;
        void Add(string key, NoticeLevel lv, string kind, string title, string body, string link) { if (have.Add(key)) Db.Notifications.Add(new Notification { DedupeKey = key, Level = lv, Kind = kind, Title = title, Body = body, Link = link }); }

        foreach (var b in await Db.Budgets.AsNoTracking().Include(b => b.Categories).ToListAsync(ct))
        {
            var s = await L.BudgetStatusAsync(b, user.MonthStartDay, ct); if (s.To < today) continue;
            var lv = s.PercentUsed >= 1 ? 100 : s.PercentUsed >= .8m ? 80 : s.PercentUsed >= .5m ? 50 : 0; if (lv == 0) continue;
            Add($"bud:{b.Id}:{lv}:{s.From}", lv == 100 ? NoticeLevel.High : lv == 80 ? NoticeLevel.Medium : NoticeLevel.Low, "budget",
                lv == 100 ? $"“{b.Name}” đã vượt hạn mức" : $"“{b.Name}” đã dùng {lv}%", lv == 100 ? $"Vượt {M(-s.Remaining)}." : $"Còn {M(s.Remaining)} trong {s.DaysLeft} ngày tới.", "/budgets");
        }
        foreach (var r in await Db.RecurringTransactions.AsNoTracking().Where(r => r.Active).ToListAsync(ct))
        {
            var days = r.NextDate.DayNumber - today.DayNumber; if (days > Math.Max(1, r.ReminderDays)) continue;
            var body = $"{M(r.Amount)} • {r.NextDate:dd/MM/yyyy}";
            // Two distinct notices per occurrence: an early reminder, and (for non-auto items) "needs confirming" once due — so the second is never swallowed by the first.
            if (days <= 0 && !r.AutoCreate) Add($"rec-due:{r.Id}:{r.NextDate}", NoticeLevel.High, "recurring", $"Cần xác nhận: {r.Name}", body, $"/recurring?confirm={r.Id}");
            else Add($"rec:{r.Id}:{r.NextDate}", NoticeLevel.Medium, "recurring", r.Type == TxnType.Income ? $"Sắp nhận: {r.Name}" : $"Sắp đến hạn: {r.Name}", body, "/recurring");
        }
        foreach (var d in await Db.Debts.AsNoTracking().Include(d => d.Payments).Where(d => !d.Archived).ToListAsync(ct))
        {
            var dto = Ledger.DebtDtoOf(d); if (dto.NextDue is not { } due || due.DayNumber - today.DayNumber > 7) continue;
            Add($"debt:{d.Id}:{due}", due.DayNumber - today.DayNumber <= 2 ? NoticeLevel.High : NoticeLevel.Medium, "debt", $"Đến hạn trả {d.Name}", $"{M(d.MonthlyPayment)} • {due:dd/MM/yyyy}", "/debts");
        }
        foreach (var g in await Db.SavingGoals.AsNoTracking().Include(g => g.Contributions).ToListAsync(ct))
        {
            var info = Ledger.GoalDtoOf(g); var ms = new[] { 1m, .75m, .5m, .25m }.FirstOrDefault(m => info.Percent >= m); if (ms == 0) continue;
            Add($"goal:{g.Id}:{ms}", NoticeLevel.Low, "goal", ms == 1 ? $"Hoàn thành “{g.Name}”" : $"“{g.Name}” đạt mốc {ms * 100:0}%", ms == 1 ? "Chúc mừng! Bạn đã đạt mục tiêu." : $"Còn {M(info.Remaining)} để về đích.", "/goals");
        }
        if (today.Day <= 3) Add($"report:{today:yyyy-MM}", NoticeLevel.Low, "report", "Báo cáo tháng trước đã sẵn sàng", "Xem tổng kết thu chi và tiến độ ngân sách.", "/reports");
        await Db.SaveChangesAsync(ct);
    }

    [HttpGet]
    public async Task<object> List([FromQuery] bool unreadOnly = false, CancellationToken ct = default)
    {
        await GenerateAsync(ct);
        var q = Db.Notifications.AsNoTracking().AsQueryable(); if (unreadOnly) q = q.Where(n => n.ReadAt == null);
        var items = (await q.ToListAsync(ct)).OrderByDescending(n => n.Level).ThenByDescending(n => n.CreatedAt).Take(100).Select(Map).ToList();
        return new { unread = await Db.Notifications.CountAsync(n => n.ReadAt == null, ct), items };
    }
    [HttpPost("{id:guid}/read")] public async Task<IActionResult> Read(Guid id, CancellationToken ct) { var n = await Db.Notifications.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw ApiException.NotFound(); n.ReadAt ??= DateTime.UtcNow; await Db.SaveChangesAsync(ct); return NoContent(); }
    [HttpPost("read-all")] public async Task<IActionResult> ReadAll(CancellationToken ct) { foreach (var n in await Db.Notifications.Where(n => n.ReadAt == null).ToListAsync(ct)) n.ReadAt = DateTime.UtcNow; await Db.SaveChangesAsync(ct); return NoContent(); }
}
