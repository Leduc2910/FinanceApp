import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { Txn, TxnType } from '../core/models';
import { Store } from '../core/store';
import { Ui } from '../core/ui';
import { nowTime, todayStr } from '../core/util';
import { Icon } from './icon';
import { Ico, MoneyInput, Seg, Sheet } from './ui';

/* ───────────── One row, used for lists on every breakpoint ───────────── */
@Component({
  selector: 'app-txn-item',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Ico],
  template: `
  <div class="li click" [class.sel]="selected()" (click)="open.emit(t())" (keydown.enter)="open.emit(t())" tabindex="0" role="button">
    @if (selectable()) { <input type="checkbox" [checked]="selected()" (click)="$event.stopPropagation()" (change)="toggle.emit(t())" [attr.aria-label]="'Chọn giao dịch'" /> }
    @if (t().type === 'transfer') { <app-ico name="swap" color="#7a86c4" /> } @else { <app-ico [name]="cat()?.icon ?? 'dots'" [color]="cat()?.color ?? '#8a8f9a'" /> }
    <div class="main">
      <div class="t">{{ title() }}</div>
      <div class="s">{{ sub() }}</div>
    </div>
    @if (store.settings().hideBalances) { <div class="amt num muted">••••</div> }
    @else {
    <div class="amt num" [class.pos]="t().type === 'income'" [class.neg]="t().type === 'expense'">
      @if (t().type === 'transfer') { <span class="muted">{{ store.money(t().amount) }}</span> } @else { {{ t().type === 'income' ? '+' : '−' }}{{ store.money(t().amount) }} }
    </div>
    }
  </div>`,
  styles: [`.li.sel { background: var(--accent-soft); } .li:focus-visible { outline-offset: -2px; }`],
})
export class TxnItem {
  protected store = inject(Store);
  readonly t = input.required<Txn>();
  readonly selectable = input(false); readonly selected = input(false);
  readonly open = output<Txn>(); readonly toggle = output<Txn>();
  protected cat = computed(() => this.store.cat(this.t().categoryId));
  protected title = computed(() => { const t = this.t(); if (t.type === 'transfer') return t.note || 'Chuyển tiền nội bộ'; return t.merchant || t.note || this.cat()?.name || 'Giao dịch'; });
  protected sub = computed(() => {
    const t = this.t(); const a = this.store.acc(t.accountId)?.name ?? '—';
    if (t.type === 'transfer') return `${a} → ${this.store.acc(t.toAccountId)?.name ?? '—'}`;
    return [this.cat()?.name ?? 'Chưa phân loại', a, t.time].filter(Boolean).join(' · ');
  });
}

