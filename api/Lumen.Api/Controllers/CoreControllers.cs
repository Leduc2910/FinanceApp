using Lumen.Api.Data;
using Lumen.Api.Domain;
using Lumen.Api.Dtos;
using Lumen.Api.Infrastructure;
using Lumen.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Lumen.Api.Controllers;

[ApiController, Authorize]
public abstract class ApiBase(AppDbContext db, Ledger ledger) : ControllerBase
{
    protected AppDbContext Db => db;
    protected Ledger L => ledger;
    protected static async Task<decimal> SumAsync(IQueryable<decimal> q, CancellationToken ct) => (decimal)await q.SumAsync(x => (double)x, ct);
}

// ═════════════════════════ Accounts ═════════════════════════
[Route("api/accounts")]
public class AccountsController(AppDbContext db, Ledger ledger) : ApiBase(db, ledger)
{
    private static AccountDto Map(Account a, decimal bal) => new(a.Id, a.Name, a.Type, a.InitialBalance, bal, a.Currency, a.Icon, a.Color, a.Description, a.CreatedAt, a.Status);
    private async Task<Account> Find(Guid id, CancellationToken ct) => await Db.Accounts.FirstOrDefaultAsync(a => a.Id == id, ct) ?? throw ApiException.NotFound("Không tìm thấy tài khoản");

    [HttpGet]
    public async Task<List<AccountDto>> List([FromQuery] bool includeArchived = false, CancellationToken ct = default)
    {
        var bal = await L.BalancesAsync(null, ct);
        var q = Db.Accounts.AsNoTracking().AsQueryable(); if (!includeArchived) q = q.Where(a => a.Status == AccountStatus.Active);
        return (await q.OrderBy(a => a.CreatedAt).ThenBy(a => a.Name).ToListAsync(ct)).Select(a => Map(a, bal.GetValueOrDefault(a.Id))).ToList();
    }

    /// <summary>Balances of every non-deleted account (archived included) as of each requested date (max 24).</summary>
    [HttpGet("balance-series")]
    public async Task<Dictionary<string, Dictionary<Guid, decimal>>> BalanceSeries([FromQuery] string? dates, CancellationToken ct)
    {
        var parts = (dates ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Distinct().ToList();
        if (parts.Count == 0) throw ApiException.Bad("Thiếu danh sách ngày"); if (parts.Count > 24) throw ApiException.Bad("Tối đa 24 ngày");
        var res = new Dictionary<string, Dictionary<Guid, decimal>>();
        foreach (var p in parts)
        {
            if (!DateOnly.TryParseExact(p, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var d)) throw ApiException.Bad($"Ngày không hợp lệ: {p}");
            res[p] = await L.BalancesAsync(d, ct);
        }
        return res;
    }

    [HttpGet("{id:guid}")]
    public async Task<AccountDto> Get(Guid id, CancellationToken ct) { var a = await Find(id, ct); return Map(a, (await L.BalancesAsync(null, ct)).GetValueOrDefault(id)); }

    [HttpPost]
    public async Task<ActionResult<AccountDto>> Create(AccountInput i, CancellationToken ct)
    {
        var a = new Account { Name = i.Name.Trim(), Type = i.Type, InitialBalance = i.InitialBalance, Currency = (i.Currency ?? "VND").ToUpperInvariant(), Icon = i.Icon ?? "wallet", Color = i.Color ?? "#3f6bd0", Description = i.Description ?? "" };
        Db.Accounts.Add(a); Db.Audit("account", a.Id, "create", a.Name); await Db.SaveChangesAsync(ct);
        return CreatedAtAction(nameof(Get), new { id = a.Id }, Map(a, a.InitialBalance));
    }

    /// <summary>Initial balance is not editable after creation — use /adjust so history is preserved.</summary>
    [HttpPut("{id:guid}")]
    public async Task<AccountDto> Update(Guid id, AccountInput i, CancellationToken ct)
    {
        var a = await Find(id, ct); a.Name = i.Name.Trim(); a.Type = i.Type; a.Icon = i.Icon ?? a.Icon; a.Color = i.Color ?? a.Color; a.Description = i.Description ?? a.Description;
        Db.Audit("account", a.Id, "update", a.Name); await Db.SaveChangesAsync(ct);
        return Map(a, (await L.BalancesAsync(null, ct)).GetValueOrDefault(id));
    }

    [HttpPost("{id:guid}/archive")] public Task<IActionResult> Archive(Guid id, CancellationToken ct) => SetStatus(id, AccountStatus.Archived, ct);
    [HttpPost("{id:guid}/restore")] public Task<IActionResult> Restore(Guid id, CancellationToken ct) => SetStatus(id, AccountStatus.Active, ct);
    private async Task<IActionResult> SetStatus(Guid id, AccountStatus s, CancellationToken ct) { var a = await Find(id, ct); a.Status = s; Db.Audit("account", id, s.ToString().ToLower(), a.Name); await Db.SaveChangesAsync(ct); return NoContent(); }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        var a = await Find(id, ct);
        if (await Db.Transactions.AnyAsync(t => t.AccountId == id || t.ToAccountId == id, ct)) throw ApiException.Conflict("Tài khoản đã có giao dịch — hãy lưu trữ thay vì xóa");
        Db.Accounts.Remove(a); Db.Audit("account", id, "delete", a.Name); await Db.SaveChangesAsync(ct); return NoContent();
    }

