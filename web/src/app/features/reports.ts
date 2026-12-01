import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Store } from '../core/store';
import { Ui } from '../core/ui';
import { RangeKey, addMonths, download, endOfMonth, monthLabel, rangeFor, sum, toCsv } from '../core/util';
import { Icon } from '../shared/icon';
import { Ico } from '../shared/ui';

type Cell = string | number;
interface Section { title: string; headers: string[]; rows: Cell[][]; align?: ('l' | 'r')[]; note?: string; }
interface Kpi { k: string; v: string; tone?: 'pos' | 'neg'; }
interface Report { title: string; period: string; kpis: Kpi[]; sections: Section[]; }

const TYPES = [
  { v: 'monthly', l: 'Báo cáo tháng', icon: 'calendar', d: 'Tổng kết thu chi một tháng' },
  { v: 'annual', l: 'Báo cáo năm', icon: 'chart', d: 'Thu chi từng tháng trong năm' },
  { v: 'income', l: 'Thu nhập', icon: 'arrowDL', d: 'Nguồn thu theo danh mục' },
  { v: 'expense', l: 'Chi tiêu', icon: 'arrowUR', d: 'Chi tiêu theo danh mục' },
  { v: 'category', l: 'Danh mục', icon: 'pie', d: 'Chi tiết từng danh mục' },
  { v: 'account', l: 'Tài khoản', icon: 'wallet', d: 'Đối soát số dư từng tài khoản' },
  { v: 'budget', l: 'Ngân sách', icon: 'target', d: 'Kế hoạch so với thực tế' },
  { v: 'networth', l: 'Tài sản ròng', icon: 'trending', d: 'Diễn biến 12 tháng' },
];

