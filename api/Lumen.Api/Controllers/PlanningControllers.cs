using Lumen.Api.Data;
using Lumen.Api.Domain;
using Lumen.Api.Dtos;
using Lumen.Api.Infrastructure;
using Lumen.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Lumen.Api.Controllers;

// ═════════════════════════ Budgets ═════════════════════════
[Route("api/budgets")]
public class BudgetsController(AppDbContext db, Ledger ledger, ICurrentUser cu) : ApiBase(db, ledger)
{
    private async Task<int> StartDay(CancellationToken ct) => (await Db.Users.AsNoTracking().FirstAsync(u => u.Id == cu.Id, ct)).MonthStartDay;
    private IQueryable<Budget> Q => Db.Budgets.Include(b => b.Categories);
    private async Task<Budget> Find(Guid id, CancellationToken ct) => await Q.FirstOrDefaultAsync(b => b.Id == id, ct) ?? throw ApiException.NotFound("Không tìm thấy ngân sách");

    private static void Validate(BudgetInput i)
    {
        if (i.Amount <= 0) throw ApiException.Bad("Hạn mức phải lớn hơn 0");
        if (i.Kind is BudgetKind.Custom or BudgetKind.Event && (i.Start is null || i.End is null || i.End < i.Start)) throw ApiException.Bad("Ngân sách tùy chọn/sự kiện cần khoảng ngày hợp lệ");
    }
    private async Task Apply(Budget b, BudgetInput i, CancellationToken ct)
    {
        b.Name = i.Name.Trim(); b.Kind = i.Kind; b.Amount = i.Amount; b.Rollover = i.Kind is BudgetKind.Monthly or BudgetKind.Category && i.Rollover;
        b.TagName = string.IsNullOrWhiteSpace(i.Tag) ? null : i.Tag.Trim().ToLowerInvariant(); b.Icon = i.Icon ?? b.Icon; b.Color = i.Color ?? b.Color;
        var ranged = i.Kind is BudgetKind.Custom or BudgetKind.Event; b.Start = ranged ? i.Start : null; b.End = ranged ? i.End : null;
        var ids = (i.CategoryIds ?? []).Distinct().ToList();
        if (ids.Count > 0 && await Db.Categories.CountAsync(c => ids.Contains(c.Id) && c.Kind == CategoryKind.Expense, ct) != ids.Count) throw ApiException.Bad("Danh mục ngân sách không hợp lệ");
        foreach (var c in b.Categories.Where(c => !ids.Contains(c.CategoryId)).ToList()) { b.Categories.Remove(c); Db.BudgetCategories.Remove(c); }
        foreach (var id in ids.Where(id => b.Categories.All(c => c.CategoryId != id))) b.Categories.Add(new BudgetCategory { CategoryId = id });
    }

    [HttpGet] public async Task<List<BudgetDto>> List(CancellationToken ct)
    {
        var sd = await StartDay(ct); var list = new List<BudgetDto>();
        foreach (var b in await Q.AsNoTracking().OrderBy(b => b.CreatedAt).ToListAsync(ct)) list.Add(await L.BudgetStatusAsync(b, sd, ct));
        return list;
    }
    [HttpGet("{id:guid}")] public async Task<BudgetDto> Get(Guid id, CancellationToken ct) => await L.BudgetStatusAsync(await Find(id, ct), await StartDay(ct), ct);

    [HttpPost] public async Task<ActionResult<BudgetDto>> Create(BudgetInput i, CancellationToken ct)
    {
        Validate(i); var b = new Budget(); await Apply(b, i, ct); Db.Budgets.Add(b); Db.Audit("budget", b.Id, "create", b.Name); await Db.SaveChangesAsync(ct);
        return Created("", await L.BudgetStatusAsync(await Find(b.Id, ct), await StartDay(ct), ct));
    }
    [HttpPut("{id:guid}")] public async Task<BudgetDto> Update(Guid id, BudgetInput i, CancellationToken ct)
    {
        Validate(i); var b = await Find(id, ct); await Apply(b, i, ct); Db.Audit("budget", id, "update", b.Name); await Db.SaveChangesAsync(ct);
        return await L.BudgetStatusAsync(await Find(id, ct), await StartDay(ct), ct);
    }
    [HttpDelete("{id:guid}")] public async Task<IActionResult> Delete(Guid id, CancellationToken ct) { var b = await Find(id, ct); Db.Budgets.Remove(b); Db.Audit("budget", id, "delete", b.Name); await Db.SaveChangesAsync(ct); return NoContent(); }

