import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { Txn } from '../core/models';
import { Store, TxnEvent, TxnQuery } from '../core/store';
import { Ui } from '../core/ui';
import { addDays, addMonths, download, endOfMonth, sum, toCsv } from '../core/util';
import { Icon } from '../shared/icon';
import { TxnItem } from '../shared/txn';
import { Empty, Seg, Sheet } from '../shared/ui';

const PAGE = 40;

@Component({
  selector: 'app-transactions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, TxnItem, Empty, Seg, Sheet, NgTemplateOutlet],
  template: `
  <div class="page">
    <div class="page-head">
      <div><h1>Giao dịch</h1><p class="sub">{{ total() }} giao dịch · <span class="pos num">+{{ store.money(totals().inc) }}</span> · <span class="neg num">−{{ store.money(totals().exp) }}</span></p></div>
      <div class="actions">
        <app-seg [options]="views" [(value)]="view" />
        <button class="btn hide-m" (click)="ui.importOpen.set(true)"><app-icon name="upload" [size]="16" />Nhập</button>
        <button class="btn hide-m" (click)="exportCsv()" [disabled]="!total()"><app-icon name="download" [size]="16" />Xuất CSV</button>
        <button class="btn primary hide-m" (click)="ui.openTxn()"><app-icon name="plus" [size]="16" />Thêm giao dịch</button>
      </div>
    </div>

    <div class="card toolbar" [style.display]="view() === 'calendar' ? 'none' : null">
      <div class="row wrap" style="gap:.75rem">
        <div class="search grow" style="min-width:200px"><app-icon name="search" [size]="18" /><input class="input" type="search" placeholder="Tìm giao dịch, ghi chú, danh mục…" [value]="q()" (input)="onSearch($any($event.target).value)" aria-label="Tìm giao dịch" /></div>
        <app-seg class="hide-m" [options]="typeOpts" [(value)]="type" />
        <button class="btn" [class.soft]="activeFilters()" (click)="showFilters.set(!showFilters())"><app-icon name="filter" [size]="16" />Bộ lọc @if (activeFilters()) { <span class="badge accent">{{ activeFilters() }}</span> }</button>
        <select class="select sm hide-m" style="width:auto" [value]="sort()" (change)="sort.set($any($event.target).value)" aria-label="Sắp xếp">
          <option value="new">Mới nhất</option><option value="old">Cũ nhất</option><option value="big">Số tiền giảm dần</option><option value="small">Số tiền tăng dần</option>
        </select>
        <button class="btn" [class.soft]="selectMode()" (click)="toggleSelect()"><app-icon name="check" [size]="16" />Chọn nhiều</button>
      </div>
      <div class="chips scroll show-m" style="margin-top:1rem"><button class="chip" [class.on]="type() === ''" (click)="type.set('')">Tất cả</button><button class="chip" [class.on]="type() === 'expense'" (click)="type.set('expense')">Chi tiêu</button><button class="chip" [class.on]="type() === 'income'" (click)="type.set('income')">Thu nhập</button><button class="chip" [class.on]="type() === 'transfer'" (click)="type.set('transfer')">Chuyển khoản</button></div>
      @if (showFilters() && !mobile()) { <div class="panel"><ng-container *ngTemplateOutlet="filters" /></div> }
      @if (chips().length) {
        <div class="chips" style="margin-top:.7rem">
          @for (c of chips(); track c.k) { <button class="chip on" (click)="c.clear()">{{ c.label }} <app-icon name="x" [size]="12" /></button> }
          <button class="chip" (click)="clearAll()">Xóa tất cả</button>
        </div>
      }
    </div>

    @if (selectMode() && selected().size) {
      <div class="bulk card">
        <span class="strong">Đã chọn {{ selected().size }}</span>
        <span class="grow"></span>
        <select class="select sm" style="width:auto" (change)="bulkCategory($any($event.target).value); $any($event.target).value = ''" aria-label="Đổi danh mục hàng loạt"><option value="">Đổi danh mục…</option>@for (c of store.categories(); track c.id) { <option [value]="c.id">{{ c.kind === 'income' ? '↓ ' : '↑ ' }}{{ c.parentId ? '↳ ' : '' }}{{ c.name }}</option> }</select>
        <button class="btn danger sm" (click)="bulkDelete()"><app-icon name="trash" [size]="14" />Xóa</button>
        <button class="btn ghost sm" (click)="selected.set(emptySet)">Bỏ chọn</button>
      </div>
    }

    @if (view() === 'calendar') {
      <div class="card cal">
        <div class="row between" style="margin-bottom:.9rem">
          <button class="btn ghost icon" (click)="shiftMonth(-1)" aria-label="Tháng trước"><app-icon name="chevL" /></button>
          <div class="center"><div class="strong" style="font-size:1.05rem">Tháng {{ +calMonth().slice(5) }}, {{ calMonth().slice(0, 4) }}</div><div class="xs muted num"><span class="pos">+{{ store.compact(calTotals().inc) }}</span> · <span class="neg">−{{ store.compact(calTotals().exp) }}</span></div></div>
          <button class="btn ghost icon" (click)="shiftMonth(1)" aria-label="Tháng sau"><app-icon name="chevR" /></button>
        </div>
        <div class="cgrid wd">@for (w of weekdays; track w) { <span>{{ w }}</span> }</div>
        <div class="cgrid">
          @for (c of cells(); track $index) {
            @if (c.day) {
              <button class="cell" [class.sel]="c.date === calDay()" [class.today]="c.date === store.today()" (click)="calDay.set(c.date!)" [attr.aria-label]="'Ngày ' + c.day">
                <span class="d">{{ c.day }}</span>
                @if (c.exp) { <span class="a neg num">{{ store.compact(c.exp) }}</span> }
                @if (c.inc) { <span class="a pos num">{{ store.compact(c.inc) }}</span> }
              </button>
            } @else { <span></span> }
          }
        </div>
      </div>
      <div class="card" style="padding:.5rem .75rem">
        <div class="group-label"><span>{{ store.friendly(calDay()) }}</span><span class="num">{{ dayList().length }} giao dịch</span></div>
        @if (dayList().length) { <div class="list">@for (t of dayList(); track t.id) { <app-txn-item [t]="t" (open)="ui.txnDetail.set($event.id)" /> }</div> }
        @else { <app-empty icon="calendar" title="Ngày này chưa có giao dịch" body="Thêm khoản thu chi cho ngày này."><button class="btn primary sm" (click)="ui.openTxn({ date: calDay() })">Thêm giao dịch</button></app-empty> }
      </div>
    }
    @if (view() === 'list') {
    <div class="card" style="padding:.5rem .75rem">
      @if (store.loading() || (busy() && !items().length)) {
        @for (i of [1,2,3,4,5,6]; track i) { <div class="li"><div class="skeleton" style="width:40px;height:40px;border-radius:14px"></div><div class="main"><div class="skeleton" style="height:14px;width:45%"></div><div class="skeleton" style="height:11px;width:30%;margin-top:6px"></div></div><div class="skeleton" style="height:14px;width:70px"></div></div> }
      } @else if (!items().length) {
        @if (hasFilters()) { <app-empty icon="search" title="Không có kết quả" body="Thử nới lỏng bộ lọc hoặc đổi từ khóa tìm kiếm."><button class="btn sm" (click)="clearAll()">Xóa bộ lọc</button></app-empty> }
        @else { <app-empty icon="receipt" title="Chưa có giao dịch nào" body="Thêm giao dịch đầu tiên hoặc nhập từ tệp CSV của ngân hàng."><div class="row"><button class="btn primary sm" (click)="ui.openTxn()">Thêm giao dịch</button><button class="btn sm" (click)="ui.importOpen.set(true)">Nhập từ tệp</button></div></app-empty> }
      } @else {
        @if (selectMode()) { <div class="row small muted" style="padding:.4rem .5rem"><input type="checkbox" [checked]="allVisibleSelected()" (change)="toggleAll()" aria-label="Chọn tất cả" /> Chọn tất cả {{ items().length }} giao dịch đang hiển thị</div> }
        @if (grouped()) {
          @for (g of groups(); track g.date) {
            <div class="group-label"><span>{{ store.friendly(g.date) }}</span><span class="num" [class.pos]="g.net > 0" [class.neg]="g.net < 0">{{ g.net === 0 || g.partial ? '' : store.money(g.net, true) }}</span></div>
            <div class="list">@for (t of g.items; track t.id) { <app-txn-item [t]="t" [selectable]="selectMode()" [selected]="selected().has(t.id)" (toggle)="toggle(t)" (open)="openItem($event)" /> }</div>
          }
        } @else { <div class="list">@for (t of items(); track t.id) { <app-txn-item [t]="t" [selectable]="selectMode()" [selected]="selected().has(t.id)" (toggle)="toggle(t)" (open)="openItem($event)" /> }</div> }
        @if (pages() > 1) {
          <div class="pager-wrap">
          <nav class="pager" aria-label="Phân trang">
            <button class="btn sm" [disabled]="page() === 1 || loadingMore()" (click)="goTo(page() - 1)" aria-label="Trang trước"><app-icon name="chevL" [size]="16" /></button>
            @for (p of pageList(); track $index) {
              @if (p === 0) { <span class="muted">…</span> }
              @else { <button class="btn sm num" [class.primary]="p === page()" [disabled]="loadingMore()" [attr.aria-current]="p === page() ? 'page' : null" (click)="goTo(p)">{{ p }}</button> }
            }
            <button class="btn sm" [disabled]="page() === pages() || loadingMore()" (click)="goTo(page() + 1)" aria-label="Trang sau"><app-icon name="chevR" [size]="16" /></button>
          </nav>
          <div class="center xs muted" style="padding-bottom:.5rem">Trang {{ page() }}/{{ pages() }} · {{ total() }} giao dịch</div>
          </div>
        }
      }
    </div>
    }
  </div>

  <ng-template #filters>
    <div class="fgrid">
      <div class="field"><label>Tài khoản</label><select aria-label="Tài khoản" class="select" [value]="acct()" (change)="acct.set($any($event.target).value)"><option value="">Tất cả</option>@for (a of store.accounts(); track a.id) { <option [value]="a.id">{{ a.name }}</option> }</select></div>
      <div class="field"><label>Danh mục</label><select aria-label="Danh mục" class="select" [value]="cat()" (change)="cat.set($any($event.target).value)"><option value="">Tất cả</option>@for (c of store.categories(); track c.id) { <option [value]="c.id">{{ c.kind === 'income' ? '↓ ' : '↑ ' }}{{ c.parentId ? '↳ ' : '' }}{{ c.name }}</option> }</select></div>
      <div class="field"><label>Từ ngày</label><input aria-label="Từ ngày" class="input" type="date" [value]="from()" (input)="from.set($any($event.target).value)" /></div>
      <div class="field"><label>Đến ngày</label><input aria-label="Đến ngày" class="input" type="date" [value]="to()" (input)="to.set($any($event.target).value)" /></div>
      <div class="field"><label>Số tiền từ</label><input aria-label="Số tiền từ" class="input num" inputmode="numeric" placeholder="0" [value]="min() || ''" (input)="min.set(+($any($event.target).value.replace(/\\D/g, '')) || 0)" /></div>
      <div class="field"><label>Số tiền đến</label><input aria-label="Số tiền đến" class="input num" inputmode="numeric" placeholder="Không giới hạn" [value]="max() || ''" (input)="max.set(+($any($event.target).value.replace(/\\D/g, '')) || 0)" /></div>
      <div class="field"><label>Thẻ</label><select aria-label="Thẻ" class="select" [value]="tag()" (change)="tag.set($any($event.target).value)"><option value="">Tất cả</option>@for (g of store.allTags(); track g) { <option [value]="g">#{{ g }}</option> }</select></div>
      <div class="field show-m"><label>Sắp xếp</label><select aria-label="Sắp xếp" class="select" [value]="sort()" (change)="sort.set($any($event.target).value)"><option value="new">Mới nhất</option><option value="old">Cũ nhất</option><option value="big">Số tiền giảm dần</option><option value="small">Số tiền tăng dần</option></select></div>
    </div>
    <div class="chips" style="margin-top:.9rem">
      <span class="xs muted" style="align-self:center">Nhanh:</span>
      <button class="chip" (click)="quick('7d')">7 ngày</button><button class="chip" (click)="quick('month')">Tháng này</button><button class="chip" (click)="quick('last')">Tháng trước</button><button class="chip" (click)="quick('3m')">3 tháng</button>
    </div>
  </ng-template>

  @if (showFilters() && mobile()) {
    <app-sheet title="Bộ lọc" (closed)="showFilters.set(false)">
      <ng-container *ngTemplateOutlet="filters" />
      <div foot class="sheet-foot"><button class="btn" (click)="clearAll()">Đặt lại</button><button class="btn primary" (click)="showFilters.set(false)">Xem {{ total() }} kết quả</button></div>
    </app-sheet>
  }
  <button class="fab-tools show-m" (click)="ui.importOpen.set(true)" aria-label="Nhập dữ liệu"><app-icon name="upload" [size]="18" /></button>`,
  styles: [`
    .toolbar { padding: .9rem; } .panel { margin-top: .9rem; padding-top: .9rem; border-top: 1px solid var(--border); }
    .fgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: .75rem; }
    .bulk { display: flex; align-items: center; gap: .6rem; padding: .6rem .9rem; flex-wrap: wrap; position: sticky; top: calc(var(--topbar-h) + .5rem); z-index: 10; border-color: var(--accent); }
    .fab-tools { display: none; }
    .pager-wrap { position: sticky; bottom: 0; z-index: 20; margin: .5rem -.75rem -.5rem; border-top: 1px solid var(--border); border-radius: 0 0 var(--r) var(--r); background: color-mix(in srgb, var(--card) 94%, transparent); -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px); }
    @media (max-width: 767px) { .pager-wrap { bottom: calc(var(--bottomnav-h) + 20px + env(safe-area-inset-bottom)); border-radius: var(--r); border: 1px solid var(--border); margin: .5rem 0 0; } }
    .pager { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: .35rem; padding: .6rem .5rem .25rem; }
    .pager .btn { min-width: 36px; }
    .cgrid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 3px; } .cgrid.wd { margin-bottom: .4rem; } .wd span { text-align: center; font-size: .72rem; font-weight: 600; color: var(--text-3); }
    .cell { min-width: 0; overflow: hidden; aspect-ratio: 1 / 1.1; min-height: 54px; border-radius: 14px; display: flex; flex-direction: column; align-items: center; justify-content: flex-start; gap: 1px; padding: 6px 2px 2px; transition: background 150ms, transform 90ms; } .cell:hover { background: var(--card-2); } .cell:active { transform: scale(.94); }
    .cell .d { font-weight: 500; font-size: .9rem; } .cell .a { font-size: .6rem; line-height: 1.2; font-weight: 500; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
    @media (min-width: 768px) { .cell { aspect-ratio: auto; height: 78px; } }
    .cell.today .d { color: var(--accent-text); font-weight: 700; } .cell.sel { background: var(--accent-soft); box-shadow: inset 0 0 0 1.5px var(--accent); }
    @media (max-width: 767px) { .toolbar { padding: 0; background: none; border: 0; box-shadow: none; } .toolbar .search { flex-basis: 100%; } .toolbar .chip { height: 36px; padding: 0 .9rem; } .toolbar .btn { flex: 1; } .fgrid { grid-template-columns: 1fr 1fr; } .fab-tools { display: none !important; } }
  `],
})
export class Transactions {
  protected store = inject(Store); protected ui = inject(Ui); private route = inject(ActivatedRoute);
  protected readonly PAGE = PAGE; protected emptySet = new Set<string>();
  protected typeOpts = [{ v: '', l: 'Tất cả' }, { v: 'expense', l: 'Chi tiêu' }, { v: 'income', l: 'Thu nhập' }, { v: 'transfer', l: 'Chuyển khoản' }];
  protected q = signal(''); private qd = signal(''); private timer: ReturnType<typeof setTimeout> | undefined;
  protected type = signal(''); protected acct = signal(''); protected cat = signal(''); protected from = signal(''); protected to = signal('');
  protected min = signal(0); protected max = signal(0); protected tag = signal(''); protected sort = signal('new');
  protected views = [{ v: 'list', l: 'Danh sách' }, { v: 'calendar', l: 'Lịch' }]; protected view = signal('list'); protected weekdays = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
  protected calMonth = signal(this.store.today().slice(0, 7)); protected calDay = signal(this.store.today());
  protected showFilters = signal(false); protected selectMode = signal(false); protected selected = signal<Set<string>>(new Set());
  protected items = signal<Txn[]>([]); protected total = signal(0); protected totals = signal({ inc: 0, exp: 0 });
  protected busy = signal(true); protected loadingMore = signal(false); protected page = signal(1); private seq = 0; private ready = false;
  protected pages = computed(() => Math.max(1, Math.ceil(this.total() / PAGE)));
  /** Page numbers to show (0 = ellipsis): first, last and a window around the current page. */
  protected pageList = computed(() => {
    const n = this.pages(), c = this.page(); const set = new Set([1, n, c - 1, c, c + 1].filter(p => p >= 1 && p <= n));
    const out: number[] = []; let prev = 0; for (const p of [...set].sort((a, b) => a - b)) { if (p - prev > 1) out.push(0); out.push(p); prev = p; }
    return out;
  });
  protected mobile = signal(matchMedia('(max-width: 767px)').matches);