    [HttpPost("{id:guid}/adjust")]
    public async Task<AdjustmentDto?> Adjust(Guid id, AdjustRequest r, CancellationToken ct)
    {
        var a = await Find(id, ct); var before = (await L.BalancesAsync(null, ct)).GetValueOrDefault(id); var delta = r.NewBalance - before;
        if (delta == 0) return null;
        var adj = new BalanceAdjustment { AccountId = id, Delta = delta, Before = before, After = r.NewBalance, Note = r.Note?.Trim() ?? "", Date = Ledger.Today };
        Db.BalanceAdjustments.Add(adj); Db.Audit("account", id, "adjust", $"{a.Name}: {before} → {r.NewBalance}"); await Db.SaveChangesAsync(ct);
        return new AdjustmentDto(adj.Id, id, delta, before, r.NewBalance, adj.Note, adj.Date, adj.CreatedAt);
    }

    /// <summary>All balance adjustments of the user in one call (the web client loads them together with the accounts).</summary>
    [HttpGet("adjustments")]
    public async Task<List<AdjustmentDto>> AllAdjustments(CancellationToken ct) =>
        await Db.BalanceAdjustments.AsNoTracking().OrderByDescending(a => a.CreatedAt).Select(a => new AdjustmentDto(a.Id, a.AccountId, a.Delta, a.Before, a.After, a.Note, a.Date, a.CreatedAt)).ToListAsync(ct);

    [HttpGet("{id:guid}/adjustments")]
    public async Task<List<AdjustmentDto>> Adjustments(Guid id, CancellationToken ct) =>
        await Db.BalanceAdjustments.AsNoTracking().Where(a => a.AccountId == id).OrderByDescending(a => a.CreatedAt).Select(a => new AdjustmentDto(a.Id, a.AccountId, a.Delta, a.Before, a.After, a.Note, a.Date, a.CreatedAt)).ToListAsync(ct);
}

// ═════════════════════════ Categories ═════════════════════════
[Route("api/categories")]
public class CategoriesController(AppDbContext db, Ledger ledger) : ApiBase(db, ledger)
{
    private static CategoryDto Map(Category c) => new(c.Id, c.Name, c.Kind, c.Icon, c.Color, c.ParentId, c.IsHidden, c.IsDefault, c.SortOrder);
    private async Task<Category> Find(Guid id, CancellationToken ct) => await Db.Categories.FirstOrDefaultAsync(c => c.Id == id, ct) ?? throw ApiException.NotFound("Không tìm thấy danh mục");

