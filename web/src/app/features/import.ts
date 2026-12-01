import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { defaultCategories } from '../core/seed';
import { Store } from '../core/store';
import { Ui } from '../core/ui';
import { download, parseCsv, toCsv } from '../core/util';
import { Icon } from '../shared/icon';
import { Sheet } from '../shared/ui';

type Field = 'date' | 'amount' | 'debit' | 'credit' | 'desc' | 'merchant' | 'category';
const FIELD_LABEL: Record<Field, string> = { date: 'Ngày', amount: 'Số tiền (có dấu)', debit: 'Ghi nợ / Chi', credit: 'Ghi có / Thu', desc: 'Nội dung', merchant: 'Đối tác', category: 'Danh mục' };
const HINTS: Record<Field, RegExp> = {
  date: /ngày|date|time|thời gian/i, amount: /^(số tiền|amount|giá trị|value|số tiền gd)$/i, debit: /nợ|debit|chi|rút|withdraw/i, credit: /có|credit|thu|nạp|deposit/i,
  desc: /nội dung|mô tả|diễn giải|description|detail|memo|note|ghi chú/i, merchant: /đối tác|merchant|payee|người nhận|beneficiary/i, category: /danh mục|category|loại/i,
};
const KEYWORDS: [RegExp, string][] = [
  [/grab|be |gojek|taxi/i, 'ride'], [/xăng|petrolimex|shell/i, 'fuel'], [/shopee|lazada|tiki|uniqlo|zara/i, 'shopping'], [/highlands|coffee|cà phê|phúc long|cộng/i, 'coffee'],
  [/winmart|bách hóa|co\.?op|siêu thị|big c|lotte mart/i, 'groceries'], [/evn|điện|nước/i, 'electricity'], [/netflix|spotify|youtube|icloud/i, 'subscription'],
  [/fpt|viettel|vnpt|mobifone|internet/i, 'internet'], [/lương|salary/i, 'salary'], [/thưởng|bonus/i, 'bonus'], [/lãi|interest/i, 'interest'], [/cgv|lotte cinema|phim/i, 'entertainment'],
  [/nhà thuốc|long châu|bệnh viện|phòng khám/i, 'health'], [/học phí|ielts|udemy|coursera/i, 'education'], [/nhà hàng|quán|cơm|phở|bún|lẩu|buffet/i, 'dining'],
];

interface Row { n: number; date: string; amount: number; type: 'income' | 'expense'; desc: string; merchant: string; categoryId: string; errors: string[]; dup: boolean; include: boolean; }

function parseDate(s: string, order: 'dmy' | 'mdy'): string {
  s = s.trim().slice(0, 19); let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  let y: number, mo: number, d: number;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else { m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/); if (!m) return ''; const a = +m[1], b = +m[2]; y = +m[3]; if (y < 100) y += 2000; [d, mo] = order === 'dmy' ? [a, b] : [b, a]; }
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
function parseNum(raw: string): number | null {
  let s = (raw ?? '').trim(); if (!s) return null; let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); } if (s.startsWith('-') || s.startsWith('−')) { neg = true; s = s.slice(1); }
  s = s.replace(/[^\d.,]/g, ''); if (!s) return null;
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  if (lc >= 0 && ld >= 0) { const dec = Math.max(lc, ld); s = s.slice(0, dec).replace(/[.,]/g, '') + '.' + s.slice(dec + 1); }
  else if (lc >= 0 || ld >= 0) { const sep = lc >= 0 ? ',' : '.'; const parts = s.split(sep); if (parts.length > 2 || parts[parts.length - 1].length === 3) s = parts.join(''); else s = parts.join('.'); }
  const v = parseFloat(s); return Number.isFinite(v) ? (neg ? -v : v) : null;
}