  constructor() {
    const mq = matchMedia('(max-width: 767px)'); const h = (e: MediaQueryListEvent) => this.mobile.set(e.matches); mq.addEventListener('change', h);
    inject(DestroyRef).onDestroy(() => mq.removeEventListener('change', h));
    this.route.queryParams.pipe(takeUntilDestroyed()).subscribe(p => {
      this.type.set(p['type'] ?? ''); this.cat.set(p['cat'] ?? ''); this.acct.set(p['acct'] ?? ''); this.from.set(p['from'] ?? ''); this.to.set(p['to'] ?? '');
      this.tag.set(p['tag'] ?? ''); if (p['view']) this.view.set(p['view']); if (p['q'] !== undefined) { this.q.set(p['q']); this.qd.set(p['q']); }
      if (p['cat'] || p['from'] || p['acct'] || p['tag']) this.showFilters.set(false);
    });
    // filters changed → first page from the server
    effect(() => { const q = this.query(); untracked(() => void this.reset(q)); });
    // a confirmed write elsewhere → silently re-sync what is already on screen (+ the calendar day list)
    effect(() => { this.store.txnVersion(); untracked(() => { if (this.ready) { void this.refresh(); void this.loadDay(); } }); });
    effect(() => { this.calDay(); untracked(() => void this.loadDay()); });
    const off = this.store.onTxn(e => this.onChange(e)); inject(DestroyRef).onDestroy(off);
  }

