import { Account, Adjustment, Budget, Category, Contribution, Debt, DebtPayment, Goal, Recurring, Txn } from './models';

/* ───────────── Server DTOs (JSON, camelCase; enums snake_case lower; dates yyyy-MM-dd) ───────────── */
export interface UserDto {
  id: string; email: string; name: string; avatarUrl?: string | null; currency: string; locale: string; dateFormat: string; timeZone: string;
  monthStartDay: number; theme: string; accent: string; twoFactorEnabled: boolean;
}
export interface AuthResponse { accessToken: string; expiresAt: string; refreshToken: string; user: UserDto; }

export interface AccountDto { id: string; name: string; type: Account['type']; initialBalance: number; balance: number; currency: string; icon: string; color: string; description: string; createdAt: string; status: 'active' | 'archived'; }
export interface AdjustmentDto { id: string; accountId: string; delta: number; before: number; after: number; note: string; date: string; createdAt: string; }
export interface CategoryDto { id: string; name: string; kind: 'expense' | 'income'; icon: string; color: string; parentId?: string | null; hidden: boolean; isDefault: boolean; sortOrder: number; }
export interface AttachmentDto { id: string; fileName: string; contentType: string; size: number; }
export interface TxnDto {
  id: string; type: Txn['type']; amount: number; categoryId?: string | null; accountId: string; toAccountId?: string | null; date: string; time: string; note: string; merchant: string;
  location?: string | null; tags: string[]; attachments: AttachmentDto[]; recurringId?: string | null; debtId?: string | null; createdAt: string; updatedAt: string;
}
export interface PagedResult<T> { items: T[]; total: number; page: number; pageSize: number; totalIncome: number; totalExpense: number; }
export interface BudgetDto {
  id: string; name: string; kind: Budget['kind']; amount: number; categoryIds: string[]; tag?: string | null; start?: string | null; end?: string | null; rollover: boolean; icon: string; color: string;
  /** Computed by the server for the current period. */
  from: string; to: string; limit: number; carry: number; spent: number; remaining: number; percentUsed: number; forecast: number; daysLeft: number; level: 'ok' | 'mid' | 'high' | 'over'; trend: number[];
}
export interface PeriodSummary { from: string; to: string; income: number; expense: number; net: number; savingRate: number; count: number; }
export interface CategoryTotalDto { categoryId?: string | null; name: string; color: string; total: number; share: number; }
export interface BucketPoint { key: string; income: number; expense: number; net: number; }
export interface NetWorthPoint { key: string; assets: number; liabilities: number; netWorth: number; }
export interface HabitsDto {
  merchants: { merchant: string; type: 'income' | 'expense'; categoryId?: string | null; accountId: string; count: number }[];
  categories: { type: 'income' | 'expense'; categoryId: string; accountId: string; count: number }[];
  tags: string[]; usage: Record<string, number>;
}
export interface ByAccountDto { accountId: string; income: number; expense: number; transferIn: number; transferOut: number; adjustment: number; opening: number; closing: number; }
export interface CategoryDetailDto { categoryId: string; name: string; kind: 'income' | 'expense'; count: number; total: number; max: number; }
export interface NotificationDto { id: string; level: 'low' | 'medium' | 'high'; kind: string; title: string; body: string; link?: string | null; read: boolean; createdAt: string; }
export interface NotificationList { unread: number; items: NotificationDto[]; }
export interface ContributionDto { id: string; date: string; amount: number; note: string; }
export interface GoalDto { id: string; name: string; target: number; deadline: string; priority: Goal['priority']; accountId?: string | null; icon: string; color: string; notes: string; contributions: ContributionDto[]; }
export interface RecurringDto {
  id: string; name: string; type: Recurring['type']; amount: number; categoryId?: string | null; accountId: string; frequency: Recurring['frequency']; every: number;
  startDate: string; endDate?: string | null; nextDate: string; reminderDays: number; autoCreate: boolean; active: boolean;
}
export interface DebtPaymentDto { id: string; date: string; amount: number; principal: number; interest: number; }
export interface DebtDto {
  id: string; name: string; kind: Debt['kind']; lender: string; principal: number; interestRate: number; startDate: string; monthlyPayment: number; termMonths: number; payments: DebtPaymentDto[];
}
export interface AuditDto { id: string; entity: string; entityId: string; action: string; summary: string; createdAt: string; }
export interface SessionDto { id: string; device?: string | null; createdAt: string; expiresAt: string; }
export interface ImportResult { imported: number; skippedDuplicates: number; errors: string[]; }

const n = <T>(v: T | null | undefined): T | undefined => (v === null || v === undefined ? undefined : v);
const hms = (t: string) => (t.length === 5 ? t + ':00' : t);

