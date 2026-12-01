import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Goal } from '../core/models';
import { ICON_COLORS } from '../core/seed';
import { Store } from '../core/store';
import { Ui } from '../core/ui';
import { addMonths } from '../core/util';
import { Area, Ring } from '../shared/charts';
import { Icon } from '../shared/icon';
import { Empty, Ico, MoneyInput, Seg, Sheet } from '../shared/ui';

const PRESETS = [
  { name: 'Quỹ khẩn cấp', icon: 'shield', color: '#3f9b86' }, { name: 'Mua xe', icon: 'car', color: '#3f6bd0' }, { name: 'Mua nhà', icon: 'home', color: '#7a86c4' },
  { name: 'Du lịch', icon: 'plane', color: '#c9806a' }, { name: 'Mua thiết bị điện tử', icon: 'laptop', color: '#6c8f5c' }, { name: 'Mục tiêu cá nhân', icon: 'target', color: '#b66a8c' },
];
const PRIORITY = { high: 'Cao', medium: 'Trung bình', low: 'Thấp' };
type Form = Omit<Goal, 'id' | 'createdAt' | 'contributions'> & { id?: string; initial: number };

@Component({
  selector: 'app-goals',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, Ico, Sheet, MoneyInput, Seg, Ring, Area, Empty],
  template: `
  <div class="page">
    <div class="page-head">
      <div><h1>Mục tiêu tiết kiệm</h1><p class="sub">Đã tích lũy {{ store.money(totalSaved()) }} / {{ store.money(totalTarget()) }} cho {{ store.goals().length }} mục tiêu</p></div>
      <div class="actions"><button class="btn primary" (click)="openForm()"><app-icon name="plus" [size]="16" />Tạo mục tiêu</button></div>
    </div>

    @if (store.loading()) { <div class="auto-grid">@for (i of [1,2,3]; track i) { <div class="card"><div class="skeleton" style="height:180px"></div></div> }</div> }
    @else if (!store.goals().length) {
      <div class="card"><app-empty icon="target" title="Chưa có mục tiêu nào" body="Mục tiêu giúp việc tiết kiệm có đích đến. Bắt đầu với quỹ khẩn cấp là một lựa chọn tốt."><button class="btn primary sm" (click)="openForm()">Tạo mục tiêu</button></app-empty></div>
    } @else {
      <div class="auto-grid wide">
        @for (g of sortedGoals(); track g.id) {
          @let i = store.goalInfo(g);
          <article class="card hover gcard" tabindex="0" (click)="detailId.set(g.id)" (keydown.enter)="detailId.set(g.id)">
            <div class="row"><app-ico [name]="g.icon" [color]="g.color" /><div class="grow" style="min-width:0"><div class="strong trunc">{{ g.name }}</div><div class="xs muted">Hạn {{ store.date(g.deadline) }}</div></div><app-ring [pct]="i.pct" [color]="g.color" [size]="58" /></div>
            <div><div class="row between"><span class="num strong" style="font-size:1.2rem">{{ store.money(i.cur) }}</span><span class="num muted small">/ {{ store.money(g.target) }}</span></div>
              <div class="progress mt-s"><i [style.width.%]="i.pct * 100" [style.background]="g.color"></i></div></div>
            <div class="small">
              @if (i.remaining === 0) { <span class="badge income"><app-icon name="check" [size]="12" />Đã hoàn thành</span> }
              @else { <div class="row between"><span class="muted">Nên góp</span><span class="num strong">{{ store.money(i.recommend) }}/tháng</span></div>
                <div class="row between"><span class="muted">Dự kiến xong</span><span class="num" [class.warn]="!i.onTrack">{{ i.eta ? store.date(i.eta) : 'Chưa có đà góp' }}</span></div> }
            </div>
            <div class="row"><span class="badge" [class.expense]="g.priority === 'high'" [class.warn]="g.priority === 'medium'">Ưu tiên {{ P[g.priority].toLowerCase() }}</span>
              @if (i.remaining > 0 && !i.onTrack) { <span class="badge warn"><app-icon name="info" [size]="12" />{{ i.overdue ? 'Quá hạn' : 'Cần tăng mức góp' }}</span> }
              <span class="grow"></span>
              <button class="btn soft sm" (click)="$event.stopPropagation(); startContrib(g, 'in')"><app-icon name="plus" [size]="14" />Góp</button></div>
          </article>
        }
      </div>
    }
  </div>

  <!-- detail -->
  @if (detail(); as g) {
    @let i = store.goalInfo(g);
    <app-sheet [title]="g.name" variant="drawer" (closed)="detailId.set(null)">
      <div class="col gap-l">
        <div class="center col" style="align-items:center;gap:.5rem"><app-ring [pct]="i.pct" [color]="g.color" [size]="104" />
          <div class="num" style="font-size:1.7rem;font-weight:600">{{ store.money(i.cur) }}</div><div class="muted small">trên mục tiêu {{ store.money(g.target) }}</div></div>
        <div class="grid2">
          <div class="card sunk stat"><div class="k">Còn thiếu</div><div class="v num" style="font-size:1.1rem">{{ store.money(i.remaining) }}</div></div>
          <div class="card sunk stat"><div class="k">Nên góp/tháng</div><div class="v num" style="font-size:1.1rem">{{ i.remaining ? store.money(i.recommend) : '—' }}</div></div>
          <div class="card sunk stat"><div class="k">Đang góp (3 tháng)</div><div class="v num" style="font-size:1.1rem">{{ store.money(i.monthlyPace) }}/tháng</div></div>
          <div class="card sunk stat"><div class="k">Dự kiến hoàn thành</div><div class="v num" style="font-size:1.1rem">{{ i.remaining === 0 ? 'Đã xong' : i.eta ? store.date(i.eta) : '—' }}</div></div>
        </div>
        @if (g.notes) { <p class="muted small">{{ g.notes }}</p> }
        @if (g.contributions.length > 1) { <div><h3 style="margin-bottom:.5rem">Tiến độ tích lũy</h3><app-area [data]="curve()" [height]="170" [color]="g.color" /></div> }
        <div><h3 style="margin-bottom:.35rem">Lịch sử</h3>
          <div class="list">@for (c of history(); track c.id) { <div class="li"><app-ico [name]="c.amount >= 0 ? 'arrowDL' : 'arrowUR'" [color]="c.amount >= 0 ? 'var(--income)' : 'var(--expense)'" size="sm" /><div class="main"><div class="t">{{ c.amount >= 0 ? 'Góp thêm' : 'Rút ra' }}</div><div class="s">{{ store.date(c.date) }}{{ c.note ? ' · ' + c.note : '' }}</div></div><div class="amt num" [class.pos]="c.amount > 0" [class.neg]="c.amount < 0">{{ store.money(c.amount, true) }}</div><button class="btn ghost icon sm" (click)="delContrib(g, c.id)" aria-label="Xóa khoản này"><app-icon name="x" [size]="14" /></button></div> } @empty { <p class="muted small">Chưa có khoản góp nào.</p> }</div></div>
      </div>
      <div foot class="sheet-foot"><button class="btn danger" (click)="removeGoal(g)"><app-icon name="trash" [size]="16" />Xóa</button><span class="grow"></span>
        <button class="btn" (click)="startContrib(g, 'out')" [disabled]="!i.cur">Rút</button><button class="btn" (click)="openForm(g)">Sửa</button><button class="btn primary" (click)="startContrib(g, 'in')">Góp tiền</button></div>
    </app-sheet>
  }

  <!-- contribute -->
  @if (contrib(); as c) {
    <app-sheet [title]="c.mode === 'in' ? 'Góp vào “' + c.goal.name + '”' : 'Rút từ “' + c.goal.name + '”'" (closed)="contrib.set(null)">
      <div class="col">
        <app-seg [options]="modes" [value]="c.mode" (valueChange)="setMode($event)" />
        <div class="field"><label>Số tiền</label><app-money-input [big]="true" [invalid]="cSubmitted() && !(cAmount() > 0)" [value]="cAmount()" (valueChange)="cAmount.set($event)" />
          @if (cSubmitted() && !(cAmount() > 0)) { <span class="err center">Nhập số tiền lớn hơn 0</span> }
          @if (c.mode === 'out' && cAmount() > store.goalInfo(c.goal).cur) { <span class="err center">Không thể rút nhiều hơn số đã tích lũy ({{ store.money(store.goalInfo(c.goal).cur) }})</span> }
          @if (c.mode === 'in') { <div class="chips" style="justify-content:center">@for (p of [500000, 1000000, 5000000]; track p) { <button type="button" class="chip" (click)="cAmount.set(cAmount() + p)">+{{ store.compact(p) }}</button> }
            @if (store.goalInfo(c.goal).recommend > 0) { <button type="button" class="chip on" (click)="cAmount.set(roundTo(store.goalInfo(c.goal).recommend))">Đề xuất {{ store.compact(roundTo(store.goalInfo(c.goal).recommend)) }}</button> }</div> }</div>
        <div class="two"><div class="field"><label>Ngày</label><input aria-label="Ngày" class="input" type="date" [value]="cDate()" (input)="cDate.set($any($event.target).value)" /></div><div class="field"><label>Ghi chú</label><input aria-label="Ghi chú" class="input" [value]="cNote()" (input)="cNote.set($any($event.target).value)" placeholder="Không bắt buộc" /></div></div>
      </div>
      <div foot class="sheet-foot"><button class="btn" (click)="contrib.set(null)">Hủy</button><button class="btn primary" (click)="saveContrib()">{{ c.mode === 'in' ? 'Góp tiền' : 'Rút tiền' }}</button></div>
    </app-sheet>
  }

  <!-- form -->
  @if (form(); as f) {
    <app-sheet [title]="f.id ? 'Sửa mục tiêu' : 'Tạo mục tiêu'" (closed)="form.set(null)">
      <form class="col" (submit)="$event.preventDefault(); save()" novalidate>
        @if (!f.id) { <div class="field"><label>Gợi ý nhanh</label><div class="chips">@for (p of presets; track p.name) { <button type="button" class="chip" [class.on]="f.name === p.name" (click)="patch({ name: p.name, icon: p.icon, color: p.color })"><app-icon [name]="p.icon" [size]="14" />{{ p.name }}</button> }</div></div> }
        <div class="field"><label>Tên mục tiêu</label><input aria-label="Tên mục tiêu" class="input" [class.invalid]="submitted() && !f.name.trim()" [value]="f.name" (input)="patch({ name: $any($event.target).value })" />@if (submitted() && !f.name.trim()) { <span class="err">Nhập tên mục tiêu</span> }</div>
        <div class="field"><label>Số tiền mục tiêu</label><app-money-input [invalid]="submitted() && !(f.target > 0)" [value]="f.target" (valueChange)="patch({ target: $event })" />@if (submitted() && !(f.target > 0)) { <span class="err">Nhập số tiền mục tiêu</span> }</div>
        @if (!f.id) { <div class="field"><label>Đã có sẵn <span class="faint">(không bắt buộc)</span></label><app-money-input [value]="f.initial" (valueChange)="patch({ initial: $event })" /></div> }
        <div class="two"><div class="field"><label>Hạn hoàn thành</label><input aria-label="Hạn hoàn thành" class="input" type="date" [class.invalid]="submitted() && !f.deadline" [value]="f.deadline" (input)="patch({ deadline: $any($event.target).value })" /></div>
          <div class="field"><label>Mức ưu tiên</label><select aria-label="Mức ưu tiên" class="select" [value]="f.priority" (change)="patch({ priority: $any($event.target).value })"><option value="high" [selected]="f.priority === 'high'">Cao</option><option value="medium" [selected]="f.priority === 'medium'">Trung bình</option><option value="low" [selected]="f.priority === 'low'">Thấp</option></select></div></div>
        <div class="field"><label>Tài khoản lưu trữ</label><select aria-label="Tài khoản lưu trữ" class="select" [value]="f.accountId ?? ''" (change)="patch({ accountId: $any($event.target).value || undefined })"><option value="">Không chọn</option>@for (a of store.activeAccounts(); track a.id) { <option [value]="a.id" [selected]="a.id === f.accountId">{{ a.name }}</option> }</select></div>
        <div class="field"><label>Màu</label><div class="chips">@for (c of colors; track c) { <button type="button" class="swatch" [class.on]="f.color === c" [style.background]="c" (click)="patch({ color: c })" [attr.aria-label]="'Màu ' + c"></button> }</div></div>
        <div class="field"><label>Ghi chú</label><textarea aria-label="Ghi chú" class="input" rows="2" [value]="f.notes" (input)="patch({ notes: $any($event.target).value })"></textarea></div>
      </form>
      <div foot class="sheet-foot"><button class="btn" (click)="form.set(null)">Hủy</button><button class="btn primary" (click)="save()">{{ f.id ? 'Lưu' : 'Tạo mục tiêu' }}</button></div>
    </app-sheet>
  }`,
  styles: [`
    .auto-grid.wide { grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); } .gcard { display: flex; flex-direction: column; gap: .9rem; cursor: pointer; }
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: .6rem; } .two { display: grid; grid-template-columns: 1fr 1fr; gap: .75rem; } @media (max-width: 480px) { .two { grid-template-columns: 1fr; } }
    .swatch { width: 30px; height: 30px; border-radius: 50%; border: 3px solid var(--card); box-shadow: 0 0 0 1px var(--border-strong); } .swatch.on { box-shadow: 0 0 0 2px var(--text); }
  `],
})
export class Goals {
  protected store = inject(Store); protected ui = inject(Ui);
  protected P = PRIORITY; protected presets = PRESETS; protected colors = ICON_COLORS;
  protected modes = [{ v: 'in', l: 'Góp thêm' }, { v: 'out', l: 'Rút ra' }];
  protected detailId = signal<string | null>(null); protected form = signal<Form | null>(null); protected submitted = signal(false);
  protected contrib = signal<{ goal: Goal; mode: 'in' | 'out' } | null>(null);
  protected cAmount = signal(0); protected cNote = signal(''); protected cDate = signal(this.store.today()); protected cSubmitted = signal(false);
  protected detail = computed(() => this.store.goals().find(g => g.id === this.detailId()));
  protected sortedGoals = computed(() => { const w = { high: 0, medium: 1, low: 2 }; return [...this.store.goals()].sort((a, b) => w[a.priority] - w[b.priority] || a.deadline.localeCompare(b.deadline)); });
  protected totalSaved = computed(() => this.store.goals().reduce((a, g) => a + this.store.goalCurrent(g), 0));
  protected totalTarget = computed(() => this.store.goals().reduce((a, g) => a + g.target, 0));
  protected history = computed(() => [...(this.detail()?.contributions ?? [])].sort((a, b) => b.date.localeCompare(a.date)));
  protected curve = computed(() => { let run = 0; return [...(this.detail()?.contributions ?? [])].sort((a, b) => a.date.localeCompare(b.date)).map(c => ({ label: c.date.slice(8) + '/' + c.date.slice(5, 7), v: (run += c.amount) })); });
  roundTo = (n: number) => Math.ceil(n / 100_000) * 100_000;