    /// <summary>Undo of soft delete (children soft-deleted by the cascade at the same instant are restored too).</summary>
    [HttpPost("{id:guid}/restore")]
    public async Task<BudgetDto> Restore(Guid id, CancellationToken ct)
    {
        var b = await Db.Budgets.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.Id == id && x.UserId == cu.Id && x.DeletedAt != null, ct) ?? throw ApiException.NotFound("Không tìm thấy ngân sách");
        var at = b.DeletedAt; b.DeletedAt = null;
        foreach (var c in await Db.BudgetCategories.IgnoreQueryFilters().Where(c => c.BudgetId == id && c.UserId == cu.Id && c.DeletedAt == at).ToListAsync(ct)) c.DeletedAt = null;
        Db.Audit("budget", id, "restore", b.Name); await Db.SaveChangesAsync(ct);
        return await L.BudgetStatusAsync(await Find(id, ct), await StartDay(ct), ct);
    }

    /// <summary>Copy a ranged (custom/event) budget to the next month. Monthly/weekly budgets repeat automatically.</summary>
    [HttpPost("{id:guid}/copy")]
    public async Task<ActionResult<BudgetDto>> Copy(Guid id, CancellationToken ct)
    {
        var s = await Find(id, ct); if (s.Start is null || s.End is null) throw ApiException.Bad("Ngân sách này tự lặp lại mỗi kỳ, không cần sao chép");
        var c = new Budget { Name = s.Name + " (kỳ sau)", Kind = s.Kind, Amount = s.Amount, Start = s.Start.Value.AddMonths(1), End = s.End.Value.AddMonths(1), TagName = s.TagName, Icon = s.Icon, Color = s.Color };
        foreach (var x in s.Categories) c.Categories.Add(new BudgetCategory { CategoryId = x.CategoryId });
        Db.Budgets.Add(c); await Db.SaveChangesAsync(ct); return Created("", await L.BudgetStatusAsync(await Find(c.Id, ct), await StartDay(ct), ct));
    }
}

// ═════════════════════════ Saving goals ═════════════════════════
[Route("api/goals")]
public class GoalsController(AppDbContext db, Ledger ledger, ICurrentUser cu) : ApiBase(db, ledger)
{
    private IQueryable<SavingGoal> Q => Db.SavingGoals.Include(g => g.Contributions);
    private async Task<SavingGoal> Find(Guid id, CancellationToken ct) => await Q.FirstOrDefaultAsync(g => g.Id == id, ct) ?? throw ApiException.NotFound("Không tìm thấy mục tiêu");
    private static void Validate(GoalInput i) { if (i.Target <= 0) throw ApiException.Bad("Số tiền mục tiêu phải lớn hơn 0"); }

    [HttpGet] public async Task<List<GoalDto>> List(CancellationToken ct) => (await Q.AsNoTracking().OrderByDescending(g => g.Priority).ThenBy(g => g.Deadline).ToListAsync(ct)).Select(Ledger.GoalDtoOf).ToList();
    [HttpGet("{id:guid}")] public async Task<GoalDto> Get(Guid id, CancellationToken ct) => Ledger.GoalDtoOf(await Find(id, ct));

