import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ACCOUNT_TYPES, Store } from '../core/store';
import { RangeKey, daysBetween, endOfMonth, rangeFor, sum } from '../core/util';
import { Area, Bars, Donut } from '../shared/charts';
import { Icon } from '../shared/icon';
import { Empty, Ico, Seg } from '../shared/ui';

@Component({
  selector: 'app-analytics',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Bars, Area, Donut, Seg, Icon, Ico, Empty, RouterLink],
  template: `
  <div class="page">
    <div class="page-head">
      <div><h1>Phân tích</h1><p class="sub">{{ store.date(range().from) }} – {{ store.date(range().to) }} · {{ st().count }} giao dịch</p></div>
      <div class="actions"><a class="btn" routerLink="/reports"><app-icon name="file" [size]="16" />Tạo báo cáo</a></div>
    </div>

    <div class="col" style="gap:.75rem">
      <app-seg [options]="tabs" [(value)]="tab" />
      @if (tab() !== 'networth') {
        <div class="chips scroll-m">
          @for (o of rangeOpts; track o.v) { <button class="chip" [class.on]="key() === o.v" (click)="key.set(o.v)">{{ o.l }}</button> }
        </div>
        @if (key() === 'custom') { <div class="row wrap"><input class="input sm" style="width:auto" type="date" [value]="cFrom()" (input)="cFrom.set($any($event.target).value)" aria-label="Từ ngày" /><span class="muted">→</span><input class="input sm" style="width:auto" type="date" [value]="cTo()" (input)="cTo.set($any($event.target).value)" aria-label="Đến ngày" /></div> }
      }
    </div>

    @if (store.loading()) { <div class="grid12"><div class="card s12"><div class="skeleton" style="height:260px"></div></div></div> }
    @else {
    @switch (tab()) {
      @case ('cashflow') {
        <div class="grid12">
          <div class="card s3 stat"><div class="k">Thu nhập</div><div class="v num pos">{{ store.money(st().income) }}</div></div>
          <div class="card s3 stat"><div class="k">Chi tiêu</div><div class="v num neg">{{ store.money(st().expense) }}</div></div>
          <div class="card s3 stat"><div class="k">Dòng tiền ròng</div><div class="v num" [class.pos]="st().net >= 0" [class.neg]="st().net < 0">{{ store.money(st().net, true) }}</div></div>
          <div class="card s3 stat"><div class="k">Tỷ lệ tiết kiệm</div><div class="v num">{{ (st().savingRate * 100).toFixed(0) }}%</div></div>
          <section class="card s12">
            <div class="card-head"><div><h2>Thu và chi</h2><div class="sub">Bấm vào cột để xem giao dịch</div></div><div class="legend"><span><i style="background:var(--income)"></i>Thu</span><span><i style="background:var(--expense)"></i>Chi</span></div></div>
            <app-bars [data]="barData()" [height]="260" (pick)="drill($event.key)" />
          </section>
          <section class="card s7"><div class="card-head"><div><h2>Dòng tiền tích lũy</h2><div class="sub">Thu − chi cộng dồn trong kỳ</div></div></div>
            <app-area [data]="cumData()" [height]="230" (pick)="drill($event.key)" /></section>
          <section class="card s5"><div class="card-head"><div><h2>Tỷ lệ tiết kiệm</h2><div class="sub">Theo tháng</div></div></div>
            <app-area [data]="rateData()" [money]="false" [height]="230" color="var(--income)" /></section>
        </div>
      }
      @case ('spending') {
        <div class="grid12">
          <section class="card s5">
            <div class="card-head"><h2>Cơ cấu chi tiêu</h2></div>
            @if (cats().length) {
              <div class="row" style="justify-content:center;padding:.5rem 0 1rem"><app-donut [slices]="slices()" [size]="200" (pick)="drillCat($event.id)" /></div>
              <div class="col" style="gap:.2rem">@for (c of cats().slice(0, 6); track c.id) { <button class="li click rank" (click)="drillCat(c.id)"><i class="dotc" [style.background]="c.color"></i><span class="main"><span class="t">{{ c.name }}</span></span><span class="num small muted">{{ (c.pct * 100).toFixed(0) }}%</span></button> }</div>
            } @else { <app-empty icon="pie" title="Không có chi tiêu trong kỳ này" body="Chọn khoảng thời gian khác." /> }
          </section>
          <section class="card s7">
            <div class="card-head"><div><h2>Xếp hạng danh mục</h2><div class="sub">Tổng chi {{ store.money(st().expense) }}</div></div></div>
            <div class="col" style="gap:.95rem">
              @for (c of cats().slice(0, 8); track c.id) {
                <button class="hb" (click)="drillCat(c.id)">
                  <div class="row between small"><span class="row gap-s"><app-ico [name]="c.icon" [color]="c.color" size="sm" /><span class="strong">{{ c.name }}</span></span><span class="num">{{ store.money(c.value) }}</span></div>
                  <div class="progress thin mt-s"><i [style.width.%]="(c.value / (cats()[0]?.value || 1)) * 100" [style.background]="c.color"></i></div>
                </button>
              } @empty { <app-empty icon="chart" title="Chưa có dữ liệu" /> }
            </div>
          </section>
          <section class="card s12">
            <div class="card-head"><div><h2>{{ daily() ? 'Chi tiêu theo ngày' : 'Xu hướng chi tiêu theo tháng' }}</h2><div class="sub">Trung bình {{ store.money(avgSpend()) }} / {{ daily() ? 'ngày' : 'tháng' }}</div></div></div>
            <app-bars [data]="spendOnly()" [height]="230" color1="var(--chart-1)" (pick)="drill($event.key)" />
          </section>
        </div>
      }
      @case ('networth') {
        <div class="grid12">
          <div class="card s4 stat"><div class="k">Tổng tài sản</div><div class="v num">{{ store.money(store.totalAssets()) }}</div></div>
          <div class="card s4 stat"><div class="k">Tổng nợ phải trả</div><div class="v num neg">{{ store.money(store.totalLiabilities()) }}</div></div>
          <div class="card s4 stat"><div class="k">Tài sản ròng</div><div class="v num">{{ store.money(store.netWorth()) }}</div><div class="d"><span [class.pos]="nwGrowth() >= 0" [class.neg]="nwGrowth() < 0">{{ nwGrowth() >= 0 ? '+' : '−' }}{{ store.money(abs(nwGrowth())) }}</span> so với 12 tháng trước ({{ (nwPct() * 100).toFixed(1) }}%)</div></div>
          <section class="card s12">
            <div class="card-head"><div><h2>Diễn biến tài sản ròng</h2><div class="sub">12 tháng gần nhất · đường nét đứt là tổng tài sản</div></div></div>
            <app-area [data]="nwData()" [height]="280" [line2]="true" name2="Tổng tài sản" />
          </section>
          <section class="card s6"><div class="card-head"><h2>Tài sản</h2></div>
            <div class="list">@for (a of assetRows(); track a.id) { <div class="li"><app-ico [name]="a.icon" [color]="a.color" size="sm" /><div class="main"><div class="t">{{ a.name }}</div><div class="s">{{ a.type }}</div></div><div class="amt num">{{ store.money(a.value) }}</div></div> }</div></section>
          <section class="card s6"><div class="card-head"><h2>Nợ phải trả</h2><a class="btn ghost sm" routerLink="/debts">Quản lý</a></div>
            @if (liabRows().length) { <div class="list">@for (a of liabRows(); track a.id) { <div class="li"><app-ico name="landmark" color="#c9574d" size="sm" /><div class="main"><div class="t">{{ a.name }}</div><div class="s">{{ a.sub }}</div></div><div class="amt num neg">{{ store.money(a.value) }}</div></div> }</div> }
            @else { <app-empty icon="shield" title="Không có khoản nợ" body="Tuyệt vời — bạn đang không nợ ai." /> }</section>
        </div>
      }
      @case ('budget') {
        <div class="grid12">
          <section class="card s7">
            <div class="card-head"><div><h2>Kế hoạch so với thực tế</h2><div class="sub">Ngân sách theo danh mục, kỳ hiện tại</div></div><div class="legend"><span><i style="background:var(--chart-1)"></i>Hạn mức</span><span><i style="background:var(--expense)"></i>Đã chi</span></div></div>
            <app-bars [data]="budgetData()" [height]="260" color1="var(--chart-1)" color2="var(--expense)" nameA="Hạn mức" nameB="Đã chi" />
          </section>
          <section class="card s5">
            <div class="card-head"><h2>Hiệu quả ngân sách</h2></div>
            <div class="col" style="gap:1rem">
              @for (b of store.budgetStatuses(); track b.budget.id) {
                <div><div class="row between small"><span class="strong">{{ b.budget.name }}</span><span class="badge" [class.expense]="b.level === 'over'" [class.warn]="b.level === 'high'" [class.income]="b.level === 'ok' || b.level === 'mid'">{{ b.level === 'over' ? 'Vượt' : b.level === 'high' ? 'Gần hết' : 'Trong hạn mức' }}</span></div>
                  <div class="progress thin mt-s" [class]="'progress thin mt-s ' + (b.level === 'over' ? 'over' : b.level === 'high' ? 'mid' : 'ok')"><i [style.width.%]="Math.min(100, b.pct * 100)"></i></div>
                  <div class="xs muted mt-s num">{{ (b.pct * 100).toFixed(0) }}% · {{ store.money(b.spent) }} / {{ store.money(b.limit) }}</div></div>
              } @empty { <app-empty icon="pie" title="Chưa có ngân sách" /> }
            </div>
          </section>
        </div>
      }
    }
    }
  </div>`,
  styles: [`
    .legend { display: flex; gap: 1rem; font-size: .78rem; color: var(--text-2); } .legend i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: .35rem; }
    .dotc { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; } .rank { padding: .35rem .5rem; min-height: 38px; width: 100%; text-align: left; }
    .hb { text-align: left; width: 100%; display: block; padding: .15rem 0; border-radius: 12px; } .hb:hover .strong { color: var(--accent-text); }
    .scroll-m { display: flex; gap: .4rem; flex-wrap: wrap; } @media (max-width: 767px) { .scroll-m { flex-wrap: nowrap; overflow-x: auto; margin: 0 -1rem; padding: 0 1rem; scrollbar-width: none; } }
  `],
})
export class Analytics {
  protected store = inject(Store); private router = inject(Router);
  protected Math = Math; protected abs = Math.abs;
  protected tabs = [{ v: 'cashflow', l: 'Dòng tiền' }, { v: 'spending', l: 'Chi tiêu' }, { v: 'networth', l: 'Tài sản ròng' }, { v: 'budget', l: 'Ngân sách' }];
  protected rangeOpts: { v: RangeKey; l: string }[] = [{ v: '7d', l: '7 ngày' }, { v: 'month', l: 'Tháng này' }, { v: 'lastMonth', l: 'Tháng trước' }, { v: '3m', l: '3 tháng' }, { v: '6m', l: '6 tháng' }, { v: 'year', l: 'Năm nay' }, { v: 'custom', l: 'Tùy chọn' }];
  protected tab = signal('cashflow'); protected key = signal<RangeKey>('6m');
  protected cFrom = signal(rangeFor('custom', this.store.today()).from); protected cTo = signal(this.store.today());
  protected range = computed(() => rangeFor(this.key(), this.store.today(), this.store.startDay(), { from: this.cFrom(), to: this.cTo() }));
  protected st = computed(() => this.store.stats(this.range()));
  protected daily = computed(() => daysBetween(this.range().from, this.range().to) <= 62);
  protected days = computed(() => this.store.byDay(this.range()));
  protected months = computed(() => this.store.byMonth(this.range()));
  protected barData = computed(() => (this.daily() ? this.days().map(d => ({ label: d.label, a: d.income, b: d.expense, key: d.key })) : this.months().map(m => ({ label: m.label, a: m.income, b: m.expense, key: m.key }))));
  protected spendOnly = computed(() => (this.daily() ? this.days().map(d => ({ label: d.label, a: d.expense, key: d.key })) : this.months().map(m => ({ label: m.label, a: m.expense, key: m.key }))));
  protected avgSpend = computed(() => { const s = this.spendOnly(); return s.length ? sum(s.map(x => x.a)) / s.length : 0; });
  protected cumData = computed(() => { let run = 0; const src = this.daily() ? this.days() : this.months(); return src.map(d => ({ label: d.label, v: (run += d.net), key: d.key })); });
  protected rateData = computed(() => { const m = this.store.byMonth(this.key() === '7d' || this.key() === 'month' || this.key() === 'lastMonth' ? rangeFor('6m', this.store.today()) : this.range()); return m.map(x => ({ label: x.label, v: x.income ? (x.income - x.expense) / x.income : 0, key: x.key })); });
  protected cats = computed(() => this.store.byCategory(this.range()));
  protected slices = computed(() => { const b = this.cats(); const top = b.slice(0, 6); const rest = sum(b.slice(6).map(c => c.value)); return [...top.map(c => ({ id: c.id, name: c.name, value: c.value, color: c.color })), ...(rest ? [{ id: '_r', name: 'Khác', value: rest, color: '#8a8f9a' }] : [])]; });

