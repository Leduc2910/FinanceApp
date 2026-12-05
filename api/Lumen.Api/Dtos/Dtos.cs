using System.ComponentModel.DataAnnotations;
using Lumen.Api.Domain;

namespace Lumen.Api.Dtos;

// ───────── auth / user ─────────
public record RegisterRequest([Required, EmailAddress, MaxLength(256)] string Email, [Required, MinLength(8), MaxLength(128)] string Password, [Required, MaxLength(120)] string Name, bool SeedSample = false);
public record LoginRequest([Required] string Email, [Required] string Password, string? Device = null);
public record ResetDataRequest(bool Sample = false);
public record RefreshRequest([Required] string RefreshToken);
public record UserDto(Guid Id, string Email, string Name, string? AvatarUrl, string Currency, string Locale, string DateFormat, string TimeZone, int MonthStartDay, string Theme, string Accent, bool TwoFactorEnabled);
public record AuthResponse(string AccessToken, DateTime ExpiresAt, string RefreshToken, UserDto User);
public record UpdateProfileRequest([MaxLength(120)] string? Name, string? AvatarUrl, [MaxLength(3)] string? Currency, string? Locale, string? DateFormat, string? TimeZone, [Range(1, 28)] int? MonthStartDay, string? Theme, string? Accent, bool? TwoFactorEnabled);
public record ChangePasswordRequest([Required] string CurrentPassword, [Required, MinLength(8), MaxLength(128)] string NewPassword);
public record DeleteAccountRequest([Required] string Password);

// ───────── accounts ─────────
public record AccountInput([Required, MaxLength(80)] string Name, AccountType Type, decimal InitialBalance, [MaxLength(3)] string? Currency, string? Icon, string? Color, [MaxLength(200)] string? Description);
public record AccountDto(Guid Id, string Name, AccountType Type, decimal InitialBalance, decimal Balance, string Currency, string Icon, string Color, string Description, DateTime CreatedAt, AccountStatus Status);
public record AdjustRequest(decimal NewBalance, [MaxLength(200)] string? Note);
public record AdjustmentDto(Guid Id, Guid AccountId, decimal Delta, decimal Before, decimal After, string Note, DateOnly Date, DateTime CreatedAt);

// ───────── categories ─────────
public record CategoryInput([Required, MaxLength(80)] string Name, CategoryKind Kind, string? Icon, string? Color, Guid? ParentId, bool Hidden = false);
public record CategoryDto(Guid Id, string Name, CategoryKind Kind, string Icon, string Color, Guid? ParentId, bool Hidden, bool IsDefault, int SortOrder);
public record CategoryReorderInput([Required, MinLength(1)] List<Guid> Ids);

// ───────── transactions ─────────
public record TxnInput(TxnType Type, decimal Amount, Guid? CategoryId, Guid AccountId, Guid? ToAccountId, DateOnly Date, TimeOnly? Time, [MaxLength(500)] string? Note, [MaxLength(200)] string? Merchant, [MaxLength(200)] string? Location, List<string>? Tags);
public record AttachmentDto(Guid Id, string FileName, string ContentType, long Size);
public record TxnDto(Guid Id, TxnType Type, decimal Amount, Guid? CategoryId, Guid AccountId, Guid? ToAccountId, DateOnly Date, TimeOnly Time, string Note, string Merchant, string? Location, List<string> Tags, List<AttachmentDto> Attachments, Guid? RecurringId, Guid? DebtId, DateTime CreatedAt, DateTime UpdatedAt);
public record PagedResult<T>(List<T> Items, int Total, int Page, int PageSize, decimal TotalIncome, decimal TotalExpense);
public record BulkIdsRequest([Required, MinLength(1), MaxLength(500)] List<Guid> Ids);
public record BulkCategoryRequest([Required] List<Guid> Ids, Guid? CategoryId);
public record ImportRequest([Required, MinLength(1), MaxLength(5000)] List<TxnInput> Items, bool SkipDuplicates = true);
public record ImportResult(int Imported, int SkippedDuplicates, List<string> Errors);

// ───────── budgets ─────────
public record BudgetInput([Required, MaxLength(80)] string Name, BudgetKind Kind, decimal Amount, List<Guid>? CategoryIds, string? Tag, DateOnly? Start, DateOnly? End, bool Rollover, string? Icon, string? Color);
public record BudgetDto(Guid Id, string Name, BudgetKind Kind, decimal Amount, List<Guid> CategoryIds, string? Tag, DateOnly? Start, DateOnly? End, bool Rollover, string Icon, string Color,
    DateOnly From, DateOnly To, decimal Limit, decimal Carry, decimal Spent, decimal Remaining, decimal PercentUsed, decimal Forecast, int DaysLeft, string Level, List<decimal> Trend);