/* ───────────── Quick add / edit ───────────── */
@Component({
  selector: 'app-txn-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet, MoneyInput, Seg, Icon, Ico],
  template: `
  <app-sheet [title]="editing() ? 'Sửa giao dịch' : rec ? 'Xác nhận giao dịch định kỳ' : 'Thêm giao dịch'" (closed)="ui.closeTxn()">
    <form class="col" (submit)="$event.preventDefault(); save(false)" novalidate>
      <app-seg [options]="rec ? types.slice(0, 2) : types" [(value)]="type" [tone]="type()" (valueChange)="onType()" />

      <div class="amount">
        <app-money-input [big]="true" [keypad]="true" [(value)]="amount" [invalid]="submitted() && !(amount() > 0)" />
        @if (submitted() && !(amount() > 0)) { <div class="err center">Nhập số tiền lớn hơn 0</div> }
        <div class="chips center-chips">@for (p of presets; track p) { <button type="button" class="chip" (click)="amount.set(amount() + p)">+{{ store.compact(p) }}</button> }
          @if (amount() > 0) { <button type="button" class="chip" (click)="amount.set(0)">Xóa</button> }</div>
        <div class="keypad show-m" aria-label="Bàn phím số">
          @for (k of keys; track k) { <button type="button" class="key" (click)="key(k)" [attr.aria-label]="k === '⌫' ? 'Xóa' : k">@if (k === '⌫') { <app-icon name="backspace" /> } @else { {{ k }} }</button> }
        </div>
      </div>

      @if (type() !== 'transfer') {
        <div class="field">
          <label>Danh mục <span class="faint">(không bắt buộc)</span></label>
          <button type="button" class="cat-trigger" [attr.aria-expanded]="catOpen()" (click)="catOpen.set(!catOpen())">
            @if (selectedCat(); as s) { <app-ico [name]="s.icon" [color]="s.color" size="sm" /><span class="grow">{{ s.name }}</span> }
            @else { <app-ico name="dots" size="sm" /><span class="grow muted">Chọn danh mục</span> }
            <app-icon [name]="catOpen() ? 'chevU' : 'chevD'" [size]="16" />
          </button>
          @if (catOpen()) {
            <div class="cat-grid" role="group" aria-label="Danh mục">
              @for (c of allCats(); track c.id) {
                <button type="button" class="cat-tile" [class.on]="categoryId() === c.id" [attr.aria-pressed]="categoryId() === c.id" (click)="pickCat(c.id)">
                  <app-ico [name]="c.icon" [color]="c.color" /><span class="cat-name">{{ c.name }}</span>
                </button>
              }
            </div>
          }
        </div>
      }

      @if (type() === 'transfer') {
        <div class="two">
          <div class="field">
            <label>Từ tài khoản</label>
            <select aria-label="Từ tài khoản" class="select" [class.invalid]="submitted() && !accountId()" [value]="accountId()" (change)="accountId.set($any($event.target).value)">
              @for (a of store.activeAccounts(); track a.id) { <option [value]="a.id" [selected]="a.id === accountId()">{{ a.name }} · {{ store.compact(store.balance(a.id)) }}</option> }
            </select>
          </div>
          <div class="field">
            <label>Đến tài khoản</label>
            <select aria-label="Đến tài khoản" class="select" [class.invalid]="submitted() && (!toAccountId() || toAccountId() === accountId())" [value]="toAccountId() ?? ''" (change)="toAccountId.set($any($event.target).value)">
              <option value="">Chọn…</option>
              @for (a of store.activeAccounts(); track a.id) { @if (a.id !== accountId()) { <option [value]="a.id" [selected]="a.id === toAccountId()">{{ a.name }}</option> } }
            </select>
            @if (submitted() && (!toAccountId() || toAccountId() === accountId())) { <span class="err">Chọn tài khoản đích khác tài khoản nguồn</span> }
          </div>
        </div>
      } @else {
        <div class="field">
          <label>Tài khoản</label>
          <select aria-label="Tài khoản" class="select" [class.invalid]="submitted() && !accountId()" [value]="accountId()" (change)="accountId.set($any($event.target).value)">
            @for (a of store.activeAccounts(); track a.id) { <option [value]="a.id" [selected]="a.id === accountId()">{{ a.name }} · {{ store.compact(store.balance(a.id)) }}</option> }
          </select>
        </div>
      }
      <div class="two">
        <div class="field"><label>Ngày</label><input aria-label="Ngày" class="input" type="date" [value]="date()" (input)="date.set($any($event.target).value)" [class.invalid]="submitted() && !date()" /></div>
        <div class="field"><label>Giờ</label><div class="row" style="gap:.4rem;flex-wrap:nowrap"><input #hh aria-label="Giờ" class="input num" style="text-align:center" inputmode="numeric" maxlength="2" placeholder="HH" autocomplete="off" [value]="hour()" (focus)="hh.select()" (input)="onHour(hh, mm)" (blur)="fixTime()" /><span class="muted">:</span><input #mm aria-label="Phút" class="input num" style="text-align:center" inputmode="numeric" maxlength="2" placeholder="mm" autocomplete="off" [value]="minute()" (focus)="mm.select()" (input)="onMinute(mm)" (blur)="fixTime()" /></div></div>
      </div>
      @if (type() === 'transfer') {
        <p class="xs muted">Chuyển giữa các tài khoản của bạn không được tính là thu nhập hay chi tiêu.</p>
      }

      @if (type() !== 'transfer') {
        <div class="field">
          <label>{{ type() === 'income' ? 'Nguồn thu' : 'Nơi chi tiêu' }}</label>
          <input [attr.aria-label]="type() === 'income' ? 'Nguồn thu' : 'Nơi chi tiêu'" class="input" [value]="merchant()" (input)="onMerchant($any($event.target).value)" list="merchants" placeholder="VD: Highlands Coffee" />
          <datalist id="merchants">@for (m of merchantList(); track m) { <option [value]="m"></option> }</datalist>
        </div>
      }
      <div class="field"><label>Ghi chú</label><input aria-label="Ghi chú" class="input" [value]="note()" (input)="note.set($any($event.target).value)" placeholder="Thêm ghi chú…" /></div>
      <div class="field">
        <label>Hóa đơn / chứng từ</label>
        @if (attachName()) { <div class="row"><span class="badge"><app-icon name="clip" [size]="12" />{{ attachName() }}</span><button type="button" class="btn ghost sm" (click)="removeFile()">Gỡ</button></div> }
        @else {
          <label class="file-pick"><input class="sr-file" aria-label="Hóa đơn / chứng từ" type="file" accept="image/*,application/pdf" (change)="onFile($event)" />
            <app-icon name="clip" [size]="16" /><span>Đính kèm ảnh hoặc PDF</span><span class="faint xs">tối đa 5 MB</span></label>
        }
      </div>

      <button type="button" class="btn ghost sm" style="align-self:flex-start" (click)="more.set(!more())"><app-icon [name]="more() ? 'chevU' : 'chevD'" [size]="16" /> {{ more() ? 'Ẩn chi tiết' : 'Thêm chi tiết (thẻ, vị trí)' }}</button>
      @if (more()) {
        <div class="col">
          <div class="field">
            <label>Thẻ (cách nhau bởi dấu phẩy)</label>
            <input aria-label="Thẻ (cách nhau bởi dấu phẩy)" class="input" [value]="tagsText()" (input)="tagsText.set($any($event.target).value)" placeholder="du-lich, cong-viec" />
          </div>
          <div class="field">
            <label>Vị trí</label>
            <input aria-label="Vị trí" class="input" [value]="location()" (input)="location.set($any($event.target).value)" placeholder="VD: Quận 1, TP.HCM" />
          </div>
        </div>
      }
    </form>
    <div foot class="sheet-foot">
      @if (editing()) { <button class="btn danger" type="button" (click)="remove()"><app-icon name="trash" [size]="16" />Xóa</button><span class="grow"></span> }
      @if (!editing() && !rec) { <button class="btn" type="button" (click)="save(true)">Lưu & thêm tiếp</button> }
      <button class="btn primary" type="button" (click)="save(false)">{{ editing() ? 'Lưu thay đổi' : rec ? 'Ghi nhận giao dịch' : 'Lưu giao dịch' }}</button>
    </div>
  </app-sheet>`,
  styles: [`
    .amount { display: flex; flex-direction: column; align-items: center; gap: .5rem; padding: .25rem 0 .5rem; }
    .center-chips { justify-content: center; }
    .file-pick { position: relative; display: flex; align-items: center; gap: .5rem; height: 46px; padding: 0 1rem; border-radius: var(--r); border: 1.5px dashed var(--border); background: var(--card-2); color: var(--text-2); font-size: .875rem; cursor: pointer; transition: border-color var(--t) var(--ease), color var(--t) var(--ease); }
    .file-pick:hover, .file-pick:focus-within { border-color: var(--accent); color: var(--text); }
    .file-pick .faint { margin-left: auto; }
    .sr-file { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
    .cat-trigger { display: flex; align-items: center; gap: .6rem; width: 100%; height: 46px; padding: 0 1rem 0 .6rem; border-radius: var(--r); border: 1.5px solid var(--border); background: var(--card-2); text-align: left; }
    .cat-trigger:hover { border-color: var(--text-3); }
    .cat-trigger[aria-expanded='true'] { border-color: var(--accent); }
    .cat-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: .6rem .4rem; }
    .cat-tile { display: flex; flex-direction: column; align-items: center; gap: .35rem; padding: .35rem .15rem; border-radius: 16px; border: 1.5px solid transparent; background: none; min-width: 0; font-size: .75rem; color: var(--text-2); transition: border-color var(--t) var(--ease), color var(--t) var(--ease); }
    .cat-tile:hover { color: var(--text); }
    .cat-tile.on { border-color: var(--accent); color: var(--accent); font-weight: 600; }
    .cat-name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .two { display: grid; grid-template-columns: 1fr 1fr; gap: .75rem; }
    .keypad { display: grid; grid-template-columns: repeat(3, 1fr); gap: .4rem; width: 100%; margin-top: .25rem; }
    .key { height: 52px; border-radius: 14px; background: var(--card-2); border: 1px solid var(--border); font-size: 1.25rem; font-weight: 500; display: grid; place-items: center; transition: transform 90ms, background 150ms; }
    .key:active { transform: scale(.94); background: var(--accent-soft); }
    @media (max-width: 480px) { .two { grid-template-columns: 1fr; } .key { height: 48px; } }
  `],
})
export class TxnEditor {
  protected store = inject(Store); protected ui = inject(Ui);
  readonly types = [{ v: 'expense', l: 'Chi tiêu' }, { v: 'income', l: 'Thu nhập' }, { v: 'transfer', l: 'Chuyển khoản' }];
  readonly presets = [50_000, 100_000, 500_000, 1_000_000];
  readonly keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', '⌫'];
  private d = this.ui.txnEditor()!;
  /** Set when confirming a recurring item: saving records that occurrence instead of adding a free transaction. */
  protected rec = this.d._recurringId;
  protected readonly editing = signal(!!this.d._editing && !!this.d.id);
  protected type = signal<string>(this.d.type ?? 'expense');
  protected amount = signal<number>(this.d.amount ?? 0);
  protected categoryId = signal<string | undefined>(this.d.categoryId);
  protected accountId = signal<string>(this.d.accountId ?? this.store.suggestAccount(this.d.categoryId) ?? this.store.activeAccounts()[0]?.id ?? '');
  protected toAccountId = signal<string | undefined>(this.d.toAccountId);
  protected date = signal(this.d.date ?? todayStr());
  protected time = signal((this.d.time ?? nowTime()).slice(0, 5));
  /** 24-hour typed time (a native time input follows the OS and may show AM/PM). */
  protected hour = signal(this.time().slice(0, 2)); protected minute = signal(this.time().slice(3, 5));
  private clamp(raw: string, max: number) { const d = raw.replace(/\D/g, '').slice(0, 2); return d.length === 2 && +d > max ? String(max) : d; }
  private sync() { this.time.set(`${this.hour().padStart(2, '0')}:${this.minute().padStart(2, '0')}`); }
  protected onHour(el: HTMLInputElement, next: HTMLInputElement) {
    const v = this.clamp(el.value, 23); el.value = v; this.hour.set(v); this.sync();
    if (v.length === 2) { next.focus(); next.select(); }
  }
  protected onMinute(el: HTMLInputElement) { const v = this.clamp(el.value, 59); el.value = v; this.minute.set(v); this.sync(); }
  protected fixTime() { this.hour.set(this.hour().padStart(2, '0')); this.minute.set(this.minute().padStart(2, '0')); this.sync(); }
  protected merchant = signal(this.d.merchant ?? '');
  protected note = signal(this.d.note ?? '');
  protected tagsText = signal((this.d.tags ?? []).join(', '));
  protected location = signal(this.d.location ?? '');
  /** Receipt: an existing server file and/or a newly picked one (uploaded after the transaction is saved). */
  protected existingAtt = signal(this.d.attachments?.[0]);
  protected picked = signal<File | null>(null);
  private removedAtt: string | undefined;
  protected more = signal(!!(this.d.tags?.length || this.d.location));
  protected submitted = signal(false);
  protected catTouched = !!this.d.categoryId;
  private acctTouched = !!this.d.accountId;