    [HttpGet]
    public async Task<List<CategoryDto>> List([FromQuery] CategoryKind? kind, [FromQuery] bool includeHidden = true, CancellationToken ct = default)
    {
        var q = Db.Categories.AsNoTracking().AsQueryable();
        if (kind is { } k) q = q.Where(c => c.Kind == k); if (!includeHidden) q = q.Where(c => !c.IsHidden);
        return (await q.OrderBy(c => c.Kind).ThenBy(c => c.SortOrder).ThenBy(c => c.CreatedAt).ThenBy(c => c.Name).ToListAsync(ct)).Select(Map).ToList();
    }

    private async Task CheckParent(Guid? parentId, CategoryKind kind, Guid? selfId, CancellationToken ct)
    {
        if (parentId is null) return;
        if (parentId == selfId) throw ApiException.Bad("Danh mục không thể là cha của chính nó");
        var p = await Db.Categories.AsNoTracking().FirstOrDefaultAsync(c => c.Id == parentId, ct) ?? throw ApiException.Bad("Danh mục cha không tồn tại");
        if (p.Kind != kind) throw ApiException.Bad("Danh mục cha phải cùng loại thu/chi");
        if (p.ParentId is not null) throw ApiException.Bad("Chỉ hỗ trợ 2 cấp danh mục");
        if (selfId is { } s && await Db.Categories.AnyAsync(c => c.ParentId == s, ct)) throw ApiException.Bad("Danh mục đang có danh mục con nên không thể trở thành danh mục con");
    }

    [HttpPost]
    public async Task<ActionResult<CategoryDto>> Create(CategoryInput i, CancellationToken ct)
    {
        await CheckParent(i.ParentId, i.Kind, null, ct);
        var c = new Category { Name = i.Name.Trim(), Kind = i.Kind, Icon = i.Icon ?? "dots", Color = i.Color ?? "#8a8f9a", ParentId = i.ParentId, IsHidden = i.Hidden };
        c.SortOrder = (await Db.Categories.Where(x => x.Kind == i.Kind).MaxAsync(x => (int?)x.SortOrder, ct) ?? 0) + 1; // new categories go last
        Db.Categories.Add(c); Db.Audit("category", c.Id, "create", c.Name); await Db.SaveChangesAsync(ct); return Created("", Map(c));
    }

    [HttpPut("{id:guid}")]
    public async Task<CategoryDto> Update(Guid id, CategoryInput i, CancellationToken ct)
    {
        var c = await Find(id, ct); if (i.Kind != c.Kind) throw ApiException.Bad("Không thể đổi loại thu/chi của danh mục");
        await CheckParent(i.ParentId, c.Kind, id, ct);
        c.Name = i.Name.Trim(); c.Icon = i.Icon ?? c.Icon; c.Color = i.Color ?? c.Color; c.ParentId = i.ParentId; c.IsHidden = i.Hidden;
        Db.Audit("category", id, "update", c.Name); await Db.SaveChangesAsync(ct); return Map(c);
    }

    /// <summary>Sets the display order of a sibling group: ids must share kind and parent; position in the list becomes the order.</summary>
    [HttpPut("reorder")]
    public async Task<IActionResult> Reorder(CategoryReorderInput i, CancellationToken ct)
    {
        var ids = i.Ids.Distinct().ToList();
        var cats = await Db.Categories.Where(c => ids.Contains(c.Id)).ToListAsync(ct);
        if (cats.Count != ids.Count) throw ApiException.NotFound("Không tìm thấy danh mục");
        if (cats.Select(c => (c.Kind, c.ParentId)).Distinct().Count() > 1) throw ApiException.Bad("Chỉ sắp xếp các danh mục cùng loại và cùng cấp");
        for (var n = 0; n < ids.Count; n++) cats.First(c => c.Id == ids[n]).SortOrder = n + 1;
        await Db.SaveChangesAsync(ct); return NoContent();
    }

