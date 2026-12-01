import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Store } from '../core/store';
import { Ui } from '../core/ui';
import { DEFAULT_WIDGETS } from '../core/seed';
import { addDays, daysBetween, rangeFor } from '../core/util';
import { Bars, Donut, Spark } from '../shared/charts';
import { Icon } from '../shared/icon';
import { TxnItem } from '../shared/txn';
import { Empty, Ico, Seg, Sheet } from '../shared/ui';

const WIDGET_META: Record<string, { label: string; span: string; desc: string }> = {
  summary: { label: 'Tổng quan số dư', span: 's12', desc: 'Số dư, tài sản ròng, thu chi tháng này' },
  cashflow: { label: 'Thu và chi', span: 's8', desc: 'So sánh thu nhập và chi tiêu' },
  breakdown: { label: 'Cơ cấu chi tiêu', span: 's4', desc: 'Chi tiêu theo danh mục tháng này' },
  budgets: { label: 'Ngân sách', span: 's5', desc: 'Tiến độ các ngân sách' },
  recent: { label: 'Giao dịch gần đây', span: 's7', desc: '6 giao dịch mới nhất' },
  upcoming: { label: 'Sắp đến hạn', span: 's4', desc: 'Hóa đơn, khoản định kỳ và nợ' },
  goals: { label: 'Mục tiêu tiết kiệm', span: 's4', desc: 'Tiến độ mục tiêu' },
  insights: { label: 'Gợi ý tài chính', span: 's4', desc: 'Nhận xét từ dữ liệu của bạn' },
  accounts: { label: 'Tài khoản', span: 's12', desc: 'Số dư từng tài khoản' },
};