  protected catOpen = signal(false);
  protected selectedCat = computed(() => this.store.cat(this.categoryId()));
  pickCat(id: string) { this.categoryId.set(this.categoryId() === id ? undefined : id); this.catTouched = true; this.catOpen.set(false); }
  protected allCats = computed(() => {
    const kind = this.type() === 'income' ? 'income' : 'expense';
    return this.store.categories().filter(c => c.kind === kind && !c.hidden);
  });
  protected merchantList = computed(() => this.store.merchantSuggestions(this.merchant()));
  protected attachName = computed(() => this.picked()?.name ?? this.existingAtt()?.fileName ?? '');

  onType() { if (this.type() !== 'transfer') this.categoryId.set(undefined); this.catTouched = false; }
  key(k: string) {
    if (k === '⌫') this.amount.set(Math.floor(this.amount() / 10));
    else { const n = Number(String(this.amount() || '') + k); if (n < 1e13) this.amount.set(n); }
  }
  onMerchant(v: string) {
    this.merchant.set(v);
    if (!this.catTouched && this.type() !== 'transfer') {
      const kind = this.type() as 'income' | 'expense'; const m = this.store.merchantSuggestions(v).find(x => x.toLowerCase() === v.trim().toLowerCase());
      if (m) { const top = this.store.suggestCategories(kind, m)[0]; if (top) this.categoryId.set(top); if (!this.acctTouched) { const acc = this.store.accountForMerchant(m); if (acc) this.accountId.set(acc); } }
    }
  }
  onFile(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return;
    if (f.size > 5_000_000) { this.ui.toast('Tệp quá lớn (tối đa 5 MB)', { kind: 'err' }); (e.target as HTMLInputElement).value = ''; return; }
    this.picked.set(f);
  }
  removeFile() {
    if (this.picked()) { this.picked.set(null); return; }
    const a = this.existingAtt(); if (a) { this.removedAtt = a.id; this.existingAtt.set(undefined); }
  }
  save(again: boolean) {
    this.submitted.set(true);
    const type = this.type() as TxnType;
    if (!(this.amount() > 0) || !this.accountId() || !this.date()) return;
    if (type === 'transfer' && (!this.toAccountId() || this.toAccountId() === this.accountId())) return;
    const data = {
      type, amount: this.amount(), categoryId: type === 'transfer' ? undefined : this.categoryId(), accountId: this.accountId(),
      toAccountId: type === 'transfer' ? this.toAccountId() : undefined, date: this.date(), time: this.time() || '00:00',
      note: this.note().trim(), merchant: type === 'transfer' ? '' : this.merchant().trim(),
      tags: this.tagsText().split(',').map(s => s.trim().toLowerCase().replace(/\s+/g, '-')).filter(Boolean),
      location: this.location().trim() || undefined,
    };
    if (this.editing()) {
      const id = this.d.id!; this.store.updateTxn(id, data);
      if (this.removedAtt) this.store.removeAttachment(id, this.removedAtt);
      if (this.picked()) this.store.attach(id, this.picked()!);
      this.ui.toast('Đã cập nhật giao dịch'); this.ui.closeTxn(); return;
    }
    const created = (this.rec ? this.store.confirmRecurring(this.rec, { ...data, tags: data.tags }) : undefined) ?? this.store.addTxn(data); if (this.picked()) { this.store.attach(created.id, this.picked()!); this.picked.set(null); }
    this.ui.toast(`Đã lưu ${type === 'income' ? 'khoản thu' : type === 'expense' ? 'khoản chi' : 'chuyển khoản'} ${this.store.money(data.amount)}`);
    if (again) { this.amount.set(0); this.note.set(''); this.merchant.set(''); this.submitted.set(false); this.categoryId.set(undefined); this.catTouched = false; } else this.ui.closeTxn();
  }
  async remove() {
    if (await this.ui.confirm('Xóa giao dịch này?', 'Bạn có thể hoàn tác ngay sau khi xóa.', 'Xóa', true)) { this.store.deleteTxn(this.d.id!); this.ui.closeTxn(); }
  }
}

