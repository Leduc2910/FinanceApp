import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Budget, BudgetKind } from '../core/models';
import { BudgetStatus, Store } from '../core/store';
import { Ui } from '../core/ui';
import { addMonths } from '../core/util';
import { Spark } from '../shared/charts';
import { Icon } from '../shared/icon';
import { Empty, Ico, MoneyInput, Seg, Sheet } from '../shared/ui';

const KIND: Record<BudgetKind, { label: string; icon: string; help: string }> = {
  monthly: { label: 'Theo tháng', icon: 'wallet', help: 'Tự lặp lại mỗi tháng' },
  weekly: { label: 'Theo tuần', icon: 'repeat', help: 'Tính từ thứ Hai đến Chủ nhật' },
  category: { label: 'Theo danh mục', icon: 'pie', help: 'Hạn mức hằng tháng cho một nhóm chi tiêu' },
  custom: { label: 'Tùy chọn', icon: 'calendar', help: 'Khoảng thời gian do bạn chọn' },
  event: { label: 'Sự kiện', icon: 'plane', help: 'Cho một chuyến đi, đám cưới… (có thể lọc theo thẻ)' },
};

type Form = Omit<Budget, 'id'> & { id?: string };

@Component({
  selector: 'app-budgets',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, Ico, Sheet, MoneyInput, Seg, Spark, Empty],
  template: `
  <div class="page">
    <div class="page-head">
      <div><h1>Ngân sách</h1><p class="sub">Biết mình còn chi được bao nhiêu, không cần tính nhẩm.</p></div>
      <div class="actions"><button class="btn primary" (click)="openForm()"><app-icon name="plus" [size]="16" />Tạo ngân sách</button></div>
    </div>

    @if (store.loading()) { <div class="auto-grid">@for (i of [1,2,3]; track i) { <div class="card"><div class="skeleton" style="height:150px"></div></div> }</div> }
    @else if (!store.budgets().length) {
      <div class="card"><app-empty icon="pie" title="Chưa có ngân sách" body="Đặt hạn mức cho tháng, tuần hay một danh mục — chúng tôi sẽ nhắc nhẹ nhàng khi bạn tiến gần."><button class="btn primary sm" (click)="openForm()">Tạo ngân sách đầu tiên</button></app-empty></div>
    } @else {
      @if (main(); as m) {
        <section class="card hero">
          <div class="row between wrap" style="gap:1.25rem">
            <div class="stat"><div class="k">{{ m.budget.name }} · {{ rangeLabel(m) }}</div><div class="v xl num">{{ store.money(m.remaining >= 0 ? m.remaining : -m.remaining) }}</div><div class="d">{{ m.remaining >= 0 ? 'còn lại trong hạn mức' : 'đã vượt hạn mức' }} · còn {{ m.daysLeft }} ngày</div></div>
            <div class="facts">
              <div><div class="xs muted">Đã chi</div><div class="num strong">{{ store.money(m.spent) }}</div></div>
              <div><div class="xs muted">Hạn mức</div><div class="num strong">{{ store.money(m.limit) }}</div>@if (m.carry) { <div class="xs pos">+{{ store.compact(m.carry) }} chuyển từ tháng trước</div> }</div>
              <div><div class="xs muted">Dự kiến cuối kỳ</div><div class="num strong" [class.warn]="m.forecast > m.limit">{{ store.money(m.forecast) }}</div></div>
            </div>
          </div>
          <div class="bar" [class]="'bar ' + cls(m)"><i [style.width.%]="min(m.pct * 100)"></i><b style="left:50%"></b><b style="left:80%"></b></div>
          <div class="row between xs muted"><span>0</span><span>50%</span><span>80%</span><span>100%</span></div>
        </section>
      }

      <div class="row between wrap"><app-seg [options]="filters" [(value)]="filter" /><span class="xs muted">Cảnh báo ở mốc 50% · 80% · 100%</span></div>

      <div class="auto-grid wide">
        @for (s of list(); track s.budget.id) {
          <article class="card hover bcard" tabindex="0" (click)="openForm(s.budget)" (keydown.enter)="openForm(s.budget)">
            <div class="row"><app-ico [name]="s.budget.icon" [color]="s.budget.color" /><div class="grow" style="min-width:0"><div class="strong trunc">{{ s.budget.name }}</div><div class="xs muted">{{ K[s.budget.kind].label }} · {{ rangeLabel(s) }}</div></div>
              <span class="badge" [class.income]="s.level === 'ok' || s.level === 'mid'" [class.warn]="s.level === 'high'" [class.expense]="s.level === 'over'"><app-icon [name]="s.level === 'over' ? 'alert' : s.level === 'high' ? 'info' : 'check'" [size]="12" />{{ s.level === 'over' ? 'Vượt' : s.level === 'high' ? 'Sắp hết' : 'Ổn' }}</span></div>
            <div><div class="row between"><span class="num strong" style="font-size:1.2rem">{{ store.money(s.spent) }}</span><span class="num muted small">/ {{ store.money(s.limit) }}</span></div>
              <div class="bar sm mt-s" [class]="'bar sm mt-s ' + cls(s)"><i [style.width.%]="min(s.pct * 100)"></i></div></div>
            <div class="row between small"><span [class.neg]="s.remaining < 0" class="num">{{ s.remaining >= 0 ? 'Còn ' + store.money(s.remaining) : 'Vượt ' + store.money(-s.remaining) }}</span><span class="muted num">{{ (s.pct * 100).toFixed(0) }}%</span></div>
            <div class="row between xs muted"><span>Dự kiến: <b class="num" [class.warn]="s.forecast > s.limit">{{ store.compact(s.forecast) }}</b></span><app-spark [values]="s.trend" [width]="80" [height]="22" [color]="s.budget.color" /></div>
          </article>
        }
      </div>
    }
  </div>

  @if (form(); as f) {
    <app-sheet [title]="f.id ? 'Sửa ngân sách' : 'Tạo ngân sách'" (closed)="form.set(null)">
      <form class="col" (submit)="$event.preventDefault(); save()" novalidate>
        <div class="field"><label>Loại ngân sách</label>
          <select aria-label="Loại ngân sách" class="select" [value]="f.kind" (change)="setKind($any($event.target).value)">@for (k of kinds; track k) { <option [value]="k" [selected]="k === f.kind">{{ K[k].label }}</option> }</select>
          <span class="xs muted">{{ K[f.kind].help }}</span></div>
        <div class="field"><label>Tên</label><input aria-label="Tên" class="input" [class.invalid]="submitted() && !f.name.trim()" [value]="f.name" (input)="patch({ name: $any($event.target).value })" placeholder="VD: Ăn uống tháng này" />@if (submitted() && !f.name.trim()) { <span class="err">Nhập tên ngân sách</span> }</div>
        <div class="field"><label>Hạn mức</label><app-money-input [invalid]="submitted() && !(f.amount > 0)" [value]="f.amount" (valueChange)="patch({ amount: $event })" />@if (submitted() && !(f.amount > 0)) { <span class="err">Hạn mức phải lớn hơn 0</span> }</div>
        @if (f.kind === 'custom' || f.kind === 'event') {
          <div class="two"><div class="field"><label>Từ ngày</label><input aria-label="Từ ngày" class="input" type="date" [value]="f.start ?? ''" (input)="patch({ start: $any($event.target).value })" /></div><div class="field"><label>Đến ngày</label><input aria-label="Đến ngày" class="input" type="date" [value]="f.end ?? ''" (input)="patch({ end: $any($event.target).value })" />@if (submitted() && f.start && f.end && f.end < f.start) { <span class="err">Ngày kết thúc phải sau ngày bắt đầu</span> }</div></div>
        }
        <div class="field"><label>Áp dụng cho danh mục <span class="faint">(để trống = tất cả chi tiêu)</span></label>
          <div class="chips">@for (c of expCats(); track c.id) { <button type="button" class="chip" [class.on]="f.categoryIds.includes(c.id)" (click)="toggleCat(c.id)"><app-icon [name]="c.icon" [size]="14" />{{ c.name }}</button> }</div></div>
        @if (f.kind === 'event' || f.kind === 'custom') { <div class="field"><label>Chỉ tính giao dịch có thẻ <span class="faint">(không bắt buộc)</span></label><select class="select" [value]="f.tag ?? ''" (change)="patch({ tag: $any($event.target).value || undefined })"><option value="">Không lọc theo thẻ</option>@for (g of store.allTags(); track g) { <option [value]="g" [selected]="g === f.tag">#{{ g }}</option> }</select></div> }
        @if (f.kind === 'monthly' || f.kind === 'category') {
          <label class="row" style="gap:.6rem;align-items:flex-start"><input type="checkbox" style="margin-top:3px" [checked]="f.rollover" (change)="patch({ rollover: !f.rollover })" /><span><span class="strong">Chuyển phần còn dư sang tháng sau</span><br /><span class="xs muted">Số tiền chưa dùng của tháng trước được cộng vào hạn mức tháng này.</span></span></label>
        }
      </form>
      <div foot class="sheet-foot">
        @if (f.id) { <button class="btn danger" (click)="remove(f.id)"><app-icon name="trash" [size]="16" />Xóa</button> @if (f.kind === 'custom' || f.kind === 'event') { <button class="btn" (click)="copyNext()">Sao chép kỳ sau</button> } }
        <span class="grow"></span>
        <button class="btn" (click)="form.set(null)">Hủy</button><button class="btn primary" (click)="save()">{{ f.id ? 'Lưu' : 'Tạo ngân sách' }}</button>
      </div>
    </app-sheet>
  }`,
  styles: [`
    .hero { display: flex; flex-direction: column; gap: 1rem; } .facts { display: flex; gap: 2rem; flex-wrap: wrap; }
    .bar { position: relative; height: 12px; border-radius: 99px; background: var(--card-2); border: 1px solid var(--border); overflow: hidden; } .bar.sm { height: 8px; }
    .bar > i { display: block; height: 100%; border-radius: 99px; background: var(--income); opacity: .85; transition: width 600ms var(--ease); }
    .bar.mid > i { background: var(--warning); opacity: 1; } .bar.over > i { background: var(--expense); opacity: 1; } .bar.accent > i { background: var(--accent); }
    .bar > b { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--border-strong); }
    .auto-grid.wide { grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); } .bcard { display: flex; flex-direction: column; gap: .8rem; cursor: pointer; }
    .two { display: grid; grid-template-columns: 1fr 1fr; gap: .75rem; } @media (max-width: 480px) { .two { grid-template-columns: 1fr; } }
  `],
})
export class Budgets {
  protected store = inject(Store); protected ui = inject(Ui); private router = inject(Router);
  protected K = KIND; protected kinds = Object.keys(KIND) as BudgetKind[]; protected Math = Math;
  protected filters = [{ v: 'all', l: 'Tất cả' }, { v: 'monthly', l: 'Tháng' }, { v: 'weekly', l: 'Tuần' }, { v: 'category', l: 'Danh mục' }, { v: 'other', l: 'Sự kiện & tùy chọn' }];
  protected filter = signal('all');
  protected form = signal<Form | null>(null); protected submitted = signal(false);
  protected main = computed(() => this.store.budgetStatuses().find(s => s.budget.kind === 'monthly'));
  protected list = computed(() => {
    const f = this.filter(); return this.store.budgetStatuses().filter(s => f === 'all' || (f === 'other' ? ['event', 'custom'].includes(s.budget.kind) : s.budget.kind === f)).sort((a, b) => b.pct - a.pct);
  });
  protected expCats = computed(() => this.store.categories().filter(c => c.kind === 'expense' && !c.parentId && !c.hidden));
  min = (n: number) => Math.max(0, Math.min(100, n));
  cls = (s: BudgetStatus) => (s.level === 'over' ? 'over' : s.level === 'high' ? 'mid' : s.level === 'mid' ? 'accent' : '');
  rangeLabel(s: BudgetStatus) { return s.budget.kind === 'monthly' || s.budget.kind === 'category' ? 'tháng này' : s.budget.kind === 'weekly' ? 'tuần này' : `${this.store.date(s.from).slice(0, 5)} – ${this.store.date(s.to).slice(0, 5)}`; }

