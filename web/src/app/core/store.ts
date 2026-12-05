import { Injectable, computed, effect, inject, signal } from '@angular/core';
import {
  Account, AccountType, Adjustment, AppData, Audit, Budget, Category, Contribution, Debt, DebtPayment, Goal, Notice, Recurring, Settings, Txn,
} from './models';
import { Api, errMsg } from './api';
import {
  AccountDto, AdjustmentDto, AttachmentDto, AuditDto, BucketPoint, BudgetDto, ByAccountDto, CategoryDetailDto, CategoryDto, CategoryTotalDto, DebtDto, GoalDto, HabitsDto,
  ImportResult, NetWorthPoint, NotificationList, PagedResult, PeriodSummary, RecurringDto, TxnDto, UserDto,
  accountFrom, accountInput, adjustmentFrom, auditFrom, budgetFrom, budgetInput, categoryFrom, categoryInput, debtFrom, debtInput, goalFrom, goalInput,
  recurringFrom, recurringInput, txnFrom, txnInput,
} from './api-types';
import { defaultSettings } from './seed';
import { Ui } from './ui';
import {
  addDays, addMonths, clamp, daysBetween, fmtCompact, fmtDate, fmtMoney, friendlyDate, monthKey, monthLabel, monthRange,
  nextOccurrence, nowTime, rangeFor, startOfMonth, startOfWeek, sum, todayStr, uid,
} from './util';

/** Local-only UI preferences (+ a cached copy of the profile so the theme applies before the first paint). */
const SKEY = 'lumen.v1.settings';
const PROFILE_KEYS: (keyof Settings)[] = ['name', 'currency', 'locale', 'dateFormat', 'timezone', 'monthStartDay', 'theme', 'accent', 'twoFactor'];
const KIND_LABEL: Record<string, { label: string; icon: string }> = {
  budget: { label: 'Ngân sách', icon: 'pie' }, recurring: { label: 'Định kỳ', icon: 'repeat' }, debt: { label: 'Khoản nợ', icon: 'landmark' },
  goal: { label: 'Mục tiêu', icon: 'target' }, report: { label: 'Báo cáo', icon: 'file' },
};

export const ACCOUNT_TYPES: Record<AccountType, { label: string; icon: string; asset: boolean }> = {
  cash: { label: 'Tiền mặt', icon: 'banknote', asset: true },
  bank: { label: 'Ngân hàng', icon: 'building', asset: true },
  ewallet: { label: 'Ví điện tử', icon: 'smartphone', asset: true },
  savings: { label: 'Tiết kiệm', icon: 'piggy', asset: true },
  investment: { label: 'Đầu tư', icon: 'trending', asset: true },
  credit: { label: 'Thẻ tín dụng', icon: 'card', asset: false },
  other: { label: 'Khác', icon: 'coins', asset: true },
};

export interface BudgetStatus {
  budget: Budget; from: string; to: string; limit: number; carry: number; spent: number; remaining: number; pct: number;
  forecast: number; daysLeft: number; level: 'ok' | 'mid' | 'high' | 'over'; trend: number[];
}

/** Filters accepted by the server-side transaction list. */
export interface TxnQuery {
  q?: string; type?: string; accountId?: string; categoryId?: string; from?: string; to?: string; min?: number; max?: number; tag?: string;
  sort?: string; page?: number; pageSize?: number; recurringId?: string; debtId?: string;
}
export interface TxnEvent { kind: 'add' | 'update' | 'delete'; txn: Txn; /** previous (temporary) id when a freshly created row got its server id */ oldId?: string; }

/**
 * Client state backed by the Lumen API.
 *
 * The ledger itself is NEVER loaded as a whole: lists are paged by the server, and every statistic (month totals, charts, category
 * breakdowns, net worth, budget progress, balances) is computed by the server and cached here (stale-while-revalidate).
 * Small collections (accounts, categories, budgets, goals, recurring, debts) are loaded once.
 *
 * Writes are applied optimistically, then sent through ONE serial queue (create → edit → delete of the same row always arrive in
 * order); rows created locally get a temporary id that is swapped for the server id. If a request fails the user is told and the
 * state is re-synced from the server.
 */
@Injectable({ providedIn: 'root' })
export class Store {
  private ui = inject(Ui);
  private api = inject(Api);
  readonly today = signal(todayStr());
  readonly loading = signal(false);
  readonly loaded = signal(false);

  readonly accounts = signal<Account[]>([]);
  readonly adjustments = signal<Adjustment[]>([]);
  readonly categories = signal<Category[]>([]);
  readonly budgets = signal<Budget[]>([]);
  readonly goals = signal<Goal[]>([]);
  readonly recurring = signal<Recurring[]>([]);
  readonly debts = signal<Debt[]>([]);
  readonly audit = signal<Audit[]>([]);
  readonly settings = signal<Settings>(this.loadSettings());
  /** The latest few transactions (overview) — kept in sync optimistically. */
  readonly recent = signal<Txn[]>([]);
  /** Bumped after every confirmed transaction write: list screens re-query when it changes. */
  readonly txnVersion = signal(0);
  readonly notices = signal<Notice[]>([]);

  private accountBalances = signal(new Map<string, number>());
  private budgetStats = signal(new Map<string, BudgetDto>());
  private habits = signal<HabitsDto>({ merchants: [], categories: [], tags: [], usage: {} });
  private txnMap = signal(new Map<string, Txn>());

  private chain: Promise<unknown> = Promise.resolve();
  private idMap = new Map<string, string>();
  private profileReady = false;
  private profileTimer: ReturnType<typeof setTimeout> | undefined;
  private auditTimer: ReturnType<typeof setTimeout> | undefined;
  private settleTimer: ReturnType<typeof setTimeout> | undefined;
  private listeners = new Set<(e: TxnEvent) => void>();

  constructor() {
    effect(() => { const s = this.settings(); try { localStorage.setItem(SKEY, JSON.stringify(s)); } catch { /* storage may be unavailable */ } });
  }

  private loadSettings(): Settings {
    try { const raw = localStorage.getItem(SKEY); if (raw) return { ...defaultSettings(), ...JSON.parse(raw) as Partial<Settings>, name: '', email: '' }; } catch { /* ignore */ }
    return { ...defaultSettings(), name: '', email: '' };
  }

  /* ───────────── session / loading ───────────── */
  applyUser(u: UserDto) {
    this.settings.update(s => ({
      ...s, name: u.name, email: u.email, currency: u.currency, locale: u.locale, dateFormat: u.dateFormat, timezone: u.timeZone, monthStartDay: u.monthStartDay,
      theme: (['light', 'dark', 'system'].includes(u.theme) ? u.theme : 'system') as Settings['theme'], accent: u.accent === 'blue' ? 'teal' : u.accent, twoFactor: u.twoFactorEnabled,
    }));
    this.profileReady = true;
  }
  /** Forget everything (sign-out). UI preferences are kept. */
  clear() {
    this.accounts.set([]); this.adjustments.set([]); this.categories.set([]); this.budgets.set([]); this.goals.set([]); this.recurring.set([]); this.debts.set([]); this.audit.set([]);
    this.recent.set([]); this.notices.set([]); this.accountBalances.set(new Map()); this.budgetStats.set(new Map()); this.txnMap.set(new Map()); this.agg.set(new Map());
    this.habits.set({ merchants: [], categories: [], tags: [], usage: {} });
    this.settings.update(s => ({ ...s, name: '', email: '' })); this.loaded.set(false); this.profileReady = false; this.idMap.clear(); this.chain = Promise.resolve();
  }