    [HttpPost] public async Task<ActionResult<GoalDto>> Create(GoalInput i, CancellationToken ct)
    {
        Validate(i);
        var g = new SavingGoal { Name = i.Name.Trim(), Target = i.Target, Deadline = i.Deadline, Priority = i.Priority, AccountId = i.AccountId, Icon = i.Icon ?? "target", Color = i.Color ?? "#3f9b86", Notes = i.Notes ?? "" };
        if (i.InitialAmount is > 0) g.Contributions.Add(new GoalContribution { Date = Ledger.Today, Amount = i.InitialAmount.Value, Note = "Số dư ban đầu" });
        Db.SavingGoals.Add(g); Db.Audit("goal", g.Id, "create", g.Name); await Db.SaveChangesAsync(ct); return Created("", Ledger.GoalDtoOf(g));
    }
    [HttpPut("{id:guid}")] public async Task<GoalDto> Update(Guid id, GoalInput i, CancellationToken ct)
    {
        Validate(i); var g = await Find(id, ct); g.Name = i.Name.Trim(); g.Target = i.Target; g.Deadline = i.Deadline; g.Priority = i.Priority; g.AccountId = i.AccountId; g.Icon = i.Icon ?? g.Icon; g.Color = i.Color ?? g.Color; g.Notes = i.Notes ?? "";
        Db.Audit("goal", id, "update", g.Name); await Db.SaveChangesAsync(ct); return Ledger.GoalDtoOf(g);
    }
    [HttpDelete("{id:guid}")] public async Task<IActionResult> Delete(Guid id, CancellationToken ct) { var g = await Find(id, ct); Db.SavingGoals.Remove(g); Db.Audit("goal", id, "delete", g.Name); await Db.SaveChangesAsync(ct); return NoContent(); }

    [HttpPost("{id:guid}/restore")]
    public async Task<GoalDto> Restore(Guid id, CancellationToken ct)
    {
        var g = await Db.SavingGoals.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.Id == id && x.UserId == cu.Id && x.DeletedAt != null, ct) ?? throw ApiException.NotFound("Không tìm thấy mục tiêu");
        var at = g.DeletedAt; g.DeletedAt = null;
        foreach (var c in await Db.GoalContributions.IgnoreQueryFilters().Where(c => c.GoalId == id && c.UserId == cu.Id && c.DeletedAt == at).ToListAsync(ct)) c.DeletedAt = null;
        Db.Audit("goal", id, "restore", g.Name); await Db.SaveChangesAsync(ct);
        return Ledger.GoalDtoOf(await Find(id, ct));
    }

    /// <summary>Positive amount = contribute, negative = withdraw (cannot go below zero).</summary>
    [HttpPost("{id:guid}/contributions")]
    public async Task<GoalDto> Contribute(Guid id, ContributionInput i, CancellationToken ct)
    {
        if (i.Amount == 0) throw ApiException.Bad("Số tiền không được bằng 0");
        var g = await Find(id, ct); if (g.Contributions.Sum(c => c.Amount) + i.Amount < 0) throw ApiException.Bad("Không thể rút nhiều hơn số đã tích lũy");
        g.Contributions.Add(new GoalContribution { Amount = i.Amount, Date = i.Date ?? Ledger.Today, Note = i.Note?.Trim() ?? "" });
        Db.Audit("goal", id, i.Amount > 0 ? "contribute" : "withdraw", $"{g.Name} {i.Amount}"); await Db.SaveChangesAsync(ct); return Ledger.GoalDtoOf(g);
    }
    [HttpDelete("{id:guid}/contributions/{cid:guid}")]
    public async Task<GoalDto> DeleteContribution(Guid id, Guid cid, CancellationToken ct)
    {
        var g = await Find(id, ct); var c = g.Contributions.FirstOrDefault(x => x.Id == cid) ?? throw ApiException.NotFound();
        if (g.Contributions.Sum(x => x.Amount) - c.Amount < 0) throw ApiException.Bad("Xóa khoản này sẽ làm số dư mục tiêu âm");
        g.Contributions.Remove(c); Db.GoalContributions.Remove(c); await Db.SaveChangesAsync(ct); return Ledger.GoalDtoOf(g);
    }
}

// ═════════════════════════ Recurring ═════════════════════════
public static class RecurringService
{
    /// <summary>Creates transactions for auto-create rules that are due. Idempotent per (rule, date).</summary>
    public static async Task<int> ProcessAsync(AppDbContext db, CancellationToken ct)
    {
        var today = Ledger.Today; var created = 0;
        var due = await db.RecurringTransactions.Where(r => r.Active && r.AutoCreate && r.NextDate <= today).ToListAsync(ct);
        foreach (var r in due)
        {
            var acc = await db.Accounts.FirstOrDefaultAsync(a => a.Id == r.AccountId && a.UserId == r.UserId, ct);
            if (acc is null || acc.Status != AccountStatus.Active) continue;
            for (var guard = 0; r.NextDate <= today && (r.EndDate is null || r.NextDate <= r.EndDate) && guard < 60; guard++)
            {
                var date = r.NextDate;
                if (!await db.Transactions.AnyAsync(t => t.RecurringId == r.Id && t.Date == date, ct))
                { db.Transactions.Add(new Transaction { UserId = r.UserId, Type = r.Type, Amount = r.Amount, CategoryId = r.CategoryId, AccountId = r.AccountId, Date = date, Time = new TimeOnly(8, 0), Note = r.Name, RecurringId = r.Id }); created++; }
                r.NextDate = Finance.Next(date, r.Frequency, r.Every);
            }
        }
        if (due.Count > 0) await db.SaveChangesAsync(ct);
        return created;
    }
}

