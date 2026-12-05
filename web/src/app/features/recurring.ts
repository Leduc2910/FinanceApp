import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Frequency, Recurring } from '../core/models';
import { Store } from '../core/store';
import { Ui } from '../core/ui';
import { daysBetween, todayStr } from '../core/util';
import { Icon } from '../shared/icon';
import { Empty, Ico, MoneyInput, Seg, Sheet } from '../shared/ui';

const FREQ: Record<Frequency, string> = { daily: 'Hằng ngày', weekly: 'Hằng tuần', monthly: 'Hằng tháng', yearly: 'Hằng năm', custom: 'Tùy chỉnh' };
type Form = Omit<Recurring, 'id' | 'next' | 'active'> & { id?: string };

@Component({
  selector: 'app-recurring',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, Ico, Sheet, MoneyInput, Seg, Empty],
  template: `
  <div class="page">
    <div class="page-head">
      <div><h1>Giao dịch định kỳ</h1><p class="sub">Lương, tiền nhà, đăng ký dịch vụ… tự tạo hoặc nhắc bạn xác nhận.</p></div>
      <div class="actions"><button class="btn primary" (click)="openForm()"><app-icon name="plus" [size]="16" />Thêm định kỳ</button></div>
    </div>

    @if (due().length) {
      <section class="card attn">
        <div class="card-head"><div><h2>Cần xác nhận</h2><div class="sub">Các khoản đến hạn nhưng chưa được ghi nhận</div></div></div>
        <div class="list">
          @for (r of due(); track r.id) {
            <div class="li">
              <app-ico [name]="store.cat(r.categoryId)?.icon ?? 'repeat'" [color]="store.cat(r.categoryId)?.color ?? '#8a8f9a'" />
              <div class="main"><div class="t">{{ r.name }}</div><div class="s">{{ store.friendly(r.next) }} · {{ store.acc(r.accountId)?.name }}</div></div>
              <div class="amt num" [class.pos]="r.type === 'income'">{{ r.type === 'income' ? '+' : '−' }}{{ store.money(r.amount) }}</div>
              <button class="btn sm" (click)="store.skipRecurring(r.id)">Bỏ qua</button>
              <button class="btn primary sm" (click)="openConfirm(r)"><app-icon name="check" [size]="14" />Xác nhận</button>
            </div>
          }
        </div>
      </section>
    }

    @if (store.loading()) { <div class="card"><div class="skeleton" style="height:200px"></div></div> }
    @else if (!store.recurring().length) {
      <div class="card"><app-empty icon="repeat" title="Chưa có giao dịch định kỳ" body="Thêm những khoản lặp lại để không phải nhập tay mỗi tháng."><button class="btn primary sm" (click)="openForm()">Thêm định kỳ</button></app-empty></div>
    } @else {
      <div class="grid12">
        <div class="card s4 stat"><div class="k">Thu định kỳ / tháng</div><div class="v num pos">{{ store.money(monthly().inc) }}</div></div>
        <div class="card s4 stat"><div class="k">Chi định kỳ / tháng</div><div class="v num neg">{{ store.money(monthly().exp) }}</div></div>
        <div class="card s4 stat"><div class="k">Ròng hằng tháng</div><div class="v num">{{ store.money(monthly().inc - monthly().exp, true) }}</div></div>
      </div>
      <section class="card">
        <div class="card-head"><h2>Tất cả khoản định kỳ</h2><app-seg [options]="filters" [(value)]="filter" /></div>
        <div class="list">
          @for (r of list(); track r.id) {
            <div class="li click" [style.opacity]="r.active ? 1 : .55" tabindex="0" (click)="openForm(r)" (keydown.enter)="openForm(r)">
              <app-ico [name]="store.cat(r.categoryId)?.icon ?? 'repeat'" [color]="store.cat(r.categoryId)?.color ?? '#8a8f9a'" />
              <div class="main"><div class="t">{{ r.name }}</div><div class="s">{{ F[r.frequency] }}{{ r.frequency === 'custom' ? ' (mỗi ' + r.every + ' ngày)' : '' }} · kỳ tới {{ store.date(r.next) }} · {{ r.auto ? 'Tự động ghi' : 'Nhắc xác nhận' }}</div></div>
              <span class="badge hide-m" [class.accent]="r.active">{{ r.active ? 'Đang chạy' : 'Tạm dừng' }}</span>
              <div class="amt num" [class.pos]="r.type === 'income'">{{ r.type === 'income' ? '+' : '−' }}{{ store.money(r.amount) }}</div>
            </div>
          } @empty { <app-empty icon="search" title="Không có mục nào" /> }
        </div>
      </section>
    }
  </div>

  @if (form(); as f) {
    <app-sheet [title]="f.id ? 'Sửa giao dịch định kỳ' : 'Thêm giao dịch định kỳ'" (closed)="form.set(null)">
      <form class="col" (submit)="$event.preventDefault(); save()" novalidate>
        <app-seg [options]="types" [value]="f.type" (valueChange)="patch({ type: $any($event), categoryId: undefined })" [tone]="f.type" />
        <div class="field"><label>Tên</label><input aria-label="Tên" class="input" [class.invalid]="submitted() && !f.name.trim()" [value]="f.name" (input)="patch({ name: $any($event.target).value })" placeholder="VD: Tiền thuê nhà" />@if (submitted() && !f.name.trim()) { <span class="err">Nhập tên khoản định kỳ</span> }</div>
        <div class="field"><label>Số tiền</label><app-money-input [invalid]="submitted() && !(f.amount > 0)" [value]="f.amount" (valueChange)="patch({ amount: $event })" />@if (submitted() && !(f.amount > 0)) { <span class="err">Số tiền phải lớn hơn 0</span> }</div>
        <div class="two"><div class="field"><label>Danh mục</label><select aria-label="Danh mục" class="select" [value]="f.categoryId ?? ''" (change)="patch({ categoryId: $any($event.target).value || undefined })"><option value="">Chưa phân loại</option>@for (c of cats(); track c.id) { <option [value]="c.id" [selected]="c.id === f.categoryId">{{ c.parentId ? '   ' : '' }}{{ c.name }}</option> }</select></div>
          <div class="field"><label>Tài khoản</label><select aria-label="Tài khoản" class="select" [value]="f.accountId" (change)="patch({ accountId: $any($event.target).value })">@for (a of store.activeAccounts(); track a.id) { <option [value]="a.id" [selected]="a.id === f.accountId">{{ a.name }}</option> }</select></div></div>
        <div class="two"><div class="field"><label>Tần suất</label><select aria-label="Tần suất" class="select" [value]="f.frequency" (change)="patch({ frequency: $any($event.target).value })">@for (k of freqs; track k) { <option [value]="k" [selected]="k === f.frequency">{{ F[k] }}</option> }</select></div>
          @if (f.frequency === 'custom') { <div class="field"><label>Lặp mỗi (ngày)</label><input aria-label="Lặp mỗi (ngày)" class="input" type="number" min="1" [value]="f.every" (input)="patch({ every: +$any($event.target).value || 1 })" /></div> }
          @else { <div class="field"><label>Nhắc trước (ngày)</label><input aria-label="Nhắc trước (ngày)" class="input" type="number" min="0" max="30" [value]="f.reminderDays" (input)="patch({ reminderDays: +$any($event.target).value || 0 })" /></div> }</div>
        <div class="two"><div class="field"><label>{{ f.id ? 'Kỳ tiếp theo' : 'Bắt đầu từ' }}</label><input [attr.aria-label]="f.id ? 'Kỳ tiếp theo' : 'Bắt đầu từ'" class="input" type="date" [class.invalid]="submitted() && !f.start" [value]="f.start" (input)="patch({ start: $any($event.target).value })" /></div>
          <div class="field"><label>Kết thúc <span class="faint">(tùy chọn)</span></label><input aria-label="Kết thúc (tùy chọn)" class="input" type="date" [value]="f.end ?? ''" (input)="patch({ end: $any($event.target).value || undefined })" />@if (submitted() && f.end && f.end < f.start) { <span class="err">Phải sau ngày bắt đầu</span> }</div></div>
        <label class="row" style="gap:.6rem;align-items:flex-start"><input type="checkbox" style="margin-top:3px" [checked]="f.auto" (change)="patch({ auto: !f.auto })" /><span><span class="strong">Tự động tạo giao dịch</span><br /><span class="xs muted">Tắt để nhận nhắc nhở và tự xác nhận (hợp với hóa đơn thay đổi mỗi kỳ như điện, nước).</span></span></label>
      </form>
      <div foot class="sheet-foot">
        @if (f.id) { <button class="btn danger" (click)="remove(f.id)"><app-icon name="trash" [size]="16" /></button><button class="btn" (click)="toggleActive(f.id)">{{ isActive(f.id) ? 'Tạm dừng' : 'Tiếp tục' }}</button> }
        <span class="grow"></span><button class="btn" (click)="form.set(null)">Hủy</button><button class="btn primary" (click)="save()">{{ f.id ? 'Lưu' : 'Thêm' }}</button>
      </div>
    </app-sheet>
  }`,
  styles: [`.attn .li { flex-wrap: wrap; row-gap: .5rem; } .attn .li .main { flex: 1 1 130px; } .attn { border-color: color-mix(in srgb, var(--warning) 45%, var(--border)); background: color-mix(in srgb, var(--warning-soft) 45%, var(--card)); } .two { display: grid; grid-template-columns: 1fr 1fr; gap: .75rem; } @media (max-width: 480px) { .two { grid-template-columns: 1fr; } .li .btn { padding: 0 .6rem; } }`],
})
export class RecurringPage {
  protected store = inject(Store); protected ui = inject(Ui); private route = inject(ActivatedRoute); private router = inject(Router);
  /** Opened from a reminder (?confirm=<id>): wait for the list to load, open the sheet, then drop the param. */
  private wanted = signal<string | null>(this.route.snapshot.queryParamMap.get('confirm'));
  private openWanted = effect(() => {
    const id = this.wanted(); const r = id ? this.store.recurring().find(x => x.id === id) : undefined;
    if (!r) return; untracked(() => { this.openConfirm(r); this.wanted.set(null); void this.router.navigate([], { queryParams: { confirm: null }, queryParamsHandling: 'merge', replaceUrl: true }); });
  });
  protected F = FREQ; protected freqs = Object.keys(FREQ) as Frequency[];
  protected types = [{ v: 'expense', l: 'Chi tiêu' }, { v: 'income', l: 'Thu nhập' }];
  protected filters = [{ v: 'all', l: 'Tất cả' }, { v: 'expense', l: 'Chi' }, { v: 'income', l: 'Thu' }];
  protected filter = signal('all'); protected form = signal<Form | null>(null); protected submitted = signal(false);
  protected due = computed(() => this.store.recurring().filter(r => r.active && !r.auto && r.next <= this.store.today() && (!r.end || r.next <= r.end)));
  protected list = computed(() => this.store.recurring().filter(r => this.filter() === 'all' || r.type === this.filter()).sort((a, b) => a.next.localeCompare(b.next)));
  protected cats = computed(() => this.store.categories().filter(c => c.kind === (this.form()?.type ?? 'expense') && !c.hidden));
  protected monthly = computed(() => {
    const per: Record<Frequency, (r: Recurring) => number> = { daily: r => r.amount * 30, weekly: r => r.amount * 4.345, monthly: r => r.amount, yearly: r => r.amount / 12, custom: r => (r.amount * 30) / Math.max(1, r.every) };
    let inc = 0, exp = 0; for (const r of this.store.recurring()) { if (!r.active) continue; const v = per[r.frequency](r); if (r.type === 'income') inc += v; else exp += v; }
    return { inc: Math.round(inc), exp: Math.round(exp) };
  });
  isActive = (id: string) => this.store.recurring().find(r => r.id === id)?.active ?? false;

