import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { Txn } from '../core/models';
import { Router } from '@angular/router';
import { Store } from '../core/store';
import { Ui } from '../core/ui';
import { Icon } from '../shared/icon';
import { Ico, Sheet } from '../shared/ui';

/* ───────────── Toasts ───────────── */
@Component({
  selector: 'app-toasts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `<div class="toasts" aria-live="polite" role="status">
    @for (t of ui.toasts(); track t.id) {
      <div class="toast"><app-icon [name]="t.kind === 'err' ? 'alert' : t.kind === 'info' ? 'info' : 'check'" [size]="18" /><span>{{ t.msg }}</span>
        @if (t.action) { <button class="act" (click)="t.action.fn(); ui.dismiss(t.id)">{{ t.action.label }}</button> }</div>
    }</div>`,
})
export class Toasts { protected ui = inject(Ui); }

/* ───────────── Confirm ───────────── */
@Component({
  selector: 'app-confirm',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet],
  template: `@if (ui.confirmReq(); as c) {
    <app-sheet [title]="c.title" (closed)="ui.answer(false)">
      <p class="muted">{{ c.body }}</p>
      <div foot class="sheet-foot"><button class="btn" (click)="ui.answer(false)">Hủy</button><button class="btn" [class.primary]="!c.danger" [class.danger]="c.danger" [class.solid]="c.danger" (click)="ui.answer(true)">{{ c.ok }}</button></div>
    </app-sheet>}`,
})
export class Confirm { protected ui = inject(Ui); }

/* ───────────── Notification center ───────────── */
@Component({
  selector: 'app-notif-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet, Icon, Ico],
  template: `
  <app-sheet title="Thông báo" variant="drawer" (closed)="ui.notifOpen.set(false)">
    <button head class="btn ghost sm" (click)="readAll()" [disabled]="!store.unread()">Đánh dấu đã đọc</button>
    @if (!store.notices().length) {
      <div class="empty"><span class="ico-box"><app-icon name="bell" [size]="24" /></span><h3>Mọi thứ đều ổn</h3><p>Chúng tôi chỉ báo khi có điều đáng chú ý: ngân sách, hóa đơn sắp đến hạn hay chi tiêu bất thường.</p></div>
    }
    @for (g of groups(); track g.level) {
      @if (g.items.length) {
        <div class="group-label"><span>{{ g.label }}</span></div>
        <div class="list">
          @for (n of g.items; track n.id) {
            <div class="li click" (click)="go(n)" [style.opacity]="n.read ? .6 : 1" tabindex="0" (keydown.enter)="go(n)">
              <app-ico [name]="n.icon" [color]="n.level === 'high' ? 'var(--expense)' : n.level === 'medium' ? 'var(--warning)' : 'var(--accent)'" size="sm" />
              <div class="main"><div class="t" style="white-space:normal">{{ n.title }}</div><div class="s" style="white-space:normal">{{ n.body }}</div></div>
              @if (!n.read) { <span class="badge accent" aria-label="Chưa đọc">Mới</span> }
            </div>
          }
        </div>
      }
    }
  </app-sheet>`,
})
export class NotifPanel {
  protected store = inject(Store); protected ui = inject(Ui); private router = inject(Router);
  constructor() { void this.store.refreshNotices().catch(() => undefined); }
  protected groups = computed(() => [
    { level: 'high', label: 'Cần chú ý', items: this.store.notices().filter(n => n.level === 'high') },
    { level: 'medium', label: 'Sắp tới', items: this.store.notices().filter(n => n.level === 'medium') },
    { level: 'low', label: 'Thông tin', items: this.store.notices().filter(n => n.level === 'low') },
  ]);
  readAll() { this.store.markRead(this.store.notices().map(n => n.id)); }
  go(n: { id: string; link?: string }) { this.store.markRead([n.id]); this.ui.notifOpen.set(false); if (n.link) this.router.navigateByUrl(n.link); }
}

/* ───────────── Command palette (Ctrl/⌘ + K) ───────────── */
interface Cmd { id: string; label: string; hint?: string; icon: string; group: string; run: () => void; }
@Component({
  selector: 'app-palette',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
  <div class="overlay top" (click)="close()">
    <div class="pal" role="dialog" aria-modal="true" aria-label="Tìm kiếm nhanh" (click)="$event.stopPropagation()">
      <div class="pin"><app-icon name="search" /><input #q autofocus placeholder="Tìm giao dịch, trang hoặc hành động…" [value]="query()" (input)="query.set($any($event.target).value); idx.set(0)" (keydown)="key($event)" aria-label="Tìm kiếm" /><span class="kbd hide-m">Esc</span></div>
      <div class="res" role="listbox">
        @for (g of grouped(); track g.name) {
          <div class="group-label"><span>{{ g.name }}</span></div>
          @for (c of g.items; track c.id) {
            <button class="item" role="option" [class.on]="c.id === active()?.id" [attr.aria-selected]="c.id === active()?.id" (pointerenter)="idx.set(c.__i)" (click)="run(c)"><app-icon [name]="c.icon" [size]="18" /><span class="grow trunc">{{ c.label }}</span>@if (c.hint) { <span class="xs faint">{{ c.hint }}</span> }</button>
          }
        }
        @if (!results().length) { <div class="empty"><p>Không tìm thấy “{{ query() }}”.</p></div> }
      </div>
    </div>
  </div>`,
  styles: [`
    .overlay.top { align-items: flex-start; padding-top: 12vh; }
    .pal { width: min(620px, 100%); background: var(--solid); border: 1px solid var(--border); border-radius: 18px; box-shadow: var(--shadow-3); overflow: hidden; animation: pop 180ms var(--ease); }
    .pin { display: flex; align-items: center; gap: .75rem; padding: .9rem 1.1rem; border-bottom: 1px solid var(--border); color: var(--text-3); }
    .pin input { flex: 1; border: 0; outline: 0; background: transparent; font-size: 1rem; color: var(--text); }
    .res { max-height: min(52vh, 420px); overflow: auto; padding: .35rem .5rem .6rem; }
    .item { display: flex; align-items: center; gap: .75rem; width: 100%; padding: .6rem .7rem; border-radius: 12px; text-align: left; color: var(--text); }
    .item.on { background: var(--accent-soft); color: var(--accent-text); }
    @media (max-width: 767px) { .overlay.top { padding: 0; } .pal { border-radius: 0 0 18px 18px; width: 100%; } }
  `],
})
export class Palette {
  protected store = inject(Store); protected ui = inject(Ui); private router = inject(Router);
  protected query = signal(''); protected idx = signal(0);
  /** Transaction matches come from the server (debounced), not from a local copy of the ledger. */
  protected txHits = signal<Txn[]>([]); private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private searchEffect = effect(() => { const q = this.query().trim(); clearTimeout(this.searchTimer); if (!q) { this.txHits.set([]); return; } this.searchTimer = setTimeout(() => void this.store.txnPage({ q, pageSize: 6 }).then(r => { if (q === this.query().trim()) this.txHits.set(r.items); }).catch(() => undefined), 200); });
  private nav = (label: string, url: string, icon: string): Cmd => ({ id: 'n:' + url, label, icon, group: 'Điều hướng', run: () => this.router.navigateByUrl(url) });
  private base = computed<Cmd[]>(() => [
    { id: 'a:exp', label: 'Thêm khoản chi', icon: 'arrowUR', group: 'Hành động', run: () => this.ui.openTxn({ type: 'expense' }) },
    { id: 'a:inc', label: 'Thêm khoản thu', icon: 'arrowDL', group: 'Hành động', run: () => this.ui.openTxn({ type: 'income' }) },
    { id: 'a:tr', label: 'Chuyển tiền giữa tài khoản', icon: 'swap', group: 'Hành động', run: () => this.ui.openTxn({ type: 'transfer' }) },
    { id: 'a:imp', label: 'Nhập giao dịch từ tệp', icon: 'upload', group: 'Hành động', run: () => this.ui.importOpen.set(true) },
    { id: 'a:dark', label: 'Chuyển giao diện sáng/tối', icon: 'moon', group: 'Hành động', run: () => this.store.patchSettings({ theme: document.documentElement.dataset['theme'] === 'dark' ? 'light' : 'dark' }) },
    { id: 'a:eye', label: this.store.settings().hideBalances ? 'Hiện số dư' : 'Ẩn số dư', icon: 'eye', group: 'Hành động', run: () => this.store.patchSettings({ hideBalances: !this.store.settings().hideBalances }) },
    this.nav('Tổng quan', '/', 'home'), this.nav('Tài khoản', '/accounts', 'wallet'), this.nav('Giao dịch', '/transactions', 'receipt'), this.nav('Phân tích', '/analytics', 'chart'),
    this.nav('Ngân sách', '/budgets', 'pie'), this.nav('Mục tiêu tiết kiệm', '/goals', 'target'), this.nav('Giao dịch định kỳ', '/recurring', 'repeat'),
    this.nav('Khoản nợ', '/debts', 'landmark'), this.nav('Báo cáo', '/reports', 'file'), this.nav('Cài đặt', '/settings', 'settings'),
  ]);
  protected results = computed<(Cmd & { __i: number })[]>(() => {
    const q = this.query().trim().toLowerCase(); let list: Cmd[] = this.base();
    if (q) {
      list = list.filter(c => c.label.toLowerCase().includes(q));
      const tx = this.txHits()
        .map<Cmd>(t => ({ id: 't:' + t.id, label: t.merchant || t.note || this.store.cat(t.categoryId)?.name || 'Giao dịch', hint: `${t.type === 'income' ? '+' : t.type === 'expense' ? '−' : ''}${this.store.money(t.amount)} · ${this.store.date(t.date)}`, icon: 'receipt', group: 'Giao dịch', run: () => this.ui.txnDetail.set(t.id) }));
      list = [...list, ...tx];
    }
    return list.map((c, i) => ({ ...c, __i: i }));
  });
  protected grouped = computed(() => { const m = new Map<string, (Cmd & { __i: number })[]>(); this.results().forEach(r => m.set(r.group, [...(m.get(r.group) ?? []), r])); return [...m.entries()].map(([name, items]) => ({ name, items })); });
  protected active = computed(() => this.results()[this.idx()]);
  key(e: KeyboardEvent) {
    const n = this.results().length;
    if (e.key === 'ArrowDown') { e.preventDefault(); this.idx.set((this.idx() + 1) % Math.max(1, n)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); this.idx.set((this.idx() - 1 + n) % Math.max(1, n)); }
    else if (e.key === 'Enter') { e.preventDefault(); const a = this.active(); if (a) this.run(a); }
    else if (e.key === 'Escape') this.close();
  }
  run(c: Cmd) { this.close(); c.run(); }
  close() { this.ui.palette.set(false); }
}