@Component({
  selector: 'app-overview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icon, Ico, Bars, Donut, Spark, TxnItem, Empty, Sheet, Seg],
  template: `
  <div class="page">
    <div class="page-head">
      <div>
        <h1>{{ greeting() }}, {{ firstName() }}</h1>
        <p class="sub">{{ store.friendly(store.today()) }} · {{ summaryLine() }}</p>
      </div>
      <div class="actions">
        <button class="btn" aria-label="Tùy chỉnh bảng điều khiển" (click)="customize.set(true)"><app-icon name="layout" [size]="16" /><span class="hide-m">Tùy chỉnh</span></button>
        <button class="btn primary hide-m" (click)="ui.openTxn()"><app-icon name="plus" [size]="16" />Thêm giao dịch</button>
      </div>
    </div>

    @if (store.loading()) {
      <div class="grid12">
        <div class="card s12"><div class="skeleton" style="height:120px"></div></div>
        <div class="card s8"><div class="skeleton" style="height:240px"></div></div><div class="card s4"><div class="skeleton" style="height:240px"></div></div>
        <div class="card s6"><div class="skeleton" style="height:200px"></div></div><div class="card s6"><div class="skeleton" style="height:200px"></div></div>
      </div>
    } @else {
    <div class="grid12 bento">
      @for (w of visible(); track w) {
        @switch (w) {
          @case ('summary') {
            <section class="s12 grid12 sum">
              <div class="card hero s5">
                <div class="stat">
                  <div class="k">Tổng số dư <button class="btn ghost icon sm" style="margin-left:auto" (click)="store.patchSettings({ hideBalances: !store.settings().hideBalances })" aria-label="Ẩn hiện số dư"><app-icon [name]="store.settings().hideBalances ? 'eyeOff' : 'eye'" [size]="16" /></button></div>
                  <div class="v xl num">{{ store.money(store.totalBalance()) }}</div>
                  <div class="d row gap-s">
                    <span class="badge" [class.income]="nwDelta() >= 0" [class.expense]="nwDelta() < 0"><app-icon [name]="nwDelta() >= 0 ? 'trendUp' : 'trendDown'" [size]="12" />{{ nwDelta() >= 0 ? '+' : '−' }}{{ store.money(abs(nwDelta())) }}</span>
                    <span>tài sản ròng so với tháng trước</span>
                  </div>
                </div>
                <div class="hero-foot">
                  <div><div class="xs muted">Tài sản ròng</div><div class="num strong">{{ store.money(store.netWorth()) }}</div></div>
                  <div><div class="xs muted">Nợ phải trả</div><div class="num strong">{{ store.money(store.totalLiabilities()) }}</div></div>
                  <app-spark [values]="nwSpark()" [width]="96" [height]="34" color="var(--income)" />
                </div>
              </div>
              <div class="s7 tiles">
                <a class="card hover stat tile" routerLink="/analytics"><div class="k"><app-icon name="arrowDL" [size]="14" />Thu nhập tháng này</div><div class="v num pos">{{ store.money(store.monthStats().income) }}</div><div class="d">{{ delta(store.monthStats().income, store.lastMonthStats().income, true) }}</div></a>
                <a class="card hover stat tile" routerLink="/analytics"><div class="k"><app-icon name="arrowUR" [size]="14" />Chi tiêu tháng này</div><div class="v num neg">{{ store.money(store.monthStats().expense) }}</div><div class="d">{{ delta(store.monthStats().expense, store.lastMonthStats().expense, false) }}</div></a>
                <div class="card stat tile"><div class="k"><app-icon name="piggy" [size]="14" />Tiết kiệm</div><div class="v num" [class.pos]="store.monthStats().net >= 0" [class.neg]="store.monthStats().net < 0">{{ store.money(store.monthStats().net) }}</div><div class="d">Thu − chi trong tháng</div></div>
                <div class="card stat tile"><div class="k"><app-icon name="percent" [size]="14" />Tỷ lệ tiết kiệm</div><div class="v num">{{ (store.monthStats().savingRate * 100).toFixed(0) }}%</div>
                  <div class="progress thin mt-s" [class.ok]="store.monthStats().savingRate >= .2"><i [style.width.%]="clamp(store.monthStats().savingRate * 100)"></i></div></div>
              </div>
            </section>
          }
          @case ('cashflow') {
            <section class="card s8">
              <div class="card-head"><div><h2>Thu và chi</h2><div class="sub">{{ cfLabel() }}</div></div>
                <app-seg [options]="cfOpts" [(value)]="cf" /></div>
              <div class="legend"><span><i style="background:var(--income)"></i>Thu</span><span><i style="background:var(--expense)"></i>Chi</span></div>
              <app-bars [data]="cfData()" [height]="230" (pick)="drill($event)" />
            </section>
          }
          @case ('breakdown') {
            <section class="card s4">
              <div class="card-head"><h2>Cơ cấu chi tiêu</h2><a class="btn ghost sm" routerLink="/analytics">Chi tiết</a></div>
              @if (breakdown().length) {
                <div class="row" style="justify-content:center; padding:.25rem 0 .75rem"><app-donut [slices]="slices()" [size]="168" (pick)="drillCat($event.id)" /></div>
                <div class="list">
                  @for (c of breakdown().slice(0, 4); track c.id) {
                    <button class="li click" style="padding:.4rem .5rem; min-height:40px; text-align:left" (click)="drillCat(c.id)"><i class="dotc" [style.background]="c.color"></i><span class="main"><span class="t">{{ c.name }}</span></span><span class="num small muted">{{ (c.pct * 100).toFixed(0) }}%</span><span class="num small strong" style="min-width:64px;text-align:right">{{ store.compact(c.value) }}</span></button>
                  }
                </div>
              } @else { <app-empty icon="pie" title="Chưa có chi tiêu" body="Thêm khoản chi đầu tiên của tháng để xem cơ cấu."><button class="btn primary sm" (click)="ui.openTxn({type:'expense'})">Thêm khoản chi</button></app-empty> }
            </section>
          }
          @case ('budgets') {
            <section class="card s5">
              <div class="card-head"><h2>Ngân sách</h2><a class="btn ghost sm" routerLink="/budgets">Tất cả</a></div>
              @if (topBudgets().length) {
                <div class="col" style="gap:1rem">
                  @for (b of topBudgets(); track b.budget.id) {
                    <div>
                      <div class="row between small"><span class="row gap-s"><app-ico [name]="b.budget.icon" [color]="b.budget.color" size="sm" /><span class="strong">{{ b.budget.name }}</span></span><span class="num muted">{{ store.compact(b.spent) }} / {{ store.compact(b.limit) }}</span></div>
                      <div class="progress mt-s" [class]="'progress mt-s ' + (b.level === 'over' ? 'over' : b.level === 'high' ? 'mid' : 'ok')"><i [style.width.%]="clamp(b.pct * 100)"></i></div>
                      <div class="xs muted mt-s">{{ b.pct >= 1 ? 'Vượt ' + store.money(-b.remaining) : 'Còn ' + store.money(b.remaining) }} · {{ (b.pct * 100).toFixed(0) }}%</div>
                    </div>
                  }
                </div>
              } @else { <app-empty icon="pie" title="Chưa có ngân sách" body="Đặt hạn mức để biết mình còn chi được bao nhiêu."><a class="btn primary sm" routerLink="/budgets">Tạo ngân sách</a></app-empty> }
            </section>
          }
          @case ('recent') {
            <section class="card s7">
              <div class="card-head"><h2>Giao dịch gần đây</h2><a class="btn ghost sm" routerLink="/transactions">Xem tất cả</a></div>
              @if (recent().length) { <div class="list">@for (t of recent(); track t.id) { <app-txn-item [t]="t" (open)="ui.txnDetail.set($event.id)" /> }</div> }
              @else { <app-empty icon="receipt" title="Chưa có giao dịch" body="Ghi lại khoản thu chi đầu tiên chỉ mất vài giây."><button class="btn primary sm" (click)="ui.openTxn()">Thêm giao dịch</button></app-empty> }
            </section>
          }
          @case ('upcoming') {
            <section class="card s4">
              <div class="card-head"><h2>Sắp đến hạn</h2><a class="btn ghost sm" routerLink="/recurring">Quản lý</a></div>
              @if (upcoming().length) {
                <div class="list">
                  @for (u of upcoming(); track u.id) {
                    <div class="li">
                      <app-ico [name]="u.icon" [color]="u.overdue ? 'var(--expense)' : 'var(--text-2)'" size="sm" />
                      <div class="main"><div class="t">{{ u.name }}</div><div class="s">{{ u.when }}</div></div>
                      <div class="amt num small">{{ store.money(u.amount) }}</div>
                    </div>
                  }
                </div>
              } @else { <app-empty icon="calendar" title="Không có khoản nào sắp tới" body="Trong 14 ngày tới bạn không có hóa đơn hay khoản trả nợ." /> }
            </section>
          }
          @case ('goals') {
            <section class="card s4">
              <div class="card-head"><h2>Mục tiêu</h2><a class="btn ghost sm" routerLink="/goals">Tất cả</a></div>
              @if (store.goals().length) {
                <div class="col" style="gap:.9rem">
                  @for (g of store.goals().slice(0, 3); track g.id) {
                    <div>
                      <div class="row between small"><span class="strong trunc">{{ g.name }}</span><span class="num muted">{{ (store.goalInfo(g).pct * 100).toFixed(0) }}%</span></div>
                      <div class="progress mt-s"><i [style.width.%]="store.goalInfo(g).pct * 100" [style.background]="g.color"></i></div>
                      <div class="xs muted mt-s num">{{ store.compact(store.goalInfo(g).cur) }} / {{ store.compact(g.target) }}</div>
                    </div>
                  }
                </div>
              } @else { <app-empty icon="target" title="Chưa có mục tiêu" body="Đặt mục tiêu để tiết kiệm có động lực hơn."><a class="btn primary sm" routerLink="/goals">Tạo mục tiêu</a></app-empty> }
            </section>
          }
          @case ('insights') {
            <section class="card s4">
              <div class="card-head"><h2>Gợi ý</h2></div>
              @if (store.insights().length) {
                <div class="col" style="gap:.85rem">
                  @for (i of store.insights(); track i.title) {
                    <a class="ins" [routerLink]="i.link ?? null">
                      <app-ico [name]="i.icon" [color]="i.tone === 'good' ? 'var(--income)' : i.tone === 'warn' ? 'var(--warning)' : 'var(--accent)'" size="sm" />
                      <div><div class="small strong">{{ i.title }}</div><div class="xs muted">{{ i.body }}</div></div>
                    </a>
                  }
                </div>
              } @else { <app-empty icon="sparkles" title="Chưa đủ dữ liệu" body="Khi có thêm giao dịch, chúng tôi sẽ gợi ý ở đây." /> }
            </section>
          }
          @case ('accounts') {
            <section class="card s12">
              <div class="card-head"><h2>Tài khoản</h2><a class="btn ghost sm" routerLink="/accounts">Quản lý</a></div>
              <div class="accs">
                @for (a of store.activeAccounts(); track a.id) {
                  <a class="acc" routerLink="/accounts" [queryParams]="{ id: a.id }"><app-ico [name]="a.icon" [color]="a.color" size="sm" /><div class="main"><div class="xs muted trunc">{{ a.name }}</div><div class="num strong">{{ store.money(store.balance(a.id)) }}</div></div></a>
                }
              </div>
            </section>
          }
        }
      }
    </div>
    @if (!visible().length) { <app-empty icon="layout" title="Bảng điều khiển đang trống" body="Bạn đã ẩn tất cả widget."><button class="btn primary sm" (click)="customize.set(true)">Tùy chỉnh</button></app-empty> }
    }
  </div>

  @if (customize()) {
    <app-sheet title="Tùy chỉnh bảng điều khiển" (closed)="customize.set(false)">
      <p class="muted small" style="margin-bottom:.75rem">Bật/tắt và sắp xếp lại các widget. Thay đổi được lưu tự động.</p>
      <div class="list">
        @for (w of prefs(); track w.id; let i = $index; let first = $first; let last = $last) {
          <div class="li">
            <input type="checkbox" [checked]="w.visible" (change)="toggleW(w.id)" [attr.aria-label]="'Hiện ' + meta[w.id].label" />
            <div class="main"><div class="t">{{ meta[w.id].label }}</div><div class="s">{{ meta[w.id].desc }}</div></div>
            <button class="btn ghost icon sm" [disabled]="first" (click)="move(i, -1)" aria-label="Lên"><app-icon name="chevU" [size]="16" /></button>
            <button class="btn ghost icon sm" [disabled]="last" (click)="move(i, 1)" aria-label="Xuống"><app-icon name="chevD" [size]="16" /></button>
          </div>
        }
      </div>
      <div foot class="sheet-foot"><button class="btn" (click)="reset()">Khôi phục mặc định</button><button class="btn primary" (click)="customize.set(false)">Xong</button></div>
    </app-sheet>
  }`,
  styles: [`
    .sum { gap: 1rem; padding: 0; } .tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; }
    .tile { text-decoration: none; display: block; } .tile .v { font-size: 1.35rem; }
    .hero { position: relative; overflow: hidden; display: flex; flex-direction: column; justify-content: space-between; gap: 1.25rem; background: var(--hero-bg); border: 0; }
    .hero-foot { display: flex; align-items: flex-end; gap: 1.75rem; padding-top: 1rem; border-top: 1px solid var(--border); }
    .hero-foot app-spark { margin-left: auto; } @media (max-width: 480px) { .hero-foot { flex-wrap: wrap; } .hero-foot app-spark { margin-left: 0; } }
    .legend { display: flex; gap: 1rem; font-size: .78rem; color: var(--text-2); margin: -.25rem 0 .5rem; }
    .legend i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: .35rem; }
    .dotc { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; }
    .ins { display: flex; gap: .7rem; align-items: flex-start; } .ins .ico-box { margin-top: 2px; }
    .accs { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: .75rem; }
    .acc { display: flex; align-items: center; gap: .7rem; padding: .7rem .8rem; border-radius: 14px; border: 1px solid var(--border); background: var(--card-2); transition: border-color 150ms; min-width: 0; }
    .acc:hover { border-color: var(--border-strong); } .acc .main { min-width: 0; }
    .bento > section { min-width: 0; }
    @media (max-width: 1099px) { .sum .s5, .sum .s7 { grid-column: span 12; } }
    @media (max-width: 480px) { .tiles { grid-template-columns: 1fr 1fr; gap: .75rem; } .tile .v { font-size: 1.1rem; } .hero-foot { gap: 1rem; } }
  `],
})
export class Overview {
  protected store = inject(Store); protected ui = inject(Ui); private router = inject(Router);
  protected meta = WIDGET_META;
  protected customize = signal(false);
  protected cf = signal('6m');
  protected cfOpts = [{ v: '6m', l: '6 tháng' }, { v: '3m', l: '3 tháng' }, { v: 'month', l: 'Tháng này' }];
  protected clamp = (n: number) => Math.max(0, Math.min(100, n));
  protected abs = Math.abs;

