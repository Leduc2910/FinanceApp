import { Account, AppData, Budget, Category, Debt, DebtPayment, Goal, Recurring, Settings, Txn } from './models';
import { addDays, addMonths, endOfMonth, nowTime, parseYmd, rng, startOfMonth, todayStr, uid, ymd } from './util';

export const DEFAULT_WIDGETS = ['summary', 'cashflow', 'breakdown', 'budgets', 'recent', 'upcoming', 'goals', 'insights', 'accounts'];

export function defaultSettings(): Settings {
  return {
    name: 'Nguyễn Văn An', email: 'an.nguyen@example.com', currency: 'VND', locale: 'vi-VN', dateFormat: 'dd/MM/yyyy',
    timezone: 'Asia/Ho_Chi_Minh', monthStartDay: 1, theme: 'system', accent: 'teal', sidebarCollapsed: false,
    hideBalances: false, widgets: DEFAULT_WIDGETS.map(id => ({ id, visible: true })), readNotifs: [], twoFactor: false, compactNumbers: true,
  };
}

export const ICON_COLORS = ['#3f6bd0', '#3f9b86', '#d19a4a', '#b66a8c', '#7a86c4', '#6c8f5c', '#c9806a', '#8a8f9a', '#c9574d', '#2b8a67'];

export function defaultCategories(): Category[] {
  const e = (id: string, name: string, icon: string, color: string, extra: Partial<Category> = {}): Category => ({ id, name, kind: 'expense', icon, color, isDefault: true, ...extra });
  const i = (id: string, name: string, icon: string, color: string): Category => ({ id, name, kind: 'income', icon, color, isDefault: true });
  return [
    e('food', 'Ăn uống', 'utensils', '#d19a4a'),
    e('groceries', 'Đi chợ & siêu thị', 'cart', '#d19a4a', { parentId: 'food', isDefault: false }),
    e('coffee', 'Cà phê', 'coffee', '#d19a4a', { parentId: 'food', isDefault: false }),
    e('dining', 'Nhà hàng', 'utensils', '#d19a4a', { parentId: 'food', isDefault: false }),
    e('housing', 'Nhà ở', 'home', '#7a86c4'),
    e('transport', 'Di chuyển', 'car', '#3f6bd0'),
    e('fuel', 'Xăng xe', 'car', '#3f6bd0', { parentId: 'transport', isDefault: false }),
    e('ride', 'Taxi & Grab', 'car', '#3f6bd0', { parentId: 'transport', isDefault: false }),
    e('shopping', 'Mua sắm', 'bag', '#b66a8c'),
    e('entertainment', 'Giải trí', 'film', '#c9806a'),
    e('health', 'Sức khỏe', 'heart', '#c9574d'),
    e('education', 'Giáo dục', 'book', '#3f9b86'),
    e('tech', 'Công nghệ', 'laptop', '#6c8f5c'),
    e('family', 'Gia đình', 'users', '#b66a8c'),
    e('bills', 'Hóa đơn & tiện ích', 'zap', '#d19a4a'),
    e('internet', 'Internet & điện thoại', 'zap', '#d19a4a', { parentId: 'bills', isDefault: false }),
    e('electricity', 'Điện nước', 'zap', '#d19a4a', { parentId: 'bills', isDefault: false }),
    e('subscription', 'Đăng ký dịch vụ', 'film', '#d19a4a', { parentId: 'bills', isDefault: false }),
    e('financial', 'Tài chính', 'landmark', '#8a8f9a'),
    e('travel', 'Du lịch', 'plane', '#3f9b86'),
    e('other-e', 'Khác', 'dots', '#8a8f9a'),
    i('salary', 'Lương', 'briefcase', '#2b8a67'),
    i('bonus', 'Thưởng', 'gift', '#3f9b86'),
    i('freelance', 'Freelance', 'laptop', '#3f6bd0'),
    i('business', 'Kinh doanh', 'building', '#7a86c4'),
    i('investment', 'Đầu tư', 'trending', '#6c8f5c'),
    i('interest', 'Lãi tiết kiệm', 'percent', '#d19a4a'),
    i('gifts', 'Quà tặng', 'gift', '#b66a8c'),
    i('other-i', 'Khác', 'dots', '#8a8f9a'),
  ];
}