  shiftMonth(n: number) { const m = addMonths(this.calMonth() + '-01', n).slice(0, 7); this.calMonth.set(m); this.calDay.set(m === this.store.today().slice(0, 7) ? this.store.today() : m + '-01'); }
  /** Per-day totals of the month shown in the calendar — computed by the server. */
  protected calData = computed(() => { const k = this.calMonth(); const m = new Map<string, { inc: number; exp: number }>(); for (const d of this.store.byDay({ from: k + '-01', to: endOfMonth(k + '-01') })) if (d.income || d.expense) m.set(d.key, { inc: d.income, exp: d.expense }); return m; });
  protected calTotals = computed(() => { let inc = 0, exp = 0; this.calData().forEach(v => { inc += v.inc; exp += v.exp; }); return { inc, exp }; });
  protected cells = computed(() => {
    const k = this.calMonth(); const first = new Date(+k.slice(0, 4), +k.slice(5) - 1, 1); const lead = (first.getDay() + 6) % 7; const n = new Date(+k.slice(0, 4), +k.slice(5), 0).getDate();
    const out: { day?: number; date?: string; inc?: number; exp?: number }[] = Array.from({ length: lead }, () => ({}));
    for (let d = 1; d <= n; d++) { const date = k + '-' + String(d).padStart(2, '0'); const v = this.calData().get(date); out.push({ day: d, date, inc: v?.inc, exp: v?.exp }); }
    return out;
  });
  protected dayList = signal<Txn[]>([]);
  private async loadDay() { const d = this.calDay(); const r = await this.store.txnPage({ from: d, to: d, pageSize: 200 }); if (d === this.calDay()) this.dayList.set(r.items); }
  onSearch(v: string) { this.q.set(v); clearTimeout(this.timer); this.timer = setTimeout(() => this.qd.set(v.trim().toLowerCase()), 220); }

