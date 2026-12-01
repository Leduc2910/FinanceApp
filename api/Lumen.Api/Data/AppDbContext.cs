using Lumen.Api.Domain;
using Lumen.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace Lumen.Api.Data;

public class AppDbContext(DbContextOptions<AppDbContext> options, ICurrentUser currentUser) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();
    public DbSet<Account> Accounts => Set<Account>();
    public DbSet<BalanceAdjustment> BalanceAdjustments => Set<BalanceAdjustment>();
    public DbSet<Category> Categories => Set<Category>();
    public DbSet<Transaction> Transactions => Set<Transaction>();
    public DbSet<Tag> Tags => Set<Tag>();
    public DbSet<TransactionTag> TransactionTags => Set<TransactionTag>();
    public DbSet<Attachment> Attachments => Set<Attachment>();
    public DbSet<Budget> Budgets => Set<Budget>();
    public DbSet<BudgetCategory> BudgetCategories => Set<BudgetCategory>();
    public DbSet<SavingGoal> SavingGoals => Set<SavingGoal>();
    public DbSet<GoalContribution> GoalContributions => Set<GoalContribution>();
    public DbSet<RecurringTransaction> RecurringTransactions => Set<RecurringTransaction>();
    public DbSet<Debt> Debts => Set<Debt>();
    public DbSet<DebtPayment> DebtPayments => Set<DebtPayment>();
    public DbSet<Notification> Notifications => Set<Notification>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();

    // Read by the global query filters; evaluated per context instance.
    private Guid? CurrentUserId => currentUser.Id;
    private bool SystemScope => currentUser.IsSystem;

    protected override void ConfigureConventions(ModelConfigurationBuilder cb)
    {
        cb.Properties<Enum>().HaveConversion<string>().HaveMaxLength(24);
        cb.Properties<decimal>().HavePrecision(18, 2);
    }

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<User>().HasIndex(u => u.Email).IsUnique();
        b.Entity<User>().Property(u => u.Email).HasMaxLength(256);
        b.Entity<RefreshToken>().HasIndex(t => t.TokenHash).IsUnique();
        b.Entity<RefreshToken>().Property(t => t.TokenHash).HasMaxLength(128);

        // Tenant + soft-delete filter for every user-owned table.
        Filter<Account>(b); Filter<BalanceAdjustment>(b); Filter<Category>(b); Filter<Transaction>(b); Filter<Tag>(b); Filter<TransactionTag>(b);
        Filter<Attachment>(b); Filter<Budget>(b); Filter<BudgetCategory>(b); Filter<SavingGoal>(b); Filter<GoalContribution>(b);
        Filter<RecurringTransaction>(b); Filter<Debt>(b); Filter<DebtPayment>(b); Filter<Notification>(b);

        b.Entity<Transaction>(e =>
        {
            e.HasIndex(x => new { x.UserId, x.Date });
            e.HasIndex(x => new { x.UserId, x.Type, x.Date });
            e.HasIndex(x => x.AccountId);
            e.HasIndex(x => x.CategoryId);
            e.HasOne<Account>().WithMany().HasForeignKey(x => x.AccountId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Account>().WithMany().HasForeignKey(x => x.ToAccountId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Category>().WithMany().HasForeignKey(x => x.CategoryId).OnDelete(DeleteBehavior.Restrict);
            e.HasMany(x => x.Tags).WithOne().HasForeignKey(t => t.TransactionId).OnDelete(DeleteBehavior.Cascade);
            e.HasMany(x => x.Attachments).WithOne().HasForeignKey(a => a.TransactionId).OnDelete(DeleteBehavior.Cascade);
            e.Property(x => x.Note).HasMaxLength(500);
            e.Property(x => x.Merchant).HasMaxLength(200);
        });
        b.Entity<TransactionTag>().HasOne(t => t.Tag).WithMany().HasForeignKey(t => t.TagId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<Tag>().Property(t => t.Name).HasMaxLength(60);
        b.Entity<Category>().HasOne<Category>().WithMany().HasForeignKey(c => c.ParentId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<BalanceAdjustment>().HasOne<Account>().WithMany().HasForeignKey(a => a.AccountId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<Budget>().HasMany(x => x.Categories).WithOne().HasForeignKey(c => c.BudgetId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<SavingGoal>().HasMany(x => x.Contributions).WithOne().HasForeignKey(c => c.GoalId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<Debt>().HasMany(x => x.Payments).WithOne().HasForeignKey(c => c.DebtId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<RecurringTransaction>().HasOne<Account>().WithMany().HasForeignKey(r => r.AccountId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<Notification>().HasIndex(n => new { n.UserId, n.DedupeKey }).IsUnique();
        b.Entity<AuditLog>().HasIndex(a => new { a.UserId, a.CreatedAt });
    }

    private void Filter<T>(ModelBuilder b) where T : UserOwned =>
        b.Entity<T>().HasQueryFilter(e => e.DeletedAt == null && (SystemScope || e.UserId == CurrentUserId));

    public override Task<int> SaveChangesAsync(CancellationToken ct = default)
    {
        var now = DateTime.UtcNow; var seq = 0; // rows added together keep their insertion order (distinct CreatedAt) so list ordering is stable
        foreach (var entry in ChangeTracker.Entries())
        {
            if (entry.Entity is Entity ent)
            {
                if (entry.State == EntityState.Added) { ent.CreatedAt = now.AddTicks(seq++); ent.UpdatedAt = now; }
                else if (entry.State == EntityState.Modified) ent.UpdatedAt = now;
            }
            if (entry.Entity is UserOwned owned)
            {
                if (entry.State == EntityState.Added && owned.UserId == Guid.Empty && currentUser.Id is { } uid) owned.UserId = uid;
                // Deleting a user-owned row is always a soft delete (traceable, undo-able).
                if (entry.State == EntityState.Deleted) { entry.State = EntityState.Modified; owned.DeletedAt = now; owned.UpdatedAt = now; }
            }
        }
        return base.SaveChangesAsync(ct);
    }

    public void Audit(string entity, Guid id, string action, string summary)
    {
        if (currentUser.Id is { } uid) AuditLogs.Add(new AuditLog { UserId = uid, Entity = entity, EntityId = id.ToString(), Action = action, Summary = summary });
    }
}
