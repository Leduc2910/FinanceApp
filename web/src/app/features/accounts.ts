import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Account, AccountType, Txn } from '../core/models';
import { ICON_COLORS } from '../core/seed';
import { ACCOUNT_TYPES, Store } from '../core/store';
import { Ui } from '../core/ui';
import { addDays, sum } from '../core/util';
import { Spark } from '../shared/charts';
import { ICON_NAMES, Icon } from '../shared/icon';
import { TxnItem } from '../shared/txn';
import { Empty, Ico, MoneyInput, Sheet } from '../shared/ui';

@Component({
  selector: 'app-accounts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, Ico, Sheet, MoneyInput, Spark, TxnItem, Empty],
  template: `
  <div class="page">
    <div class="page-head">
      <div><h1>Tài khoản</h1><p class="sub">{{ store.activeAccounts().length }} tài khoản đang dùng · tổng tài sản {{ store.money(store.totalAssets()) }}</p></div>
      <div class="actions">
        <button class="btn" (click)="ui.openTxn({ type: 'transfer' })"><app-icon name="swap" [size]="16" />Chuyển tiền</button>
        <button class="btn primary" (click)="openForm()"><app-icon name="plus" [size]="16" />Thêm tài khoản</button>
      </div>
    </div>

    @if (store.loading()) { <div class="auto-grid">@for (i of [1,2,3]; track i) { <div class="card"><div class="skeleton" style="height:120px"></div></div> }</div> }
    @else if (!store.activeAccounts().length) {
      <div class="card"><app-empty icon="wallet" title="Chưa có tài khoản" body="Tạo tài khoản đầu tiên (tiền mặt, ngân hàng, ví điện tử…) để bắt đầu theo dõi số dư."><button class="btn primary sm" (click)="openForm()">Thêm tài khoản</button></app-empty></div>
    } @else {
      <div class="card sunk mix">
        <div class="mixbar" role="img" [attr.aria-label]="'Cơ cấu tài sản theo loại'">@for (m of mix(); track m.type) { <i [style.flex]="m.value" [style.background]="m.color" [attr.data-tip]="m.label + ': ' + store.money(m.value)"></i> }</div>
        <div class="mixleg">@for (m of mix(); track m.type) { <span><i [style.background]="m.color"></i>{{ m.label }} <b class="num">{{ store.compact(m.value) }}</b></span> }</div>
      </div>
      <div class="auto-grid">
        @for (a of store.activeAccounts(); track a.id) {
          <article class="card hover acc" tabindex="0" (click)="open(a.id)" (keydown.enter)="open(a.id)" [attr.aria-label]="a.name">
            <div class="row"><app-ico [name]="a.icon" [color]="a.color" /><div class="grow" style="min-width:0"><div class="strong trunc">{{ a.name }}</div><div class="xs muted">{{ T[a.type].label }}</div></div>
              <button class="btn ghost icon sm" (click)="$event.stopPropagation(); openForm(a)" aria-label="Sửa tài khoản"><app-icon name="edit" [size]="16" /></button></div>
            <div class="stat"><div class="v num" [class.neg]="store.balance(a.id) < 0">{{ store.money(store.balance(a.id)) }}</div></div>
            <div class="row between"><span class="xs muted trunc">{{ a.description || 'Không có mô tả' }}</span><app-spark [values]="trend(a.id)" [color]="a.color" [width]="72" [height]="24" /></div>
          </article>
        }
      </div>
    }
    @if (archived().length) {
      <button class="btn ghost sm" style="align-self:flex-start" (click)="showArch.set(!showArch())"><app-icon [name]="showArch() ? 'chevU' : 'chevD'" [size]="16" />Đã lưu trữ ({{ archived().length }})</button>
      @if (showArch()) { <div class="auto-grid">@for (a of archived(); track a.id) { <article class="card flat arch" (click)="open(a.id)"><div class="row"><app-ico [name]="a.icon" [color]="a.color" /><div class="grow"><div class="strong">{{ a.name }}</div><div class="xs muted num">{{ store.money(store.balance(a.id)) }}</div></div><button class="btn sm" (click)="$event.stopPropagation(); store.setArchived(a.id, false)">Khôi phục</button></div></article> }</div> }
    }
  </div>

  <!-- Detail drawer -->
  @if (detail(); as a) {
    <app-sheet [title]="a.name" variant="drawer" (closed)="close()">
      <div class="col gap-l">
        <div class="center col" style="align-items:center;gap:.3rem">
          <app-ico [name]="a.icon" [color]="a.color" size="lg" />
          <div class="muted small">{{ T[a.type].label }} · {{ a.status === 'archived' ? 'Đã lưu trữ' : 'Đang dùng' }}</div>
          <div class="num" style="font-size:2rem;font-weight:600;letter-spacing:-.02em" [class.neg]="store.balance(a.id) < 0">{{ store.money(store.balance(a.id)) }}</div>
          <div class="xs muted">Số dư ban đầu {{ store.money(a.initialBalance) }} · tạo {{ store.date(a.createdAt) }}</div>
        </div>
        <div class="grid3">
          <button class="btn" (click)="ui.openTxn({ type: 'expense', accountId: a.id })"><app-icon name="plus" [size]="16" />Giao dịch</button>
          <button class="btn" (click)="ui.openTxn({ type: 'transfer', accountId: a.id })"><app-icon name="swap" [size]="16" />Chuyển</button>
          <button class="btn" (click)="startAdjust(a)"><app-icon name="edit" [size]="16" />Điều chỉnh</button>
        </div>
        <div>
          <div class="card-head" style="margin-bottom:.25rem"><h3>Lịch sử giao dịch</h3><button class="btn ghost sm" (click)="viewAll(a.id)">Xem tất cả</button></div>
          @if (history().length) { <div class="list">@for (t of history(); track t.id) { <app-txn-item [t]="t" (open)="ui.txnDetail.set($event.id)" /> }</div> } @else { <p class="muted small">Chưa có giao dịch nào.</p> }
        </div>
        <div>
          <h3 style="margin-bottom:.5rem">Lịch sử điều chỉnh số dư</h3>
          @if (adjustments().length) {
            <div class="list">@for (j of adjustments(); track j.id) { <div class="li"><app-ico name="history" color="#7a86c4" size="sm" /><div class="main"><div class="t">{{ store.money(j.before) }} → {{ store.money(j.after) }}</div><div class="s">{{ store.date(j.date) }} · {{ j.note || 'Không có ghi chú' }}</div></div><div class="amt num small" [class.pos]="j.delta > 0" [class.neg]="j.delta < 0">{{ store.money(j.delta, true) }}</div></div> }</div>
          } @else { <p class="muted small">Chưa từng điều chỉnh thủ công.</p> }
        </div>
      </div>
      <div foot class="sheet-foot">
        <button class="btn danger" (click)="remove(a)"><app-icon name="trash" [size]="16" />Xóa</button><span class="grow"></span>
        <button class="btn" (click)="archive(a)">{{ a.status === 'archived' ? 'Khôi phục' : 'Lưu trữ' }}</button>
        <button class="btn primary" (click)="openForm(a)">Sửa</button>
      </div>
    </app-sheet>
  }

  <!-- Create / edit -->
  @if (form(); as f) {
    <app-sheet [title]="f.id ? 'Sửa tài khoản' : 'Thêm tài khoản'" (closed)="form.set(null)">
      <form class="col" (submit)="$event.preventDefault(); save()" novalidate>
        <div class="field"><label>Tên tài khoản</label><input aria-label="Tên tài khoản" class="input" [class.invalid]="submitted() && !f.name.trim()" [value]="f.name" (input)="patch({ name: $any($event.target).value })" placeholder="VD: Vietcombank" />@if (submitted() && !f.name.trim()) { <span class="err">Nhập tên tài khoản</span> }</div>
        <div class="field"><label>Loại</label><div class="chips">@for (t of typeList; track t.k) { <button type="button" class="chip" [class.on]="f.type === t.k" (click)="patch({ type: t.k, icon: t.icon })"><app-icon [name]="t.icon" [size]="14" />{{ t.label }}</button> }</div></div>
        @if (!f.id) {
          <div class="field"><label>Số dư ban đầu</label><app-money-input [value]="initial()" (valueChange)="initial.set($event)" />
            @if (f.type === 'credit' || f.type === 'other') { <label class="row small gap-s" style="margin-top:.4rem"><input type="checkbox" [checked]="owing()" (change)="owing.set(!owing())" />Số âm (đang nợ)</label> }</div>
        } @else { <p class="xs muted">Để đổi số dư, dùng “Điều chỉnh” để lưu lại lịch sử thay vì sửa số dư ban đầu.</p> }
        <div class="field"><label>Tiền tệ</label><input aria-label="Tiền tệ" class="input" [value]="store.currency()" disabled /><span class="xs muted">Tài khoản dùng tiền tệ chính trong Cài đặt.</span></div>
        <div class="field"><label>Biểu tượng</label><div class="chips">@for (i of icons; track i) { <button type="button" class="chip icon-pick" [class.on]="f.icon === i" (click)="patch({ icon: i })" [attr.aria-label]="i"><app-icon [name]="i" [size]="18" /></button> }</div></div>
        <div class="field"><label>Màu</label><div class="chips">@for (c of colors; track c) { <button type="button" class="swatch" [class.on]="f.color === c" [style.background]="c" (click)="patch({ color: c })" [attr.aria-label]="'Màu ' + c"></button> }</div></div>
        <div class="field"><label>Mô tả</label><input aria-label="Mô tả" class="input" [value]="f.description" (input)="patch({ description: $any($event.target).value })" placeholder="Không bắt buộc" /></div>
      </form>
      <div foot class="sheet-foot"><button class="btn" (click)="form.set(null)">Hủy</button><button class="btn primary" (click)="save()">{{ f.id ? 'Lưu' : 'Tạo tài khoản' }}</button></div>
    </app-sheet>
  }

  <!-- Adjust -->
  @if (adjust(); as a) {
    <app-sheet title="Điều chỉnh số dư" (closed)="adjust.set(null)">
      <div class="col">
        <p class="muted small">Nhập số dư thực tế của “{{ a.name }}”. Chênh lệch được lưu vào lịch sử điều chỉnh và không tính vào thu/chi.</p>
        <div class="field"><label>Số dư hiện tại trong ứng dụng</label><div class="num strong">{{ store.money(store.balance(a.id)) }}</div></div>
        <div class="field"><label>Số dư thực tế</label><app-money-input [value]="adjTarget()" (valueChange)="adjTarget.set($event)" />
          <label class="row small gap-s" style="margin-top:.4rem"><input type="checkbox" [checked]="adjNeg()" (change)="adjNeg.set(!adjNeg())" />Số âm (đang nợ)</label></div>
        <div class="card sunk row between"><span class="muted">Chênh lệch</span><span class="num strong" [class.pos]="adjDelta() > 0" [class.neg]="adjDelta() < 0">{{ store.money(adjDelta(), true) }}</span></div>
        <div class="field"><label>Lý do</label><input aria-label="Lý do" class="input" [value]="adjNote()" (input)="adjNote.set($any($event.target).value)" placeholder="VD: Đối soát sao kê, cập nhật giá trị đầu tư…" /></div>
      </div>
      <div foot class="sheet-foot"><button class="btn" (click)="adjust.set(null)">Hủy</button><button class="btn primary" [disabled]="adjDelta() === 0" (click)="doAdjust(a)">Lưu điều chỉnh</button></div>
    </app-sheet>
  }`,
  styles: [`
    .acc { display: flex; flex-direction: column; gap: .9rem; cursor: pointer; } .acc .v { font-size: 1.45rem; margin: 0; }
    .arch { opacity: .75; cursor: pointer; }
    .mix { padding: 1rem 1.25rem; } .mixbar { display: flex; height: 10px; border-radius: 99px; overflow: hidden; gap: 2px; } .mixbar i { min-width: 6px; display: block; }
    .mixleg { display: flex; flex-wrap: wrap; gap: .4rem 1.1rem; margin-top: .75rem; font-size: .8rem; color: var(--text-2); } .mixleg i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: .35rem; }
    .grid3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: .5rem; }
    .swatch { width: 30px; height: 30px; border-radius: 50%; border: 3px solid var(--card); box-shadow: 0 0 0 1px var(--border-strong); transition: transform 120ms; } .swatch.on { box-shadow: 0 0 0 2px var(--text); } .swatch:hover { transform: scale(1.1); }
    .icon-pick { width: 38px; height: 38px; padding: 0; justify-content: center; border-radius: 12px; }
  `],
})
export class Accounts {
  protected store = inject(Store); protected ui = inject(Ui); private route = inject(ActivatedRoute); private router = inject(Router);
  protected T = ACCOUNT_TYPES; protected icons = ICON_NAMES; protected colors = ICON_COLORS;
  protected typeList = (Object.keys(ACCOUNT_TYPES) as AccountType[]).map(k => ({ k, ...ACCOUNT_TYPES[k] }));
  protected showArch = signal(false);
  protected detailId = signal<string | null>(null);
  protected form = signal<(Partial<Account> & { name: string; type: AccountType; icon: string; color: string; description: string }) | null>(null);
  protected submitted = signal(false); protected initial = signal(0); protected owing = signal(false);
  protected adjust = signal<Account | null>(null); protected adjTarget = signal(0); protected adjNeg = signal(false); protected adjNote = signal('');
  protected archived = computed(() => this.store.accounts().filter(a => a.status === 'archived'));
  protected detail = computed(() => this.store.acc(this.detailId() ?? undefined));
  /** Latest activity of the open account, fetched from the server (re-synced after every confirmed write). */
  protected history = signal<Txn[]>([]);
  private historyEffect = effect(() => { const id = this.detailId(); this.store.txnVersion(); if (!id) { this.history.set([]); return; } void this.store.txnPage({ accountId: id, pageSize: 12 }).then(r => { if (id === this.detailId()) this.history.set(r.items); }); });
  protected adjustments = computed(() => this.store.adjustments().filter(j => j.accountId === this.detailId()));
  protected adjDelta = computed(() => (this.adjNeg() ? -this.adjTarget() : this.adjTarget()) - (this.adjust() ? this.store.balance(this.adjust()!.id) : 0));
  protected mix = computed(() => {
    const by = new Map<AccountType, number>(); for (const a of this.store.activeAccounts()) { if (a.type === 'credit') continue; by.set(a.type, (by.get(a.type) ?? 0) + Math.max(0, this.store.balance(a.id))); }
    const pal = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)'];
    return [...by.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([type, value], i) => ({ type, value, label: ACCOUNT_TYPES[type].label, color: pal[i % pal.length] }));
  });
  private trends = computed(() => {
    const t = this.store.today(); const dates = [30, 24, 18, 12, 6, 0].map(d => addDays(t, -d)); const series = this.store.balanceSeries(dates); const out = new Map<string, number[]>();
    for (const a of this.store.activeAccounts()) out.set(a.id, dates.map(d => series.get(d)?.get(a.id) ?? this.store.balance(a.id)));
    return out;
  });
  trend = (id: string) => this.trends().get(id) ?? [];

  constructor() {
    effect(() => { const id = this.route.snapshot.queryParamMap.get('id'); if (id) this.detailId.set(id); });
  }
  open(id: string) { this.detailId.set(id); }
  close() { this.detailId.set(null); if (this.route.snapshot.queryParamMap.get('id')) this.router.navigate([], { queryParams: {} }); }
  viewAll(id: string) { this.close(); this.router.navigate(['/transactions'], { queryParams: { acct: id } }); }

  openForm(a?: Account) {
    this.submitted.set(false); this.initial.set(0); this.owing.set(false);
    this.form.set(a ? { ...a } : { name: '', type: 'bank', icon: 'building', color: ICON_COLORS[0], description: '' });
  }
  patch(p: Partial<Account>) { this.form.update(f => (f ? { ...f, ...p } : f)); }
  save() {
    const f = this.form(); if (!f) return; this.submitted.set(true); if (!f.name.trim()) return;
    if (f.id) { this.store.updateAccount(f.id, { name: f.name.trim(), type: f.type, icon: f.icon, color: f.color, description: f.description.trim() }); this.ui.toast('Đã cập nhật tài khoản'); }
    else { const acc = this.store.addAccount({ name: f.name.trim(), type: f.type, icon: f.icon, color: f.color, description: f.description.trim(), initialBalance: this.owing() ? -this.initial() : this.initial(), currency: this.store.currency() }); this.ui.toast(`Đã tạo “${acc.name}”`); }
    this.form.set(null);
  }
  startAdjust(a: Account) { const b = this.store.balance(a.id); this.adjNeg.set(b < 0); this.adjTarget.set(Math.abs(b)); this.adjNote.set(''); this.adjust.set(a); }
  doAdjust(a: Account) { this.store.adjustBalance(a.id, this.adjNeg() ? -this.adjTarget() : this.adjTarget(), this.adjNote().trim()); this.adjust.set(null); this.ui.toast('Đã điều chỉnh số dư'); }
  async archive(a: Account) {
    if (a.status === 'active' && !(await this.ui.confirm('Lưu trữ tài khoản?', 'Tài khoản sẽ ẩn khỏi danh sách và không tính vào tổng tài sản. Giao dịch cũ vẫn được giữ.', 'Lưu trữ'))) return;
    this.store.setArchived(a.id, a.status === 'active'); this.ui.toast(a.status === 'active' ? 'Đã lưu trữ tài khoản' : 'Đã khôi phục tài khoản'); this.close();
  }
  async remove(a: Account) {
    if (!(await this.ui.confirm('Xóa tài khoản?', `“${a.name}” sẽ bị xóa vĩnh viễn.`, 'Xóa', true))) return;
    if (!(await this.store.deleteAccount(a.id))) { this.ui.toast('Tài khoản đã có giao dịch — hãy lưu trữ thay vì xóa', { kind: 'info' }); return; }
    this.close(); this.ui.toast('Đã xóa tài khoản');
  }
  protected readonly sum = sum;
}