  /** Loads the small collections + the numbers the first screen needs. `silent` keeps the current screen (used for re-syncs). */
  async load(silent = false) {
    if (!silent) this.loading.set(true);
    try {
      const today = this.today(); const sd = this.settings().monthStartDay;
      const tm = monthRange(today, sd), lm = monthRange(addMonths(today, -1), sd), r6 = rangeFor('6m', today, sd);
      const [accs, cats, buds, goals, recs, debts, audit, adjDtos, recent, habits, notes] = await Promise.all([
        this.api.get<AccountDto[]>('/accounts', { includeArchived: true }), this.api.get<CategoryDto[]>('/categories'), this.api.get<BudgetDto[]>('/budgets'),
        this.api.get<GoalDto[]>('/goals'), this.api.get<RecurringDto[]>('/recurring'), this.api.get<DebtDto[]>('/debts'), this.api.get<AuditDto[]>('/me/audit', { take: 50 }),
        this.api.get<AdjustmentDto[]>('/accounts/adjustments'), this.api.get<PagedResult<TxnDto>>('/transactions', { pageSize: 6 }), this.api.get<HabitsDto>('/transactions/habits'),
        this.api.get<NotificationList>('/notifications'),
        // numbers the overview needs on first paint, seeded straight into the cache
        this.seed(`sum|${tm.from}|${tm.to}`, () => this.loadStats(tm)), this.seed(`sum|${lm.from}|${lm.to}`, () => this.loadStats(lm)),
        this.seed(`d|${tm.from}|${tm.to}`, () => this.loadByDay(tm)), this.seed(`m|${r6.from}|${r6.to}`, () => this.loadByMonth(r6)), this.seed(`nw|7`, () => this.loadNetWorth(7)),
      ]);
      this.accounts.set(accs.map(accountFrom)); this.accountBalances.set(new Map(accs.map(a => [a.id, a.balance])));
      this.categories.set(cats.map(categoryFrom)); this.adjustments.set(adjDtos.map(adjustmentFrom));
      this.budgets.set(buds.map(budgetFrom)); this.budgetStats.set(new Map(buds.map(b => [b.id, b])));
      const created = new Map(this.goals().map(g => [g.id, g.createdAt]));
      this.goals.set(goals.map(g => goalFrom(g, created.get(g.id) ?? this.today()))); this.recurring.set(recs.map(recurringFrom)); this.debts.set(debts.map(debtFrom));
      this.audit.set(audit.map(auditFrom)); this.habits.set(habits); this.setRecent(recent.items.map(txnFrom)); this.setNotices(notes);
      // needs the category list (icons), so it is seeded after the collections are in place
      await this.seed(`cat|${tm.from}|${tm.to}|expense`, () => this.loadByCategory(tm, 'expense'));
      this.loaded.set(true); this.txnVersion.update(v => v + 1);
      if (!silent) void this.processRecurring(true);
    } catch (e) { this.ui.toast(errMsg(e), { kind: 'err' }); }
    finally { this.loading.set(false); }
  }
  private async refreshAccounts() { const accs = await this.api.get<AccountDto[]>('/accounts', { includeArchived: true }); this.accountBalances.set(new Map(accs.map(a => [a.id, a.balance]))); }
  private async refreshBudgets() { const b = await this.api.get<BudgetDto[]>('/budgets'); this.budgetStats.set(new Map(b.map(x => [x.id, x]))); }
  private async refreshHabits() { this.habits.set(await this.api.get<HabitsDto>('/transactions/habits')); }
  private async refreshRecent() { const r = await this.api.get<PagedResult<TxnDto>>('/transactions', { pageSize: 6 }); this.setRecent(r.items.map(txnFrom)); }
  async refreshNotices() { this.setNotices(await this.api.get<NotificationList>('/notifications')); }
  private setRecent(items: Txn[]) { this.remember(items); this.recent.set(items); }
  private setNotices(n: NotificationList) {
    this.notices.set(n.items.map(x => ({
      id: x.id, level: x.level, title: x.title, body: x.body, icon: KIND_LABEL[x.kind]?.icon ?? 'info', date: x.createdAt.slice(0, 10), link: x.link ?? undefined, read: x.read, kind: KIND_LABEL[x.kind]?.label ?? x.kind,
    })));
  }
  private scheduleAudit() {
    clearTimeout(this.auditTimer);
    this.auditTimer = setTimeout(async () => { try { this.audit.set((await this.api.get<AuditDto[]>('/me/audit', { take: 50 })).map(auditFrom)); } catch { /* non-critical */ } }, 1200);
  }

  /* ───────────── server-computed statistics, cached (stale-while-revalidate) ───────────── */
  private agg = signal(new Map<string, { v: unknown; stale: boolean }>());
  private flying = new Set<string>();
  private gen = 0;
  /** Number of statistics currently being fetched (screens can show a skeleton while > 0). */
  readonly aggPending = signal(0);
  private cached<T>(key: string, load: () => Promise<T>, placeholder: () => T): T {
    const e = this.agg().get(key);
    if (!e || e.stale) queueMicrotask(() => void this.fetchAgg(key, load)); // never write signals while a computed is running
    return e ? (e.v as T) : placeholder();
  }
  private async fetchAgg<T>(key: string, load: () => Promise<T>) {
    if (this.flying.has(key)) return; this.flying.add(key); this.aggPending.update(n => n + 1); const g = this.gen;
    try { const v = await load(); this.agg.update(m => new Map(m).set(key, { v, stale: g !== this.gen })); } catch { /* keeps showing the previous value */ }
    finally { this.flying.delete(key); this.aggPending.update(n => n - 1); }
  }
  private async seed<T>(key: string, load: () => Promise<T>) { const v = await load(); this.agg.update(m => new Map(m).set(key, { v, stale: false })); }
  /** Marks every cached statistic stale: whatever is on screen refreshes, nothing flickers to zero. */
  private invalidate() { this.gen++; this.agg.update(m => new Map([...m].map(([k, e]) => [k, { ...e, stale: true }]))); }

  private loadStats = async (r: { from: string; to: string }) => {
    const s = await this.api.get<PeriodSummary>('/reports/summary', { from: r.from, to: r.to });
    return { income: s.income, expense: s.expense, net: s.net, savingRate: s.savingRate, count: s.count };
  };
  private loadByMonth = async (r: { from: string; to: string }) => (await this.api.get<BucketPoint[]>('/reports/series', { from: r.from, to: r.to, bucket: 'month' })).map(p => ({ key: p.key, label: monthLabel(p.key), income: p.income, expense: p.expense, net: p.net }));
  private loadByDay = async (r: { from: string; to: string }) => (await this.api.get<BucketPoint[]>('/reports/series', { from: r.from, to: r.to, bucket: 'day' })).map(p => ({ key: p.key, label: p.key.slice(8) + '/' + p.key.slice(5, 7), income: p.income, expense: p.expense, net: p.net }));
  private loadByCategory = async (r: { from: string; to: string }, kind: string) => (await this.api.get<CategoryTotalDto[]>('/reports/by-category', { from: r.from, to: r.to, kind })).map(c => {
    const id = c.categoryId ?? 'none'; return { id, name: c.name, color: c.color, icon: this.cat(id)?.icon ?? 'dots', value: c.total, pct: c.share };
  });
  private loadNetWorth = async (months: number) => (await this.api.get<NetWorthPoint[]>('/reports/net-worth', { months })).map(p => ({ key: p.key, label: monthLabel(p.key), assets: p.assets, liabilities: p.liabilities, net: p.netWorth }));

  stats(r: { from: string; to: string }) {
    return this.cached(`sum|${r.from}|${r.to}`, () => this.loadStats(r), () => ({ income: 0, expense: 0, net: 0, savingRate: 0, count: 0 }));
  }
  readonly thisMonth = computed(() => monthRange(this.today(), this.startDay()));
  readonly lastMonth = computed(() => monthRange(addMonths(this.today(), -1), this.startDay()));
  readonly monthStats = computed(() => this.stats(this.thisMonth()));
  readonly lastMonthStats = computed(() => this.stats(this.lastMonth()));