@Component({
  selector: 'app-import-wizard',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet, Icon],
  template: `
  <app-sheet title="Nhập giao dịch" variant="wide" (closed)="ui.importOpen.set(false)">
    <div class="steps"><span [class.on]="step() >= 1">1. Chọn tệp</span><i></i><span [class.on]="step() >= 2">2. Ghép cột</span><i></i><span [class.on]="step() >= 3">3. Kiểm tra & nhập</span></div>

    @if (step() === 1) {
      <label class="drop" [class.over]="over()" (dragover)="$event.preventDefault(); over.set(true)" (dragleave)="over.set(false)" (drop)="onDrop($event)">
        <app-icon name="upload" [size]="28" />
        <div class="strong">Kéo thả tệp vào đây hoặc bấm để chọn</div>
        <div class="small muted">Hỗ trợ CSV / TSV xuất từ ngân hàng hoặc ví điện tử. Với Excel: Lưu thành → CSV (UTF-8).</div>
        <input type="file" accept=".csv,.tsv,.txt,text/csv" (change)="onFile($event)" hidden />
      </label>
      @if (error()) { <p class="err" style="margin-top:.6rem">{{ error() }}</p> }
      <div class="row between" style="margin-top:1rem"><span class="small muted">Chưa có tệp? Tải tệp mẫu để xem định dạng.</span><button class="btn sm" (click)="sample()"><app-icon name="download" [size]="14" />Tệp mẫu</button></div>
    }

    @if (step() === 2) {
      <div class="row between wrap"><div><strong>{{ fileName() }}</strong>&ngsp;<span class="muted small">· {{ dataRows().length }} dòng dữ liệu</span></div>
        <label class="row small gap-s"><input type="checkbox" [checked]="hasHeader()" (change)="hasHeader.set(!hasHeader()); autoMap()" />Dòng đầu là tiêu đề</label></div>
      <div class="two" style="margin-top:1rem">
        @for (f of fields; track f) {
          <div class="field"><label>{{ FL[f] }} @if (f === 'date') { <span class="err">*</span> }</label>
            <select class="select" [value]="map()[f]" (change)="setMap(f, +$any($event.target).value)"><option value="-1">— Không dùng —</option>@for (h of headers(); track $index) { <option [value]="$index" [selected]="map()[f] === $index">{{ h }}</option> }</select></div>
        }
        <div class="field"><label>Nhập vào tài khoản <span class="err">*</span></label><select class="select" [value]="accountId()" (change)="accountId.set($any($event.target).value)">@for (a of store.activeAccounts(); track a.id) { <option [value]="a.id">{{ a.name }}</option> }</select></div>
        <div class="field"><label>Định dạng ngày</label><select aria-label="Định dạng ngày" class="select" [value]="order()" (change)="order.set($any($event.target).value)"><option value="dmy">Ngày/Tháng/Năm</option><option value="mdy">Tháng/Ngày/Năm</option></select></div>
      </div>
      <p class="xs muted" style="margin-top:.75rem">Dùng <b>Số tiền</b> (âm = chi, dương = thu) <em>hoặc</em> cặp <b>Ghi nợ / Ghi có</b>. Ngày ở định dạng năm-tháng-ngày được nhận diện tự động.</p>
      <div class="prev"><table><thead><tr>@for (h of headers(); track $index) { <th>{{ h }}</th> }</tr></thead><tbody>@for (r of dataRows().slice(0, 4); track $index) { <tr>@for (c of r; track $index) { <td>{{ c }}</td> }</tr> }</tbody></table></div>
    }

    @if (step() === 3) {
      <div class="sumbar">
        <span class="badge income">{{ okCount() }} sẵn sàng</span>
        @if (dupCount()) { <span class="badge warn">{{ dupCount() }} nghi trùng</span> }
        @if (errCount()) { <span class="badge expense">{{ errCount() }} lỗi</span> }
        <span class="grow"></span>
        <button class="btn ghost sm" (click)="skipDups()">Bỏ qua các dòng trùng</button>
      </div>
      <div class="rows">
        @for (r of rows().slice(0, 200); track r.n) {
          <div class="rrow" [class.bad]="r.errors.length">
            <input type="checkbox" [checked]="r.include" [disabled]="r.errors.length > 0" (change)="toggle(r.n)" [attr.aria-label]="'Nhập dòng ' + r.n" />
            <div class="main"><div class="t trunc">{{ r.desc || r.merchant || '(không có nội dung)' }}</div><div class="s">{{ r.date ? store.date(r.date) : '—' }} @if (r.dup) { · <span class="warn">Có thể trùng giao dịch đã có</span> } @for (e of r.errors; track e) { · <span class="neg">{{ e }}</span> }</div></div>
            <select class="select sm" style="width:150px" [value]="r.categoryId" (change)="setCat(r.n, $any($event.target).value)" [attr.aria-label]="'Danh mục dòng ' + r.n"><option value="">Chưa phân loại</option>@for (c of catsFor(r.type); track c.id) { <option [value]="c.id" [selected]="c.id === r.categoryId">{{ c.name }}</option> }</select>
            <div class="num strong" [class.pos]="r.type === 'income'" [class.neg]="r.type === 'expense'" style="min-width:92px;text-align:right">{{ r.type === 'income' ? '+' : '−' }}{{ store.money(r.amount) }}</div>
          </div>
        }
        @if (rows().length > 200) { <p class="xs muted center" style="padding:.5rem">Hiển thị 200 dòng đầu — tất cả {{ rows().length }} dòng đều được xử lý.</p> }
      </div>
    }

    <div foot class="sheet-foot">
      @if (step() > 1) { <button class="btn" (click)="step.set(step() - 1)">Quay lại</button> }
      <span class="grow"></span>
      @if (step() === 2) { <button class="btn primary" (click)="toReview()" [disabled]="map().date < 0 || (map().amount < 0 && map().debit < 0 && map().credit < 0)">Tiếp tục</button> }
      @if (step() === 3) { <button class="btn primary" (click)="confirm()" [disabled]="!okCount()">Nhập {{ okCount() }} giao dịch</button> }
    </div>
  </app-sheet>`,
  styles: [`
    .steps { display: flex; align-items: center; gap: .6rem; font-size: .8rem; color: var(--text-3); margin-bottom: 1.1rem; } .steps i { flex: 0 0 24px; height: 1px; background: var(--border-strong); } .steps .on { color: var(--accent-text); font-weight: 600; }
    .drop { display: flex; flex-direction: column; align-items: center; gap: .4rem; text-align: center; padding: 2.2rem 1rem; border: 1.5px dashed var(--border-strong); border-radius: 18px; cursor: pointer; background: var(--card-2); color: var(--text-2); transition: all 150ms; }
    .drop:hover, .drop.over { border-color: var(--accent); background: var(--accent-soft); color: var(--accent-text); }
    .two { display: grid; grid-template-columns: 1fr 1fr; gap: .75rem; } @media (max-width: 560px) { .two { grid-template-columns: 1fr; } }
    .prev { overflow-x: auto; margin-top: 1rem; border: 1px solid var(--border); border-radius: 14px; } table { border-collapse: collapse; width: 100%; font-size: .78rem; } th, td { padding: .4rem .6rem; text-align: left; white-space: nowrap; border-bottom: 1px solid var(--border); max-width: 220px; overflow: hidden; text-overflow: ellipsis; } th { background: var(--card-2); font-weight: 600; }
    .sumbar { display: flex; gap: .5rem; align-items: center; flex-wrap: wrap; margin-bottom: .75rem; }
    .rows { border: 1px solid var(--border); border-radius: 14px; overflow: hidden; } .rrow { display: flex; align-items: center; gap: .7rem; padding: .55rem .75rem; border-bottom: 1px solid var(--border); } .rrow:last-child { border-bottom: 0; } .rrow.bad { background: var(--expense-soft); }
    .rrow .main { flex: 1; min-width: 0; } .rrow .t { font-weight: 500; } .rrow .s { font-size: .75rem; color: var(--text-2); }
    @media (max-width: 640px) { .rrow { flex-wrap: wrap; } .rrow select { width: 100% !important; order: 5; } }
  `],
})
export class ImportWizard {
  protected store = inject(Store); protected ui = inject(Ui); private router = inject(Router);
  protected FL = FIELD_LABEL; protected fields: Field[] = ['date', 'amount', 'debit', 'credit', 'desc', 'merchant', 'category'];
  protected busy = signal(false);
  protected step = signal(1); protected over = signal(false); protected error = signal(''); protected fileName = signal('');
  private raw = signal<string[][]>([]);
  protected hasHeader = signal(true);
  protected map = signal<Record<Field, number>>({ date: -1, amount: -1, debit: -1, credit: -1, desc: -1, merchant: -1, category: -1 });
  protected accountId = signal(this.store.activeAccounts().find(a => a.type === 'bank')?.id ?? this.store.activeAccounts()[0]?.id ?? '');
  protected order = signal<'dmy' | 'mdy'>('dmy');
  protected headers = computed(() => { const r = this.raw(); if (!r.length) return []; return this.hasHeader() ? r[0].map((h, i) => h.trim() || `Cột ${i + 1}`) : r[0].map((_, i) => `Cột ${i + 1}`); });
  protected dataRows = computed(() => (this.hasHeader() ? this.raw().slice(1) : this.raw()));
  protected rows = signal<Row[]>([]);
  protected okCount = computed(() => this.rows().filter(r => r.include && !r.errors.length).length);
  protected dupCount = computed(() => this.rows().filter(r => r.dup).length);
  protected errCount = computed(() => this.rows().filter(r => r.errors.length).length);
  catsFor = (t: 'income' | 'expense') => this.store.categories().filter(c => c.kind === t && !c.hidden);