  openForm(r?: Recurring) {
    this.submitted.set(false);
    this.form.set(r ? { id: r.id, name: r.name, type: r.type, amount: r.amount, categoryId: r.categoryId, accountId: r.accountId, frequency: r.frequency, every: r.every, start: r.next, end: r.end, reminderDays: r.reminderDays, auto: r.auto }
      : { name: '', type: 'expense', amount: 0, categoryId: undefined, accountId: this.store.activeAccounts()[0]?.id ?? '', frequency: 'monthly', every: 30, start: todayStr(), reminderDays: 2, auto: false });
  }
  /** Opens the transaction editor pre-filled from the recurring item; saving records the occurrence. */
  openConfirm(r: Recurring) {
    this.ui.openTxn({ type: r.type, amount: r.amount, categoryId: r.categoryId, accountId: r.accountId, date: r.next <= this.store.today() ? r.next : this.store.today(), note: r.name, _recurringId: r.id });
  }
  patch(p: Partial<Form>) { this.form.update(f => (f ? { ...f, ...p } : f)); }
  save() {
    const f = this.form(); if (!f) return; this.submitted.set(true);
    if (!f.name.trim() || !(f.amount > 0) || !f.start || (f.end && f.end < f.start)) return;
    if (f.id) { const { id, start, ...rest } = f; this.store.updateRecurring(id, { ...rest, name: f.name.trim(), next: start }); this.ui.toast('Đã cập nhật'); }
    else { const { id: _i, ...rest } = f; this.store.addRecurring({ ...rest, name: f.name.trim() }); this.ui.toast(daysBetween(f.start, this.store.today()) >= 0 && f.auto ? 'Đã thêm và tạo giao dịch đến hạn' : 'Đã thêm giao dịch định kỳ'); }
    this.form.set(null);
  }
  toggleActive(id: string) { this.store.updateRecurring(id, { active: !this.isActive(id) }); this.form.set(null); }
  async remove(id: string) { if (await this.ui.confirm('Xóa khoản định kỳ?', 'Các giao dịch đã tạo trước đó vẫn được giữ lại.', 'Xóa', true)) { this.store.deleteRecurring(id); this.form.set(null); } }
}
