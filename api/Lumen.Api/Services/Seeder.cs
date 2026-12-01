using Lumen.Api.Data;
using Lumen.Api.Domain;

namespace Lumen.Api.Services;

/// <summary>Creates a new user's default categories and (optionally) realistic sample data.</summary>
public static class Seeder
{
    public static List<Category> DefaultCategories(Guid uid)
    {
        var list = new List<Category>(); var ids = new Dictionary<string, Guid>();
        Category Add(string key, string name, CategoryKind kind, string icon, string color, string? parent = null, bool def = true)
        {
            var c = new Category { Id = Guid.NewGuid(), UserId = uid, Name = name, Kind = kind, Icon = icon, Color = color, ParentId = parent is null ? null : ids[parent], IsDefault = def };
            ids[key] = c.Id; list.Add(c); return c;
        }
        const CategoryKind E = CategoryKind.Expense, I = CategoryKind.Income;
        Add("food", "Ăn uống", E, "utensils", "#d19a4a"); Add("groceries", "Đi chợ & siêu thị", E, "cart", "#d19a4a", "food", false); Add("coffee", "Cà phê", E, "coffee", "#d19a4a", "food", false); Add("dining", "Nhà hàng", E, "utensils", "#d19a4a", "food", false);
        Add("housing", "Nhà ở", E, "home", "#7a86c4");
        Add("transport", "Di chuyển", E, "car", "#3f6bd0"); Add("fuel", "Xăng xe", E, "car", "#3f6bd0", "transport", false); Add("ride", "Taxi & Grab", E, "car", "#3f6bd0", "transport", false);
        Add("shopping", "Mua sắm", E, "bag", "#b66a8c"); Add("entertainment", "Giải trí", E, "film", "#c9806a"); Add("health", "Sức khỏe", E, "heart", "#c9574d");
        Add("education", "Giáo dục", E, "book", "#3f9b86"); Add("tech", "Công nghệ", E, "laptop", "#6c8f5c"); Add("family", "Gia đình", E, "users", "#b66a8c");
        Add("bills", "Hóa đơn & tiện ích", E, "zap", "#d19a4a"); Add("internet", "Internet & điện thoại", E, "zap", "#d19a4a", "bills", false); Add("electricity", "Điện nước", E, "zap", "#d19a4a", "bills", false); Add("subscription", "Đăng ký dịch vụ", E, "film", "#d19a4a", "bills", false);
        Add("financial", "Tài chính", E, "landmark", "#8a8f9a"); Add("travel", "Du lịch", E, "plane", "#3f9b86"); Add("other-e", "Khác", E, "dots", "#8a8f9a");
        Add("salary", "Lương", I, "briefcase", "#2b8a67"); Add("bonus", "Thưởng", I, "gift", "#3f9b86"); Add("freelance", "Freelance", I, "laptop", "#3f6bd0"); Add("business", "Kinh doanh", I, "building", "#7a86c4");
        Add("investment", "Đầu tư", I, "trending", "#6c8f5c"); Add("interest", "Lãi tiết kiệm", I, "percent", "#d19a4a"); Add("gifts", "Quà tặng", I, "gift", "#b66a8c"); Add("other-i", "Khác", I, "dots", "#8a8f9a");
        return list;
    }