  onDrop(e: DragEvent) { e.preventDefault(); this.over.set(false); const f = e.dataTransfer?.files?.[0]; if (f) this.read(f); }
  onFile(e: Event) { const f = (e.target as HTMLInputElement).files?.[0]; if (f) this.read(f); }
  private read(f: File) {
    this.error.set('');
    if (/\.xlsx?$/i.test(f.name)) { this.error.set('Tệp Excel chưa được đọc trực tiếp: hãy mở trong Excel và chọn Lưu thành → CSV UTF-8, rồi chọn lại.'); return; }
    if (f.size > 5_000_000) { this.error.set('Tệp quá lớn (tối đa 5MB).'); return; }
    const r = new FileReader();
    r.onload = () => {
      const rows = parseCsv(String(r.result));
      if (rows.length < 2) { this.error.set('Không đọc được dữ liệu. Tệp cần có ít nhất 1 dòng tiêu đề và 1 dòng giao dịch.'); return; }
      this.fileName.set(f.name); this.raw.set(rows); this.hasHeader.set(true); this.autoMap(); this.step.set(2);
    };
    r.onerror = () => this.error.set('Không thể đọc tệp.'); r.readAsText(f, 'utf-8');
  }
  autoMap() {
    const m: Record<Field, number> = { date: -1, amount: -1, debit: -1, credit: -1, desc: -1, merchant: -1, category: -1 };
    if (this.hasHeader()) { this.headers().forEach((h, i) => { for (const f of this.fields) if (m[f] < 0 && HINTS[f].test(h) && !Object.values(m).includes(i)) m[f] = i; }); }
    else { m.date = 0; m.amount = 1; m.desc = 2; }
    // guess d/m vs m/d from data
    const di = m.date; if (di >= 0) { const sample = this.dataRows().slice(0, 50).map(r => r[di] ?? ''); if (sample.some(s => /^\d{1,2}[/.-](1[3-9]|2\d|3[01])[/.-]/.test(s))) this.order.set('mdy'); }
    this.map.set(m);
  }
  setMap(f: Field, i: number) { this.map.update(m => ({ ...m, [f]: i })); }

