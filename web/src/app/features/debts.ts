import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Debt, DebtKind } from '../core/models';
import { annuity } from '../core/seed';
import { Store } from '../core/store';
import { Ui } from '../core/ui';
import { addMonths, daysBetween, sum } from '../core/util';
import { Area } from '../shared/charts';
import { Icon } from '../shared/icon';
import { Empty, Ico, MoneyInput, Sheet } from '../shared/ui';

const KINDS: Record<DebtKind, { label: string; icon: string }> = {
  personal: { label: 'Vay cá nhân', icon: 'users' }, bank: { label: 'Vay ngân hàng', icon: 'building' }, credit_card: { label: 'Thẻ tín dụng', icon: 'card' },
  installment: { label: 'Trả góp', icon: 'bag' }, car: { label: 'Vay mua xe', icon: 'car' }, home: { label: 'Vay mua nhà', icon: 'home' },
};
type Form = Omit<Debt, 'id' | 'payments'> & { id?: string };

@Component({
  selector: 'app-debts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, Ico, Sheet, MoneyInput, Empty, Area],
  template: `
  <div class="page">
    <div class="page-head">
      <div><h1>Khoản nợ</h1><p class="sub">Theo dõi dư nợ, lãi và lịch trả nợ.</p></div>
      <div class="actions"><button class="btn primary" (click)="openForm()"><app-icon name="plus" [size]="16" />Thêm khoản nợ</button></div>
    </div>

    @if (store.loading()) { <div class="card"><div class="skeleton" style="height:200px"></div></div> }
    @else if (!active().length) {
      <div class="card"><app-empty icon="shield" title="Không có khoản nợ nào" body="Nếu bạn có khoản vay hay trả góp, thêm vào đây để theo dõi lịch trả và tổng lãi."><button class="btn primary sm" (click)="openForm()">Thêm khoản nợ</button></app-empty></div>
    } @else {
      <div class="grid12">
        <div class="card s4 stat"><div class="k">Tổng dư nợ</div><div class="v num neg">{{ store.money(totalRemaining()) }}</div><div class="d">{{ active().length }} khoản đang trả</div></div>
        <div class="card s4 stat"><div class="k">Phải trả hằng tháng</div><div class="v num">{{ store.money(totalMonthly()) }}</div><div class="d">{{ incomePct() }}% thu nhập tháng này</div></div>
        <div class="card s4 stat"><div class="k">Đã trả lãi</div><div class="v num">{{ store.money(totalInterest()) }}</div><div class="d">Tổng đã trả {{ store.money(totalPaid()) }}</div></div>
      </div>
      <div class="auto-grid wide">
        @for (d of active(); track d.id) {
          @let rem = store.debtRemaining(d); @let due = store.nextDebtDue(d); @let pct = 1 - rem / d.principal;
          <article class="card hover dcard" tabindex="0" (click)="detailId.set(d.id)" (keydown.enter)="detailId.set(d.id)">
            <div class="row"><app-ico [name]="K[d.kind].icon" color="#c9574d" /><div class="grow" style="min-width:0"><div class="strong trunc">{{ d.name }}</div><div class="xs muted">{{ d.lender }} · {{ K[d.kind].label }}{{ d.rate ? ' · ' + d.rate + '%/năm' : '' }}</div></div></div>
            <div><div class="xs muted">Còn lại</div><div class="num strong" style="font-size:1.4rem">{{ store.money(rem) }}</div>
              <div class="progress mt-s"><i [style.width.%]="pct * 100"></i></div><div class="row between xs muted mt-s"><span>Đã trả {{ (pct * 100).toFixed(0) }}%</span><span class="num">Gốc {{ store.compact(d.principal) }}</span></div></div>
            <div class="row between small"><span class="muted">Kỳ tới</span><span class="num" [class.neg]="due && due < store.today()">{{ due ? store.date(due) + ' · ' + store.money(d.monthly) : '—' }}</span></div>
            @if (due && daysBetween(store.today(), due) <= 7) { <span class="badge warn" style="align-self:flex-start"><app-icon name="bell" [size]="12" />{{ daysBetween(store.today(), due) <= 0 ? 'Đến hạn' : 'Còn ' + daysBetween(store.today(), due) + ' ngày' }}</span> }
            <button class="btn soft sm" (click)="$event.stopPropagation(); startPay(d)"><app-icon name="check" [size]="14" />Ghi nhận thanh toán</button>
          </article>
        }
      </div>
    }
    @if (done().length) { <p class="muted small">{{ done().length }} khoản đã trả xong: {{ doneNames() }}.</p> }
  </div>

  @if (detail(); as d) {
    @let rem = store.debtRemaining(d);
    <app-sheet [title]="d.name" variant="drawer" (closed)="detailId.set(null)">
      <div class="col gap-l">
        <div class="grid2">
          <div class="card sunk stat"><div class="k">Còn lại</div><div class="v num" style="font-size:1.15rem">{{ store.money(rem) }}</div></div>
          <div class="card sunk stat"><div class="k">Trả hằng tháng</div><div class="v num" style="font-size:1.15rem">{{ store.money(d.monthly) }}</div></div>
          <div class="card sunk stat"><div class="k">Lãi đã trả</div><div class="v num" style="font-size:1.15rem">{{ store.money(store.debtInterestPaid(d)) }}</div></div>
          <div class="card sunk stat"><div class="k">Lãi dự kiến còn lại</div><div class="v num" style="font-size:1.15rem">{{ store.money(futureInterest()) }}</div></div>
        </div>
        @if (schedule().length > 1) { <div><h3 style="margin-bottom:.5rem">Dư nợ giảm dần</h3><app-area [data]="balanceCurve()" [height]="160" color="var(--expense)" /><p class="xs muted">Dự kiến trả xong {{ store.date(schedule()[schedule().length - 1].date) }} ({{ schedule().length }} kỳ nữa)</p></div> }
        <div><h3 style="margin-bottom:.35rem">Lịch thanh toán sắp tới</h3>
          <div class="sched"><div class="sh"><span>Kỳ</span><span>Ngày</span><span>Gốc</span><span>Lãi</span><span>Còn lại</span></div>
            @for (r of schedule().slice(0, 12); track r.n) { <div class="sr"><span>{{ r.n }}</span><span>{{ store.date(r.date).slice(0, 5) }}/{{ r.date.slice(2, 4) }}</span><span class="num">{{ store.compact(r.principal) }}</span><span class="num">{{ store.compact(r.interest) }}</span><span class="num">{{ store.compact(r.balance) }}</span></div> }</div>
          @if (schedule().length > 12) { <p class="xs muted">… và {{ schedule().length - 12 }} kỳ nữa</p> }</div>
        <div><h3 style="margin-bottom:.35rem">Lịch sử thanh toán</h3>
          <div class="list">@for (p of payments(); track p.id) { <div class="li"><app-ico name="check" color="#2b8a67" size="sm" /><div class="main"><div class="t">{{ store.date(p.date) }}</div><div class="s">Gốc {{ store.money(p.principal) }} · Lãi {{ store.money(p.interest) }}</div></div><div class="amt num">{{ store.money(p.amount) }}</div></div> } @empty { <p class="muted small">Chưa có thanh toán nào.</p> }</div></div>
      </div>
      <div foot class="sheet-foot"><button class="btn danger" (click)="remove(d)"><app-icon name="trash" [size]="16" /></button><span class="grow"></span><button class="btn" (click)="openForm(d)">Sửa</button><button class="btn primary" (click)="startPay(d)">Thanh toán</button></div>
    </app-sheet>
  }

  @if (pay(); as p) {
    <app-sheet [title]="'Thanh toán: ' + p.d.name" (closed)="pay.set(null)">
      <div class="col">
        <div class="field"><label>Số tiền</label><app-money-input [big]="true" [invalid]="pSubmitted() && !(pAmount() > 0)" [value]="pAmount()" (valueChange)="pAmount.set($event)" />@if (pSubmitted() && !(pAmount() > 0)) { <span class="err center">Nhập số tiền lớn hơn 0</span> }</div>
        <div class="card sunk small col" style="gap:.35rem"><div class="row between"><span class="muted">Trong đó lãi (ước tính)</span><span class="num">{{ store.money(estInterest()) }}</span></div><div class="row between"><span class="muted">Giảm dư nợ gốc</span><span class="num">{{ store.money(Math.max(0, pAmount() - estInterest())) }}</span></div></div>
        <div class="two"><div class="field"><label>Trả từ tài khoản</label><select aria-label="Trả từ tài khoản" class="select" [value]="pAcc()" (change)="pAcc.set($any($event.target).value)">@for (a of store.activeAccounts(); track a.id) { <option [value]="a.id" [selected]="a.id === pAcc()">{{ a.name }}</option> }</select></div><div class="field"><label>Ngày</label><input aria-label="Ngày" class="input" type="date" [value]="pDate()" (input)="pDate.set($any($event.target).value)" /></div></div>
        <p class="xs muted">Khoản này cũng được ghi thành một giao dịch chi tiêu thuộc “Tài chính”.</p>
      </div>
      <div foot class="sheet-foot"><button class="btn" (click)="pay.set(null)">Hủy</button><button class="btn primary" (click)="savePay()">Ghi nhận</button></div>
    </app-sheet>
  }

  @if (form(); as f) {
    <app-sheet [title]="f.id ? 'Sửa khoản nợ' : 'Thêm khoản nợ'" (closed)="form.set(null)">
      <form class="col" (submit)="$event.preventDefault(); save()" novalidate>
        <div class="field"><label>Loại</label><div class="chips">@for (k of kinds; track k) { <button type="button" class="chip" [class.on]="f.kind === k" (click)="patch({ kind: k })"><app-icon [name]="K[k].icon" [size]="14" />{{ K[k].label }}</button> }</div></div>
        <div class="two"><div class="field"><label>Tên khoản nợ</label><input aria-label="Tên khoản nợ" class="input" [class.invalid]="submitted() && !f.name.trim()" [value]="f.name" (input)="patch({ name: $any($event.target).value })" />@if (submitted() && !f.name.trim()) { <span class="err">Nhập tên</span> }</div>
          <div class="field"><label>Bên cho vay</label><input aria-label="Bên cho vay" class="input" [value]="f.lender" (input)="patch({ lender: $any($event.target).value })" placeholder="VD: Techcombank" /></div></div>
        <div class="two"><div class="field"><label>Số tiền gốc</label><app-money-input [invalid]="submitted() && !(f.principal > 0)" [value]="f.principal" (valueChange)="patch({ principal: $event })" />@if (submitted() && !(f.principal > 0)) { <span class="err">Nhập số tiền gốc</span> }</div>
          <div class="field"><label>Lãi suất (%/năm)</label><input aria-label="Lãi suất (%/năm)" class="input" type="number" min="0" step="0.1" [value]="f.rate" (input)="patch({ rate: +$any($event.target).value || 0 })" /></div></div>
        <div class="two"><div class="field"><label>Thời hạn (tháng)</label><input aria-label="Thời hạn (tháng)" class="input" type="number" min="1" [value]="f.termMonths" (input)="patch({ termMonths: +$any($event.target).value || 1 })" /></div>
          <div class="field"><label>Ngày bắt đầu</label><input aria-label="Ngày bắt đầu" class="input" type="date" [value]="f.start" (input)="patch({ start: $any($event.target).value })" /></div></div>
        <div class="field"><label>Trả hằng tháng</label><app-money-input [invalid]="submitted() && !(f.monthly > 0)" [value]="f.monthly" (valueChange)="patch({ monthly: $event })" />
          <button type="button" class="btn ghost sm" style="align-self:flex-start" (click)="patch({ monthly: Math.round(annuityOf(f) / 1000) * 1000 })">Tính từ gốc, lãi và thời hạn: {{ store.money(Math.round(annuityOf(f) / 1000) * 1000) }}</button></div>
      </form>
      <div foot class="sheet-foot"><button class="btn" (click)="form.set(null)">Hủy</button><button class="btn primary" (click)="save()">{{ f.id ? 'Lưu' : 'Thêm khoản nợ' }}</button></div>
    </app-sheet>
  }`,
  styles: [`
    .auto-grid.wide { grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); } .dcard { display: flex; flex-direction: column; gap: 1rem; cursor: pointer; }
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: .6rem; } .two { display: grid; grid-template-columns: 1fr 1fr; gap: .75rem; } @media (max-width: 480px) { .two { grid-template-columns: 1fr; } }
    .sched { border: 1px solid var(--border); border-radius: 14px; overflow: hidden; font-size: .8rem; } .sh, .sr { display: grid; grid-template-columns: .5fr 1fr 1fr 1fr 1.2fr; gap: .5rem; padding: .45rem .75rem; } .sh { background: var(--card-2); color: var(--text-2); font-weight: 600; } .sr { border-top: 1px solid var(--border); }
  `],
})
export class Debts {
  protected store = inject(Store); protected ui = inject(Ui);
  protected K = KINDS; protected kinds = Object.keys(KINDS) as DebtKind[]; protected Math = Math; protected daysBetween = daysBetween;
  protected detailId = signal<string | null>(null); protected form = signal<Form | null>(null); protected submitted = signal(false);
  protected pay = signal<{ d: Debt } | null>(null); protected pAmount = signal(0); protected pAcc = signal(''); protected pDate = signal(this.store.today()); protected pSubmitted = signal(false);
  protected active = computed(() => this.store.debts().filter(d => this.store.debtRemaining(d) > 0));
  protected done = computed(() => this.store.debts().filter(d => this.store.debtRemaining(d) <= 0));
  protected doneNames = computed(() => this.done().map(d => d.name).join(', '));
  protected detail = computed(() => this.store.debts().find(d => d.id === this.detailId()));
  protected totalRemaining = computed(() => sum(this.active().map(d => this.store.debtRemaining(d))));
  protected totalMonthly = computed(() => sum(this.active().map(d => d.monthly)));
  protected totalInterest = computed(() => sum(this.store.debts().map(d => this.store.debtInterestPaid(d))));
  protected totalPaid = computed(() => sum(this.store.debts().map(d => this.store.debtPaid(d))));
  protected incomePct = computed(() => { const i = this.store.monthStats().income; return i ? Math.round((this.totalMonthly() / i) * 100) : 0; });
  protected schedule = computed(() => { const d = this.detail(); return d ? this.store.debtSchedule(d) : []; });
  protected futureInterest = computed(() => sum(this.schedule().map(r => r.interest)));
  protected balanceCurve = computed(() => [{ label: 'Nay', v: this.detail() ? this.store.debtRemaining(this.detail()!) : 0 }, ...this.schedule().filter((_, i, a) => a.length <= 24 || i % Math.ceil(a.length / 24) === 0).map(r => ({ label: r.date.slice(5, 7) + '/' + r.date.slice(2, 4), v: r.balance }))]);
  protected payments = computed(() => [...(this.detail()?.payments ?? [])].sort((a, b) => b.date.localeCompare(a.date)));
  protected estInterest = computed(() => { const p = this.pay(); return p ? Math.min(this.pAmount(), Math.round((this.store.debtRemaining(p.d) * p.d.rate) / 100 / 12)) : 0; });
  annuityOf = (f: Form) => annuity(f.principal, f.rate, f.termMonths);

