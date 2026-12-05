import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { Api, errMsg } from '../core/api';
import { SessionDto } from '../core/api-types';
import { Auth } from '../core/auth';
import { Category } from '../core/models';
import { DEFAULT_WIDGETS, ICON_COLORS } from '../core/seed';
import { Store } from '../core/store';
import { Ui } from '../core/ui';
import { download, toCsv } from '../core/util';
import { ICON_NAMES, Icon } from '../shared/icon';
import { Ico, MoneyInput, Seg, Sheet } from '../shared/ui';

const ACCENTS = [{ v: 'teal', c: '#0b7f74', l: 'Xanh ngọc (mặc định)' }, { v: 'indigo', c: '#4a56e2', l: 'Chàm' }, { v: 'violet', c: '#7452e0', l: 'Tím' }, { v: 'rose', c: '#c2417a', l: 'Hồng' }];
type CatForm = Omit<Category, 'id'> & { id?: string; budget: number };

@Component({
  selector: 'app-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, Ico, Seg, Sheet, MoneyInput],
  template: `
  <div class="page">
    <div class="page-head"><div><h1>Cài đặt</h1><p class="sub">Hồ sơ, định dạng tài chính, giao diện, danh mục và dữ liệu.</p></div></div>
    <div class="chips scroll-m"><app-seg [options]="tabs" [(value)]="tab" /></div>

    @switch (tab()) {
      @case ('profile') {
        <div class="grid12">
          <section class="card s6">
            <div class="card-head"><h2>Hồ sơ</h2></div>
            <div class="col">
              <div class="row"><span class="avatar" style="width:56px;height:56px;font-size:1.1rem">{{ initials() }}</span><div><div class="strong">{{ store.settings().name }}</div><div class="xs muted">Ảnh đại diện hiển thị chữ cái đầu của tên</div></div></div>
              <div class="field"><label>Họ và tên</label><input aria-label="Họ và tên" class="input" [class.invalid]="!nameOk()" [value]="name()" (input)="name.set($any($event.target).value)" />@if (!nameOk()) { <span class="err">Nhập họ tên</span> }</div>
              <div class="field"><label>Email</label><input aria-label="Email" class="input" type="email" readonly aria-readonly="true" [class.invalid]="!emailOk()" [value]="email()" (input)="email.set($any($event.target).value)" />@if (!emailOk()) { <span class="err">Email chưa hợp lệ</span> }</div>
              <button class="btn primary" style="align-self:flex-start" [disabled]="!nameOk()" (click)="saveProfile()">Lưu hồ sơ</button>
            </div>
          </section>
          <section class="card s6">
            <div class="card-head"><h2>Mật khẩu</h2></div>
            <form class="col" (submit)="$event.preventDefault(); savePw()" novalidate>
              <div class="field"><label>Mật khẩu hiện tại</label><input aria-label="Mật khẩu hiện tại" class="input" type="password" autocomplete="current-password" [value]="pw0()" (input)="pw0.set($any($event.target).value)" /></div>
              <div class="field"><label>Mật khẩu mới</label><input aria-label="Mật khẩu mới" class="input" type="password" autocomplete="new-password" [class.invalid]="pwTried() && pw1().length < 8" [value]="pw1()" (input)="pw1.set($any($event.target).value)" /><span class="xs" [class.err]="pwTried() && pw1().length < 8" [class.muted]="!(pwTried() && pw1().length < 8)">Tối thiểu 8 ký tự</span></div>
              <div class="field"><label>Nhập lại mật khẩu mới</label><input aria-label="Nhập lại mật khẩu mới" class="input" type="password" autocomplete="new-password" [class.invalid]="pwTried() && pw1() !== pw2()" [value]="pw2()" (input)="pw2.set($any($event.target).value)" />@if (pwTried() && pw1() !== pw2()) { <span class="err">Mật khẩu nhập lại không khớp</span> }</div>
              <button class="btn" style="align-self:flex-start" type="submit">Đổi mật khẩu</button>
              <p class="xs muted">Bản demo chưa kết nối máy chủ xác thực: thao tác này chỉ mô phỏng giao diện.</p>
            </form>
          </section>
        </div>
      }
      @case ('financial') {
        <section class="card" style="max-width:680px">
          <div class="card-head"><h2>Định dạng tài chính</h2></div>
          <div class="col">
            <div class="two">
              <div class="field"><label>Tiền tệ chính</label><select aria-label="Tiền tệ chính" class="select" [value]="s().currency" (change)="store.patchSettings({ currency: $any($event.target).value })"><option value="VND" [selected]="s().currency === 'VND'">VND — Đồng Việt Nam</option><option value="USD" [selected]="s().currency === 'USD'">USD — Đô la Mỹ</option><option value="EUR" [selected]="s().currency === 'EUR'">EUR — Euro</option><option value="JPY" [selected]="s().currency === 'JPY'">JPY — Yên Nhật</option></select></div>
              <div class="field"><label>Định dạng số</label><select aria-label="Định dạng số" class="select" [value]="s().locale" (change)="store.patchSettings({ locale: $any($event.target).value })"><option value="vi-VN" [selected]="s().locale === 'vi-VN'">1.234.567,89</option><option value="en-US" [selected]="s().locale === 'en-US'">1,234,567.89</option></select></div>
              <div class="field"><label>Định dạng ngày</label><select aria-label="Định dạng ngày" class="select" [value]="s().dateFormat" (change)="store.patchSettings({ dateFormat: $any($event.target).value })"><option value="dd/MM/yyyy" [selected]="s().dateFormat === 'dd/MM/yyyy'">31/12/2026</option><option value="MM/dd/yyyy" [selected]="s().dateFormat === 'MM/dd/yyyy'">12/31/2026</option><option value="yyyy-MM-dd" [selected]="s().dateFormat === 'yyyy-MM-dd'">2026-12-31</option></select></div>
              <div class="field"><label>Tháng tài chính bắt đầu từ ngày</label><select aria-label="Tháng tài chính bắt đầu từ ngày" class="select" [value]="s().monthStartDay" (change)="store.patchSettings({ monthStartDay: +$any($event.target).value })">@for (d of days; track d) { <option [value]="d" [selected]="d === s().monthStartDay">Ngày {{ d }}</option> }</select></div>
              <div class="field"><label>Múi giờ</label><select aria-label="Múi giờ" class="select" [value]="s().timezone" (change)="store.patchSettings({ timezone: $any($event.target).value })">@for (z of zones; track z) { <option [value]="z" [selected]="z === s().timezone">{{ z }}</option> }</select></div>
            </div>
            <div class="card sunk small"><span class="muted">Xem trước:</span>&ngsp;<span class="num strong">{{ store.money(1234567) }}</span> · <span class="num">{{ store.date(store.today()) }}</span> · Tháng này: {{ store.date(store.thisMonth().from) }} – {{ store.date(store.thisMonth().to) }}</div>
            <p class="xs muted">Đổi tiền tệ chỉ thay cách hiển thị; số liệu hiện có không được quy đổi tỷ giá.</p>
          </div>
        </section>
      }
      @case ('appearance') {
        <div class="grid12">
          <section class="card s6">
            <div class="card-head"><h2>Giao diện</h2></div>
            <div class="col">
              <div class="themes">@for (t of themes; track t.v) { <button class="theme" [class.on]="s().theme === t.v" (click)="store.patchSettings({ theme: t.v })" [attr.aria-pressed]="s().theme === t.v"><span class="prev" [attr.data-mode]="t.v"><i></i><i></i><i></i></span><span class="row gap-s small"><app-icon [name]="t.icon" [size]="14" />{{ t.l }}</span></button> }</div>
              <div class="field"><label>Màu nhấn</label><div class="chips">@for (a of accents; track a.v) { <button class="swatch" [class.on]="s().accent === a.v" [style.background]="a.c" (click)="store.patchSettings({ accent: a.v })" [attr.aria-label]="a.l" [attr.data-tip]="a.l"></button> }</div></div>
            </div>
          </section>
          <section class="card s6">
            <div class="card-head"><h2>Bố cục</h2></div>
            <div class="col">
              <label class="row between"><span><span class="strong">Thu gọn thanh bên</span><br /><span class="xs muted">Chỉ hiện biểu tượng trên máy tính</span></span><input type="checkbox" [checked]="s().sidebarCollapsed" (change)="store.patchSettings({ sidebarCollapsed: !s().sidebarCollapsed })" /></label>
              <label class="row between"><span><span class="strong">Ẩn số dư</span><br /><span class="xs muted">Che số tiền khi cần riêng tư</span></span><input type="checkbox" [checked]="s().hideBalances" (change)="store.patchSettings({ hideBalances: !s().hideBalances })" /></label>
              <button class="btn" style="align-self:flex-start" (click)="store.patchSettings({ widgets: widgetsDefault })">Khôi phục bố cục Tổng quan</button>
            </div>
          </section>
        </div>
      }
      @case ('categories') {
        <section class="card">
          <div class="card-head"><div><h2>Danh mục</h2><div class="sub">Tạo danh mục, danh mục con, ngân sách riêng cho từng danh mục</div></div><button class="btn primary sm" (click)="openCat()"><app-icon name="plus" [size]="14" />Thêm danh mục</button></div>
          <app-seg [options]="kinds" [(value)]="catKind" />
          <div class="list" style="margin-top:.75rem">
            @for (c of topCats(); track c.id) {
              <div class="cgroup" data-scope="top" [attr.data-id]="c.id" [class.dragging]="drag()?.id === c.id" [class.drop-before]="drop()?.id === c.id && !drop()!.after" [class.drop-after]="drop()?.id === c.id && drop()!.after">
                <div class="li click" (click)="openCat(c)" tabindex="0" (keydown.enter)="openCat(c)" [style.opacity]="c.hidden ? .55 : 1">
                  <span class="grip" role="button" tabindex="0" title="Kéo để sắp xếp" [attr.aria-label]="'Sắp xếp ' + c.name + ' (mũi tên lên/xuống)'" (click)="$event.stopPropagation()" (keydown.enter)="$event.stopPropagation()" (pointerdown)="dragStart($event, c)" (pointermove)="dragMove($event)" (pointerup)="dragEnd($event)" (pointercancel)="dragCancel()" (keydown.arrowUp)="$event.preventDefault(); store.moveCategory(c.id, -1)" (keydown.arrowDown)="$event.preventDefault(); store.moveCategory(c.id, 1)"><app-icon name="menu" [size]="18" /></span>
                  @if (store.childrenOf(c.id).length) { <button class="btn ghost sm icon fold" (click)="$event.stopPropagation(); toggleFold(c.id)" [attr.aria-expanded]="!folded().has(c.id)" [attr.aria-label]="(folded().has(c.id) ? 'Mở ' : 'Thu gọn ') + c.name"><app-icon [name]="folded().has(c.id) ? 'chevR' : 'chevD'" [size]="16" /></button> } @else { <span class="fold-gap"></span> }
                  <app-ico [name]="c.icon" [color]="c.color" size="sm" /><div class="main"><div class="t">{{ c.name }}</div><div class="s">{{ store.childrenOf(c.id).length }} danh mục con{{ store.categoryBudget(c.id) ? ' · NS ' + store.compact(store.categoryBudget(c.id)) + '/tháng' : '' }}</div></div>
                  @if (c.hidden) { <span class="badge">Đã ẩn</span> } @if (c.isDefault) { <span class="badge hide-m">Mặc định</span> }
                  <button class="btn ghost sm" (click)="$event.stopPropagation(); openCat(undefined, c.id)"><app-icon name="plus" [size]="14" />Con</button>
                </div>
                @if (!folded().has(c.id)) {
                  @for (k of store.childrenOf(c.id); track k.id) {
                    <div class="li click sub" [attr.data-scope]="c.id" [attr.data-id]="k.id" [class.dragging]="drag()?.id === k.id" [class.drop-before]="drop()?.id === k.id && !drop()!.after" [class.drop-after]="drop()?.id === k.id && drop()!.after" (click)="openCat(k)" tabindex="0" (keydown.enter)="openCat(k)" [style.opacity]="k.hidden ? .55 : 1">
                      <span class="grip" role="button" tabindex="0" title="Kéo để sắp xếp" [attr.aria-label]="'Sắp xếp ' + k.name + ' (mũi tên lên/xuống)'" (click)="$event.stopPropagation()" (keydown.enter)="$event.stopPropagation()" (pointerdown)="dragStart($event, k)" (pointermove)="dragMove($event)" (pointerup)="dragEnd($event)" (pointercancel)="dragCancel()" (keydown.arrowUp)="$event.preventDefault(); store.moveCategory(k.id, -1)" (keydown.arrowDown)="$event.preventDefault(); store.moveCategory(k.id, 1)"><app-icon name="menu" [size]="18" /></span>
                      <app-ico [name]="k.icon" [color]="k.color" size="sm" /><div class="main"><div class="t">{{ k.name }}</div>@if (store.categoryBudget(k.id)) { <div class="s">NS {{ store.compact(store.categoryBudget(k.id)) }}/tháng</div> }</div>@if (k.hidden) { <span class="badge">Đã ẩn</span> }
                    </div>
                  }
                }
              </div>
            }
          </div>
        </section>
      }
      @case ('data') {
        <div class="grid12">
          <section class="card s6">
            <div class="card-head"><h2>Nhập & xuất</h2></div>
            <div class="col">
              <button class="btn" (click)="ui.importOpen.set(true)"><app-icon name="upload" [size]="16" />Nhập giao dịch từ CSV</button>
              <button class="btn" (click)="exportTx()"><app-icon name="download" [size]="16" />Xuất toàn bộ giao dịch (CSV)</button>
              <button class="btn" (click)="exportAcc()"><app-icon name="download" [size]="16" />Xuất danh sách tài khoản (CSV)</button>
              <hr class="divider" />
              <button class="btn" (click)="backup()"><app-icon name="download" [size]="16" />Sao lưu toàn bộ dữ liệu (JSON)</button>
              <label class="btn" style="cursor:pointer"><app-icon name="upload" [size]="16" />Khôi phục từ bản sao lưu<input type="file" accept="application/json,.json" hidden (change)="restoreFile($event)" /></label>
              <p class="xs muted">Dữ liệu được lưu trong trình duyệt này. Hãy sao lưu định kỳ.</p>
            </div>
          </section>
          <section class="card s6">
            <div class="card-head"><h2>Dữ liệu mẫu</h2></div>
            <div class="col">
              <button class="btn" (click)="resetSample()"><app-icon name="history" [size]="16" />Nạp lại dữ liệu mẫu</button>
              <button class="btn danger" (click)="clearAll()"><app-icon name="trash" [size]="16" />Xóa toàn bộ dữ liệu</button>
            </div>
          </section>
          <section class="card s12">
            <div class="card-head"><div><h2>Nhật ký thay đổi</h2><div class="sub">20 thao tác gần nhất trên dữ liệu quan trọng</div></div></div>
            <div class="list">@for (a of store.audit().slice(0, 20); track a.id) { <div class="li" style="min-height:44px"><span class="badge">{{ a.entity }}</span><div class="main"><div class="t" style="font-weight:400">{{ a.action }} · <span class="muted">{{ a.summary }}</span></div></div><span class="xs muted num">{{ localStamp(a.at) }}</span></div> } @empty { <p class="muted small">Chưa có thay đổi nào trong phiên này.</p> }</div>
          </section>
        </div>
      }
      @case ('security') {
        <div class="grid12">
          <section class="card s6">
            <div class="card-head"><h2>Bảo mật tài khoản</h2></div>
            <div class="col">
              <label class="row between"><span><span class="strong">Xác thực hai bước (2FA)</span><br /><span class="xs muted">Yêu cầu mã từ ứng dụng xác thực khi đăng nhập</span></span><input type="checkbox" [checked]="s().twoFactor" (change)="toggle2fa()" /></label>
              <hr class="divider" />
              <div class="strong">Thiết bị & phiên đăng nhập</div>
              <div class="list">
                @for (s of sessions(); track s.id) { <div class="li"><app-ico name="monitor" color="#3f9b86" size="sm" /><div class="main"><div class="t">{{ deviceName(s) }}</div><div class="s">Đăng nhập {{ store.date(s.createdAt.slice(0, 10)) }} · hết hạn {{ store.date(s.expiresAt.slice(0, 10)) }}</div></div><button class="btn sm" (click)="revoke(s)">Đăng xuất</button></div> } @empty { <p class="muted small">Không có phiên nào khác.</p> }
              </div>
              <button class="btn" style="align-self:flex-start" (click)="signOut()"><app-icon name="logout" [size]="16" />Đăng xuất khỏi thiết bị này</button>
            </div>
          </section>
          <section class="card s6">
            <div class="card-head"><h2>Vùng nguy hiểm</h2></div>
            <div class="col"><p class="small muted">Xóa tài khoản sẽ xóa vĩnh viễn toàn bộ dữ liệu của bạn trên máy chủ và không thể hoàn tác. Hãy sao lưu trước.</p>
              <div class="field"><label for="del-pw">Mật khẩu xác nhận</label><input id="del-pw" class="input" type="password" autocomplete="current-password" [value]="delPw()" (input)="delPw.set($any($event.target).value)" /></div>
              <button class="btn danger" style="align-self:flex-start" (click)="deleteAccount()"><app-icon name="trash" [size]="16" />Xóa tài khoản và dữ liệu</button></div>
          </section>
        </div>
      }
    }
  </div>

  @if (cf(); as f) {
    <app-sheet [title]="f.id ? 'Sửa danh mục' : f.parentId ? 'Thêm danh mục con' : 'Thêm danh mục'" (closed)="cf.set(null)">
      <form class="col" (submit)="$event.preventDefault(); saveCat()" novalidate>
        @if (!f.id && !f.parentId) { <app-seg [options]="kinds" [value]="f.kind" (valueChange)="patchCat({ kind: $any($event), parentId: undefined })" /> }
        <div class="field"><label>Tên</label><input aria-label="Tên" class="input" [class.invalid]="catTried() && !f.name.trim()" [value]="f.name" (input)="patchCat({ name: $any($event.target).value })" />@if (catTried() && !f.name.trim()) { <span class="err">Nhập tên danh mục</span> }</div>
        <div class="field"><label>Danh mục cha</label><select aria-label="Danh mục cha" class="select" [value]="f.parentId ?? ''" (change)="patchCat({ parentId: $any($event.target).value || undefined })"><option value="">Không (danh mục gốc)</option>@for (p of parentOptions(); track p.id) { <option [value]="p.id" [selected]="p.id === f.parentId">{{ p.name }}</option> }</select></div>
        <div class="field"><label>Biểu tượng</label><div class="chips">@for (i of icons; track i) { <button type="button" class="chip icon-pick" [class.on]="f.icon === i" (click)="patchCat({ icon: i })" [attr.aria-label]="i"><app-icon [name]="i" [size]="18" /></button> }</div></div>
        <div class="field"><label>Màu</label><div class="chips">@for (c of colors; track c) { <button type="button" class="swatch" [class.on]="f.color === c" [style.background]="c" (click)="patchCat({ color: c })" [attr.aria-label]="'Màu ' + c"></button> }</div></div>
        @if (f.kind === 'expense') { <div class="field"><label>Ngân sách hằng tháng <span class="faint">(0 = không đặt)</span></label><app-money-input [value]="f.budget" (valueChange)="patchCat({ budget: $event })" /></div> }
        <label class="row between"><span><span class="strong">Ẩn danh mục</span><br /><span class="xs muted">Không hiện khi thêm giao dịch mới; dữ liệu cũ giữ nguyên</span></span><input type="checkbox" [checked]="!!f.hidden" (change)="patchCat({ hidden: !f.hidden })" /></label>
      </form>
      <div foot class="sheet-foot">
        @if (f.id && !f.isDefault) { <button class="btn danger" (click)="delCat(f)"><app-icon name="trash" [size]="16" />Xóa</button> }
        <span class="grow"></span><button class="btn" (click)="cf.set(null)">Hủy</button><button class="btn primary" (click)="saveCat()">Lưu</button>
      </div>
    </app-sheet>
  }

  @if (del(); as d) {
    <app-sheet title="Xóa danh mục" (closed)="del.set(null)">
      <p class="muted">“{{ d.cat.name }}” có {{ d.n }} giao dịch/danh mục con liên quan. Chuyển các giao dịch sang:</p>
      <div class="field" style="margin-top:.75rem"><select class="select" [value]="d.to" (change)="del.set({ ...d, to: $any($event.target).value })"><option value="">Chưa phân loại</option>@for (c of sameKind(d.cat); track c.id) { <option [value]="c.id" [selected]="c.id === d.to">{{ c.name }}</option> }</select></div>
      <div foot class="sheet-foot"><button class="btn" (click)="del.set(null)">Hủy</button><button class="btn danger solid" (click)="confirmDel()">Xóa danh mục</button></div>
    </app-sheet>
  }`,
  styles: [`
    .grip { display: inline-grid; place-items: center; width: 32px; height: 36px; flex-shrink: 0; border-radius: 10px; color: var(--text-3); cursor: grab; touch-action: none; user-select: none; } .grip:hover, .grip:focus-visible { background: var(--card-2); color: var(--text); } .grip:active { cursor: grabbing; }
    .fold { padding: 0; min-width: 28px; width: 28px; height: 28px; margin-left: -.4rem; margin-right: -.3rem; } .fold-gap { width: 0; }
    .cgroup { border-radius: 18px; } .cgroup.dragging, .li.dragging { opacity: .45; }
    .drop-before { box-shadow: 0 -2px 0 var(--accent); } .drop-after { box-shadow: 0 2px 0 var(--accent); }
    .li.sub { margin-left: 1.6rem; }
    .two { display: grid; grid-template-columns: 1fr 1fr; gap: .9rem; } @media (max-width: 600px) { .two { grid-template-columns: 1fr; } }
    .scroll-m { display: block; } @media (max-width: 767px) { .scroll-m { overflow-x: auto; margin: 0 -1rem; padding: 0 1rem; scrollbar-width: none; } }
    .themes { display: grid; grid-template-columns: repeat(3, 1fr); gap: .6rem; } .theme { display: flex; flex-direction: column; gap: .5rem; padding: .5rem; border-radius: 18px; border: 2px solid var(--border); align-items: stretch; transition: border-color 150ms; } .theme.on { border-color: var(--accent); }
    .prev { height: 56px; border-radius: 12px; display: flex; flex-direction: column; gap: 5px; padding: 8px; } .prev i { display: block; height: 6px; border-radius: 3px; } .prev i:first-child { width: 50%; }
    .prev[data-mode='light'] { background: #fbf7f1; } .prev[data-mode='light'] i { background: #d9cfc0; } .prev[data-mode='dark'] { background: #15110e; } .prev[data-mode='dark'] i { background: #4a4036; }
    .prev[data-mode='system'] { background: linear-gradient(90deg, #fbf7f1 50%, #15110e 50%); } .prev[data-mode='system'] i { background: #8a8f9a; opacity: .6; }
    .swatch { width: 32px; height: 32px; border-radius: 50%; border: 3px solid var(--card); box-shadow: 0 0 0 1px var(--border-strong); } .swatch.on { box-shadow: 0 0 0 2px var(--text); }
    .icon-pick { width: 38px; height: 38px; padding: 0; justify-content: center; border-radius: 12px; } .li.sub { margin-left: 1.6rem; min-height: 48px; }
  `],
})
export class SettingsPage {
  protected store = inject(Store); protected ui = inject(Ui); private api = inject(Api); private auth = inject(Auth);
  protected tabs = [{ v: 'profile', l: 'Hồ sơ' }, { v: 'financial', l: 'Tài chính' }, { v: 'appearance', l: 'Giao diện' }, { v: 'categories', l: 'Danh mục' }, { v: 'data', l: 'Dữ liệu' }, { v: 'security', l: 'Bảo mật' }];
  protected tab = signal('profile');
  protected s = this.store.settings;
  protected themes: { v: 'light' | 'dark' | 'system'; l: string; icon: string }[] = [{ v: 'light', l: 'Sáng', icon: 'sun' }, { v: 'dark', l: 'Tối', icon: 'moon' }, { v: 'system', l: 'Hệ thống', icon: 'monitor' }];
  /** Server timestamps are UTC; show "yyyy-MM-dd HH:mm" (24h) in the viewer's local time. */
  protected localStamp = (iso: string) => { const d = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : iso + 'Z'); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
  protected accents = ACCENTS; protected icons = ICON_NAMES; protected colors = ICON_COLORS; protected days = Array.from({ length: 28 }, (_, i) => i + 1);
  protected widgetsDefault = DEFAULT_WIDGETS.map(id => ({ id, visible: true }));
  protected zones = ['Asia/Ho_Chi_Minh', 'Asia/Bangkok', 'Asia/Singapore', 'Asia/Tokyo', 'Europe/London', 'America/New_York', 'UTC'];
  protected kinds = [{ v: 'expense', l: 'Chi tiêu' }, { v: 'income', l: 'Thu nhập' }];
  protected ua = navigator.userAgent.includes('Edg') ? 'Edge' : navigator.userAgent.includes('Chrome') ? 'Chrome' : navigator.userAgent.includes('Firefox') ? 'Firefox' : 'Trình duyệt';