/* ───────────── DTO → client model ───────────── */
export const accountFrom = (d: AccountDto): Account => ({
  id: d.id, name: d.name, type: d.type, initialBalance: d.initialBalance, currency: d.currency, icon: d.icon, color: d.color, description: d.description,
  createdAt: d.createdAt.slice(0, 10), status: d.status,
});
export const adjustmentFrom = (d: AdjustmentDto): Adjustment => ({ id: d.id, accountId: d.accountId, delta: d.delta, before: d.before, after: d.after, note: d.note, date: d.date });
export const categoryFrom = (d: CategoryDto): Category => ({ id: d.id, name: d.name, kind: d.kind, icon: d.icon, color: d.color, parentId: n(d.parentId), hidden: d.hidden, isDefault: d.isDefault, sortOrder: d.sortOrder });
export const txnFrom = (d: TxnDto): Txn => ({
  id: d.id, type: d.type, amount: d.amount, categoryId: n(d.categoryId), accountId: d.accountId, toAccountId: n(d.toAccountId), date: d.date, time: d.time.slice(0, 5),
  note: d.note, merchant: d.merchant, tags: d.tags, attachment: d.attachments[0]?.fileName, attachments: d.attachments, location: n(d.location),
  recurringId: n(d.recurringId), debtId: n(d.debtId), createdAt: d.createdAt, updatedAt: d.updatedAt,
});
export const budgetFrom = (d: BudgetDto): Budget => ({
  id: d.id, name: d.name, kind: d.kind, amount: d.amount, categoryIds: d.categoryIds, tag: n(d.tag), start: n(d.start), end: n(d.end), rollover: d.rollover, icon: d.icon, color: d.color,
});
export const contributionFrom = (d: ContributionDto): Contribution => ({ id: d.id, date: d.date, amount: d.amount, note: d.note });
export const goalFrom = (d: GoalDto, createdAt: string): Goal => ({
  id: d.id, name: d.name, target: d.target, deadline: d.deadline, priority: d.priority, accountId: n(d.accountId), icon: d.icon, color: d.color, notes: d.notes,
  contributions: d.contributions.map(contributionFrom), createdAt,
});
export const recurringFrom = (d: RecurringDto): Recurring => ({
  id: d.id, name: d.name, type: d.type, amount: d.amount, categoryId: n(d.categoryId), accountId: d.accountId, frequency: d.frequency, every: d.every,
  start: d.startDate, end: n(d.endDate), reminderDays: d.reminderDays, auto: d.autoCreate, next: d.nextDate, active: d.active,
});
export const debtFrom = (d: DebtDto): Debt => ({
  id: d.id, name: d.name, kind: d.kind, lender: d.lender, principal: d.principal, rate: d.interestRate, start: d.startDate, monthlyDay: Number(d.startDate.slice(8)) || 1,
  monthly: d.monthlyPayment, termMonths: d.termMonths, payments: d.payments.map((p: DebtPaymentDto): DebtPayment => ({ id: p.id, date: p.date, amount: p.amount, principal: p.principal, interest: p.interest })),
});

/* ───────────── client model → request bodies ───────────── */
export const accountInput = (a: Account) => ({ name: a.name, type: a.type, initialBalance: a.initialBalance, currency: a.currency, icon: a.icon, color: a.color, description: a.description });
export const categoryInput = (c: Category) => ({ name: c.name, kind: c.kind, icon: c.icon, color: c.color, parentId: c.parentId ?? null, hidden: !!c.hidden });
export const txnInput = (t: Omit<Txn, 'id' | 'createdAt' | 'updatedAt'>) => ({
  type: t.type, amount: t.amount, categoryId: t.type === 'transfer' ? null : t.categoryId ?? null, accountId: t.accountId, toAccountId: t.type === 'transfer' ? t.toAccountId ?? null : null,
  date: t.date, time: hms(t.time || '00:00'), note: t.note ?? '', merchant: t.merchant ?? '', location: t.location ?? null, tags: t.tags ?? [],
});
export const budgetInput = (b: Budget) => ({
  name: b.name, kind: b.kind, amount: b.amount, categoryIds: b.categoryIds, tag: b.tag ?? null, start: b.start ?? null, end: b.end ?? null, rollover: b.rollover, icon: b.icon, color: b.color,
});
export const goalInput = (g: Goal, initialAmount?: number) => ({
  name: g.name, target: g.target, deadline: g.deadline, priority: g.priority, accountId: g.accountId ?? null, icon: g.icon, color: g.color, notes: g.notes ?? '', initialAmount: initialAmount ?? null,
});
export const recurringInput = (r: Recurring) => ({
  name: r.name, type: r.type, amount: r.amount, categoryId: r.categoryId ?? null, accountId: r.accountId, frequency: r.frequency, every: r.every,
  startDate: r.start, endDate: r.end ?? null, reminderDays: r.reminderDays, autoCreate: r.auto, active: r.active,
});
export const debtInput = (d: Debt) => ({
  name: d.name, kind: d.kind, lender: d.lender ?? '', principal: d.principal, interestRate: d.rate, startDate: d.start, monthlyPayment: d.monthly, termMonths: d.termMonths,
});

export const auditFrom = (d: AuditDto): import('./models').Audit => ({ id: d.id, at: d.createdAt, entity: d.entity, action: d.action, summary: d.summary });