// ───────── goals ─────────
public record GoalInput([Required, MaxLength(80)] string Name, decimal Target, DateOnly Deadline, Priority Priority, Guid? AccountId, string? Icon, string? Color, [MaxLength(500)] string? Notes, decimal? InitialAmount);
public record ContributionInput(decimal Amount, DateOnly? Date, [MaxLength(200)] string? Note);
public record ContributionDto(Guid Id, DateOnly Date, decimal Amount, string Note);
public record GoalDto(Guid Id, string Name, decimal Target, DateOnly Deadline, Priority Priority, Guid? AccountId, string Icon, string Color, string Notes,
    decimal Current, decimal Remaining, decimal Percent, decimal RecommendedMonthly, decimal RecentMonthlyPace, DateOnly? EstimatedCompletion, bool OnTrack, List<ContributionDto> Contributions);

// ───────── recurring ─────────
public record RecurringInput([Required, MaxLength(80)] string Name, TxnType Type, decimal Amount, Guid? CategoryId, Guid AccountId, Frequency Frequency, [Range(1, 3650)] int Every, DateOnly StartDate, DateOnly? EndDate, [Range(0, 60)] int ReminderDays, bool AutoCreate, bool? Active);
public record RecurringDto(Guid Id, string Name, TxnType Type, decimal Amount, Guid? CategoryId, Guid AccountId, Frequency Frequency, int Every, DateOnly StartDate, DateOnly? EndDate, DateOnly NextDate, int ReminderDays, bool AutoCreate, bool Active);
public record ConfirmRecurringRequest(decimal? Amount, TxnInput? Txn = null);

// ───────── debts ─────────
public record DebtInput([Required, MaxLength(80)] string Name, DebtKind Kind, [MaxLength(120)] string? Lender, decimal Principal, [Range(0, 100)] decimal InterestRate, DateOnly StartDate, decimal MonthlyPayment, [Range(1, 600)] int TermMonths);
public record PayDebtRequest(decimal Amount, Guid AccountId, DateOnly? Date);
public record DebtPaymentDto(Guid Id, DateOnly Date, decimal Amount, decimal Principal, decimal Interest);
public record DebtDto(Guid Id, string Name, DebtKind Kind, string Lender, decimal Principal, decimal InterestRate, DateOnly StartDate, decimal MonthlyPayment, int TermMonths, decimal Remaining, decimal PaidTotal, decimal InterestPaid, DateOnly? NextDue, List<DebtPaymentDto> Payments);
public record ScheduleRow(int N, DateOnly Date, decimal Payment, decimal Principal, decimal Interest, decimal Balance);

// ───────── reports / misc ─────────
public record PeriodSummary(DateOnly From, DateOnly To, decimal Income, decimal Expense, decimal Net, decimal SavingRate, int Count);
public record CategoryTotal(Guid? CategoryId, string Name, string Color, decimal Total, decimal Share);
public record BucketPoint(string Key, decimal Income, decimal Expense, decimal Net);
public record NetWorthPoint(string Key, decimal Assets, decimal Liabilities, decimal NetWorth);
public record NotificationDto(Guid Id, NoticeLevel Level, string Kind, string Title, string Body, string? Link, bool Read, DateTime CreatedAt);
public record AuditDto(Guid Id, string Entity, string EntityId, string Action, string Summary, DateTime CreatedAt);

// ───────── server-side aggregation ─────────
public record HabitMerchant(string Merchant, TxnType Type, Guid? CategoryId, Guid AccountId, int Count);
public record HabitCategory(TxnType Type, Guid? CategoryId, Guid AccountId, int Count);
public record HabitsDto(List<HabitMerchant> Merchants, List<HabitCategory> Categories, List<string> Tags, Dictionary<Guid, int> Usage);
public record AccountPeriodDto(Guid AccountId, decimal Income, decimal Expense, decimal TransferIn, decimal TransferOut, decimal Adjustment, decimal Opening, decimal Closing);
public record DateRangeDto(DateOnly? First, DateOnly? Last);
public record CategoryDetailDto(Guid CategoryId, string Name, CategoryKind Kind, int Count, decimal Total, decimal Max);