  openForm(d?: Debt) {
    this.submitted.set(false);
    this.form.set(d ? { id: d.id, name: d.name, kind: d.kind, lender: d.lender, principal: d.principal, rate: d.rate, start: d.start, monthlyDay: d.monthlyDay, monthly: d.monthly, termMonths: d.termMonths }
      : { name: '', kind: 'bank', lender: '', principal: 0, rate: 0, start: this.store.today(), monthlyDay: Number(this.store.today().slice(8)), monthly: 0, termMonths: 12 });
  }
  patch(p: Partial<Form>) { this.form.update(f => (f ? { ...f, ...p } : f)); }
  save() {
    const f = this.form(); if (!f) return; this.submitted.set(true); if (!f.name.trim() || !(f.principal > 0) || !(f.monthly > 0)) return;
    const data = { ...f, name: f.name.trim(), lender: f.lender.trim() || '—', monthlyDay: Number(f.start.slice(8)) || 1 };
    if (f.id) { const { id: _x, ...rest } = data; this.store.updateDebt(f.id, rest); this.ui.toast('Đã cập nhật khoản nợ'); } else { const { id: _i, ...rest } = data; this.store.addDebt(rest); this.ui.toast('Đã thêm khoản nợ'); }
    this.form.set(null);
  }
  startPay(d: Debt) { this.pAmount.set(Math.min(d.monthly, this.store.debtRemaining(d) + Math.round((this.store.debtRemaining(d) * d.rate) / 100 / 12))); this.pAcc.set(this.store.suggestAccount('financial') ?? this.store.activeAccounts()[0]?.id ?? ''); this.pDate.set(this.store.today()); this.pSubmitted.set(false); this.pay.set({ d }); }
  savePay() { const p = this.pay(); if (!p) return; this.pSubmitted.set(true); if (!(this.pAmount() > 0) || !this.pAcc()) return; this.store.payDebt(p.d.id, this.pAmount(), this.pAcc(), this.pDate()); this.pay.set(null); }
  async remove(d: Debt) { if (await this.ui.confirm('Xóa khoản nợ?', 'Lịch sử thanh toán của khoản này sẽ bị xóa. Các giao dịch chi tiêu liên quan vẫn được giữ.', 'Xóa', true)) { this.detailId.set(null); this.store.deleteDebt(d.id); } }
  protected readonly addMonths = addMonths;
}