  openForm(g?: Goal) {
    this.submitted.set(false);
    this.form.set(g ? { id: g.id, name: g.name, target: g.target, deadline: g.deadline, priority: g.priority, accountId: g.accountId, icon: g.icon, color: g.color, notes: g.notes, initial: 0 }
      : { name: '', target: 0, deadline: addMonths(this.store.today(), 12), priority: 'medium', icon: 'target', color: '#3f9b86', notes: '', initial: 0 });
  }
  patch(p: Partial<Form>) { this.form.update(f => (f ? { ...f, ...p } : f)); }
  save() {
    const f = this.form(); if (!f) return; this.submitted.set(true); if (!f.name.trim() || !(f.target > 0) || !f.deadline) return;
    if (f.id) { const { id, initial: _i, ...rest } = f; this.store.updateGoal(id, { ...rest, name: f.name.trim() }); this.ui.toast('Đã cập nhật mục tiêu'); }
    else { const { id: _id, ...rest } = f; this.store.addGoal({ ...rest, name: f.name.trim() }); this.ui.toast('Đã tạo mục tiêu'); }
    this.form.set(null);
  }
  startContrib(g: Goal, mode: 'in' | 'out') { this.cAmount.set(0); this.cNote.set(''); this.cDate.set(this.store.today()); this.cSubmitted.set(false); this.contrib.set({ goal: g, mode }); }
  setMode(m: string) { this.contrib.update(c => (c ? { ...c, mode: m as 'in' | 'out' } : c)); }
  saveContrib() {
    const c = this.contrib(); if (!c) return; this.cSubmitted.set(true); const amt = this.cAmount();
    if (!(amt > 0) || (c.mode === 'out' && amt > this.store.goalInfo(c.goal).cur)) return;
    this.store.contribute(c.goal.id, c.mode === 'in' ? amt : -amt, this.cNote().trim(), this.cDate());
    this.ui.toast(c.mode === 'in' ? `Đã góp ${this.store.money(amt)} vào “${c.goal.name}”` : `Đã rút ${this.store.money(amt)}`); this.contrib.set(null);
  }
  delContrib(g: Goal, id: string) { this.store.updateGoal(g.id, { contributions: g.contributions.filter(c => c.id !== id) }); this.ui.toast('Đã xóa khoản này'); }
  async removeGoal(g: Goal) { if (await this.ui.confirm('Xóa mục tiêu?', `“${g.name}” và lịch sử góp sẽ bị xóa.`, 'Xóa', true)) { this.detailId.set(null); this.store.deleteGoal(g.id); } }
}
