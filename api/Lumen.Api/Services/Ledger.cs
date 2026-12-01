using Lumen.Api.Data;
using Lumen.Api.Domain;
using Lumen.Api.Dtos;
using Lumen.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace Lumen.Api.Services;

/// <summary>Pure finance rules (no I/O) — easy to unit test.</summary>
public static class Finance
{
    public static (DateOnly from, DateOnly to) MonthRange(DateOnly reference, int startDay = 1)
    {
        if (startDay <= 1) { var f = new DateOnly(reference.Year, reference.Month, 1); return (f, f.AddMonths(1).AddDays(-1)); }
        var baseMonth = reference.Day >= startDay ? new DateOnly(reference.Year, reference.Month, 1) : new DateOnly(reference.Year, reference.Month, 1).AddMonths(-1);
        var from = new DateOnly(baseMonth.Year, baseMonth.Month, Math.Min(startDay, DateTime.DaysInMonth(baseMonth.Year, baseMonth.Month)));
        return (from, from.AddMonths(1).AddDays(-1));
    }

    public static DateOnly StartOfWeek(DateOnly d) => d.AddDays(-(((int)d.DayOfWeek + 6) % 7));

    public static DateOnly Next(DateOnly from, Frequency f, int every) => f switch
    {
        Frequency.Daily => from.AddDays(1), Frequency.Weekly => from.AddDays(7), Frequency.Monthly => from.AddMonths(1), Frequency.Yearly => from.AddYears(1),
        _ => from.AddDays(Math.Max(1, every)),
    };

    public static decimal Annuity(decimal principal, decimal yearlyRatePct, int n)
    {
        if (n <= 0) return principal;
        var r = (double)yearlyRatePct / 100 / 12;
        return r == 0 ? principal / n : (decimal)((double)principal * r / (1 - Math.Pow(1 + r, -n)));
    }

    public static string Level(decimal pct) => pct >= 1 ? "over" : pct >= 0.8m ? "high" : pct >= 0.5m ? "mid" : "ok";

    public static List<ScheduleRow> Schedule(decimal remaining, decimal ratePct, decimal monthly, DateOnly firstDue, int limit = 240)
    {
        var rows = new List<ScheduleRow>(); var r = ratePct / 100 / 12; var date = firstDue;
        for (var i = 1; remaining > 0 && i <= limit; i++)
        {
            var interest = Math.Round(remaining * r, 0);
            var principal = Math.Min(remaining, Math.Max(0, monthly - interest));
            if (principal <= 0) break; // payment never covers interest
            remaining -= principal; rows.Add(new ScheduleRow(i, date, principal + interest, principal, interest, remaining)); date = date.AddMonths(1);
        }
        return rows;
    }
}

public class Ledger(AppDbContext db, ICurrentUser user)
{
    public Guid Uid => user.Id ?? throw new ApiException(401, "Chưa đăng nhập");
    public static DateOnly Today => DateOnly.FromDateTime(DateTime.UtcNow.AddHours(7)); // Vietnam local date; per-user timezone can replace this later

    /// <summary>SQL double-sum back to money (2 dp).</summary>
    public static decimal D(double v) => Math.Round((decimal)v, 2);

    // ───── balances: derived from the ledger, never stored (full traceability) ─────
    public async Task<Dictionary<Guid, decimal>> BalancesAsync(DateOnly? asOf = null, CancellationToken ct = default)
    {
        var map = await db.Accounts.AsNoTracking().ToDictionaryAsync(a => a.Id, a => a.InitialBalance, ct);
        var q = db.Transactions.AsNoTracking().AsQueryable();
        if (asOf is { } d) q = q.Where(t => t.Date <= d);
        foreach (var t in await q.GroupBy(t => new { t.Type, t.AccountId, t.ToAccountId }).Select(g => new { g.Key.Type, g.Key.AccountId, g.Key.ToAccountId, Amount = g.Sum(x => (double)x.Amount) }).ToListAsync(ct))
        {
            if (!map.ContainsKey(t.AccountId)) continue;
            var amt = D(t.Amount);
            switch (t.Type)
            {
                case TxnType.Income: map[t.AccountId] += amt; break;
                case TxnType.Expense: map[t.AccountId] -= amt; break;
                case TxnType.Transfer: // moves money between own accounts: never income/expense, total assets unchanged
                    map[t.AccountId] -= amt; if (t.ToAccountId is { } to && map.ContainsKey(to)) map[to] += amt; break;
            }
        }
        var adj = db.BalanceAdjustments.AsNoTracking().AsQueryable();
        if (asOf is { } d2) adj = adj.Where(a => a.Date <= d2);
        foreach (var a in await adj.GroupBy(a => a.AccountId).Select(g => new { AccountId = g.Key, Delta = g.Sum(x => (double)x.Delta) }).ToListAsync(ct)) if (map.ContainsKey(a.AccountId)) map[a.AccountId] += D(a.Delta);
        return map;
    }