  protected name = signal(this.store.settings().name); protected email = signal(this.store.settings().email);
  protected nameOk = computed(() => this.name().trim().length > 0); protected emailOk = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email().trim()));
  protected initials = computed(() => this.store.settings().name.split(' ').slice(-2).map(x => x[0]).join('').toUpperCase());
  protected pw0 = signal(''); protected pw1 = signal(''); protected pw2 = signal(''); protected pwTried = signal(false);

  protected catKind = signal('expense');
  protected folded = signal<Set<string>>(new Set());
  toggleFold(id: string) { this.folded.update(s => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; }); }
  /** Pointer-based drag & drop (mouse and touch) inside one sibling group. */
  protected drag = signal<{ id: string; scope: string } | null>(null);
  protected drop = signal<{ id: string; after: boolean } | null>(null);
  dragStart(e: PointerEvent, c: Category) {
    if (e.button > 0) return; e.preventDefault(); e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    this.drag.set({ id: c.id, scope: c.parentId ?? 'top' }); this.drop.set(null);
  }
  dragMove(e: PointerEvent) {
    const d = this.drag(); if (!d) return;
    if (e.clientY < 90) window.scrollBy(0, -14); else if (e.clientY > innerHeight - 90) window.scrollBy(0, 14);
    const els = [...document.querySelectorAll<HTMLElement>(`[data-scope="${d.scope}"]`)]; if (!els.length) return;
    let hit: { id: string; after: boolean } | null = null;
    for (const el of els) { const r = el.getBoundingClientRect(); if (e.clientY >= r.top && e.clientY <= r.bottom) { hit = { id: el.dataset['id']!, after: e.clientY > (r.top + r.bottom) / 2 }; break; } }
    if (!hit) { const first = els[0].getBoundingClientRect(), last = els[els.length - 1].getBoundingClientRect(); hit = e.clientY < first.top ? { id: els[0].dataset['id']!, after: false } : e.clientY > last.bottom ? { id: els[els.length - 1].dataset['id']!, after: true } : null; }
    this.drop.set(hit && hit.id === d.id ? null : hit);
  }
  dragEnd(e: PointerEvent) {
    const d = this.drag(), t = this.drop(); this.dragCancel();
    if (!d || !t) return;
    const kind = this.store.cat(d.id)?.kind;
    const ids = this.store.categories().filter(x => x.id !== d.id && (x.parentId ?? 'top') === d.scope && x.kind === kind).map(x => x.id);
    const at = ids.indexOf(t.id); if (at < 0) return; this.store.placeCategory(d.id, at + (t.after ? 1 : 0));
  }
  dragCancel() { this.drag.set(null); this.drop.set(null); }
  protected topCats = computed(() => this.store.categories().filter(c => c.kind === this.catKind() && !c.parentId));
  protected cf = signal<CatForm | null>(null); protected catTried = signal(false);
  protected del = signal<{ cat: Category; n: number; to: string } | null>(null);
  protected parentOptions = computed(() => this.store.categories().filter(c => c.kind === this.cf()?.kind && !c.parentId && c.id !== this.cf()?.id && !(this.cf()?.id && this.store.childrenOf(this.cf()!.id!).length)));
  sameKind = (c: Category) => this.store.categories().filter(x => x.kind === c.kind && x.id !== c.id && !this.store.withChildren([c.id]).has(x.id));

  saveProfile() { this.store.patchSettings({ name: this.name().trim() }); this.ui.toast('Đã lưu hồ sơ'); }
  async savePw() {
    this.pwTried.set(true); if (!this.pw0() || this.pw1().length < 8 || this.pw1() !== this.pw2()) return;
    try { await this.api.post('/me/password', { currentPassword: this.pw0(), newPassword: this.pw1() }); }
    catch (e) { this.ui.toast(errMsg(e), { kind: 'err' }); return; }
    this.pw0.set(''); this.pw1.set(''); this.pw2.set(''); this.pwTried.set(false);
    this.ui.toast('Đã đổi mật khẩu. Hãy đăng nhập lại.'); this.auth.expire();
  }
  async toggle2fa() { const on = !this.s().twoFactor; if (!on || await this.ui.confirm('Bật xác thực hai bước?', 'Tùy chọn được lưu vào tài khoản của bạn.', 'Bật')) this.store.patchSettings({ twoFactor: on }); else this.store.patchSettings({ twoFactor: false }); }

  openCat(c?: Category, parentId?: string) {
    this.catTried.set(false);
    if (c) this.cf.set({ ...c, budget: this.store.categoryBudget(c.id) });
    else { const p = this.store.cat(parentId); this.cf.set({ name: '', kind: p?.kind ?? (this.catKind() as 'expense' | 'income'), icon: p?.icon ?? 'dots', color: p?.color ?? ICON_COLORS[0], parentId, budget: 0 }); }
  }
  patchCat(p: Partial<CatForm>) { this.cf.update(f => (f ? { ...f, ...p } : f)); }
  saveCat() {
    const f = this.cf(); if (!f) return; this.catTried.set(true); if (!f.name.trim()) return;
    const { id, budget, ...rest } = f; const data = { ...rest, name: f.name.trim() };
    if (id) { this.store.updateCategory(id, data, f.kind === 'expense' ? budget : undefined); this.ui.toast('Đã cập nhật danh mục'); } else { this.store.addCategory(data, f.kind === 'expense' ? budget : undefined); this.ui.toast('Đã thêm danh mục'); }
    this.cf.set(null);
  }
  delCat(f: CatForm) {
    const c = this.store.cat(f.id); if (!c) return; const n = this.store.categoryUsage(c.id); this.cf.set(null);
    if (!n) { this.store.deleteCategory(c.id); this.ui.toast('Đã xóa danh mục'); } else this.del.set({ cat: c, n, to: '' });
  }
  confirmDel() { const d = this.del(); if (!d) return; this.store.deleteCategory(d.cat.id, d.to || undefined); this.del.set(null); this.ui.toast('Đã xóa danh mục và chuyển giao dịch'); }

  async exportTx() {
    const all = await this.store.txnAll({ sort: 'new' });
    const rows: unknown[][] = [['id', 'Ngày', 'Giờ', 'Loại', 'Số tiền', 'Danh mục', 'Tài khoản', 'Tài khoản đích', 'Nơi chi tiêu', 'Ghi chú', 'Thẻ']];
    for (const t of all) rows.push([t.id, t.date, t.time, t.type, t.amount, this.store.catPath(t.categoryId), this.store.acc(t.accountId)?.name, this.store.acc(t.toAccountId)?.name ?? '', t.merchant, t.note, t.tags.join(' ')]);
    download(`giao-dich-${this.store.today()}.csv`, toCsv(rows), 'text/csv'); this.ui.toast('Đã xuất giao dịch');
  }
  exportAcc() {
    download(`tai-khoan-${this.store.today()}.csv`, toCsv([['Tên', 'Loại', 'Số dư', 'Số dư ban đầu', 'Trạng thái'], ...this.store.accounts().map(a => [a.name, a.type, this.store.balance(a.id), a.initialBalance, a.status])]), 'text/csv'); this.ui.toast('Đã xuất tài khoản');
  }
  async backup() { download(`lumen-backup-${this.store.today()}.json`, JSON.stringify(await this.store.snapshot(), null, 2), 'application/json'); this.ui.toast('Đã tải bản sao lưu'); }
  restoreFile(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return; const r = new FileReader();
    r.onload = async () => {
      try {
        const d = JSON.parse(String(r.result)); if (!Array.isArray(d.accounts) || !Array.isArray(d.txns) || !Array.isArray(d.categories)) throw new Error('shape');
        if (await this.ui.confirm('Khôi phục dữ liệu?', `Bản sao lưu có ${d.txns.length} giao dịch. Dữ liệu hiện tại sẽ bị thay thế.`, 'Khôi phục')) { await this.store.restore(d); this.ui.toast('Đã khôi phục dữ liệu'); }
      } catch { this.ui.toast('Tệp sao lưu không hợp lệ', { kind: 'err' }); }
    };
    r.readAsText(f); (e.target as HTMLInputElement).value = '';
  }
  async resetSample() { if (await this.ui.confirm('Nạp lại dữ liệu mẫu?', 'Dữ liệu hiện tại sẽ bị thay thế bằng dữ liệu mẫu.', 'Nạp lại')) this.store.resetSample(); }
  async clearAll() { if (await this.ui.confirm('Xóa toàn bộ dữ liệu?', 'Tất cả tài khoản, giao dịch, ngân sách… sẽ bị xóa. Hãy sao lưu trước nếu cần.', 'Xóa tất cả', true)) this.store.clearAll(); }
  protected delPw = signal('');
  async deleteAccount() {
    if (!this.delPw()) { this.ui.toast('Nhập mật khẩu để xác nhận', { kind: 'err' }); return; }
    if (!(await this.ui.confirm('Xóa tài khoản?', 'Toàn bộ dữ liệu của bạn trên máy chủ sẽ bị xóa vĩnh viễn và không thể hoàn tác.', 'Xóa vĩnh viễn', true))) return;
    try { await this.api.del('/me', undefined, { password: this.delPw() }); } catch (e) { this.ui.toast(errMsg(e), { kind: 'err' }); return; }
    this.delPw.set(''); this.auth.expire(); this.ui.toast('Đã xóa tài khoản');
  }
  async signOut() { await this.auth.logout(); }

  /* active sessions (rotating refresh tokens) */
  protected sessions = signal<SessionDto[]>([]);
  private sessionsEffect = effect(() => { if (this.tab() === 'security') void this.loadSessions(); });
  async loadSessions() { try { this.sessions.set(await this.api.get<SessionDto[]>('/me/sessions')); } catch { /* shown empty */ } }
  async revoke(s: SessionDto) { try { await this.api.del(`/me/sessions/${s.id}`); this.sessions.update(x => x.filter(y => y.id !== s.id)); this.ui.toast('Đã đăng xuất thiết bị'); } catch (e) { this.ui.toast(errMsg(e), { kind: 'err' }); } }
  deviceName(s: SessionDto) { const d = s.device ?? ''; return d.includes('Edg') ? 'Edge' : d.includes('Chrome') ? 'Chrome' : d.includes('Firefox') ? 'Firefox' : d.includes('Safari') ? 'Safari' : d ? d.slice(0, 40) : 'Thiết bị'; }
}