    /// <summary>Deleting moves its transactions (and children) to <paramref name="moveTo"/> or leaves them uncategorized.</summary>
    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, [FromQuery] Guid? moveTo, CancellationToken ct)
    {
        var c = await Find(id, ct); if (c.IsDefault) throw ApiException.Conflict("Không thể xóa danh mục mặc định — hãy ẩn nó");
        var ids = await L.WithDescendantsAsync([id], ct);
        if (moveTo is { } m)
        {
            var target = await Db.Categories.AsNoTracking().FirstOrDefaultAsync(x => x.Id == m, ct) ?? throw ApiException.Bad("Danh mục đích không tồn tại");
            if (ids.Contains(m) || target.Kind != c.Kind) throw ApiException.Bad("Danh mục đích không hợp lệ");
        }
        foreach (var t in await Db.Transactions.Where(t => t.CategoryId != null && ids.Contains(t.CategoryId.Value)).ToListAsync(ct)) t.CategoryId = moveTo;
        foreach (var r in await Db.RecurringTransactions.Where(t => t.CategoryId != null && ids.Contains(t.CategoryId.Value)).ToListAsync(ct)) r.CategoryId = moveTo;
        Db.BudgetCategories.RemoveRange(await Db.BudgetCategories.Where(b => ids.Contains(b.CategoryId)).ToListAsync(ct));
        Db.Categories.RemoveRange(await Db.Categories.Where(x => ids.Contains(x.Id)).ToListAsync(ct));
        Db.Audit("category", id, "delete", c.Name); await Db.SaveChangesAsync(ct); return NoContent();
    }
}

// ═════════════════════════ Transactions ═════════════════════════
[Route("api/transactions")]
public class TransactionsController(AppDbContext db, Ledger ledger, ICurrentUser cu, IConfiguration cfg) : ApiBase(db, ledger)
{
    private async Task<Transaction> Find(Guid id, CancellationToken ct) =>
        await Db.Transactions.Include(t => t.Tags).ThenInclude(x => x.Tag).Include(t => t.Attachments).FirstOrDefaultAsync(t => t.Id == id, ct) ?? throw ApiException.NotFound("Không tìm thấy giao dịch");

    [HttpGet]
    public async Task<PagedResult<TxnDto>> List([FromQuery] string? q, [FromQuery] TxnType? type, [FromQuery] Guid? accountId, [FromQuery] Guid? categoryId, [FromQuery] DateOnly? from, [FromQuery] DateOnly? to,
        [FromQuery] decimal? min, [FromQuery] decimal? max, [FromQuery] string? tag, [FromQuery] string sort = "new", [FromQuery] int page = 1, [FromQuery] int pageSize = 30, [FromQuery] Guid? recurringId = null, [FromQuery] Guid? debtId = null, CancellationToken ct = default)
    {
        page = Math.Max(1, page); pageSize = Math.Clamp(pageSize, 1, 5000);
        var query = Db.Transactions.AsNoTracking().AsQueryable();
        if (type is { } ty) query = query.Where(t => t.Type == ty);
        if (accountId is { } a) query = query.Where(t => t.AccountId == a || t.ToAccountId == a);
        if (categoryId is { } c) { var ids = await L.WithDescendantsAsync([c], ct); query = query.Where(t => t.CategoryId != null && ids.Contains(t.CategoryId.Value)); }
        if (from is { } f) query = query.Where(t => t.Date >= f); if (to is { } tt) query = query.Where(t => t.Date <= tt);
        if (min is { } mn) query = query.Where(t => t.Amount >= mn); if (max is { } mx) query = query.Where(t => t.Amount <= mx);
        if (!string.IsNullOrWhiteSpace(tag)) { var tg = tag.Trim().ToLowerInvariant(); query = query.Where(t => t.Tags.Any(l => l.Tag!.Name == tg)); }
        if (recurringId is { } rid) query = query.Where(t => t.RecurringId == rid); if (debtId is { } did) query = query.Where(t => t.DebtId == did);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var s = q.Trim(); var like = $"%{s}%"; bool Has(string n) => n.Contains(s, StringComparison.OrdinalIgnoreCase);
            var cats = await Db.Categories.AsNoTracking().Select(c => new { c.Id, c.Name, c.ParentId }).ToListAsync(ct); var hit = cats.Where(c => Has(c.Name)).Select(c => c.Id).ToHashSet();
            var catIds = cats.Where(c => hit.Contains(c.Id) || (c.ParentId is { } p && hit.Contains(p))).Select(c => c.Id).ToList();
            var accIds = (await Db.Accounts.AsNoTracking().Select(x => new { x.Id, x.Name }).ToListAsync(ct)).Where(x => Has(x.Name)).Select(x => x.Id).ToList();
            var tagIds = (await Db.Tags.AsNoTracking().Select(x => new { x.Id, x.Name }).ToListAsync(ct)).Where(x => Has(x.Name)).Select(x => x.Id).ToList();
            decimal? amt = decimal.TryParse(s.Replace(".", "").Replace(",", "").Replace(" ", ""), System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out var av) ? av : null;
            query = query.Where(t => EF.Functions.Like(t.Merchant, like) || EF.Functions.Like(t.Note, like) || (t.CategoryId != null && catIds.Contains(t.CategoryId.Value)) || accIds.Contains(t.AccountId) || (t.ToAccountId != null && accIds.Contains(t.ToAccountId.Value))
                || t.Tags.Any(l => tagIds.Contains(l.TagId)) || (amt != null && t.Amount == amt));
        }