    // ───── transactions ─────
    public async Task ValidateAsync(TxnInput i, CancellationToken ct)
    {
        if (i.Amount <= 0) throw ApiException.Bad("Số tiền phải lớn hơn 0");
        var acc = await db.Accounts.FirstOrDefaultAsync(a => a.Id == i.AccountId, ct) ?? throw ApiException.Bad("Tài khoản không tồn tại");
        if (acc.Status == AccountStatus.Archived) throw ApiException.Bad("Tài khoản đã lưu trữ");
        if (i.Type == TxnType.Transfer)
        {
            if (i.ToAccountId is null) throw ApiException.Bad("Chuyển khoản cần tài khoản đích");
            if (i.ToAccountId == i.AccountId) throw ApiException.Bad("Tài khoản đích phải khác tài khoản nguồn");
            var to = await db.Accounts.FirstOrDefaultAsync(a => a.Id == i.ToAccountId, ct) ?? throw ApiException.Bad("Tài khoản đích không tồn tại");
            if (to.Status == AccountStatus.Archived) throw ApiException.Bad("Tài khoản đích đã lưu trữ");
            if (i.CategoryId is not null) throw ApiException.Bad("Chuyển khoản không có danh mục (không tính là thu/chi)");
        }
        else
        {
            if (i.ToAccountId is not null) throw ApiException.Bad("Chỉ chuyển khoản mới có tài khoản đích");
            if (i.CategoryId is { } cid)
            {
                var c = await db.Categories.FirstOrDefaultAsync(x => x.Id == cid, ct) ?? throw ApiException.Bad("Danh mục không tồn tại");
                var want = i.Type == TxnType.Income ? CategoryKind.Income : CategoryKind.Expense;
                if (c.Kind != want) throw ApiException.Bad("Danh mục không khớp loại giao dịch");
            }
        }
    }

    public async Task ApplyAsync(Transaction t, TxnInput i, CancellationToken ct)
    {
        t.Type = i.Type; t.Amount = i.Amount; t.CategoryId = i.Type == TxnType.Transfer ? null : i.CategoryId; t.AccountId = i.AccountId;
        t.ToAccountId = i.Type == TxnType.Transfer ? i.ToAccountId : null; t.Date = i.Date; t.Time = i.Time ?? new TimeOnly(0, 0);
        t.Note = i.Note?.Trim() ?? ""; t.Merchant = i.Type == TxnType.Transfer ? "" : i.Merchant?.Trim() ?? ""; t.Location = i.Location?.Trim();
        await SyncTagsAsync(t, i.Tags ?? [], ct);
    }

    private async Task SyncTagsAsync(Transaction t, IEnumerable<string> names, CancellationToken ct)
    {
        var wanted = names.Select(n => n.Trim().ToLowerInvariant().Replace(' ', '-')).Where(n => n.Length > 0).Distinct().Take(20).ToList();
        // One Tag per name: also look at tags added earlier in this unit of work (bulk import) and collapse legacy duplicates.
        var existing = (await db.Tags.Where(x => wanted.Contains(x.Name)).ToListAsync(ct)).Concat(db.Tags.Local.Where(x => wanted.Contains(x.Name))).GroupBy(x => x.Name).Select(g => g.First()).ToList();
        foreach (var name in wanted.Where(n => existing.All(e => e.Name != n))) { var tag = new Tag { Name = name }; db.Tags.Add(tag); existing.Add(tag); }
        var keep = existing.Select(e => e.Id).ToHashSet();
        foreach (var link in t.Tags.Where(l => !keep.Contains(l.TagId)).ToList()) { t.Tags.Remove(link); db.TransactionTags.Remove(link); }
        foreach (var tag in existing.Where(e => t.Tags.All(l => l.TagId != e.Id))) t.Tags.Add(new TransactionTag { TagId = tag.Id, Tag = tag });
    }

