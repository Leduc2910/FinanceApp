export type TxnType = 'income' | 'expense' | 'transfer';
export type AccountType = 'cash' | 'bank' | 'ewallet' | 'savings' | 'investment' | 'credit' | 'other';
export type Frequency = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom';
export type BudgetKind = 'monthly' | 'weekly' | 'category' | 'custom' | 'event';
export type DebtKind = 'personal' | 'bank' | 'credit_card' | 'installment' | 'car' | 'home';

export interface Account {
  id: string; name: string; type: AccountType; initialBalance: number; currency: string;
  icon: string; color: string; description: string; createdAt: string; status: 'active' | 'archived';
}
export interface Adjustment { id: string; accountId: string; delta: number; before: number; after: number; note: string; date: string; }

export interface Category {
  id: string; name: string; kind: 'expense' | 'income'; icon: string; color: string;
  parentId?: string; hidden?: boolean; isDefault?: boolean; sortOrder?: number;
}

export interface Txn {
  id: string; type: TxnType; amount: number; categoryId?: string; accountId: string; toAccountId?: string;
  date: string; time: string; note: string; merchant: string; tags: string[]; attachment?: string; attachments?: { id: string; fileName: string; contentType: string; size: number }[]; location?: string;
  recurringId?: string; debtId?: string; createdAt: string; updatedAt: string;
}

export interface Budget {
  id: string; name: string; kind: BudgetKind; amount: number; categoryIds: string[]; tag?: string;
  start?: string; end?: string; rollover: boolean; icon: string; color: string;
}

export interface Contribution { id: string; date: string; amount: number; note: string; }
export interface Goal {
  id: string; name: string; target: number; deadline: string; priority: 'high' | 'medium' | 'low';
  accountId?: string; icon: string; color: string; notes: string; contributions: Contribution[]; createdAt: string;
}

export interface Recurring {
  id: string; name: string; type: 'income' | 'expense'; amount: number; categoryId?: string; accountId: string;
  frequency: Frequency; every: number; start: string; end?: string; reminderDays: number; auto: boolean; next: string; active: boolean;
}

export interface DebtPayment { id: string; date: string; amount: number; principal: number; interest: number; }
export interface Debt {
  id: string; name: string; kind: DebtKind; lender: string; principal: number; rate: number;
  start: string; monthlyDay: number; monthly: number; termMonths: number; payments: DebtPayment[]; archived?: boolean;
}

export interface Audit { id: string; at: string; entity: string; action: string; summary: string; }

export interface WidgetPref { id: string; visible: boolean; }
export interface Settings {
  name: string; email: string; currency: string; locale: string; dateFormat: string; timezone: string;
  monthStartDay: number; theme: 'light' | 'dark' | 'system'; accent: string; sidebarCollapsed: boolean;
  hideBalances: boolean; widgets: WidgetPref[]; readNotifs: string[]; twoFactor: boolean; compactNumbers: boolean;
}

export interface Notice {
  id: string; level: 'high' | 'medium' | 'low'; title: string; body: string; icon: string; date: string;
  link?: string; read: boolean; kind: string;
}

export interface AppData {
  accounts: Account[]; adjustments: Adjustment[]; categories: Category[]; txns: Txn[]; budgets: Budget[];
  goals: Goal[]; recurring: Recurring[]; debts: Debt[]; audit: Audit[]; settings: Settings;
}