  openForm(b?: Budget) {
    this.submitted.set(false);
    const t = this.store.today();
    this.form.set(b ? { ...b, categoryIds: [...b.categoryIds] } : { name: '', kind: 'monthly', amount: 0, categoryIds: [], rollover: false, icon: 'wallet', color: '#3f6bd0', start: t, end: addMonths(t, 1) });
  }
  patch(p: Partial<Form>) { this.form.update(f => (f ? { ...f, ...p } : f)); }
  setKind(k: BudgetKind) { this.patch({ kind: k, icon: KIND[k].icon }); }
  toggleCat(id: string) { const f = this.form(); if (!f) return; this.patch({ categoryIds: f.categoryIds.includes(id) ? f.categoryIds.filter(x => x !== id) : [...f.categoryIds, id] }); }
  save() {
    const f = this.form(); if (!f) return; this.submitted.set(true);
    const ranged = f.kind === 'custom' || f.kind === 'event';
    if (!f.name.trim() || !(f.amount > 0) || (ranged && (!f.start || !f.end || f.end < f.start))) return;
    const first = this.store.cat(f.categoryIds[0]);
    const data = { ...f, name: f.name.trim(), icon: first && f.categoryIds.length === 1 ? first.icon : KIND[f.kind].icon, color: first && f.categoryIds.length === 1 ? first.color : f.color, rollover: f.kind === 'monthly' || f.kind === 'category' ? f.rollover : false };
    if (!ranged) { delete data.start; delete data.end; }
    if (f.id) { this.store.updateBudget(f.id, data); this.ui.toast('Đã cập nhật ngân sách'); } else { const { id: _i, ...rest } = data; this.store.addBudget(rest); this.ui.toast('Đã tạo ngân sách'); }
    this.form.set(null);
  }
  async remove(id: string) { if (await this.ui.confirm('Xóa ngân sách?', 'Giao dịch của bạn không bị ảnh hưởng.', 'Xóa', true)) { this.store.deleteBudget(id); this.form.set(null); } }
  copyNext() {
    const f = this.form(); if (!f?.start || !f.end) return; const { id: _i, ...rest } = f;
    this.store.addBudget({ ...rest, name: f.name + ' (kỳ sau)', start: addMonths(f.start, 1), end: addMonths(f.end, 1) }); this.form.set(null); this.ui.toast('Đã sao chép sang kỳ sau');
  }
  protected readonly go = () => this.router.navigate(['/analytics']);
}