    public static TxnDto ToDto(Transaction t) => new(t.Id, t.Type, t.Amount, t.CategoryId, t.AccountId, t.ToAccountId, t.Date, t.Time, t.Note, t.Merchant, t.Location,
        t.Tags.Select(x => x.Tag?.Name ?? "").Where(n => n != "").OrderBy(n => n).ToList(), t.Attachments.Select(a => new AttachmentDto(a.Id, a.FileName, a.ContentType, a.Size)).ToList(), t.RecurringId, t.DebtId, t.CreatedAt, t.UpdatedAt);

    public IQueryable<Transaction> TxnQuery() => db.Transactions.AsNoTracking().Include(t => t.Tags).ThenInclude(x => x.Tag).Include(t => t.Attachments);

    // ───── category tree helper ─────
    public async Task<HashSet<Guid>> WithDescendantsAsync(IEnumerable<Guid> ids, CancellationToken ct = default)
    {
        var all = await db.Categories.AsNoTracking().Select(c => new { c.Id, c.ParentId }).ToListAsync(ct);
        var set = ids.ToHashSet(); bool grew;
        do { grew = false; foreach (var c in all) if (c.ParentId is { } p && set.Contains(p) && set.Add(c.Id)) grew = true; } while (grew);
        return set;
    }

    // ───── budgets ─────
    public (DateOnly from, DateOnly to) BudgetRange(Budget b, DateOnly today, int startDay) => b.Kind switch
    {
        BudgetKind.Weekly => (Finance.StartOfWeek(today), Finance.StartOfWeek(today).AddDays(6)),
        BudgetKind.Custom or BudgetKind.Event when b.Start is { } s && b.End is { } e => (s, e),
        _ => Finance.MonthRange(today, startDay),
    };

    public async Task<BudgetDto> BudgetStatusAsync(Budget b, int startDay, CancellationToken ct = default)
    {
        var today = Today; var (from, to) = BudgetRange(b, today, startDay);
        var catIds = b.Categories.Select(c => c.CategoryId).ToList();
        var cats = catIds.Count > 0 ? await WithDescendantsAsync(catIds, ct) : null;
        IQueryable<Transaction> Spend(DateOnly f, DateOnly t)
        {
            var q = db.Transactions.AsNoTracking().Where(x => x.Type == TxnType.Expense && x.Date >= f && x.Date <= t);
            if (b.TagName is { } tag) q = q.Where(x => x.Tags.Any(l => l.Tag!.Name == tag));
            if (cats is not null) q = q.Where(x => x.CategoryId != null && cats.Contains(x.CategoryId.Value));
            return q;
        }
        async Task<decimal> SpentAsync(DateOnly f, DateOnly t) => D(await Spend(f, t).SumAsync(x => (double)x.Amount, ct));
        // one grouped-by-day query serves both `spent` (whole period) and the trend (first <= 31 days)
        var days = (await Spend(from, to).GroupBy(x => x.Date).Select(g => new { Date = g.Key, S = g.Sum(x => (double)x.Amount) }).ToListAsync(ct)).ToDictionary(x => x.Date, x => D(x.S)); var spent = days.Values.Sum();
        decimal carry = 0;
        if (b.Rollover && b.Kind is BudgetKind.Monthly or BudgetKind.Category)
        {
            var (pf, pt) = Finance.MonthRange(today.AddMonths(-1), startDay); carry = Math.Max(0, b.Amount - await SpentAsync(pf, pt));
        }
        var limit = b.Amount + carry; var total = Math.Max(1, to.DayNumber - from.DayNumber + 1);
        var elapsed = Math.Clamp(today.DayNumber - from.DayNumber + 1, 1, total);
        var forecast = today > to ? spent : spent / elapsed * total;
        var pct = limit > 0 ? spent / limit : 0;
        // cumulative daily spend: first min(totalDays, 31) days of the period, stopping after today
        var trend = new List<decimal>(); var last = from.AddDays(Math.Min(total, 31) - 1); if (last > today) last = today;
        if (last >= from)
        {
            decimal run = 0;
            for (var d = from; d <= last; d = d.AddDays(1)) { run += days.GetValueOrDefault(d); trend.Add(run); }
        }
        return new BudgetDto(b.Id, b.Name, b.Kind, b.Amount, catIds, b.TagName, b.Start, b.End, b.Rollover, b.Icon, b.Color, from, to, limit, carry, spent, limit - spent, Math.Round(pct, 4), Math.Round(forecast, 0), Math.Max(0, to.DayNumber - today.DayNumber), Finance.Level(pct), trend);
    }