        var total = await query.CountAsync(ct);
        var inc = await SumAsync(query.Where(t => t.Type == TxnType.Income).Select(t => t.Amount), ct);
        var exp = await SumAsync(query.Where(t => t.Type == TxnType.Expense).Select(t => t.Amount), ct);
        query = sort switch
        {
            "old" => query.OrderBy(t => t.Date).ThenBy(t => t.Time), "big" => query.OrderByDescending(t => t.Amount), "small" => query.OrderBy(t => t.Amount),
            _ => query.OrderByDescending(t => t.Date).ThenByDescending(t => t.Time),
        };
        query = ((IOrderedQueryable<Transaction>)query).ThenBy(t => t.Id); // total order: parallel page fetches must never overlap or skip rows
        var items = await query.Include(t => t.Tags).ThenInclude(x => x.Tag).Include(t => t.Attachments).Skip((page - 1) * pageSize).Take(pageSize).AsSplitQuery().ToListAsync(ct);
        return new PagedResult<TxnDto>(items.Select(Ledger.ToDto).ToList(), total, page, pageSize, inc, exp);
    }

    /// <summary>Autocomplete/suggestion data aggregated in SQL: merchant, category and tag habits plus per-category usage counts.</summary>
    [HttpGet("habits")]
    public async Task<HabitsDto> Habits(CancellationToken ct)
    {
        var nt = Db.Transactions.AsNoTracking().Where(t => t.Type != TxnType.Transfer);
        var merchants = (await nt.Where(t => t.Merchant != "").GroupBy(t => new { t.Merchant, t.Type, t.CategoryId, t.AccountId }).Select(g => new { g.Key.Merchant, g.Key.Type, g.Key.CategoryId, g.Key.AccountId, C = g.Count() }).OrderByDescending(m => m.C).Take(1500).ToListAsync(ct))
            .Select(m => new HabitMerchant(m.Merchant, m.Type, m.CategoryId, m.AccountId, m.C)).ToList();
        var cats = await nt.Where(t => t.CategoryId != null).GroupBy(t => new { t.Type, t.CategoryId, t.AccountId }).Select(g => new HabitCategory(g.Key.Type, g.Key.CategoryId, g.Key.AccountId, g.Count())).ToListAsync(ct);
        var tags = await Db.TransactionTags.AsNoTracking().Where(l => Db.Transactions.Any(t => t.Id == l.TransactionId)).Select(l => l.Tag!.Name).Distinct().OrderBy(n => n).ToListAsync(ct);
        var usage = await Db.Transactions.AsNoTracking().Where(t => t.CategoryId != null).GroupBy(t => t.CategoryId!.Value).Select(g => new { Id = g.Key, C = g.Count() }).ToListAsync(ct);
        return new HabitsDto(merchants, cats, tags, usage.ToDictionary(x => x.Id, x => x.C));
    }

    [HttpGet("{id:guid}")] public async Task<TxnDto> Get(Guid id, CancellationToken ct) => Ledger.ToDto(await Find(id, ct));

    [HttpPost]
    public async Task<ActionResult<TxnDto>> Create(TxnInput i, CancellationToken ct)
    {
        await L.ValidateAsync(i, ct);
        var t = new Transaction(); await L.ApplyAsync(t, i, ct); Db.Transactions.Add(t); Db.Audit("transaction", t.Id, "create", $"{i.Type} {i.Amount}");
        await Db.SaveChangesAsync(ct); return CreatedAtAction(nameof(Get), new { id = t.Id }, Ledger.ToDto(await Find(t.Id, ct)));
    }

    [HttpPut("{id:guid}")]
    public async Task<TxnDto> Update(Guid id, TxnInput i, CancellationToken ct)
    {
        var t = await Find(id, ct); await L.ValidateAsync(i, ct); await L.ApplyAsync(t, i, ct); Db.Audit("transaction", id, "update", $"{i.Type} {i.Amount}");
        await Db.SaveChangesAsync(ct); return Ledger.ToDto(await Find(id, ct));
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        var t = await Find(id, ct); Db.Transactions.Remove(t); Db.Audit("transaction", id, "delete", $"{t.Type} {t.Amount}"); await Db.SaveChangesAsync(ct); return NoContent();
    }

    /// <summary>Undo a soft delete.</summary>
    [HttpPost("{id:guid}/restore")]
    public async Task<TxnDto> Restore(Guid id, CancellationToken ct)
    {
        var t = await Db.Transactions.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.Id == id && x.UserId == cu.Id && x.DeletedAt != null, ct) ?? throw ApiException.NotFound("Không có giao dịch để khôi phục");
        t.DeletedAt = null; Db.Audit("transaction", id, "restore", $"{t.Type} {t.Amount}"); await Db.SaveChangesAsync(ct); return Ledger.ToDto(await Find(id, ct));
    }

    [HttpPost("{id:guid}/duplicate")]
    public async Task<ActionResult<TxnDto>> Duplicate(Guid id, CancellationToken ct)
    {
        var s = await Find(id, ct);
        var input = new TxnInput(s.Type, s.Amount, s.CategoryId, s.AccountId, s.ToAccountId, Ledger.Today, TimeOnly.FromDateTime(DateTime.UtcNow.AddHours(7)), s.Note, s.Merchant, s.Location, s.Tags.Select(x => x.Tag!.Name).ToList());
        return await Create(input, ct);
    }

    [HttpPost("bulk-delete")]
    public async Task<object> BulkDelete(BulkIdsRequest r, CancellationToken ct)
    {
        var items = await Db.Transactions.Where(t => r.Ids.Contains(t.Id)).ToListAsync(ct); Db.Transactions.RemoveRange(items);
        Db.Audit("transaction", Guid.Empty, "bulk-delete", $"{items.Count} items"); await Db.SaveChangesAsync(ct); return new { deleted = items.Count, ids = items.Select(i => i.Id) };
    }

    [HttpPost("bulk-category")]
    public async Task<object> BulkCategory(BulkCategoryRequest r, CancellationToken ct)
    {
        Category? cat = r.CategoryId is { } cid ? await Db.Categories.FirstOrDefaultAsync(c => c.Id == cid, ct) ?? throw ApiException.Bad("Danh mục không tồn tại") : null;
        var want = cat?.Kind; var n = 0;
        foreach (var t in await Db.Transactions.Where(t => r.Ids.Contains(t.Id) && t.Type != TxnType.Transfer).ToListAsync(ct))
        { if (cat is not null && (t.Type == TxnType.Income ? CategoryKind.Income : CategoryKind.Expense) != want) continue; t.CategoryId = cat?.Id; n++; }
        await Db.SaveChangesAsync(ct); return new { updated = n };
    }

    [HttpPost("import")]
    public async Task<ImportResult> Import(ImportRequest r, CancellationToken ct)
    {
        var errors = new List<string>(); var ok = new List<(Transaction t, TxnInput i)>(); var skipped = 0;
        var existing = r.SkipDuplicates ? (await Db.Transactions.AsNoTracking().Select(t => new { t.Date, t.Amount, t.AccountId, t.Type }).ToListAsync(ct)).Select(t => (t.Date, t.Amount, t.AccountId, t.Type)).ToHashSet() : [];
        for (var n = 0; n < r.Items.Count; n++)
        {
            var i = r.Items[n];
            try { await L.ValidateAsync(i, ct); } catch (ApiException e) { errors.Add($"Dòng {n + 1}: {e.Detail ?? e.Title}"); continue; }
            var key = (i.Date, i.Amount, i.AccountId, i.Type);
            if (r.SkipDuplicates && !existing.Add(key)) { skipped++; continue; }
            var t = new Transaction(); await L.ApplyAsync(t, i, ct); Db.Transactions.Add(t); ok.Add((t, i));
        }
        Db.Audit("transaction", Guid.Empty, "import", $"{ok.Count} imported"); await Db.SaveChangesAsync(ct);
        return new ImportResult(ok.Count, skipped, errors);
    }

    // ───── attachments ─────
    private static readonly HashSet<string> AllowedTypes = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

    [HttpPost("{id:guid}/attachments"), RequestSizeLimit(6_000_000)]
    public async Task<AttachmentDto> Upload(Guid id, IFormFile file, CancellationToken ct)
    {
        var t = await Find(id, ct);
        if (file.Length is 0 or > 5_000_000) throw ApiException.Bad("Tệp phải nhỏ hơn 5MB");
        if (!AllowedTypes.Contains(file.ContentType)) throw ApiException.Bad("Chỉ hỗ trợ ảnh JPG/PNG/WEBP hoặc PDF");
        var dir = Path.Combine(cfg["Storage:Path"] ?? "App_Data/attachments", cu.Id!.Value.ToString("N")); Directory.CreateDirectory(dir);
        var stored = Guid.NewGuid().ToString("N") + Path.GetExtension(Path.GetFileName(file.FileName)).ToLowerInvariant(); // never trust client paths
        await using (var fs = System.IO.File.Create(Path.Combine(dir, stored))) await file.CopyToAsync(fs, ct);
        var a = new Attachment { TransactionId = id, FileName = Path.GetFileName(file.FileName), ContentType = file.ContentType, Size = file.Length, StoragePath = Path.Combine(cu.Id.Value.ToString("N"), stored) };
        Db.Attachments.Add(a); await Db.SaveChangesAsync(ct); return new AttachmentDto(a.Id, a.FileName, a.ContentType, a.Size);
    }

    [HttpGet("/api/attachments/{id:guid}")]
    public async Task<IActionResult> Download(Guid id, CancellationToken ct)
    {
        var a = await Db.Attachments.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw ApiException.NotFound();
        var path = Path.GetFullPath(Path.Combine(cfg["Storage:Path"] ?? "App_Data/attachments", a.StoragePath));
        if (!path.StartsWith(Path.GetFullPath(cfg["Storage:Path"] ?? "App_Data/attachments")) || !System.IO.File.Exists(path)) throw ApiException.NotFound();
        return PhysicalFile(path, a.ContentType, a.FileName);
    }

    [HttpDelete("/api/attachments/{id:guid}")]
    public async Task<IActionResult> DeleteAttachment(Guid id, CancellationToken ct)
    {
        var a = await Db.Attachments.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw ApiException.NotFound(); Db.Attachments.Remove(a); await Db.SaveChangesAsync(ct); return NoContent();
    }
}