  byMonth(r: { from: string; to: string }) {
    return this.cached(`m|${r.from}|${r.to}`, () => this.loadByMonth(r), () => {
      const out: { key: string; label: string; income: number; expense: number; net: number }[] = []; let cur = startOfMonth(r.from);
      while (cur <= r.to) { const k = monthKey(cur); out.push({ key: k, label: monthLabel(k), income: 0, expense: 0, net: 0 }); cur = addMonths(cur, 1); }
      return out;
    });
  }
  byDay(r: { from: string; to: string }) {
    return this.cached(`d|${r.from}|${r.to}`, () => this.loadByDay(r), () => {
      const out: { key: string; label: string; income: number; expense: number; net: number }[] = [];
      for (let d = r.from; d <= r.to && out.length <= 400; d = addDays(d, 1)) out.push({ key: d, label: d.slice(8) + '/' + d.slice(5, 7), income: 0, expense: 0, net: 0 });
      return out;
    });
  }
  /** Expense (or income) by top-level category */
  byCategory(r: { from: string; to: string }, kind: 'expense' | 'income' = 'expense') {
    return this.cached(`cat|${r.from}|${r.to}|${kind}`, () => this.loadByCategory(r, kind), () => [] as { id: string; name: string; color: string; icon: string; value: number; pct: number }[]);
  }
  netWorthSeries(months = 12) {
    return this.cached(`nw|${months}`, () => this.loadNetWorth(months), () => {
      const out: { key: string; label: string; assets: number; liabilities: number; net: number }[] = [];
      for (let i = months - 1; i >= 0; i--) { const k = monthKey(addMonths(this.today(), -i)); out.push({ key: k, label: monthLabel(k), assets: 0, liabilities: 0, net: 0 }); }
      return out;
    });
  }
  /** Balances of every account at the given dates (for sparklines). */
  balanceSeries(dates: string[]) {
    const cur = this.accountBalances();
    return this.cached(`bal|${dates.join(',')}`, async () => {
      const r = await this.api.get<Record<string, Record<string, number>>>('/accounts/balance-series', { dates: dates.join(',') });
      return new Map(dates.map(d => [d, new Map(Object.entries(r[d] ?? {}))] as const));
    }, () => new Map(dates.map(d => [d, cur] as const)));
  }
  byAccount(r: { from: string; to: string }) { return this.cached(`acc|${r.from}|${r.to}`, () => this.api.get<ByAccountDto[]>('/reports/by-account', { from: r.from, to: r.to }), () => [] as ByAccountDto[]); }
  categoryDetail(r: { from: string; to: string }) { return this.cached(`cd|${r.from}|${r.to}`, () => this.api.get<CategoryDetailDto[]>('/reports/category-detail', { from: r.from, to: r.to }), () => [] as CategoryDetailDto[]); }
  /** Years that contain transactions (reports picker). */
  years(): string[] {
    const r = this.cached('range', () => this.api.get<{ first: string | null; last: string | null }>('/reports/range'), () => ({ first: null as string | null, last: null as string | null }));
    const now = Number(this.today().slice(0, 4)); const to = Math.max(now, Number((r.last ?? this.today()).slice(0, 4))), from = Math.min(now, Number((r.first ?? this.today()).slice(0, 4))); const ys: string[] = [];
    for (let y = to; y >= from; y--) ys.push(String(y)); return ys;
  }
  /** A cached server-side list (top-N tables in reports). */
  topTxns(q: TxnQuery) {
    return this.cached('top|' + JSON.stringify(q), async () => (await this.txnPage(q)).items, () => [] as Txn[]);
  }