/** Standard annuity payment. */
export function annuity(principal: number, yearlyRatePct: number, n: number): number {
  const r = yearlyRatePct / 100 / 12;
  if (n <= 0) return principal;
  return r === 0 ? principal / n : (principal * r) / (1 - Math.pow(1 + r, -n));
}

export function buildSeed(): AppData {
  const today = todayStr();
  const rand = rng(20260);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  const between = (a: number, b: number, step = 1000) => Math.round((a + rand() * (b - a)) / step) * step;
  const first = startOfMonth(addMonths(today, -5));

  const accounts: Account[] = [
    { id: 'acc-cash', name: 'Tiền mặt', type: 'cash', initialBalance: 600_000, currency: 'VND', icon: 'banknote', color: '#6c8f5c', description: 'Ví tiền mặt hằng ngày', createdAt: first, status: 'active' },
    { id: 'acc-bank', name: 'Vietcombank', type: 'bank', initialBalance: 18_000_000, currency: 'VND', icon: 'building', color: '#2f6a4f', description: 'Tài khoản lương chính', createdAt: first, status: 'active' },
    { id: 'acc-momo', name: 'Ví MoMo', type: 'ewallet', initialBalance: 400_000, currency: 'VND', icon: 'smartphone', color: '#b66a8c', description: 'Thanh toán QR, hóa đơn', createdAt: first, status: 'active' },
    { id: 'acc-save', name: 'Tiết kiệm Techcombank', type: 'savings', initialBalance: 120_000_000, currency: 'VND', icon: 'piggy', color: '#3f6bd0', description: 'Kỳ hạn 6 tháng, lãi 5,2%/năm', createdAt: first, status: 'active' },
    { id: 'acc-invest', name: 'Chứng khoán SSI', type: 'investment', initialBalance: 50_000_000, currency: 'VND', icon: 'trending', color: '#d19a4a', description: 'Cổ phiếu & quỹ mở', createdAt: first, status: 'active' },
  ];

  const txns: Txn[] = [];
  const add = (type: Txn['type'], amount: number, categoryId: string | undefined, accountId: string, date: string, note: string, merchant = '', extra: Partial<Txn> = {}) => {
    if (date > today) return;
    const h = 7 + Math.floor(rand() * 14), m = Math.floor(rand() * 60);
    txns.push({ id: uid(), type, amount, categoryId, accountId, date, time: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`, note, merchant, tags: [], createdAt: date, updatedAt: date, ...extra });
  };

  const debts: Debt[] = [];
  const mkDebt = (d: Omit<Debt, 'payments'>, accountId: string, catNote: string) => {
    const payments: DebtPayment[] = []; let remaining = d.principal;
    for (let k = 1; k <= d.termMonths; k++) {
      const due = addMonths(d.start, k); if (due > today) break;
      const interest = Math.round(remaining * d.rate / 100 / 12);
      const principal = Math.min(remaining, d.monthly - interest); remaining -= principal;
      const id = uid();
      payments.push({ id, date: due, amount: principal + interest, principal, interest });
      add('expense', principal + interest, 'financial', accountId, due, catNote, d.lender, { debtId: d.id });
    }
    debts.push({ ...d, payments });
  };

  const iphoneStart = addMonths(startOfMonth(today).slice(0, 8) + '10', -5);
  mkDebt({ id: 'debt-iphone', name: 'Trả góp iPhone', kind: 'installment', lender: 'Home Credit', principal: 30_000_000, rate: 0, start: iphoneStart, monthlyDay: 10, monthly: 2_500_000, termMonths: 12 }, 'acc-bank', 'Trả góp iPhone');
  const loanStart = addMonths(startOfMonth(today).slice(0, 8) + '15', -5);
  mkDebt({ id: 'debt-loan', name: 'Vay tiêu dùng', kind: 'bank', lender: 'VIB', principal: 90_000_000, rate: 9.5, start: loanStart, monthlyDay: 15, monthly: Math.round(annuity(90_000_000, 9.5, 36) / 1000) * 1000, termMonths: 36 }, 'acc-bank', 'Trả nợ vay tiêu dùng');

  const recurring: Recurring[] = [];
  const dayOf = (off: number, day: number) => {
    const ms = startOfMonth(addMonths(today, -off)); const last = Number(endOfMonth(ms).slice(8));
    return ms.slice(0, 8) + String(Math.min(day, last)).padStart(2, '0');
  };

  for (let off = 5; off >= 0; off--) {
    add('income', 38_000_000, 'salary', 'acc-bank', dayOf(off, 5), 'Lương tháng', 'Công ty TNHH Horizon', { recurringId: 'rec-salary' });
    if (off === 2) add('income', 12_000_000, 'bonus', 'acc-bank', dayOf(off, 20), 'Thưởng quý', 'Công ty TNHH Horizon');
    if (off % 2 === 1) add('income', between(4_000_000, 8_000_000, 100_000), 'freelance', 'acc-bank', dayOf(off, 22), 'Dự án thiết kế website', 'Khách hàng freelance');
    add('income', 520_000, 'interest', 'acc-save', dayOf(off, 28), 'Lãi tiết kiệm', 'Techcombank');
    add('expense', 6_500_000, 'housing', 'acc-bank', dayOf(off, 1), 'Tiền thuê nhà', 'Chủ nhà', { recurringId: 'rec-rent' });
    add('expense', 280_000, 'internet', 'acc-momo', dayOf(off, 10), 'Internet FPT', 'FPT Telecom');
    add('expense', between(850_000, 1_450_000, 10_000), 'electricity', 'acc-bank', dayOf(off, 12), 'Tiền điện nước', 'EVN');
    add('expense', 260_000, 'subscription', 'acc-momo', dayOf(off, 14), 'Netflix', 'Netflix', { recurringId: 'rec-netflix' });
    add('expense', 59_000, 'subscription', 'acc-momo', dayOf(off, 3), 'Spotify', 'Spotify');
    add('expense', 2_000_000, 'family', 'acc-bank', dayOf(off, 6), 'Gửi tiền về cho bố mẹ', 'Gia đình');
    if (off >= 1) add('expense', 1_800_000, 'education', 'acc-bank', dayOf(off, 8), 'Học phí IELTS', 'IELTS Fighter', { recurringId: 'rec-ielts' });
    add('transfer', 8_000_000, undefined, 'acc-bank', dayOf(off, 6), 'Gửi tiết kiệm hằng tháng', '', { toAccountId: 'acc-save' });
    add('transfer', 2_000_000, undefined, 'acc-bank', dayOf(off, 7), 'Rút tiền mặt', '', { toAccountId: 'acc-cash' });
    add('transfer', 1_500_000, undefined, 'acc-bank', dayOf(off, 7), 'Nạp MoMo', '', { toAccountId: 'acc-momo' });

    const lastDay = off === 0 ? Number(today.slice(8)) : Number(endOfMonth(dayOf(off, 1)).slice(8));
    for (let d = 1; d <= lastDay; d++) {
      const date = dayOf(off, d);
      const wd = parseYmd(date).getDay(); const weekday = wd > 0 && wd < 6;
      if (weekday && rand() < 0.78) add('expense', between(35_000, 75_000, 1000), 'coffee', rand() < 0.5 ? 'acc-momo' : 'acc-cash', date, pick(['Cà phê sáng', 'Cà phê làm việc', 'Trà sữa']), pick(['Highlands Coffee', 'The Coffee House', 'Phúc Long', 'Cộng Cà Phê']));
      if (weekday && rand() < 0.6) add('expense', between(55_000, 110_000, 1000), 'dining', rand() < 0.6 ? 'acc-cash' : 'acc-momo', date, 'Cơm trưa', pick(['Cơm tấm Cô Ba', 'Bún bò Huế', 'Phở 24', 'Cơm văn phòng']));
      if (rand() < 0.16) add('expense', between(180_000, 520_000, 5000), 'dining', 'acc-bank', date, pick(['Ăn tối cuối tuần', 'Lẩu cùng bạn bè', 'Buffet nướng']), pick(['Gogi House', 'Pizza 4P\'s', 'Lẩu Phan', 'Sumo BBQ']));
      if (rand() < 0.2) add('expense', between(180_000, 650_000, 5000), 'groceries', 'acc-bank', date, 'Đi siêu thị', pick(['Bách Hóa Xanh', 'WinMart', 'Co.opmart']));
      if (rand() < 0.3) add('expense', between(30_000, 95_000, 1000), 'ride', 'acc-momo', date, 'Grab đi làm', 'Grab');
      if (rand() < 0.1) add('expense', between(80_000, 150_000, 5000), 'fuel', 'acc-cash', date, 'Đổ xăng', 'Petrolimex');
      if (rand() < 0.07) add('expense', between(150_000, 1_100_000, 10_000), 'shopping', 'acc-bank', date, pick(['Mua quần áo', 'Đặt hàng online', 'Đồ gia dụng', 'Mỹ phẩm']), pick(['Shopee', 'Uniqlo', 'Tiki', 'Lazada']));
      if (rand() < 0.03) add('expense', between(120_000, 600_000, 10_000), 'health', 'acc-bank', date, pick(['Khám sức khỏe', 'Mua thuốc', 'Vitamin']), pick(['Long Châu', 'Phòng khám Vinmec']));
      if (rand() < 0.04) add('expense', between(160_000, 350_000, 10_000), 'entertainment', 'acc-bank', date, pick(['Xem phim', 'Karaoke', 'Game']), pick(['CGV', 'Lotte Cinema', 'Steam']));
    }
  }
  // Last month: a trip tagged "dalat"
  const tripMonth = 1;
  const tripTxns: [number, string, string, number, string][] = [
    [8, 'travel', 'Vé máy bay khứ hồi', 2_300_000, 'Vietjet'],
    [10, 'travel', 'Khách sạn 2 đêm', 2_400_000, 'Booking.com'],
    [11, 'dining', 'Ăn uống Đà Lạt', 1_150_000, 'Quán Đà Lạt'],
    [12, 'travel', 'Thuê xe & vé tham quan', 820_000, 'Klook'],
  ];
  tripTxns.forEach(([d, c, note, amt, merchant]) => add('expense', amt, c, 'acc-bank', dayOf(tripMonth, d + 10), note, merchant, { tags: ['dalat'] }));

  // Attach a couple of tags to everyday items
  txns.filter(t => t.categoryId === 'dining' && t.amount > 300_000).slice(0, 6).forEach(t => (t.tags = ['bạn-bè']));

  // Adjustment (investment mark-to-market)
  const adjustments = [{ id: uid(), accountId: 'acc-invest', delta: 3_200_000, before: 50_000_000, after: 53_200_000, note: 'Cập nhật giá trị danh mục theo thị trường', date: addDays(today, -26) }];

  recurring.push(
    { id: 'rec-salary', name: 'Lương hằng tháng', type: 'income', amount: 38_000_000, categoryId: 'salary', accountId: 'acc-bank', frequency: 'monthly', every: 1, start: dayOf(5, 5), reminderDays: 1, auto: true, next: nextAfter(today, 5), active: true },
    { id: 'rec-rent', name: 'Tiền thuê nhà', type: 'expense', amount: 6_500_000, categoryId: 'housing', accountId: 'acc-bank', frequency: 'monthly', every: 1, start: dayOf(5, 1), reminderDays: 3, auto: true, next: nextAfter(today, 1), active: true },
    { id: 'rec-netflix', name: 'Netflix Premium', type: 'expense', amount: 260_000, categoryId: 'subscription', accountId: 'acc-momo', frequency: 'monthly', every: 1, start: dayOf(5, 14), reminderDays: 2, auto: true, next: nextAfter(today, 14), active: true },
    { id: 'rec-ielts', name: 'Học phí IELTS', type: 'expense', amount: 1_800_000, categoryId: 'education', accountId: 'acc-bank', frequency: 'monthly', every: 1, start: dayOf(5, 8), reminderDays: 2, auto: false, next: today, active: true },
  );

  const goals: Goal[] = [
    { id: 'goal-emergency', name: 'Quỹ khẩn cấp', target: 100_000_000, deadline: addMonths(today, 6), priority: 'high', accountId: 'acc-save', icon: 'shield', color: '#3f9b86', notes: 'Tương đương 6 tháng chi tiêu', createdAt: first,
      contributions: [0, 1, 2, 3, 4, 5].map(k => ({ id: uid(), date: dayOf(5 - k, 6), amount: k === 0 ? 14_000_000 : 10_000_000, note: 'Góp hằng tháng' })).concat([{ id: uid(), date: dayOf(2, 20), amount: 8_000_000, note: 'Từ tiền thưởng quý' }]) },
    { id: 'goal-bike', name: 'Mua xe máy', target: 60_000_000, deadline: addMonths(today, 10), priority: 'medium', accountId: 'acc-bank', icon: 'car', color: '#3f6bd0', notes: '', createdAt: first,
      contributions: [3, 2, 1, 0].map(k => ({ id: uid(), date: dayOf(k, 25), amount: 3_000_000 + (3 - k) * 500_000, note: '' })) },
    { id: 'goal-japan', name: 'Du lịch Nhật Bản', target: 45_000_000, deadline: addMonths(today, 9), priority: 'low', accountId: 'acc-save', icon: 'plane', color: '#c9806a', notes: 'Mùa lá đỏ', createdAt: first,
      contributions: [4, 2, 1].map(k => ({ id: uid(), date: dayOf(k, 26), amount: 2_500_000, note: '' })) },
  ];

  const budgets: Budget[] = [
    { id: 'bud-month', name: 'Ngân sách tháng', kind: 'monthly', amount: 28_000_000, categoryIds: [], rollover: true, icon: 'wallet', color: '#3f6bd0' },
    { id: 'cat-food', name: 'Ăn uống', kind: 'category', amount: 6_000_000, categoryIds: ['food'], rollover: false, icon: 'utensils', color: '#d19a4a' },
    { id: 'cat-shopping', name: 'Mua sắm', kind: 'category', amount: 2_500_000, categoryIds: ['shopping'], rollover: false, icon: 'bag', color: '#b66a8c' },
    { id: 'cat-transport', name: 'Di chuyển', kind: 'category', amount: 1_800_000, categoryIds: ['transport'], rollover: false, icon: 'car', color: '#3f6bd0' },
    { id: 'bud-week', name: 'Chi tiêu tuần', kind: 'weekly', amount: 1_600_000, categoryIds: ['food', 'transport', 'entertainment', 'shopping'], rollover: false, icon: 'repeat', color: '#3f9b86' },
    { id: 'bud-dalat', name: 'Chuyến Đà Lạt', kind: 'event', amount: 8_000_000, categoryIds: [], tag: 'dalat', start: dayOf(tripMonth, 15), end: dayOf(tripMonth, 28), rollover: false, icon: 'plane', color: '#c9806a' },
  ];

  return { accounts, adjustments, categories: defaultCategories(), txns, budgets, goals, recurring, debts, audit: [], settings: defaultSettings() };

  function nextAfter(t: string, day: number) {
    const m = startOfMonth(t); const cand = m.slice(0, 8) + String(day).padStart(2, '0');
    return cand > t ? cand : addMonths(m.slice(0, 8) + String(day).padStart(2, '0'), 1);
  }
}

export { nowTime, ymd };