[Route("api/recurring")]
public class RecurringController(AppDbContext db, Ledger ledger, ICurrentUser cu) : ApiBase(db, ledger)
{
    private static RecurringDto Map(RecurringTransaction r) => new(r.Id, r.Name, r.Type, r.Amount, r.CategoryId, r.AccountId, r.Frequency, r.Every, r.StartDate, r.EndDate, r.NextDate, r.ReminderDays, r.AutoCreate, r.Active);
    private async Task<RecurringTransaction> Find(Guid id, CancellationToken ct) => await Db.RecurringTransactions.FirstOrDefaultAsync(r => r.Id == id, ct) ?? throw ApiException.NotFound("Không tìm thấy giao dịch định kỳ");
    private async Task Validate(RecurringInput i, CancellationToken ct)
    {
        if (i.Type == TxnType.Transfer) throw ApiException.Bad("Giao dịch định kỳ chỉ hỗ trợ thu hoặc chi");
        if (i.Amount <= 0) throw ApiException.Bad("Số tiền phải lớn hơn 0");
        if (i.EndDate is { } e && e < i.StartDate) throw ApiException.Bad("Ngày kết thúc phải sau ngày bắt đầu");
        if (!await Db.Accounts.AnyAsync(a => a.Id == i.AccountId, ct)) throw ApiException.Bad("Tài khoản không tồn tại");
    }

    [HttpGet] public async Task<List<RecurringDto>> List(CancellationToken ct) => (await Db.RecurringTransactions.AsNoTracking().OrderBy(r => r.NextDate).ToListAsync(ct)).Select(Map).ToList();

    [HttpPost] public async Task<ActionResult<RecurringDto>> Create(RecurringInput i, CancellationToken ct)
    {
        await Validate(i, ct);
        var r = new RecurringTransaction { Name = i.Name.Trim(), Type = i.Type, Amount = i.Amount, CategoryId = i.CategoryId, AccountId = i.AccountId, Frequency = i.Frequency, Every = i.Every, StartDate = i.StartDate, EndDate = i.EndDate, NextDate = i.StartDate, ReminderDays = i.ReminderDays, AutoCreate = i.AutoCreate };
        Db.RecurringTransactions.Add(r); Db.Audit("recurring", r.Id, "create", r.Name); await Db.SaveChangesAsync(ct);
        await RecurringService.ProcessAsync(Db, ct); return Created("", Map(await Find(r.Id, ct)));
    }
    [HttpPut("{id:guid}")] public async Task<RecurringDto> Update(Guid id, RecurringInput i, CancellationToken ct)
    {
        await Validate(i, ct); var r = await Find(id, ct);
        r.Name = i.Name.Trim(); r.Type = i.Type; r.Amount = i.Amount; r.CategoryId = i.CategoryId; r.AccountId = i.AccountId; r.Frequency = i.Frequency; r.Every = i.Every; r.StartDate = i.StartDate; r.EndDate = i.EndDate;
        r.NextDate = i.StartDate; r.ReminderDays = i.ReminderDays; r.AutoCreate = i.AutoCreate; r.Active = i.Active ?? r.Active; Db.Audit("recurring", id, "update", r.Name); await Db.SaveChangesAsync(ct); return Map(r);
    }
    [HttpDelete("{id:guid}")] public async Task<IActionResult> Delete(Guid id, CancellationToken ct) { var r = await Find(id, ct); Db.RecurringTransactions.Remove(r); await Db.SaveChangesAsync(ct); return NoContent(); }