  /* ───────────── transactions: server-side paging ───────────── */
  private txnParams(q: TxnQuery) {
    return { q: q.q?.trim() || undefined, type: q.type || undefined, accountId: q.accountId || undefined, categoryId: q.categoryId || undefined, from: q.from || undefined, to: q.to || undefined,
      min: q.min || undefined, max: q.max || undefined, tag: q.tag || undefined, sort: q.sort || undefined, page: q.page ?? 1, pageSize: q.pageSize ?? 50, recurringId: q.recurringId || undefined, debtId: q.debtId || undefined };
  }
  /** One page of the filtered ledger (the server also returns the filtered totals). */
  async txnPage(q: TxnQuery): Promise<PagedResult<Txn>> {
    const r = await this.api.get<PagedResult<TxnDto>>('/transactions', this.txnParams(q)); const items = r.items.map(txnFrom); this.remember(items);
    return { ...r, items } as PagedResult<Txn>;
  }
  /** Every row matching the filter (exports, backups). Pages are fetched in parallel. */
  async txnAll(q: TxnQuery = {}): Promise<Txn[]> {
    const size = 5000; const first = await this.api.get<PagedResult<TxnDto>>('/transactions', { ...this.txnParams(q), page: 1, pageSize: size });
    const pages = Math.ceil(first.total / size); const rest = pages > 1 ? await Promise.all(Array.from({ length: pages - 1 }, (_, i) => this.api.get<PagedResult<TxnDto>>('/transactions', { ...this.txnParams(q), page: i + 2, pageSize: size }))) : [];
    return [first, ...rest].flatMap(r => r.items.map(txnFrom));
  }
  /** Cache of every transaction seen so far (detail view, editing, undo). */
  readonly txnById = (id?: string | null) => (id ? this.txnMap().get(id) : undefined);
  private remember(items: Txn[]) { if (!items.length) return; this.txnMap.update(m => { const n = new Map(m); for (const t of items) n.set(t.id, t); return n; }); }
  async loadTxn(id: string) { const dto = await this.api.get<TxnDto>(`/transactions/${this.real(id)}`); this.remember([txnFrom(dto)]); }
  /** Subscribe to local transaction changes (lists update instantly, before the server answers). Returns the unsubscribe function. */
  onTxn(fn: (e: TxnEvent) => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private emit(e: TxnEvent) { this.listeners.forEach(l => l(e)); }
  private pushRecent(t: Txn) { this.recent.update(r => [t, ...r.filter(x => x.id !== t.id)].sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)).slice(0, 6)); }

  /* ───────────── serial write queue + id swapping ───────────── */
  private real = (id: string) => this.idMap.get(id) ?? id;
  private realOpt = (id?: string | null) => (id ? this.real(id) : id);
  /** Runs `fn` after all earlier writes. On failure: toast, then re-sync from the server. */
  private job<T = void>(fn: () => Promise<T>): Promise<T | undefined> {
    const run = this.chain.then(fn);
    this.chain = run.catch(async e => { this.ui.toast(errMsg(e), { kind: 'err' }); try { await this.load(true); } catch { /* offline */ } });
    return run.then(v => { this.scheduleAudit(); return v; }, () => undefined);
  }
  private find<T extends { id: string }>(list: T[], id: string): T | undefined { return list.find(x => x.id === id) ?? list.find(x => x.id === this.real(id)); }
  /** After any confirmed transaction write: refresh everything derived from the ledger (debounced). */
  private touch() {
    this.invalidate(); this.txnVersion.update(v => v + 1);
    clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => void Promise.allSettled([this.refreshAccounts(), this.refreshBudgets(), this.refreshHabits(), this.refreshRecent(), this.refreshNotices()]), 250);
  }
  private swap(tmp: string, real: string) {
    if (tmp === real) return; this.idMap.set(tmp, real); const m = (v: string) => (v === tmp ? real : v); const o = (v?: string) => (v === tmp ? real : v);
    this.accounts.update(x => x.map(a => (a.id === tmp ? { ...a, id: real } : a)));
    this.accountBalances.update(b => { if (!b.has(tmp)) return b; const n = new Map(b); n.set(real, n.get(tmp)!); n.delete(tmp); return n; });
    this.adjustments.update(x => x.map(a => (a.accountId === tmp ? { ...a, accountId: real } : a)));
    this.categories.update(x => x.map(c => (c.id === tmp || c.parentId === tmp ? { ...c, id: m(c.id), parentId: o(c.parentId) } : c)));
    this.txnMap.update(mp => { const n = new Map<string, Txn>(); for (const [k, t] of mp) { const nt = (t.id === tmp || t.accountId === tmp || t.toAccountId === tmp || t.categoryId === tmp) ? { ...t, id: m(t.id), accountId: m(t.accountId), toAccountId: o(t.toAccountId), categoryId: o(t.categoryId) } : t; n.set(m(k), nt); } return n; });
    this.recent.update(x => x.map(t => (t.id === tmp ? { ...t, id: real } : t)));
    this.budgets.update(x => x.map(b => (b.id === tmp || b.categoryIds.includes(tmp) ? { ...b, id: m(b.id), categoryIds: b.categoryIds.map(m) } : b)));
    this.goals.update(x => x.map(g => (g.id === tmp || g.accountId === tmp ? { ...g, id: m(g.id), accountId: o(g.accountId) } : g)));
    this.recurring.update(x => x.map(r => (r.id === tmp || r.accountId === tmp || r.categoryId === tmp ? { ...r, id: m(r.id), accountId: m(r.accountId), categoryId: o(r.categoryId) } : r)));
    this.debts.update(x => x.map(d => (d.id === tmp ? { ...d, id: real } : d)));
  }

  /* ───────────── profile & local preferences ───────────── */
  patchSettings(p: Partial<Settings>) {
    this.settings.update(s => ({ ...s, ...p }));
    if (this.profileReady && PROFILE_KEYS.some(k => k in p)) this.queueProfileSave();
  }
  private queueProfileSave() {
    clearTimeout(this.profileTimer);
    this.profileTimer = setTimeout(() => void this.job(async () => {
      const s = this.settings();
      await this.api.put('/me', { name: s.name, currency: s.currency, locale: s.locale, dateFormat: s.dateFormat, timeZone: s.timezone, monthStartDay: s.monthStartDay, theme: s.theme, accent: s.accent, twoFactorEnabled: s.twoFactor });
      this.touch(); // month boundaries may have changed
    }), 400);
  }

  /* ───────────── backup / reset ───────────── */
  async snapshot(): Promise<AppData> {
    return {
      accounts: this.accounts(), adjustments: this.adjustments(), categories: this.categories(), txns: await this.txnAll(), budgets: this.budgets(),
      goals: this.goals(), recurring: this.recurring(), debts: this.debts(), audit: this.audit(), settings: this.settings(),
    };
  }
  async resetSample() { await this.job(async () => { await this.api.post('/me/reset', { sample: true }); await this.load(true); this.touch(); }); this.ui.toast('Đã nạp lại dữ liệu mẫu'); }
  async clearAll() { await this.job(async () => { await this.api.post('/me/reset', { sample: false }); await this.load(true); this.touch(); }); this.ui.toast('Đã xóa toàn bộ dữ liệu'); }
  /** Replaces the server data with a backup file (ids are re-mapped; debt payment history is not replayed). */
  async restore(d: AppData) {
    await this.job(async () => {
      await this.api.post('/me/reset', { sample: false });
      const cur = (await this.api.get<CategoryDto[]>('/categories')).map(categoryFrom); const cmap = new Map<string, string>(); const amap = new Map<string, string>();
      const cats = [...d.categories].sort((a, b) => (a.parentId ? 1 : 0) - (b.parentId ? 1 : 0));
      for (const c of cats) {
        const parent = c.parentId ? cmap.get(c.parentId) : undefined;
        const hit = cur.find(x => x.name === c.name && x.kind === c.kind && (x.parentId ?? undefined) === parent);
        if (hit) { cmap.set(c.id, hit.id); continue; }
        const made = await this.api.post<CategoryDto>('/categories', { ...categoryInput({ ...c, parentId: parent }) }); cmap.set(c.id, made.id); cur.push(categoryFrom(made));
      }
      const adjSum = (id: string) => sum(d.adjustments.filter(j => j.accountId === id).map(j => j.delta));
      for (const a of d.accounts) {
        const made = await this.api.post<AccountDto>('/accounts', accountInput({ ...a, initialBalance: a.initialBalance + adjSum(a.id) })); amap.set(a.id, made.id);
        if (a.status === 'archived') await this.api.post(`/accounts/${made.id}/archive`);
      }
      const rows = d.txns.filter(t => amap.has(t.accountId)).map(t => txnInput({ ...t, accountId: amap.get(t.accountId)!, toAccountId: t.toAccountId ? amap.get(t.toAccountId) : undefined, categoryId: t.categoryId ? cmap.get(t.categoryId) : undefined }));
      for (let i = 0; i < rows.length; i += 1000) await this.api.post<ImportResult>('/transactions/import', { items: rows.slice(i, i + 1000), skipDuplicates: false });
      for (const b of d.budgets) await this.api.post('/budgets', budgetInput({ ...b, categoryIds: b.categoryIds.map(id => cmap.get(id)).filter((x): x is string => !!x) }));
      for (const g of d.goals) {
        const made = await this.api.post<GoalDto>('/goals', goalInput({ ...g, accountId: g.accountId ? amap.get(g.accountId) : undefined }));
        for (const c of g.contributions) await this.api.post(`/goals/${made.id}/contributions`, { amount: c.amount, date: c.date, note: c.note });
      }
      for (const r of d.recurring) if (amap.has(r.accountId)) await this.api.post('/recurring', recurringInput({ ...r, accountId: amap.get(r.accountId)!, categoryId: r.categoryId ? cmap.get(r.categoryId) : undefined }));
      for (const x of d.debts) await this.api.post('/debts', debtInput(x));
      await this.load(true); this.touch();
    });
  }

  /* ───────────── formatting bound to settings ───────────── */
  readonly currency = computed(() => this.settings().currency);
  /** Honors "hide balances" (privacy mode) everywhere money is displayed as text. */
  money = (n: number, sign = false) => (this.settings().hideBalances ? '••••••' : fmtMoney(n, this.settings().currency, this.settings().locale, { sign }));
  compact = (n: number) => (this.settings().hideBalances ? '•••' : fmtCompact(n, this.settings().currency, this.settings().locale));
  date = (s: string) => fmtDate(s, this.settings().dateFormat);
  friendly = (s: string) => friendlyDate(s, this.today(), this.settings().dateFormat);
  readonly startDay = computed(() => this.settings().monthStartDay);

  /* ───────────── lookups ───────────── */
  readonly catMap = computed(() => new Map(this.categories().map(c => [c.id, c])));
  readonly accMap = computed(() => new Map(this.accounts().map(a => [a.id, a])));
  cat = (id?: string) => (id ? this.catMap().get(id) : undefined);
  acc = (id?: string) => (id ? this.accMap().get(id) : undefined);
  childrenOf = (id: string) => this.categories().filter(c => c.parentId === id);
  /** id + all descendants */
  withChildren(ids: string[]): Set<string> {
    const s = new Set(ids); this.categories().forEach(c => { if (c.parentId && s.has(c.parentId)) s.add(c.id); }); return s;
  }
  topOf(id?: string): Category | undefined { let c = this.cat(id); while (c?.parentId) c = this.cat(c.parentId); return c; }
  catPath(id?: string): string { const c = this.cat(id); if (!c) return 'Chưa phân loại'; return c.parentId ? `${this.cat(c.parentId)?.name} › ${c.name}` : c.name; }

  /* ───────────── balances (server truth + optimistic deltas) ───────────── */
  readonly balances = computed(() => this.accountBalances());
  balance = (id: string) => this.accountBalances().get(id) ?? 0;
  private effectOf(t: Txn, sign: 1 | -1) {
    this.accountBalances.update(b => {
      const n = new Map(b); const add = (id: string | undefined, v: number) => { if (id) n.set(id, (n.get(id) ?? 0) + v); };
      if (t.type === 'income') add(t.accountId, sign * t.amount); else if (t.type === 'expense') add(t.accountId, -sign * t.amount);
      else { add(t.accountId, -sign * t.amount); add(t.toAccountId, sign * t.amount); }
      return n;
    });
  }
  readonly activeAccounts = computed(() => this.accounts().filter(a => a.status === 'active'));
  readonly totalBalance = computed(() => sum(this.activeAccounts().filter(a => a.type !== 'credit').map(a => this.balance(a.id))));
  readonly liquidBalance = computed(() => sum(this.activeAccounts().filter(a => ['cash', 'bank', 'ewallet'].includes(a.type)).map(a => this.balance(a.id))));
  readonly cardDebt = computed(() => sum(this.activeAccounts().filter(a => a.type === 'credit').map(a => Math.max(0, -this.balance(a.id)))));
  readonly debtRemainingTotal = computed(() => sum(this.debts().filter(d => !d.archived).map(d => this.debtRemaining(d))));
  readonly totalAssets = computed(() => this.totalBalance());
  readonly totalLiabilities = computed(() => this.debtRemainingTotal() + this.cardDebt());
  readonly netWorth = computed(() => this.totalAssets() - this.totalLiabilities());

  /* ───────────── transaction writes ───────────── */
  private txnBody(t: Txn) {
    const b = txnInput(t);
    return { ...b, categoryId: this.realOpt(b.categoryId), accountId: this.real(b.accountId), toAccountId: this.realOpt(b.toAccountId) };
  }
  addTxn(d: Omit<Txn, 'id' | 'createdAt' | 'updatedAt'>): Txn {
    const now = new Date().toISOString();
    const t: Txn = { ...d, id: uid(), createdAt: now, updatedAt: now };
    this.remember([t]); this.effectOf(t, 1); this.pushRecent(t); this.emit({ kind: 'add', txn: t });
    void this.job(async () => {
      const cur = this.txnById(t.id) ?? t;
      const dto = await this.api.post<TxnDto>('/transactions', this.txnBody(cur));
      this.swap(t.id, dto.id); const real = txnFrom(dto); this.remember([real]); this.recent.update(x => x.map(y => (y.id === dto.id ? real : y)));
      this.emit({ kind: 'update', txn: real, oldId: t.id }); this.touch();
    });
    return t;
  }
  updateTxn(id: string, p: Partial<Txn>) {
    const old = this.txnById(id); const next = old ? { ...old, ...p, updatedAt: new Date().toISOString() } : undefined;
    if (old && next) { this.effectOf(old, -1); this.effectOf(next, 1); this.remember([next]); this.recent.update(x => x.map(y => (y.id === id ? next : y))); this.emit({ kind: 'update', txn: next }); }
    void this.job(async () => {
      const cur = this.txnById(id) ?? this.txnById(this.real(id)); if (!cur) return;
      const dto = await this.api.put<TxnDto>(`/transactions/${this.real(id)}`, this.txnBody(cur));
      const fresh = txnFrom(dto); this.remember([fresh]); this.recent.update(x => x.map(y => (y.id === fresh.id ? fresh : y))); this.emit({ kind: 'update', txn: fresh }); this.touch();
    });
  }
  deleteTxn(id: string, silent = false) {
    const t = this.txnById(id) ?? this.txnById(this.real(id)); if (!t) return;
    this.effectOf(t, -1); this.recent.update(x => x.filter(y => y.id !== t.id)); this.emit({ kind: 'delete', txn: t });
    void this.job(async () => { await this.api.del(`/transactions/${this.real(id)}`); this.touch(); });
    if (!silent) this.ui.toast('Đã xóa giao dịch', { action: { label: 'Hoàn tác', fn: () => this.undelete([t]) } });
  }
  deleteMany(ids: string[]) {
    const removed = ids.map(id => this.txnById(id)).filter((t): t is Txn => !!t);
    for (const t of removed) { this.effectOf(t, -1); this.emit({ kind: 'delete', txn: t }); }
    this.recent.update(x => x.filter(y => !ids.includes(y.id)));
    void this.job(async () => { await this.api.post('/transactions/bulk-delete', { ids: removed.map(t => this.real(t.id)) }); this.touch(); });
    this.ui.toast(`Đã xóa ${removed.length} giao dịch`, { action: { label: 'Hoàn tác', fn: () => this.undelete(removed) } });
  }
  private undelete(list: Txn[]) {
    for (const t of list) { this.effectOf(t, 1); this.emit({ kind: 'add', txn: t }); this.pushRecent(t); }
    void this.job(async () => { for (const t of list) await this.api.post(`/transactions/${this.real(t.id)}/restore`); this.touch(); });
  }
  /** Re-categorizes the selected rows of the matching kind; returns how many were changed locally. */
  bulkCategory(ids: string[], categoryId: string): number {
    const kind = this.cat(categoryId)?.kind; const hit = ids.map(id => this.txnById(id)).filter((t): t is Txn => !!t && t.type === kind);
    for (const t of hit) { const n = { ...t, categoryId }; this.remember([n]); this.emit({ kind: 'update', txn: n }); }
    if (hit.length) void this.job(async () => { await this.api.post('/transactions/bulk-category', { ids: hit.map(t => this.real(t.id)), categoryId: this.real(categoryId) }); this.touch(); });
    return hit.length;
  }
  duplicateTxn(id: string) {
    const t = this.txnById(id); if (!t) return;
    const { id: _i, createdAt: _c, updatedAt: _u, attachment: _a, attachments: _as, ...rest } = t;
    const n = this.addTxn({ ...rest, date: this.today(), time: nowTime(), recurringId: undefined, debtId: undefined });
    this.ui.toast('Đã nhân bản giao dịch', { action: { label: 'Sửa', fn: () => this.ui.openTxn({ ...n, _editing: true }) } });
  }
  /** Receipt files live on the server; they are uploaded after the transaction exists. */
  attach(txnId: string, file: File) {
    void this.job(async () => {
      const dto = await this.api.upload<AttachmentDto>(`/transactions/${this.real(txnId)}/attachments`, file);
      const t = this.txnById(this.real(txnId)) ?? this.txnById(txnId); if (t) { const n = { ...t, attachments: [...(t.attachments ?? []), dto], attachment: dto.fileName }; this.remember([n]); this.emit({ kind: 'update', txn: n }); }
    });
  }
  removeAttachment(txnId: string, attId: string) {
    const t = this.txnById(txnId); if (t) { const rest = (t.attachments ?? []).filter(a => a.id !== attId); const n = { ...t, attachments: rest, attachment: rest[0]?.fileName }; this.remember([n]); this.emit({ kind: 'update', txn: n }); }
    void this.job(async () => { await this.api.del(`/attachments/${attId}`); });
  }
  attachmentBlob(attId: string) { return this.api.blob(`/attachments/${attId}`); }

  /* ───────────── suggestions (server-computed habits) ───────────── */
  readonly allTags = computed(() => this.habits().tags);
  suggestCategories(type: 'income' | 'expense', text = '', accountId?: string): string[] {
    const q = text.trim().toLowerCase(); const h = this.habits(); const score = new Map<string, number>();
    for (const c of h.categories) { if (c.type !== type) continue; score.set(c.categoryId, (score.get(c.categoryId) ?? 0) + c.count + (accountId && c.accountId === accountId ? 0.5 * c.count : 0)); }
    if (q) for (const m of h.merchants) if (m.type === type && m.categoryId && m.merchant.toLowerCase().includes(q)) score.set(m.categoryId, (score.get(m.categoryId) ?? 0) + 6 * m.count);
    return [...score.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]).filter(id => !this.cat(id)?.hidden);
  }
  suggestAccount(categoryId?: string): string | undefined {
    const cnt = new Map<string, number>();
    for (const c of this.habits().categories) if (!categoryId || c.categoryId === categoryId) cnt.set(c.accountId, (cnt.get(c.accountId) ?? 0) + c.count);
    return [...cnt.entries()].filter(([id]) => this.acc(id)?.status === 'active').sort((a, b) => b[1] - a[1])[0]?.[0];
  }
  merchantSuggestions(q: string): string[] {
    const s = q.trim().toLowerCase(); if (!s) return [];
    const m = new Map<string, number>(); for (const x of this.habits().merchants) if (x.merchant.toLowerCase().includes(s)) m.set(x.merchant, (m.get(x.merchant) ?? 0) + x.count);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(e => e[0]);
  }
  /** Account most often used with this exact merchant. */
  accountForMerchant(m: string): string | undefined {
    const cnt = new Map<string, number>(); for (const x of this.habits().merchants) if (x.merchant === m) cnt.set(x.accountId, (cnt.get(x.accountId) ?? 0) + x.count);
    return [...cnt.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  }
  /** Most likely category for free text (import wizard): a known merchant contained in the text. */
  categoryForText(text: string, type: 'income' | 'expense'): string | undefined {
    const t = text.toLowerCase().trim(); if (!t) return undefined; let best: { id: string; n: number } | undefined;
    for (const m of this.habits().merchants) if (m.type === type && m.categoryId && t.includes(m.merchant.toLowerCase()) && (!best || m.count > best.n)) best = { id: m.categoryId, n: m.count };
    return best?.id;
  }

  /* ───────────── accounts ───────────── */
  addAccount(a: Omit<Account, 'id' | 'createdAt' | 'status'>) {
    const acc: Account = { ...a, id: uid(), createdAt: this.today(), status: 'active' };
    this.accounts.update(x => [...x, acc]); this.accountBalances.update(b => new Map(b).set(acc.id, acc.initialBalance));
    void this.job(async () => { const cur = this.find(this.accounts(), acc.id) ?? acc; const dto = await this.api.post<AccountDto>('/accounts', accountInput(cur)); this.swap(acc.id, dto.id); this.touch(); });
    return acc;
  }
  updateAccount(id: string, p: Partial<Account>) {
    const old = this.find(this.accounts(), id); const prev = old?.status;
    if (old && p.initialBalance !== undefined) this.accountBalances.update(b => new Map(b).set(id, (b.get(id) ?? 0) + p.initialBalance! - old.initialBalance));
    this.accounts.update(x => x.map(a => (a.id === id ? { ...a, ...p } : a)));
    void this.job(async () => {
      const cur = this.find(this.accounts(), id); if (!cur) return; const rid = this.real(cur.id);
      if (Object.keys(p).some(k => k !== 'status')) await this.api.put<AccountDto>(`/accounts/${rid}`, accountInput(cur));
      if (p.status && p.status !== prev) await this.api.post(`/accounts/${rid}/${p.status === 'archived' ? 'archive' : 'restore'}`);
      this.touch();
    });
  }
  setArchived(id: string, archived: boolean) { this.updateAccount(id, { status: archived ? 'archived' : 'active' }); }
  /** Resolves false when the account still has transactions (ask the server — the ledger is not held here). */
  async deleteAccount(id: string): Promise<boolean> {
    try { const r = await this.api.get<PagedResult<TxnDto>>('/transactions', { accountId: this.real(id), pageSize: 1 }); if (r.total > 0) return false; } catch { return false; }
    this.accounts.update(x => x.filter(a => a.id !== id)); this.adjustments.update(x => x.filter(a => a.accountId !== id));
    void this.job(async () => { await this.api.del(`/accounts/${this.real(id)}`); this.touch(); });
    return true;
  }
  adjustBalance(id: string, newBalance: number, note: string) {
    const before = this.balance(id); const delta = newBalance - before; if (delta === 0) return;
    this.adjustments.update(x => [{ id: uid(), accountId: id, delta, before, after: newBalance, note, date: this.today() }, ...x]); this.accountBalances.update(b => new Map(b).set(id, newBalance));
    void this.job(async () => {
      const rid = this.real(id); await this.api.post(`/accounts/${rid}/adjust`, { newBalance, note });
      const fresh = (await this.api.get<AdjustmentDto[]>(`/accounts/${rid}/adjustments`)).map(adjustmentFrom);
      this.adjustments.update(x => [...fresh, ...x.filter(a => a.accountId !== rid && a.accountId !== id)]); this.touch();
    });
  }

  /* ───────────── categories ───────────── */
  addCategory(c: Omit<Category, 'id'>, budget?: number) {
    const cat: Category = { ...c, id: uid() }; this.categories.update(x => [...x, cat]);
    void this.job(async () => {
      const cur = this.find(this.categories(), cat.id) ?? cat;
      const dto = await this.api.post<CategoryDto>('/categories', { ...categoryInput(cur), parentId: this.realOpt(cur.parentId) ?? null }); this.swap(cat.id, dto.id); void this.refreshHabits();
    });
    this.syncCatBudget(cat.id, cat.name, cat.icon, cat.color, budget); return cat;
  }
  updateCategory(id: string, p: Partial<Category>, budget?: number) {
    this.categories.update(x => x.map(c => (c.id === id ? { ...c, ...p } : c))); const c = this.cat(id);
    void this.job(async () => {
      const cur = this.find(this.categories(), id); if (!cur) return;
      await this.api.put<CategoryDto>(`/categories/${this.real(cur.id)}`, { ...categoryInput(cur), parentId: this.realOpt(cur.parentId) ?? null });
    });
    if (c) this.syncCatBudget(id, c.name, c.icon, c.color, budget);
  }
  /** Moves a category one step up (-1) or down (+1) among its siblings. */
  moveCategory(id: string, dir: -1 | 1) { const i = this.siblingsOf(id).findIndex(x => x.id === id); if (i >= 0) this.placeCategory(id, i + dir); }
  private siblingsOf(id: string) { const c = this.cat(id); return c ? this.categories().filter(x => x.kind === c.kind && (x.parentId ?? '') === (c.parentId ?? '')) : []; }
  /** Puts a category at `index` among its siblings (same kind and parent) and saves the new order. */
  placeCategory(id: string, index: number) {
    const sib = this.siblingsOf(id); const from = sib.findIndex(x => x.id === id); const to = Math.max(0, Math.min(sib.length - 1, index));
    if (from < 0 || from === to) return;
    const [m] = sib.splice(from, 1); sib.splice(to, 0, m);
    const order = new Map(sib.map((x, i) => [x.id, i + 1]));
    this.categories.update(x => x.map(y => (order.has(y.id) ? { ...y, sortOrder: order.get(y.id) } : y)).sort((a, b) => (a.sortOrder ?? 1e9) - (b.sortOrder ?? 1e9)));
    void this.job(async () => { await this.api.put('/categories/reorder', { ids: sib.map(x => this.real(x.id)) }); });
  }
  /** A category's own budget is a `category`-kind budget that targets only that category. */
  private catBudgetOf = (id: string) => this.budgets().find(b => b.kind === 'category' && b.categoryIds.length === 1 && b.categoryIds[0] === id);
  private syncCatBudget(id: string, name: string, icon: string, color: string, amount?: number) {
    if (amount === undefined) return; const ex = this.catBudgetOf(id);
    if (!amount) { if (ex) this.deleteBudget(ex.id, true); return; }
    if (ex) this.updateBudget(ex.id, { amount, name, icon, color });
    else this.addBudget({ name, kind: 'category', amount, categoryIds: [id], rollover: false, icon, color });
  }
  categoryBudget = (id: string) => this.catBudgetOf(id)?.amount ?? 0;
  /** Transactions in this category (server count) + sub-categories. */
  categoryUsage = (id: string) => (this.habits().usage[id] ?? 0) + this.categories().filter(c => c.parentId === id).length;
  deleteCategory(id: string, moveTo?: string) {
    const ids = this.withChildren([id]);
    this.categories.update(x => x.filter(c => !ids.has(c.id)));
    this.budgets.update(x => x.filter(b => !(b.kind === 'category' && b.categoryIds.length === 1 && ids.has(b.categoryIds[0]))).map(b => ({ ...b, categoryIds: b.categoryIds.filter(c => !ids.has(c)) })));
    void this.job(async () => { await this.api.del(`/categories/${this.real(id)}`, { moveTo: this.realOpt(moveTo) }); await this.refreshHabits(); this.touch(); });
  }

  /* ───────────── budgets (progress is computed by the server) ───────────── */
  budgetRange(b: Budget, ref = this.today()): { from: string; to: string } {
    if (b.kind === 'weekly') { const f = startOfWeek(ref); return { from: f, to: addDays(f, 6) }; }
    if ((b.kind === 'custom' || b.kind === 'event') && b.start && b.end) return { from: b.start, to: b.end };
    return monthRange(ref, this.startDay());
  }
  budgetStatus(b: Budget): BudgetStatus {
    const d = this.budgetStats().get(b.id) ?? this.budgetStats().get(this.real(b.id));
    if (!d) { const r = this.budgetRange(b); return { budget: b, ...r, limit: b.amount, carry: 0, spent: 0, remaining: b.amount, pct: 0, forecast: 0, daysLeft: Math.max(0, daysBetween(this.today(), r.to)), level: 'ok', trend: [] }; }
    return { budget: b, from: d.from, to: d.to, limit: d.limit, carry: d.carry, spent: d.spent, remaining: d.remaining, pct: d.percentUsed, forecast: d.forecast, daysLeft: d.daysLeft, level: d.level, trend: d.trend ?? [] };
  }
  readonly budgetStatuses = computed(() => this.budgets().map(b => this.budgetStatus(b)));
  private budgetBody(b: Budget) { const i = budgetInput(b); return { ...i, categoryIds: i.categoryIds.map(this.real) }; }
  addBudget(b: Omit<Budget, 'id'>) {
    const n: Budget = { ...b, id: uid() }; this.budgets.update(x => [...x, n]);
    void this.job(async () => { const cur = this.find(this.budgets(), n.id) ?? n; const dto = await this.api.post<BudgetDto>('/budgets', this.budgetBody(cur)); this.swap(n.id, dto.id); await this.refreshBudgets(); void this.refreshNotices(); });
    return n;
  }
  updateBudget(id: string, p: Partial<Budget>) {
    this.budgets.update(x => x.map(b => (b.id === id ? { ...b, ...p } : b)));
    void this.job(async () => { const cur = this.find(this.budgets(), id); if (cur) await this.api.put<BudgetDto>(`/budgets/${this.real(cur.id)}`, this.budgetBody(cur)); await this.refreshBudgets(); void this.refreshNotices(); });
  }
  deleteBudget(id: string, silent = false) {
    const b = this.find(this.budgets(), id); this.budgets.update(x => x.filter(y => y.id !== id && y.id !== b?.id));
    void this.job(async () => { await this.api.del(`/budgets/${this.real(id)}`); });
    if (b && !silent) this.ui.toast('Đã xóa ngân sách', { action: { label: 'Hoàn tác', fn: () => {
      this.budgets.update(x => [...x, b]);
      void this.job(async () => { await this.api.post<BudgetDto>(`/budgets/${this.real(b.id)}/restore`); await this.refreshBudgets(); });
    } } });
  }

  /* ───────────── goals ───────────── */
  goalCurrent = (g: Goal) => sum(g.contributions.map(c => c.amount));
  goalInfo(g: Goal) {
    const cur = this.goalCurrent(g); const remaining = Math.max(0, g.target - cur); const pct = g.target ? clamp(cur / g.target, 0, 1) : 0;
    const monthsLeft = Math.max(0.5, daysBetween(this.today(), g.deadline) / 30.4);
    const recommend = remaining / monthsLeft;
    const since = addMonths(this.today(), -3);
    const recent = sum(g.contributions.filter(c => c.date > since).map(c => c.amount)) / 3;
    const eta = remaining === 0 ? this.today() : recent > 0 ? addDays(this.today(), Math.round((remaining / recent) * 30.4)) : '';
    const onTrack = remaining === 0 || (eta !== '' && eta <= g.deadline);
    return { cur, remaining, pct, recommend, monthlyPace: recent, eta, onTrack, overdue: remaining > 0 && g.deadline < this.today() };
  }
  private goalBody(g: Goal, initial?: number) { const i = goalInput(g, initial); return { ...i, accountId: this.realOpt(i.accountId) ?? null }; }
  private setGoal(tmpOrId: string, dto: GoalDto) {
    this.goals.update(x => x.map(y => (y.id === tmpOrId || y.id === dto.id ? goalFrom(dto, y.createdAt) : y)));
  }
  addGoal(g: Omit<Goal, 'id' | 'createdAt' | 'contributions'> & { initial?: number }) {
    const { initial, ...rest } = g; const goal: Goal = { ...rest, id: uid(), createdAt: this.today(), contributions: initial ? [{ id: uid(), date: this.today(), amount: initial, note: 'Số dư ban đầu' }] : [] };
    this.goals.update(x => [...x, goal]);
    void this.job(async () => { const cur = this.find(this.goals(), goal.id) ?? goal; const dto = await this.api.post<GoalDto>('/goals', this.goalBody(cur, initial || undefined)); this.swap(goal.id, dto.id); this.setGoal(dto.id, dto); void this.refreshNotices(); });
  }
  updateGoal(id: string, p: Partial<Goal>) {
    this.goals.update(x => x.map(g => (g.id === id ? { ...g, ...p } : g)));
    void this.job(async () => { const cur = this.find(this.goals(), id); if (cur) { const dto = await this.api.put<GoalDto>(`/goals/${this.real(cur.id)}`, this.goalBody(cur)); this.setGoal(cur.id, dto); } });
  }
  deleteGoal(id: string) {
    const g = this.find(this.goals(), id); this.goals.update(x => x.filter(y => y.id !== id && y.id !== g?.id));
    void this.job(async () => { await this.api.del(`/goals/${this.real(id)}`); });
    if (g) this.ui.toast('Đã xóa mục tiêu', { action: { label: 'Hoàn tác', fn: () => {
      this.goals.update(x => [...x, g]);
      void this.job(async () => { const dto = await this.api.post<GoalDto>(`/goals/${this.real(g.id)}/restore`); this.setGoal(g.id, dto); });
    } } });
  }
  contribute(id: string, amount: number, note: string, date = this.today()) {
    const c: Contribution = { id: uid(), date, amount, note };
    this.goals.update(x => x.map(g => (g.id === id ? { ...g, contributions: [...g.contributions, c] } : g)));
    void this.job(async () => { const dto = await this.api.post<GoalDto>(`/goals/${this.real(id)}/contributions`, { amount, date, note }); this.setGoal(id, dto); void this.refreshNotices(); });
  }

  /* ───────────── recurring ───────────── */
  upcomingRecurring(days = 14) {
    const to = addDays(this.today(), days);
    return this.recurring().filter(r => r.active && r.next <= to && (!r.end || r.next <= r.end)).sort((a, b) => a.next.localeCompare(b.next));
  }
  private advance(r: Recurring): string { return nextOccurrence(r.next, r.frequency, r.every); }
  private recBody(r: Recurring) { const i = recurringInput(r); return { ...i, categoryId: this.realOpt(i.categoryId) ?? null, accountId: this.real(i.accountId) }; }
  private async reloadRecurring() { this.recurring.set((await this.api.get<RecurringDto[]>('/recurring')).map(recurringFrom)); }
  /** Asks the server to create every due auto-recurring transaction (it also runs hourly on its own). */
  processRecurring(quiet = false): Promise<void> {
    return this.job(async () => {
      const r = await this.api.post<{ created: number }>('/recurring/process');
      if (r.created > 0) { await this.reloadRecurring(); this.touch(); if (!quiet) this.ui.toast(`Đã tự tạo ${r.created} giao dịch định kỳ`); }
    }) as Promise<void>;
  }
  /** Records the due occurrence; `data` is the user-edited transaction (from the editor), otherwise the template is used as is. */
  confirmRecurring(id: string, data?: Omit<Txn, 'id' | 'createdAt' | 'updatedAt'>): Txn | undefined {
    const r = this.find(this.recurring(), id); if (!r) return undefined;
    const now = new Date().toISOString();
    const t: Txn = data ? { ...data, recurringId: r.id, id: uid(), createdAt: now, updatedAt: now }
      : { type: r.type, amount: r.amount, categoryId: r.categoryId, accountId: r.accountId, date: r.next <= this.today() ? r.next : this.today(), time: nowTime(), note: r.name, merchant: '', tags: [], recurringId: r.id, id: uid(), createdAt: now, updatedAt: now };
    this.remember([t]); this.effectOf(t, 1); this.pushRecent(t); this.emit({ kind: 'add', txn: t });
    this.recurring.update(x => x.map(y => (y.id === r.id ? { ...y, next: this.advance(y) } : y))); this.ui.toast(`Đã ghi nhận “${r.name}”`);
    void this.job(async () => {
      const dto = await this.api.post<TxnDto>(`/recurring/${this.real(r.id)}/confirm`, data ? { amount: null, txn: this.txnBody(t) } : { amount: null });
      const real = txnFrom(dto); this.remember([real]); this.recent.update(x => x.map(y => (y.id === t.id ? real : y))); this.emit({ kind: 'update', txn: real, oldId: t.id });
      await this.reloadRecurring(); void this.refreshNotices(); this.touch();
    });
    return t;
  }
  skipRecurring(id: string) {
    this.recurring.update(x => x.map(y => (y.id === id ? { ...y, next: this.advance(y) } : y))); this.ui.toast('Đã bỏ qua kỳ này');
    void this.job(async () => { const dto = await this.api.post<RecurringDto>(`/recurring/${this.real(id)}/skip`); this.recurring.update(x => x.map(y => (y.id === id ? recurringFrom(dto) : y))); void this.refreshNotices(); });
  }
  addRecurring(r: Omit<Recurring, 'id' | 'next' | 'active'>) {
    const n: Recurring = { ...r, id: uid(), next: r.start, active: true }; this.recurring.update(x => [...x, n]);
    void this.job(async () => {
      const cur = this.find(this.recurring(), n.id) ?? n; const dto = await this.api.post<RecurringDto>('/recurring', this.recBody(cur));
      this.swap(n.id, dto.id); this.recurring.update(x => x.map(y => (y.id === dto.id ? recurringFrom(dto) : y)));
    });
    void this.processRecurring(true);
  }
  updateRecurring(id: string, p: Partial<Recurring>) {
    this.recurring.update(x => x.map(r => (r.id === id ? { ...r, ...p } : r)));
    void this.job(async () => {
      const cur = this.find(this.recurring(), id); if (!cur) return;
      const dto = await this.api.put<RecurringDto>(`/recurring/${this.real(cur.id)}`, this.recBody(cur)); this.recurring.update(x => x.map(y => (y.id === cur.id ? recurringFrom(dto) : y)));
    });
  }
  deleteRecurring(id: string) {
    const r = this.find(this.recurring(), id); this.recurring.update(x => x.filter(y => y.id !== id && y.id !== r?.id));
    void this.job(async () => { await this.api.del(`/recurring/${this.real(id)}`); });
    if (r) this.ui.toast('Đã xóa giao dịch định kỳ', { action: { label: 'Hoàn tác', fn: () => {
      this.recurring.update(x => [...x, r]);
      void this.job(async () => { const dto = await this.api.post<RecurringDto>(`/recurring/${this.real(r.id)}/restore`); this.recurring.update(x => x.map(y => (y.id === r.id ? recurringFrom(dto) : y))); });
    } } });
  }

  /* ───────────── debts ───────────── */
  debtRemainingAt(d: Debt, date?: string) { return Math.max(0, d.principal - sum(d.payments.filter(p => !date || p.date <= date).map(p => p.principal))); }
  debtRemaining = (d: Debt) => this.debtRemainingAt(d);
  nextDebtDue(d: Debt): string {
    if (this.debtRemaining(d) <= 0) return '';
    const last = d.payments.length ? d.payments[d.payments.length - 1].date : d.start;
    const n = addMonths(last, 1); return n;
  }
  /** Projected amortization from the current remaining balance. */
  debtSchedule(d: Debt, limit = 120) {
    const rows: { n: number; date: string; payment: number; principal: number; interest: number; balance: number }[] = [];
    let bal = this.debtRemaining(d); let date = this.nextDebtDue(d) || this.today(); const r = d.rate / 100 / 12;
    for (let i = 1; bal > 0 && i <= limit; i++) {
      const interest = Math.round(bal * r); const principal = Math.min(bal, Math.max(0, d.monthly - interest)); if (principal <= 0) break;
      bal -= principal; rows.push({ n: i, date, payment: principal + interest, principal, interest, balance: bal }); date = addMonths(date, 1);
    }
    return rows;
  }
  addDebt(d: Omit<Debt, 'id' | 'payments'>) {
    const n: Debt = { ...d, id: uid(), payments: [] }; this.debts.update(x => [...x, n]);
    void this.job(async () => { const cur = this.find(this.debts(), n.id) ?? n; const dto = await this.api.post<DebtDto>('/debts', debtInput(cur)); this.swap(n.id, dto.id); this.debts.update(x => x.map(y => (y.id === dto.id ? debtFrom(dto) : y))); });
  }
  updateDebt(id: string, p: Partial<Debt>) {
    this.debts.update(x => x.map(d => (d.id === id ? { ...d, ...p } : d)));
    void this.job(async () => { const cur = this.find(this.debts(), id); if (!cur) return; const dto = await this.api.put<DebtDto>(`/debts/${this.real(cur.id)}`, debtInput(cur)); this.debts.update(x => x.map(y => (y.id === cur.id ? debtFrom(dto) : y))); });
  }
  deleteDebt(id: string) {
    const d = this.find(this.debts(), id); this.debts.update(x => x.filter(y => y.id !== id && y.id !== d?.id));
    void this.job(async () => { await this.api.del(`/debts/${this.real(id)}`); });
    if (d) this.ui.toast('Đã xóa khoản nợ', { action: { label: 'Hoàn tác', fn: () => {
      this.debts.update(x => [...x, d]);
      void this.job(async () => { const dto = await this.api.post<DebtDto>(`/debts/${this.real(d.id)}/restore`); this.debts.update(x => x.map(y => (y.id === d.id ? debtFrom(dto) : y))); });
    } } });
  }
  /** The server records the payment AND the matching expense transaction; the UI shows an estimate until it answers. */
  payDebt(id: string, amount: number, accountId: string, date = this.today()) {
    const d = this.find(this.debts(), id); if (!d) return;
    const remaining = this.debtRemaining(d); const interest = Math.min(amount, Math.round(remaining * d.rate / 100 / 12));
    const principal = Math.min(remaining, amount - interest);
    const p: DebtPayment = { id: uid(), date, amount, principal, interest };
    this.debts.update(x => x.map(y => (y.id === d.id ? { ...y, payments: [...y.payments, p] } : y)));
    this.accountBalances.update(b => new Map(b).set(accountId, (b.get(accountId) ?? 0) - amount));
    this.ui.toast(`Đã ghi nhận thanh toán ${this.money(amount)}`);
    void this.job(async () => {
      const dto = await this.api.post<DebtDto>(`/debts/${this.real(d.id)}/payments`, { amount, accountId: this.real(accountId), date });
      this.debts.update(x => x.map(y => (y.id === d.id ? debtFrom(dto) : y))); this.touch();
    });
  }
  debtPaid = (d: Debt) => sum(d.payments.map(p => p.amount));
  debtInterestPaid = (d: Debt) => sum(d.payments.map(p => p.interest));

  /* ───────────── import ───────────── */
  async importTxns(list: Omit<Txn, 'id' | 'createdAt' | 'updatedAt'>[]): Promise<ImportResult> {
    const res = await this.job(async () => {
      const items = list.map(t => this.txnBody({ ...t, id: '', createdAt: '', updatedAt: '' }));
      const out: ImportResult = { imported: 0, skippedDuplicates: 0, errors: [] };
      for (let i = 0; i < items.length; i += 1000) {
        const r = await this.api.post<ImportResult>('/transactions/import', { items: items.slice(i, i + 1000), skipDuplicates: false });
        out.imported += r.imported; out.skippedDuplicates += r.skippedDuplicates; out.errors.push(...r.errors);
      }
      this.touch(); return out;
    });
    return res ?? { imported: 0, skippedDuplicates: 0, errors: ['Không nhập được dữ liệu'] };
  }

  /* ───────────── insights & notifications ───────────── */
  readonly insights = computed(() => {
    const out: { icon: string; tone: 'good' | 'warn' | 'info'; title: string; body: string; link?: string }[] = [];
    const ms = this.monthStats(), ls = this.lastMonthStats(), day = Math.max(1, daysBetween(this.thisMonth().from, this.today()) + 1);
    const total = daysBetween(this.thisMonth().from, this.thisMonth().to) + 1;
    if (ms.income > 0) {
      const sr = ms.savingRate;
      out.push(sr >= 0.2 ? { icon: 'sparkles', tone: 'good', title: `Bạn đang tiết kiệm ${(sr * 100).toFixed(0)}% thu nhập`, body: 'Cao hơn mức 20% khuyến nghị. Tiếp tục duy trì nhé.' }
        : { icon: 'info', tone: 'info', title: `Tỷ lệ tiết kiệm tháng này: ${(Math.max(0, sr) * 100).toFixed(0)}%`, body: 'Mục tiêu thường gặp là 20%. Thử rà soát các khoản chi không bắt buộc.', link: '/analytics' });
    }
    const cur = this.byCategory(this.thisMonth()), prev = new Map(this.byCategory(this.lastMonth()).map(c => [c.id, c.value]));
    const frac = day / total;
    const rises = cur.map(c => ({ c, p: prev.get(c.id) ?? 0 })).filter(x => x.p > 0 && x.c.value > x.p * Math.max(0.5, frac) * 1.35 && x.c.value > 300_000).sort((a, b) => b.c.value / b.p - a.c.value / a.p);
    if (rises[0]) out.push({ icon: 'trendUp', tone: 'warn', title: `${rises[0].c.name} đang cao hơn thường lệ`, body: `Đã chi ${this.money(rises[0].c.value)} sau ${day} ngày, tháng trước cả tháng là ${this.money(rises[0].p)}.`, link: '/analytics' });
    const mb = this.budgetStatuses().find(s => s.budget.kind === 'monthly');
    if (mb) out.push(mb.forecast > mb.limit ? { icon: 'info', tone: 'warn', title: 'Dự kiến vượt ngân sách tháng', body: `Với nhịp chi hiện tại, cuối tháng khoảng ${this.money(mb.forecast)} trên hạn mức ${this.money(mb.limit)}.`, link: '/budgets' }
      : { icon: 'check', tone: 'good', title: 'Ngân sách tháng đang ổn', body: `Dự kiến cuối tháng chi ${this.money(mb.forecast)}, còn dư khoảng ${this.money(mb.limit - mb.forecast)}.`, link: '/budgets' });
    if (ls.expense > 0 && ms.expense < ls.expense * frac * 0.9) out.push({ icon: 'trendDown', tone: 'good', title: 'Chi tiêu thấp hơn tháng trước', body: `Cùng kỳ, bạn đang chi ít hơn khoảng ${this.money(ls.expense * frac - ms.expense)}.` });
    return out.slice(0, 4);
  });

  readonly unread = computed(() => this.notices().filter(n => !n.read).length);
  readonly urgentUnread = computed(() => this.notices().filter(n => !n.read && n.level === 'high').length);
  /** Notifications are generated and stored by the server; "read" state is per user there. */
  markRead(ids: string[]) {
    const set = new Set(ids); const pending = this.notices().filter(n => set.has(n.id) && !n.read); if (!pending.length) return;
    const all = pending.length === this.notices().filter(n => !n.read).length && pending.length > 1;
    this.notices.update(x => x.map(n => (set.has(n.id) ? { ...n, read: true } : n)));
    void this.job(async () => { if (all) await this.api.post('/notifications/read-all'); else for (const n of pending) await this.api.post(`/notifications/${n.id}/read`); });
  }
}
