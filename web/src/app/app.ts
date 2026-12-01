import { ChangeDetectionStrategy, Component, HostListener, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { Auth } from './core/auth';
import { Store } from './core/store';
import { Ui } from './core/ui';
import { Confirm, NotifPanel, Palette, Toasts } from './layout/overlays';
import { Icon } from './shared/icon';
import { TxnDetail, TxnEditor } from './shared/txn';
import { Sheet } from './shared/ui';
import { ImportWizard } from './features/import';

interface NavItem { path: string; label: string; icon: string; }
export const NAV: NavItem[] = [
  { path: '/', label: 'Tổng quan', icon: 'home' },
  { path: '/accounts', label: 'Tài khoản', icon: 'wallet' },
  { path: '/transactions', label: 'Giao dịch', icon: 'receipt' },
  { path: '/analytics', label: 'Phân tích', icon: 'chart' },
  { path: '/budgets', label: 'Ngân sách', icon: 'pie' },
  { path: '/goals', label: 'Mục tiêu', icon: 'target' },
  { path: '/recurring', label: 'Định kỳ', icon: 'repeat' },
  { path: '/debts', label: 'Khoản nợ', icon: 'landmark' },
  { path: '/reports', label: 'Báo cáo', icon: 'file' },
  { path: '/settings', label: 'Cài đặt', icon: 'settings' },
];

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon, Toasts, Confirm, NotifPanel, Palette, TxnEditor, TxnDetail, Sheet, ImportWizard],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected store = inject(Store); protected ui = inject(Ui); protected auth = inject(Auth); private router = inject(Router);
  protected nav = NAV;
  protected menu = signal(false);
  private systemDark = signal(matchMedia('(prefers-color-scheme: dark)').matches);
  protected collapsed = computed(() => this.store.settings().sidebarCollapsed);
  private url = toSignal(this.router.events.pipe(filter(e => e instanceof NavigationEnd), map(() => this.router.url)), { initialValue: this.router.url });
  protected current = computed(() => { const u = '/' + (this.url().split(/[?#]/)[0].split('/')[1] ?? ''); return NAV.find(n => n.path === u) ?? NAV[0]; });
  protected moreItems = NAV.filter(n => !['/', '/transactions', '/analytics'].includes(n.path));
  protected initials = computed(() => this.store.settings().name.split(' ').slice(-2).map(s => s[0]).join('').toUpperCase());
  protected dark = computed(() => { const t = this.store.settings().theme; return t === 'dark' || (t === 'system' && this.systemDark()); });
  protected isMore = computed(() => this.moreItems.some(n => n.path === this.current().path));

  constructor() {
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => this.systemDark.set(e.matches));
    effect(() => {
      const s = this.store.settings(); const root = document.documentElement;
      root.dataset['theme'] = this.dark() ? 'dark' : 'light'; root.dataset['accent'] = s.accent;
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', this.dark() ? '#15110e' : '#fbf7f1');
    });
    effect(() => { document.title = `${this.current().label} · Lumen`; });
  }

  @HostListener('document:keydown', ['$event']) keys(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); this.ui.palette.set(!this.ui.palette()); }
  }
  @HostListener('document:click') closeMenu() { if (this.menu()) this.menu.set(false); }

  logout() { void this.auth.logout(); }
  toggleTheme() { this.store.patchSettings({ theme: this.dark() ? 'light' : 'dark' }); }
  setTheme(t: 'light' | 'dark' | 'system') { this.store.patchSettings({ theme: t }); }
  toggleSidebar() { this.store.patchSettings({ sidebarCollapsed: !this.collapsed() }); }
  toggleHide() { this.store.patchSettings({ hideBalances: !this.store.settings().hideBalances }); }
  go(path: string) { this.ui.moreOpen.set(false); this.router.navigateByUrl(path); }
}