@Component({
  selector: 'app-reports',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, Ico],
  template: `
  <div class="page">
    <div class="page-head no-print">
      <div><h1>Báo cáo</h1><p class="sub">Chọn loại báo cáo, xem trước rồi xuất để lưu trữ hoặc chia sẻ.</p></div>
      <div class="actions">
        <button class="btn" (click)="exportCsv()"><app-icon name="download" [size]="16" />CSV</button>
        <button class="btn" (click)="exportXls()"><app-icon name="download" [size]="16" />Excel</button>
        <button class="btn primary" (click)="print()"><app-icon name="file" [size]="16" />PDF / In</button>
      </div>
    </div>

    <div class="types no-print">
      @for (t of types; track t.v) { <button class="tcard" [class.on]="type() === t.v" (click)="type.set(t.v)"><app-ico [name]="t.icon" [color]="type() === t.v ? 'var(--accent)' : '#8a8f9a'" size="sm" /><span><span class="strong">{{ t.l }}</span><br /><span class="xs muted">{{ t.d }}</span></span></button> }
    </div>

    @if (type() !== 'networth' && type() !== 'budget') {
      <div class="row wrap no-print" style="gap:.6rem">
        @if (type() === 'monthly') { <input class="input sm" style="width:auto" type="month" [value]="month()" (input)="month.set($any($event.target).value)" aria-label="Chọn tháng" /> }
        @else if (type() === 'annual') { <select class="select sm" style="width:auto" [value]="year()" (change)="year.set($any($event.target).value)" aria-label="Chọn năm">@for (y of years(); track y) { <option [value]="y" [selected]="y === year()">{{ y }}</option> }</select> }
        @else {
          <div class="chips">@for (o of rangeOpts; track o.v) { <button class="chip" [class.on]="key() === o.v" (click)="key.set(o.v)">{{ o.l }}</button> }</div>
          @if (key() === 'custom') { <input class="input sm" style="width:auto" type="date" [value]="cFrom()" (input)="cFrom.set($any($event.target).value)" aria-label="Từ ngày" /><span class="muted">→</span><input class="input sm" style="width:auto" type="date" [value]="cTo()" (input)="cTo.set($any($event.target).value)" aria-label="Đến ngày" /> }
        }
      </div>
    }

    <article class="report report-print" aria-label="Xem trước báo cáo">
      <header class="rhead">
        <div class="row"><span class="logo"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 17l5-5 4 4 7-8"/></svg></span><div><div class="strong">Lumen</div><div class="xs muted">Báo cáo tài chính cá nhân</div></div></div>
        <div class="rt"><h2>{{ r().title }}</h2><div class="small muted">{{ r().period }} · Lập ngày {{ store.date(store.today()) }} · {{ store.settings().name }}</div></div>
      </header>
      <div class="kpis">@for (k of r().kpis; track k.k) { <div class="kpi"><div class="xs muted">{{ k.k }}</div><div class="num strong" [class.pos]="k.tone === 'pos'" [class.neg]="k.tone === 'neg'">{{ k.v }}</div></div> }</div>
      @for (s of r().sections; track s.title) {
        <section class="rsec">
          <h3>{{ s.title }}</h3>
          @if (s.rows.length) {
            <div class="tw"><table><thead><tr>@for (h of s.headers; track $index) { <th [class.r]="s.align?.[$index] === 'r'">{{ h }}</th> }</tr></thead>
              <tbody>@for (row of s.rows; track $index) { <tr>@for (c of row; track $index) { <td [class.r]="s.align?.[$index] === 'r'" [class.num]="s.align?.[$index] === 'r'">{{ c }}</td> }</tr> }</tbody></table></div>
            @if (s.headers.length > 4) { <p class="xs faint show-m" style="margin-top:.35rem">Vuốt ngang để xem đủ các cột →</p> }
          } @else { <p class="muted small">Không có dữ liệu trong kỳ này.</p> }
          @if (s.note) { <p class="xs muted">{{ s.note }}</p> }
        </section>
      }
      <footer class="rfoot xs faint">Tạo bởi Lumen · Số liệu được tính từ giao dịch của bạn; chuyển khoản nội bộ không tính vào thu/chi.</footer>
    </article>
  </div>`,
  styles: [`
    .types { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: .6rem; }
    .tcard { display: flex; align-items: center; gap: .7rem; text-align: left; padding: .7rem .85rem; border-radius: 14px; border: 1px solid var(--border); background: var(--card); transition: all 150ms; } .tcard:hover { border-color: var(--border-strong); } .tcard.on { border-color: var(--accent); background: var(--accent-soft); }
    .report { background: var(--card); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 2rem; box-shadow: var(--shadow-1); display: flex; flex-direction: column; gap: 1.5rem; }
    .rhead { display: flex; justify-content: space-between; gap: 1rem; flex-wrap: wrap; align-items: flex-start; padding-bottom: 1.25rem; border-bottom: 1px solid var(--border); } .rt { text-align: right; } .rt h2 { font-size: 1.3rem; }
    .logo { width: 30px; height: 30px; border-radius: 12px; background: var(--accent); color: var(--on-accent); display: grid; place-items: center; }
    .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: .75rem; } .kpi { padding: .85rem 1rem; border-radius: 14px; background: var(--card-2); border: 1px solid var(--border); } .kpi .strong { font-size: 1.15rem; margin-top: .15rem; }
    .rsec h3 { margin-bottom: .6rem; } .tw { overflow-x: auto; border: 1px solid var(--border); border-radius: 14px; }
    table { width: 100%; border-collapse: collapse; font-size: .85rem; } th, td { padding: .55rem .85rem; text-align: left; border-bottom: 1px solid var(--border); white-space: nowrap; } th { background: var(--card-2); font-weight: 600; font-size: .78rem; color: var(--text-2); } tr:last-child td { border-bottom: 0; } .r { text-align: right; }
    .rfoot { border-top: 1px solid var(--border); padding-top: 1rem; text-align: center; }
    /* phones: compact cells; wide tables scroll sideways with a visible edge shadow + hint */
    @media (max-width: 767px) { .report { padding: 1.1rem; } .rt { text-align: left; } table { font-size: .78rem; } th, td { padding: .5rem .6rem; } th { font-size: .7rem; }
      .tw { background: linear-gradient(to right, var(--card) 30%, transparent), linear-gradient(to left, var(--card) 30%, transparent) 100% 0, radial-gradient(farthest-side at 0 50%, rgba(0,0,0,.22), transparent), radial-gradient(farthest-side at 100% 50%, rgba(0,0,0,.22), transparent) 100% 0; background-repeat: no-repeat; background-size: 36px 100%, 36px 100%, 12px 100%, 12px 100%; background-attachment: local, local, scroll, scroll; } }
    @media print { .report { border: 0; box-shadow: none; padding: 0; } }
  `],
})
export class Reports {
  protected store = inject(Store); private ui = inject(Ui);
  protected types = TYPES;
  protected type = signal('monthly'); protected key = signal<RangeKey>('3m');
  protected month = signal(this.store.today().slice(0, 7)); protected year = signal(this.store.today().slice(0, 4));
  protected cFrom = signal(addMonths(this.store.today(), -1)); protected cTo = signal(this.store.today());
  protected rangeOpts: { v: RangeKey; l: string }[] = [{ v: 'month', l: 'Tháng này' }, { v: 'lastMonth', l: 'Tháng trước' }, { v: '3m', l: '3 tháng' }, { v: '6m', l: '6 tháng' }, { v: 'year', l: 'Năm nay' }, { v: 'custom', l: 'Tùy chọn' }];
  protected years = computed(() => this.store.years());
  private m = (n: number) => this.store.money(n);
  private pct = (n: number) => (n * 100).toFixed(1).replace('.', ',') + '%';