  protected prefs = computed(() => {
    const cur = this.store.settings().widgets; const known = new Set(cur.map(w => w.id));
    return [...cur.filter(w => WIDGET_META[w.id]), ...DEFAULT_WIDGETS.filter(id => !known.has(id)).map(id => ({ id, visible: true }))];
  });
  protected visible = computed(() => this.prefs().filter(w => w.visible).map(w => w.id));
  toggleW(id: string) { this.store.patchSettings({ widgets: this.prefs().map(w => (w.id === id ? { ...w, visible: !w.visible } : w)) }); }
  move(i: number, d: number) { const a = [...this.prefs()]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; this.store.patchSettings({ widgets: a }); }
  reset() { this.store.patchSettings({ widgets: DEFAULT_WIDGETS.map(id => ({ id, visible: true })) }); }

  protected greeting = computed(() => { const h = new Date().getHours(); return h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'; });
  protected firstName = computed(() => this.store.settings().name.split(' ').slice(-1)[0]);
  protected summaryLine = computed(() => {
    const m = this.store.monthStats(); if (!m.count) return 'Bắt đầu ghi chép để thấy bức tranh tài chính của bạn.';
    return m.net >= 0 ? `Tháng này bạn đang dư ${this.store.money(m.net)}.` : `Tháng này chi nhiều hơn thu ${this.store.money(-m.net)}.`;
  });

  private nwSeries = computed(() => this.store.netWorthSeries(7));
  protected nwSpark = computed(() => this.nwSeries().map(p => p.net));
  protected nwDelta = computed(() => { const s = this.nwSeries(); return s.length > 1 ? s[s.length - 1].net - s[s.length - 2].net : 0; });
  protected delta(cur: number, prev: number, higherIsGood: boolean) {
    if (!prev) return 'Chưa có dữ liệu tháng trước';
    const p = (cur - prev) / prev; const sign = p >= 0 ? '+' : '−';
    return `${sign}${Math.abs(p * 100).toFixed(0)}% so với tháng trước`;
  }

  protected cfLabel = computed(() => (this.cf() === 'month' ? 'Theo ngày trong tháng này' : this.cf() === '3m' ? '3 tháng gần nhất' : '6 tháng gần nhất'));
  protected cfData = computed(() => {
    const today = this.store.today();
    if (this.cf() === 'month') return this.store.byDay(this.store.thisMonth()).filter(d => d.key <= today).map(d => ({ label: d.label.slice(0, 2), a: d.income, b: d.expense, key: d.key }));
    const r = rangeFor(this.cf() as '3m' | '6m', today); return this.store.byMonth(r).map(m => ({ label: m.label, a: m.income, b: m.expense, key: m.key }));
  });
  drill(d: { key?: string }) {
    if (!d.key) return;
    if (d.key.length === 10) this.router.navigate(['/transactions'], { queryParams: { from: d.key, to: d.key } });
    else this.router.navigate(['/transactions'], { queryParams: { from: d.key + '-01', to: this.endOf(d.key) } });
  }
  private endOf(k: string) { const [y, m] = k.split('-').map(Number); return `${k}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`; }

  protected breakdown = computed(() => this.store.byCategory(this.store.thisMonth()));
  protected slices = computed(() => {
    const b = this.breakdown(); const top = b.slice(0, 5); const rest = b.slice(5).reduce((a, c) => a + c.value, 0);
    return [...top.map(c => ({ id: c.id, name: c.name, value: c.value, color: c.color })), ...(rest ? [{ id: '_rest', name: 'Khác', value: rest, color: '#8a8f9a' }] : [])];
  });
  drillCat(id: string) { if (id === '_rest') return; const r = this.store.thisMonth(); this.router.navigate(['/transactions'], { queryParams: { cat: id, type: 'expense', from: r.from, to: r.to } }); }

  protected topBudgets = computed(() => [...this.store.budgetStatuses()].filter(s => s.budget.kind !== 'event' || s.to >= this.store.today()).sort((a, b) => b.pct - a.pct).slice(0, 4));
  protected recent = this.store.recent;
  protected upcoming = computed(() => {
    const today = this.store.today(); const out: { id: string; name: string; amount: number; when: string; icon: string; overdue: boolean; date: string }[] = [];
    for (const r of this.store.upcomingRecurring(14)) if (r.type === 'expense') out.push({ id: 'r' + r.id, name: r.name, amount: r.amount, when: r.next <= today ? (r.auto ? 'Hôm nay (tự động)' : 'Cần xác nhận hôm nay') : this.store.friendly(r.next) + ` · còn ${daysBetween(today, r.next)} ngày`, icon: 'repeat', overdue: r.next <= today && !r.auto, date: r.next });
    for (const d of this.store.debts()) { const due = this.store.nextDebtDue(d); if (due && due <= addDays(today, 14)) out.push({ id: 'd' + d.id, name: d.name, amount: d.monthly, when: this.store.friendly(due) + ` · còn ${Math.max(0, daysBetween(today, due))} ngày`, icon: 'landmark', overdue: due < today, date: due }); }
    return out.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5);
  });
}