    [HttpPost("{id:guid}/restore")]
    public async Task<RecurringDto> Restore(Guid id, CancellationToken ct)
    {
        var r = await Db.RecurringTransactions.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.Id == id && x.UserId == cu.Id && x.DeletedAt != null, ct) ?? throw ApiException.NotFound("Không tìm thấy giao dịch định kỳ");
        r.DeletedAt = null; Db.Audit("recurring", id, "restore", r.Name); await Db.SaveChangesAsync(ct); return Map(await Find(id, ct));
    }


    /// <summary>Records the due occurrence. With <c>Txn</c> the user-edited transaction is stored as is (linked to this recurring); otherwise one is built from the template.</summary>
    [HttpPost("{id:guid}/confirm")]
    public async Task<TxnDto> Confirm(Guid id, ConfirmRecurringRequest? body, CancellationToken ct)
    {
        var r = await Find(id, ct); Transaction t;
        if (body?.Txn is { } i)
        {
            if (i.Type == TxnType.Transfer) throw ApiException.Bad("Giao dịch định kỳ không thể là chuyển khoản");
            await L.ValidateAsync(i, ct); t = new Transaction(); await L.ApplyAsync(t, i, ct); t.RecurringId = r.Id;
        }
        else
        {
            var amount = body?.Amount ?? r.Amount; if (amount <= 0) throw ApiException.Bad("Số tiền phải lớn hơn 0");
            t = new Transaction { Type = r.Type, Amount = amount, CategoryId = r.CategoryId, AccountId = r.AccountId, Date = r.NextDate <= Ledger.Today ? r.NextDate : Ledger.Today, Time = TimeOnly.FromDateTime(DateTime.UtcNow.AddHours(7)), Note = r.Name, RecurringId = r.Id };
        }
        Db.Transactions.Add(t); r.NextDate = Finance.Next(r.NextDate, r.Frequency, r.Every); Db.Audit("recurring", id, "confirm", r.Name); await Db.SaveChangesAsync(ct);
        return Ledger.ToDto(await L.TxnQuery().FirstAsync(x => x.Id == t.Id, ct));
    }
    [HttpPost("{id:guid}/skip")] public async Task<RecurringDto> Skip(Guid id, CancellationToken ct) { var r = await Find(id, ct); r.NextDate = Finance.Next(r.NextDate, r.Frequency, r.Every); await Db.SaveChangesAsync(ct); return Map(r); }
    [HttpPost("process")] public async Task<object> Process(CancellationToken ct) => new { created = await RecurringService.ProcessAsync(Db, ct) };
}

// ═════════════════════════ Debts ═════════════════════════
[Route("api/debts")]
public class DebtsController(AppDbContext db, Ledger ledger, ICurrentUser cu) : ApiBase(db, ledger)
{
    private IQueryable<Debt> Q => Db.Debts.Include(d => d.Payments);
    private async Task<Debt> Find(Guid id, CancellationToken ct) => await Q.FirstOrDefaultAsync(d => d.Id == id, ct) ?? throw ApiException.NotFound("Không tìm thấy khoản nợ");
    private static void Validate(DebtInput i) { if (i.Principal <= 0 || i.MonthlyPayment <= 0) throw ApiException.Bad("Số tiền gốc và khoản trả hằng tháng phải lớn hơn 0"); }

    [HttpGet] public async Task<List<DebtDto>> List(CancellationToken ct) => (await Q.AsNoTracking().Where(d => !d.Archived).OrderBy(d => d.CreatedAt).ToListAsync(ct)).Select(Ledger.DebtDtoOf).ToList();
    [HttpGet("{id:guid}")] public async Task<DebtDto> Get(Guid id, CancellationToken ct) => Ledger.DebtDtoOf(await Find(id, ct));