  protected period = computed(() => {
    const t = this.type(), today = this.store.today();
    if (t === 'monthly') { const f = this.month() + '-01'; return { from: f, to: endOfMonth(f), label: `Tháng ${this.month().slice(5)}/${this.month().slice(0, 4)}` }; }
    if (t === 'annual') return { from: `${this.year()}-01-01`, to: `${this.year()}-12-31`, label: `Năm ${this.year()}` };
    const r = rangeFor(this.key(), today, this.store.startDay(), { from: this.cFrom(), to: this.cTo() });
    return { from: r.from, to: r.to, label: `${this.store.date(r.from)} – ${this.store.date(r.to)}` };
  });

  protected r = computed<Report>(() => {
    const t = this.type(), p = this.period(), st = this.store.stats(p), s = this.store;
    const title = TYPES.find(x => x.v === t)!.l;
    const catRows = (kind: 'expense' | 'income') => { const b = s.byCategory(p, kind); return b.map(c => [c.name, this.m(c.value), this.pct(c.pct)] as Cell[]); };
    const txRows = (type: 'expense' | 'income') => s.topTxns({ type, from: p.from, to: p.to, sort: 'new', pageSize: 15 }).map(x => [s.date(x.date), x.merchant || x.note || s.cat(x.categoryId)?.name || '', s.catPath(x.categoryId), s.acc(x.accountId)?.name ?? '', this.m(x.amount)] as Cell[]);
    const kpis: Kpi[] = [{ k: 'Thu nhập', v: this.m(st.income), tone: 'pos' }, { k: 'Chi tiêu', v: this.m(st.expense), tone: 'neg' }, { k: 'Tiết kiệm', v: this.m(st.net), tone: st.net >= 0 ? 'pos' : 'neg' }, { k: 'Tỷ lệ tiết kiệm', v: this.pct(st.savingRate) }];
    switch (t) {
      case 'monthly': {
        const sec: Section[] = [{ title: 'Chi tiêu theo danh mục', headers: ['Danh mục', 'Số tiền', 'Tỷ trọng'], rows: catRows('expense'), align: ['l', 'r', 'r'] },
          { title: 'Thu nhập theo danh mục', headers: ['Danh mục', 'Số tiền', 'Tỷ trọng'], rows: catRows('income'), align: ['l', 'r', 'r'] },
          { title: '15 khoản chi lớn nhất', headers: ['Ngày', 'Nơi chi tiêu', 'Danh mục', 'Tài khoản', 'Số tiền'], rows: s.topTxns({ type: 'expense', from: p.from, to: p.to, sort: 'big', pageSize: 15 }).map(x => [s.date(x.date), x.merchant || x.note, s.catPath(x.categoryId), s.acc(x.accountId)?.name ?? '', this.m(x.amount)]), align: ['l', 'l', 'l', 'l', 'r'] }];
        return { title, period: p.label, kpis, sections: sec };
      }
      case 'annual': {
        const months = s.byMonth(p); return { title, period: p.label, kpis, sections: [
          { title: 'Theo tháng', headers: ['Tháng', 'Thu nhập', 'Chi tiêu', 'Ròng', 'Tiết kiệm'], rows: months.map(x => [monthLabel(x.key), this.m(x.income), this.m(x.expense), this.m(x.net), x.income ? this.pct(x.net / x.income) : '—']), align: ['l', 'r', 'r', 'r', 'r'] },
          { title: 'Chi tiêu theo danh mục', headers: ['Danh mục', 'Số tiền', 'Tỷ trọng'], rows: catRows('expense'), align: ['l', 'r', 'r'] }] };
      }
      case 'income': return { title: 'Báo cáo thu nhập', period: p.label, kpis: kpis.slice(0, 1), sections: [{ title: 'Theo danh mục', headers: ['Danh mục', 'Số tiền', 'Tỷ trọng'], rows: catRows('income'), align: ['l', 'r', 'r'] }, { title: 'Các khoản thu gần nhất', headers: ['Ngày', 'Nguồn', 'Danh mục', 'Tài khoản', 'Số tiền'], rows: txRows('income'), align: ['l', 'l', 'l', 'l', 'r'] }] };
      case 'expense': return { title: 'Báo cáo chi tiêu', period: p.label, kpis: kpis.slice(1, 2), sections: [{ title: 'Theo danh mục', headers: ['Danh mục', 'Số tiền', 'Tỷ trọng'], rows: catRows('expense'), align: ['l', 'r', 'r'] }, { title: 'Các khoản chi gần nhất', headers: ['Ngày', 'Nơi chi tiêu', 'Danh mục', 'Tài khoản', 'Số tiền'], rows: txRows('expense'), align: ['l', 'l', 'l', 'l', 'r'] }] };
      case 'category': {
        const rows = s.categoryDetail(p).map(x => ({ c: { name: x.name, kind: x.kind }, n: x.count, tot: x.total, max: x.max }));
        return { title: 'Báo cáo theo danh mục', period: p.label, kpis: kpis.slice(0, 2), sections: [{ title: 'Chi tiết danh mục', headers: ['Danh mục', 'Loại', 'Số giao dịch', 'Tổng', 'Trung bình', 'Lớn nhất'], rows: rows.map(x => [x.c.name, x.c.kind === 'income' ? 'Thu' : 'Chi', x.n, this.m(x.tot), this.m(Math.round(x.tot / x.n)), this.m(x.max)]), align: ['l', 'l', 'r', 'r', 'r', 'r'] }] };
      }
      case 'account': {
        const bya = new Map(s.byAccount(p).map(x => [x.accountId, x])); const rows = s.accounts().map(a => { const x = bya.get(a.id); return [a.name, this.m(x?.opening ?? 0), this.m(x?.income ?? 0), this.m(x?.expense ?? 0), this.m((x?.transferIn ?? 0) - (x?.transferOut ?? 0)), this.m(x?.adjustment ?? 0), this.m(x?.closing ?? s.balance(a.id))] as Cell[]; });
        return { title: 'Báo cáo tài khoản', period: p.label, kpis: kpis.slice(0, 3), sections: [{ title: 'Đối soát số dư', headers: ['Tài khoản', 'Đầu kỳ', 'Thu', 'Chi', 'Chuyển ròng', 'Điều chỉnh', 'Cuối kỳ'], rows, align: ['l', 'r', 'r', 'r', 'r', 'r', 'r'], note: 'Chuyển ròng = tiền chuyển vào − chuyển ra; không tính là thu hay chi.' }] };
      }
      case 'budget': {
        const sts = s.budgetStatuses(); return { title: 'Báo cáo ngân sách', period: 'Kỳ hiện tại', kpis: [{ k: 'Số ngân sách', v: String(sts.length) }, { k: 'Vượt hạn mức', v: String(sts.filter(x => x.level === 'over').length), tone: sts.some(x => x.level === 'over') ? 'neg' : undefined }, { k: 'Tổng hạn mức', v: this.m(sum(sts.map(x => x.limit))) }, { k: 'Đã chi', v: this.m(sum(sts.map(x => x.spent))) }],
          sections: [{ title: 'Kế hoạch so với thực tế', headers: ['Ngân sách', 'Kỳ', 'Hạn mức', 'Đã chi', 'Còn lại', '% dùng', 'Dự kiến'], rows: sts.map(x => [x.budget.name, `${s.date(x.from).slice(0, 5)} – ${s.date(x.to).slice(0, 5)}`, this.m(x.limit), this.m(x.spent), this.m(x.remaining), this.pct(x.pct), this.m(x.forecast)]), align: ['l', 'l', 'r', 'r', 'r', 'r', 'r'] }] };
      }
      default: {
        const series = s.netWorthSeries(12); const first = series[0], last = series[series.length - 1];
        return { title: 'Báo cáo tài sản ròng', period: '12 tháng gần nhất', kpis: [{ k: 'Tổng tài sản', v: this.m(last.assets) }, { k: 'Nợ phải trả', v: this.m(last.liabilities), tone: 'neg' }, { k: 'Tài sản ròng', v: this.m(last.net) }, { k: 'Tăng trưởng 12 tháng', v: this.m(last.net - first.net), tone: last.net >= first.net ? 'pos' : 'neg' }],
          sections: [{ title: 'Theo tháng', headers: ['Tháng', 'Tài sản', 'Nợ', 'Tài sản ròng'], rows: series.map(x => [x.label, this.m(x.assets), this.m(x.liabilities), this.m(x.net)]), align: ['l', 'r', 'r', 'r'] }, { title: 'Tài sản hiện tại', headers: ['Tài khoản', 'Số dư'], rows: s.activeAccounts().map(a => [a.name, this.m(s.balance(a.id))]), align: ['l', 'r'] }] };
      }
    }
  });

  private flat(): Cell[][] {
    const r = this.r(); const rows: Cell[][] = [[r.title], [r.period], []];
    r.kpis.forEach(k => rows.push([k.k, k.v])); rows.push([]);
    r.sections.forEach(s => { rows.push([s.title]); rows.push(s.headers); s.rows.forEach(x => rows.push(x)); rows.push([]); });
    return rows;
  }
  private fname = () => `bao-cao-${this.type()}-${this.store.today()}`;
  exportCsv() { download(this.fname() + '.csv', toCsv(this.flat()), 'text/csv'); this.ui.toast('Đã xuất tệp CSV'); }
  exportXls() {
    const esc = (v: Cell) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8"></head><body><table>${this.flat().map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table></body></html>`;
    download(this.fname() + '.xls', html, 'application/vnd.ms-excel'); this.ui.toast('Đã xuất tệp Excel');
  }
  print() { window.print(); }
}