/* ───────────── Detail drawer ───────────── */
@Component({
  selector: 'app-txn-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet, Icon, Ico],
  template: `
  @if (t(); as t) {
  <app-sheet title="Chi tiết giao dịch" variant="drawer" (closed)="ui.txnDetail.set(null)">
    <div class="col gap-l">
      <div class="center col" style="align-items:center; gap:.4rem">
        @if (t.type === 'transfer') { <app-ico name="swap" color="#7a86c4" size="lg" /> } @else { <app-ico [name]="cat()?.icon ?? 'dots'" [color]="cat()?.color ?? '#8a8f9a'" size="lg" /> }
        <div class="muted small">{{ t.type === 'income' ? 'Thu nhập' : t.type === 'expense' ? 'Chi tiêu' : 'Chuyển khoản' }}</div>
        <div class="num" style="font-size:2rem;font-weight:600;letter-spacing:-.02em" [class.pos]="t.type === 'income'" [class.neg]="t.type === 'expense'">{{ t.type === 'income' ? '+' : t.type === 'expense' ? '−' : '' }}{{ store.money(t.amount) }}</div>
        <div class="strong">{{ t.merchant || t.note || cat()?.name || 'Giao dịch' }}</div>
      </div>
      <div class="card sunk col" style="gap:.6rem">
        @if (t.type !== 'transfer') { <div class="row between"><span class="muted">Danh mục</span><span>{{ store.catPath(t.categoryId) }}</span></div> }
        <div class="row between"><span class="muted">{{ t.type === 'transfer' ? 'Từ' : 'Tài khoản' }}</span><span>{{ store.acc(t.accountId)?.name }}</span></div>
        @if (t.toAccountId) { <div class="row between"><span class="muted">Đến</span><span>{{ store.acc(t.toAccountId)?.name }}</span></div> }
        <div class="row between"><span class="muted">Thời gian</span><span class="num">{{ store.date(t.date) }} · {{ t.time }}</span></div>
        @if (t.note && t.merchant) { <div class="row between"><span class="muted">Ghi chú</span><span style="text-align:right">{{ t.note }}</span></div> }
        @if (t.location) { <div class="row between"><span class="muted">Vị trí</span><span>{{ t.location }}</span></div> }
        @if (t.tags.length) { <div class="row between"><span class="muted">Thẻ</span><span class="chips">@for (g of t.tags; track g) { <span class="badge">#{{ g }}</span> }</span></div> }
        @if (t.recurringId) { <div class="row between"><span class="muted">Nguồn</span><span class="badge accent">Định kỳ</span></div> }
      </div>
      @for (a of t.attachments ?? []; track a.id) {
        <div><div class="label" style="margin-bottom:.4rem">Hóa đơn</div>
          @if (imgUrl()) { <img [src]="imgUrl()" alt="Hóa đơn đính kèm" style="max-width:100%;border-radius:14px;border:1px solid var(--border)" /> }
          @else { <button type="button" class="btn sm" (click)="open(a)"><app-icon name="clip" [size]="14" />{{ a.fileName }}</button> }
        </div>
      }
      <div class="xs faint">Tạo lúc {{ ts(t.createdAt) }}@if (ts(t.updatedAt) !== ts(t.createdAt)) { · sửa lúc {{ ts(t.updatedAt) }} }</div>
    </div>
    <div foot class="sheet-foot">
      <button class="btn danger" (click)="remove(t.id)"><app-icon name="trash" [size]="16" />Xóa</button><span class="grow"></span>
      <button class="btn" (click)="store.duplicateTxn(t.id); ui.txnDetail.set(null)"><app-icon name="copy" [size]="16" />Nhân bản</button>
      <button class="btn primary" (click)="edit(t)"><app-icon name="edit" [size]="16" />Sửa</button>
    </div>
  </app-sheet>}`,
})
export class TxnDetail {
  protected store = inject(Store); protected ui = inject(Ui);
  protected t = computed(() => this.store.txnById(this.ui.txnDetail()));
  /** Opened by id (e.g. from search): fetch the row if it is not cached yet. */
  private fetchEffect = effect(() => { const id = this.ui.txnDetail(); if (id && !this.store.txnById(id)) untracked(() => void this.store.loadTxn(id).catch(() => this.ui.txnDetail.set(null))); });
  protected cat = computed(() => this.store.cat(this.t()?.categoryId));
  /** Server timestamps are UTC (no zone suffix): show them in the viewer's local time. */
  protected ts = (iso: string) => { const d = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : iso + 'Z'); const p = (n: number) => String(n).padStart(2, '0'); return `${this.store.date(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`)} ${p(d.getHours())}:${p(d.getMinutes())}`; };
  /** Receipts are private files behind auth, so images are fetched as blobs. */
  protected imgUrl = signal('');
  private revoke = () => { const u = this.imgUrl(); if (u) URL.revokeObjectURL(u); };
  private imgEffect = effect(() => {
    const a = this.t()?.attachments?.find(x => x.contentType.startsWith('image/')); untracked(() => { this.revoke(); this.imgUrl.set(''); }); if (!a) return;
    this.store.attachmentBlob(a.id).then(b => this.imgUrl.set(URL.createObjectURL(b)), () => { /* falls back to a download button */ });
  });
  constructor() { inject(DestroyRef).onDestroy(() => this.revoke()); }
  async open(a: { id: string; fileName: string }) { try { const b = await this.store.attachmentBlob(a.id); const u = URL.createObjectURL(b); const l = document.createElement('a'); l.href = u; l.download = a.fileName; l.click(); setTimeout(() => URL.revokeObjectURL(u), 4000); } catch { this.ui.toast('Không tải được tệp', { kind: 'err' }); } }
  edit(t: Txn) { this.ui.txnDetail.set(null); this.ui.openTxn({ ...t, _editing: true }); }
  async remove(id: string) { if (await this.ui.confirm('Xóa giao dịch này?', 'Bạn có thể hoàn tác ngay sau khi xóa.', 'Xóa', true)) { this.ui.txnDetail.set(null); this.store.deleteTxn(id); } }
}