  async toReview() {
    const m = this.map(); const out: Row[] = []; const acc = this.accountId();
    this.dataRows().forEach((r, idx) => {
      const g = (i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');
      const errors: string[] = []; const date = parseDate(g(m.date), this.order()); if (!date) errors.push('Ngày không hợp lệ');
      let amt: number | null = null; let type: 'income' | 'expense' = 'expense';
      if (m.amount >= 0) { amt = parseNum(g(m.amount)); if (amt !== null) { type = amt < 0 ? 'expense' : 'income'; amt = Math.abs(amt); } }
      else { const d = parseNum(g(m.debit)), c = parseNum(g(m.credit)); if (c && Math.abs(c) > 0) { amt = Math.abs(c); type = 'income'; } else if (d && Math.abs(d) > 0) { amt = Math.abs(d); type = 'expense'; } }
      if (amt === null || !(amt > 0)) errors.push('Số tiền không hợp lệ');
      const desc = g(m.desc), merchant = g(m.merchant);
      let categoryId = '';
      const cn = g(m.category).toLowerCase(); if (cn) categoryId = this.store.categories().find(c => c.name.toLowerCase() === cn && c.kind === type)?.id ?? '';
      if (!categoryId) categoryId = this.suggest(`${merchant} ${desc}`, type);
      const dup = false;
      out.push({ n: idx + 1, date, amount: amt ?? 0, type, desc, merchant, categoryId, errors, dup, include: !errors.length && !dup });
    });
    // duplicates: compare against what the server already holds for this account in the file's date range
    const dates = out.filter(r => !r.errors.length).map(r => r.date).sort();
    if (dates.length) {
      const ex = await this.store.txnAll({ accountId: acc, from: dates[0], to: dates[dates.length - 1] });
      const keys = new Set(ex.filter(t => t.accountId === acc).map(t => `${t.date}|${t.amount}|${t.type}`));
      out.forEach(r => { if (!r.errors.length && keys.has(`${r.date}|${r.amount}|${r.type}`)) { r.dup = true; r.include = false; } });
    }
    this.rows.set(out); this.step.set(3);
  }
  private suggest(text: string, type: 'income' | 'expense'): string {
    const t = text.toLowerCase().trim(); if (!t) return '';
    const known = this.store.categoryForText(t, type); if (known) return known;
    for (const [re, slug] of KEYWORDS) {
      if (!re.test(t)) continue;
      const def = defaultCategories().find(c => c.id === slug); const hit = def && this.store.categories().find(c => c.kind === type && c.name === def.name && !!c.parentId === !!def.parentId);
      if (hit) return hit.id;
    }
    return '';
  }
  toggle(n: number) { this.rows.update(rs => rs.map(r => (r.n === n ? { ...r, include: !r.include } : r))); }
  setCat(n: number, id: string) { this.rows.update(rs => rs.map(r => (r.n === n ? { ...r, categoryId: id } : r))); }
  skipDups() { this.rows.update(rs => rs.map(r => (r.dup ? { ...r, include: false } : r))); }
  confirm() {
    const list = this.rows().filter(r => r.include && !r.errors.length).map(r => ({ type: r.type, amount: r.amount, categoryId: r.categoryId || undefined, accountId: this.accountId(), date: r.date, time: '00:00', note: r.desc, merchant: r.merchant, tags: ['đã-nhập'] }));
    this.busy.set(true);
    this.store.importTxns(list).then(r => {
      this.busy.set(false); this.ui.importOpen.set(false);
      this.ui.toast(r.imported ? `Đã nhập ${r.imported} giao dịch${r.errors.length ? `, ${r.errors.length} dòng lỗi` : ''}` : (r.errors[0] ?? 'Không nhập được giao dịch nào'), { kind: r.imported ? 'ok' : 'err' });
      if (r.imported) void this.router.navigate(['/transactions'], { queryParams: { tag: 'đã-nhập' } });
    });
  }
  sample() {
    const t = this.store.today();
    download('mau-nhap-giao-dich.csv', toCsv([['Ngày', 'Nội dung', 'Ghi nợ', 'Ghi có'], [t.split('-').reverse().join('/'), 'Cà phê Highlands', '65000', ''], [t.split('-').reverse().join('/'), 'Lương tháng', '', '38000000'], [t.split('-').reverse().join('/'), 'Grab đi làm', '48000', '']]), 'text/csv');
  }
}