    // ───── goals / debts ─────
    public static GoalDto GoalDtoOf(SavingGoal g)
    {
        var today = Today; var cur = g.Contributions.Sum(c => c.Amount); var remaining = Math.Max(0, g.Target - cur);
        var pct = g.Target > 0 ? Math.Clamp(cur / g.Target, 0, 1) : 0;
        var monthsLeft = Math.Max(0.5m, (g.Deadline.DayNumber - today.DayNumber) / 30.4m);
        var since = today.AddMonths(-3); var pace = g.Contributions.Where(c => c.Date > since).Sum(c => c.Amount) / 3;
        DateOnly? eta = remaining == 0 ? today : pace > 0 ? today.AddDays((int)Math.Round(remaining / pace * 30.4m)) : null;
        return new GoalDto(g.Id, g.Name, g.Target, g.Deadline, g.Priority, g.AccountId, g.Icon, g.Color, g.Notes, cur, remaining, Math.Round(pct, 4), Math.Round(remaining / monthsLeft, 0), Math.Round(pace, 0), eta,
            remaining == 0 || (eta is { } e && e <= g.Deadline), g.Contributions.OrderByDescending(c => c.Date).Select(c => new ContributionDto(c.Id, c.Date, c.Amount, c.Note)).ToList());
    }

    public static decimal DebtRemaining(Debt d, DateOnly? asOf = null) => Math.Max(0, d.Principal - d.Payments.Where(p => asOf is null || p.Date <= asOf).Sum(p => p.PrincipalPart));

    public static DebtDto DebtDtoOf(Debt d)
    {
        var rem = DebtRemaining(d); var last = d.Payments.Count > 0 ? d.Payments.Max(p => p.Date) : d.StartDate;
        return new DebtDto(d.Id, d.Name, d.Kind, d.Lender, d.Principal, d.InterestRate, d.StartDate, d.MonthlyPayment, d.TermMonths, rem, d.Payments.Sum(p => p.Amount), d.Payments.Sum(p => p.InterestPart),
            rem > 0 ? last.AddMonths(1) : null, d.Payments.OrderByDescending(p => p.Date).Select(p => new DebtPaymentDto(p.Id, p.Date, p.Amount, p.PrincipalPart, p.InterestPart)).ToList());
    }

    // ───── net worth: assets − liabilities ─────
    public async Task<(decimal assets, decimal liabilities)> NetWorthAtAsync(DateOnly asOf, List<Debt> debts, CancellationToken ct = default)
    {
        var accounts = await db.Accounts.AsNoTracking().Where(a => a.Status == AccountStatus.Active).ToListAsync(ct);
        var bal = await BalancesAsync(asOf, ct);
        var assets = accounts.Where(a => a.Type != AccountType.Credit).Sum(a => bal.GetValueOrDefault(a.Id));
        var cards = accounts.Where(a => a.Type == AccountType.Credit).Sum(a => Math.Max(0, -bal.GetValueOrDefault(a.Id)));
        return (assets, debts.Where(d => !d.Archived).Sum(d => DebtRemaining(d, asOf)) + cards);
    }
}