  private nw = computed(() => this.store.netWorthSeries(12));
  protected nwData = computed(() => this.nw().map(p => ({ label: p.label, v: p.net, v2: p.assets })));
  protected nwGrowth = computed(() => { const s = this.nw(); return s[s.length - 1].net - s[0].net; });
  protected nwPct = computed(() => { const s = this.nw(); return s[0].net ? (s[s.length - 1].net - s[0].net) / Math.abs(s[0].net) : 0; });
  protected assetRows = computed(() => this.store.activeAccounts().filter(a => a.type !== 'credit').map(a => ({ id: a.id, name: a.name, icon: a.icon, color: a.color, type: ACCOUNT_TYPES[a.type].label, value: this.store.balance(a.id) })).sort((a, b) => b.value - a.value));
  protected liabRows = computed(() => [
    ...this.store.debts().filter(d => !d.archived && this.store.debtRemaining(d) > 0).map(d => ({ id: d.id, name: d.name, sub: `${d.lender}${d.rate ? ' · ' + d.rate + '%/năm' : ''}`, value: this.store.debtRemaining(d) })),
    ...this.store.activeAccounts().filter(a => a.type === 'credit' && this.store.balance(a.id) < 0).map(a => ({ id: a.id, name: a.name, sub: 'Thẻ tín dụng', value: -this.store.balance(a.id) })),
  ]);
  protected budgetData = computed(() => this.store.budgetStatuses().filter(s => s.budget.kind !== 'event').map(s => ({ label: s.budget.name.length > 9 ? s.budget.name.slice(0, 8) + '…' : s.budget.name, a: s.limit, b: s.spent })));

  drill(key?: string) {
    if (!key) return;
    if (key.length === 10) this.router.navigate(['/transactions'], { queryParams: { from: key, to: key } });
    else this.router.navigate(['/transactions'], { queryParams: { from: key + '-01', to: endOfMonth(key + '-01') } });
  }
  drillCat(id: string) { if (id === '_r') return; this.router.navigate(['/transactions'], { queryParams: { cat: id, type: 'expense', from: this.range().from, to: this.range().to } }); }
}