    public static void Sample(AppDbContext db, Guid uid, List<Category> cats)
    {
        var rnd = new Random(2026); var today = Ledger.Today; var first = new DateOnly(today.Year, today.Month, 1).AddMonths(-5);
        Guid C(string name) => cats.First(c => c.Name == name).Id;
        var bank = new Account { UserId = uid, Name = "Vietcombank", Type = AccountType.Bank, InitialBalance = 18_000_000, Icon = "building", Color = "#2f6a4f", Description = "Tài khoản lương chính" };
        var cash = new Account { UserId = uid, Name = "Tiền mặt", Type = AccountType.Cash, InitialBalance = 600_000, Icon = "banknote", Color = "#6c8f5c" };
        var save = new Account { UserId = uid, Name = "Tiết kiệm", Type = AccountType.Savings, InitialBalance = 120_000_000, Icon = "piggy", Color = "#3f6bd0", Description = "Kỳ hạn 6 tháng" };
        db.Accounts.AddRange(bank, cash, save);

        void T(TxnType type, decimal amt, string? cat, Account acc, DateOnly date, string note, string merchant = "", Account? to = null)
        {
            if (date > today) return;
            db.Transactions.Add(new Transaction { UserId = uid, Type = type, Amount = amt, CategoryId = cat is null ? null : C(cat), AccountId = acc.Id, ToAccountId = to?.Id, Date = date, Time = new TimeOnly(7 + rnd.Next(14), rnd.Next(60)), Note = note, Merchant = merchant });
        }
        for (var m = 0; m < 6; m++)
        {
            var ms = first.AddMonths(m); var days = DateTime.DaysInMonth(ms.Year, ms.Month);
            DateOnly D(int d) => new(ms.Year, ms.Month, Math.Min(d, days));
            T(TxnType.Income, 38_000_000, "Lương", bank, D(5), "Lương tháng", "Công ty Horizon");
            T(TxnType.Expense, 6_500_000, "Nhà ở", bank, D(1), "Tiền thuê nhà", "Chủ nhà");
            T(TxnType.Expense, 280_000, "Internet & điện thoại", bank, D(10), "Internet FPT", "FPT");
            T(TxnType.Expense, 2_000_000, "Gia đình", bank, D(6), "Gửi bố mẹ");
            T(TxnType.Transfer, 8_000_000, null, bank, D(6), "Gửi tiết kiệm", "", save);
            T(TxnType.Transfer, 2_000_000, null, bank, D(7), "Rút tiền mặt", "", cash);
            for (var d = 1; d <= days; d++)
            {
                if (rnd.NextDouble() < .6) T(TxnType.Expense, 35_000 + rnd.Next(40) * 1000, "Cà phê", cash, D(d), "Cà phê", "Highlands");
                if (rnd.NextDouble() < .45) T(TxnType.Expense, 55_000 + rnd.Next(55) * 1000, "Nhà hàng", cash, D(d), "Cơm trưa", "Quán cơm");
                if (rnd.NextDouble() < .12) T(TxnType.Expense, 180_000 + rnd.Next(60) * 5000, "Mua sắm", bank, D(d), "Mua sắm online", "Shopee");
            }
        }
        db.Budgets.Add(new Budget { UserId = uid, Name = "Ngân sách tháng", Kind = BudgetKind.Monthly, Amount = 28_000_000, Rollover = true, Icon = "wallet" });
        var food = new Budget { UserId = uid, Name = "Ăn uống", Kind = BudgetKind.Category, Amount = 6_000_000, Icon = "utensils", Color = "#d19a4a" };
        food.Categories.Add(new BudgetCategory { UserId = uid, CategoryId = C("Ăn uống") }); db.Budgets.Add(food);
        var goal = new SavingGoal { UserId = uid, Name = "Quỹ khẩn cấp", Target = 100_000_000, Deadline = today.AddMonths(6), Priority = Priority.High, AccountId = save.Id, Icon = "shield" };
        for (var k = 5; k >= 0; k--) goal.Contributions.Add(new GoalContribution { UserId = uid, Date = today.AddMonths(-k), Amount = 10_000_000, Note = "Góp hằng tháng" });
        db.SavingGoals.Add(goal);
        db.RecurringTransactions.Add(new RecurringTransaction { UserId = uid, Name = "Lương hằng tháng", Type = TxnType.Income, Amount = 38_000_000, CategoryId = C("Lương"), AccountId = bank.Id, StartDate = first, NextDate = new DateOnly(today.Year, today.Month, 5).AddMonths(today.Day >= 5 ? 1 : 0), AutoCreate = true });
        db.RecurringTransactions.Add(new RecurringTransaction { UserId = uid, Name = "Học phí IELTS", Type = TxnType.Expense, Amount = 1_800_000, CategoryId = C("Giáo dục"), AccountId = bank.Id, StartDate = first, NextDate = today, AutoCreate = false });
    }
}