  /** Everything the server needs to filter, search and sort. */
  protected query = computed<TxnQuery>(() => ({ q: this.qd(), type: this.type(), accountId: this.acct(), categoryId: this.cat(), from: this.from(), to: this.to(), min: this.min(), max: this.max(), tag: this.tag(), sort: this.sort() }));
  protected hasFilters = computed(() => !!(this.qd() || this.type() || this.acct() || this.cat() || this.from() || this.to() || this.min() || this.max() || this.tag()));
  private async reset(q: TxnQuery) {
    const seq = ++this.seq; this.busy.set(true);
    try {
      const r = await this.store.txnPage({ ...q, page: 1, pageSize: PAGE }); if (seq !== this.seq) return;
      this.items.set(r.items); this.total.set(r.total); this.totals.set({ inc: r.totalIncome, exp: r.totalExpense }); this.page.set(1); this.ready = true;
    } catch { /* the store reports API errors */ } finally { if (seq === this.seq) this.busy.set(false); }
  }
  /** Re-fetch the current page so the list matches the server after a write. */
  private async refresh() {
    const seq = this.seq; const q = this.query(); let p = this.page();
    try {
      let r = await this.store.txnPage({ ...q, page: p, pageSize: PAGE });
      const last = Math.max(1, Math.ceil(r.total / PAGE));
      if (p > last) { p = last; r = await this.store.txnPage({ ...q, page: p, pageSize: PAGE }); }
      if (seq !== this.seq) return;
      this.items.set(r.items); this.total.set(r.total); this.totals.set({ inc: r.totalIncome, exp: r.totalExpense }); this.page.set(p);
    } catch { /* ignore: next write retries */ }
  }
  async goTo(p: number) {
    if (this.loadingMore() || p < 1 || p > this.pages() || p === this.page()) return; this.loadingMore.set(true); const seq = this.seq;
    try {
      const r = await this.store.txnPage({ ...this.query(), page: p, pageSize: PAGE }); if (seq !== this.seq) return;
      this.items.set(r.items); this.page.set(p); this.total.set(r.total); this.selected.set(new Set());
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch { /* store reports it */ } finally { this.loadingMore.set(false); }
  }
  /** Instant local feedback for writes (the server confirmation then re-syncs through `txnVersion`). */
  private onChange(e: TxnEvent) {
    const adj = (t: Txn, sign: 1 | -1) => this.totals.update(v => ({ inc: v.inc + (t.type === 'income' ? sign * t.amount : 0), exp: v.exp + (t.type === 'expense' ? sign * t.amount : 0) }));
    const byNew = (a: Txn, b: Txn) => (b.date + b.time).localeCompare(a.date + a.time); const sorted = this.sort() === 'new' || this.sort() === 'old';
    const idx = this.items().findIndex(t => t.id === (e.oldId ?? e.txn.id) || t.id === e.txn.id);
    if (e.kind === 'add') { if (!this.hasFilters() && this.sort() === 'new' && idx < 0 && this.page() === 1) { this.items.update(x => [e.txn, ...x].sort(byNew).slice(0, PAGE)); this.total.update(n => n + 1); adj(e.txn, 1); } }
    else if (e.kind === 'update') { if (idx >= 0) { const old = this.items()[idx]; if (old.id === e.txn.id || e.oldId) { adj(old, -1); adj(e.txn, 1); } this.items.update(x => { const n = [...x]; n[idx] = e.txn; return sorted && this.sort() === 'new' ? n.sort(byNew) : n; }); } }
    else if (idx >= 0) { const old = this.items()[idx]; this.items.update(x => x.filter((_, i) => i !== idx)); this.total.update(n => Math.max(0, n - 1)); adj(old, -1); this.selected.update(s => { const n = new Set(s); n.delete(old.id); return n; }); }
  }
  protected shown = computed(() => this.items());
  protected grouped = computed(() => this.sort() === 'new' || this.sort() === 'old');
  protected groups = computed(() => {
    const m = new Map<string, Txn[]>(); for (const t of this.items()) (m.get(t.date) ?? m.set(t.date, []).get(t.date)!).push(t);
    const pg = this.page(), np = this.pages(); const arr = [...m.entries()];
    return arr.map(([date, items], i) => ({ date, items, partial: (pg > 1 && i === 0) || (pg < np && i === arr.length - 1), net: sum(items.filter(i => i.type !== 'transfer').map(i => (i.type === 'income' ? i.amount : -i.amount))) }));
  });

  protected chips = computed(() => {
    const c: { k: string; label: string; clear: () => void }[] = [];
    if (this.acct()) c.push({ k: 'a', label: this.store.acc(this.acct())?.name ?? 'Tài khoản', clear: () => this.acct.set('') });
    if (this.cat()) c.push({ k: 'c', label: this.store.cat(this.cat())?.name ?? 'Danh mục', clear: () => this.cat.set('') });
    if (this.from() || this.to()) c.push({ k: 'd', label: `${this.from() ? this.store.date(this.from()) : '…'} → ${this.to() ? this.store.date(this.to()) : '…'}`, clear: () => { this.from.set(''); this.to.set(''); } });
    if (this.min() || this.max()) c.push({ k: 'm', label: `${this.min() ? this.store.compact(this.min()) : '0'} – ${this.max() ? this.store.compact(this.max()) : '∞'}`, clear: () => { this.min.set(0); this.max.set(0); } });
    if (this.tag()) c.push({ k: 't', label: '#' + this.tag(), clear: () => this.tag.set('') });
    return c;
  });
  protected activeFilters = computed(() => this.chips().length);
  clearAll() { this.acct.set(''); this.cat.set(''); this.from.set(''); this.to.set(''); this.min.set(0); this.max.set(0); this.tag.set(''); this.type.set(''); this.q.set(''); this.qd.set(''); }
  quick(k: string) {
    const t = this.store.today(); const m = (k === 'month' ? this.store.thisMonth() : k === 'last' ? this.store.lastMonth() : null);
    if (m) { this.from.set(m.from); this.to.set(m.to); } else if (k === '7d') { this.from.set(addDays(t, -6)); this.to.set(t); } else { this.from.set(addMonths(t, -3)); this.to.set(t); }
  }

  openItem(t: Txn) { if (this.selectMode()) this.toggle(t); else this.ui.txnDetail.set(t.id); }
  toggleSelect() { this.selectMode.set(!this.selectMode()); this.selected.set(new Set()); }
  toggle(t: Txn) { const s = new Set(this.selected()); s.has(t.id) ? s.delete(t.id) : s.add(t.id); this.selected.set(s); }
  protected allVisibleSelected = computed(() => this.shown().length > 0 && this.shown().every(t => this.selected().has(t.id)));
  toggleAll() { this.selected.set(this.allVisibleSelected() ? new Set() : new Set(this.shown().map(t => t.id))); }
  async bulkDelete() {
    const n = this.selected().size; if (!(await this.ui.confirm(`Xóa ${n} giao dịch?`, 'Bạn có thể hoàn tác ngay sau khi xóa.', 'Xóa', true))) return;
    this.store.deleteMany([...this.selected()]); this.selected.set(new Set());
  }
  bulkCategory(id: string) {
    if (!id) return; const n = this.store.bulkCategory([...this.selected()], id);
    this.ui.toast(n ? `Đã đổi danh mục cho ${n} giao dịch` : 'Danh mục không khớp loại giao dịch đã chọn', { kind: n ? 'ok' : 'info' });
  }
  async exportCsv() {
    const all = await this.store.txnAll(this.query());
    const rows: unknown[][] = [['Ngày', 'Giờ', 'Loại', 'Số tiền', 'Danh mục', 'Tài khoản', 'Tài khoản đích', 'Nơi chi tiêu', 'Ghi chú', 'Thẻ']];
    for (const t of all) rows.push([t.date, t.time, t.type, t.amount, this.store.catPath(t.categoryId), this.store.acc(t.accountId)?.name, this.store.acc(t.toAccountId)?.name ?? '', t.merchant, t.note, t.tags.join(' ')]);
    download(`giao-dich-${this.store.today()}.csv`, toCsv(rows), 'text/csv'); this.ui.toast(`Đã xuất ${all.length} giao dịch`);
  }
}
