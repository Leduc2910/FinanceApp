import { Route, Routes } from '@angular/router';
import { authGuard, guestGuard } from './core/auth';

const guarded = (r: Route): Route => ({ ...r, canActivate: [authGuard] });

/** Every feature is lazy-loaded to keep the first paint small on mobile networks. */
export const routes: Routes = [
  { path: 'login', canActivate: [guestGuard], loadComponent: () => import('./features/auth').then(m => m.AuthPage) },
  guarded({ path: '', pathMatch: 'full', loadComponent: () => import('./features/overview').then(m => m.Overview) }),
  guarded({ path: 'accounts', loadComponent: () => import('./features/accounts').then(m => m.Accounts) }),
  guarded({ path: 'transactions', loadComponent: () => import('./features/transactions').then(m => m.Transactions) }),
  guarded({ path: 'analytics', loadComponent: () => import('./features/analytics').then(m => m.Analytics) }),
  guarded({ path: 'budgets', loadComponent: () => import('./features/budgets').then(m => m.Budgets) }),
  guarded({ path: 'goals', loadComponent: () => import('./features/goals').then(m => m.Goals) }),
  guarded({ path: 'recurring', loadComponent: () => import('./features/recurring').then(m => m.RecurringPage) }),
  guarded({ path: 'debts', loadComponent: () => import('./features/debts').then(m => m.Debts) }),
  guarded({ path: 'reports', loadComponent: () => import('./features/reports').then(m => m.Reports) }),
  guarded({ path: 'settings', loadComponent: () => import('./features/settings').then(m => m.SettingsPage) }),
  { path: '**', redirectTo: '' },
];