    [HttpPost] public async Task<ActionResult<DebtDto>> Create(DebtInput i, CancellationToken ct)
    {
        Validate(i); var d = new Debt { Name = i.Name.Trim(), Kind = i.Kind, Lender = i.Lender?.Trim() ?? "", Principal = i.Principal, InterestRate = i.InterestRate, StartDate = i.StartDate, MonthlyPayment = i.MonthlyPayment, TermMonths = i.TermMonths };
        Db.Debts.Add(d); Db.Audit("debt", d.Id, "create", d.Name); await Db.SaveChangesAsync(ct); return Created("", Ledger.DebtDtoOf(d));
    }
    [HttpPut("{id:guid}")] public async Task<DebtDto> Update(Guid id, DebtInput i, CancellationToken ct)
    {
        Validate(i); var d = await Find(id, ct); d.Name = i.Name.Trim(); d.Kind = i.Kind; d.Lender = i.Lender?.Trim() ?? ""; d.Principal = i.Principal; d.InterestRate = i.InterestRate; d.StartDate = i.StartDate; d.MonthlyPayment = i.MonthlyPayment; d.TermMonths = i.TermMonths;
        Db.Audit("debt", id, "update", d.Name); await Db.SaveChangesAsync(ct); return Ledger.DebtDtoOf(d);
    }
    [HttpDelete("{id:guid}")] public async Task<IActionResult> Delete(Guid id, CancellationToken ct) { var d = await Find(id, ct); Db.Debts.Remove(d); Db.Audit("debt", id, "delete", d.Name); await Db.SaveChangesAsync(ct); return NoContent(); }

    [HttpPost("{id:guid}/restore")]
    public async Task<DebtDto> Restore(Guid id, CancellationToken ct)
    {
        var d = await Db.Debts.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.Id == id && x.UserId == cu.Id && x.DeletedAt != null, ct) ?? throw ApiException.NotFound("Không tìm thấy khoản nợ");
        var at = d.DeletedAt; d.DeletedAt = null;
        foreach (var p in await Db.DebtPayments.IgnoreQueryFilters().Where(p => p.DebtId == id && p.UserId == cu.Id && p.DeletedAt == at).ToListAsync(ct)) p.DeletedAt = null;
        Db.Audit("debt", id, "restore", d.Name); await Db.SaveChangesAsync(ct); return Ledger.DebtDtoOf(await Find(id, ct));
    }


    [HttpGet("{id:guid}/schedule")]
    public async Task<List<ScheduleRow>> Schedule(Guid id, CancellationToken ct)
    {
        var d = await Find(id, ct); var dto = Ledger.DebtDtoOf(d);
        return Finance.Schedule(dto.Remaining, d.InterestRate, d.MonthlyPayment, dto.NextDue ?? Ledger.Today);
    }

    /// <summary>Records the payment (principal/interest split) and the matching expense transaction atomically.</summary>
    [HttpPost("{id:guid}/payments")]
    public async Task<DebtDto> Pay(Guid id, PayDebtRequest r, CancellationToken ct)
    {
        if (r.Amount <= 0) throw ApiException.Bad("Số tiền phải lớn hơn 0");
        var d = await Find(id, ct); var rem = Ledger.DebtRemaining(d); if (rem <= 0) throw ApiException.Conflict("Khoản nợ đã trả xong");
        var acc = await Db.Accounts.FirstOrDefaultAsync(a => a.Id == r.AccountId, ct) ?? throw ApiException.Bad("Tài khoản không tồn tại");
        if (acc.Status != AccountStatus.Active) throw ApiException.Bad("Tài khoản đã lưu trữ");
        var interest = Math.Min(r.Amount, Math.Round(rem * d.InterestRate / 100 / 12, 0)); var principal = Math.Min(rem, r.Amount - interest);
        var date = r.Date ?? Ledger.Today; var fin = await Db.Categories.FirstOrDefaultAsync(c => c.Kind == CategoryKind.Expense && c.Name == "Tài chính" && c.ParentId == null, ct);
        var t = new Transaction { Type = TxnType.Expense, Amount = r.Amount, CategoryId = fin?.Id, AccountId = r.AccountId, Date = date, Time = TimeOnly.FromDateTime(DateTime.UtcNow.AddHours(7)), Note = $"Trả nợ: {d.Name}", Merchant = d.Lender, DebtId = d.Id };
        Db.Transactions.Add(t); d.Payments.Add(new DebtPayment { Date = date, Amount = r.Amount, PrincipalPart = principal, InterestPart = interest, TransactionId = t.Id });
        Db.Audit("debt", id, "payment", $"{d.Name} {r.Amount}"); await Db.SaveChangesAsync(ct); return Ledger.DebtDtoOf(d);
    }
}
