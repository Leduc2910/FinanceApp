import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { errMsg } from '../core/api';
import { Auth } from '../core/auth';
import { Icon } from '../shared/icon';

/** Sign in / create account. */
@Component({
  selector: 'app-auth',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    <main class="wrap-auth">
      <section class="card box" aria-labelledby="auth-title">
        <div class="brand"><span class="logo"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 17l5-5 4 4 7-8"/></svg></span><span class="name">Lumen</span></div>
        <h1 id="auth-title">{{ register() ? 'Tạo tài khoản' : 'Chào mừng trở lại' }}</h1>
        <p class="muted">{{ register() ? 'Vài giây là xong. Dữ liệu của bạn được lưu an toàn trên máy chủ.' : 'Đăng nhập để xem tình hình tài chính của bạn.' }}</p>

        <div class="seg" role="tablist" aria-label="Chế độ">
          <button type="button" role="tab" [attr.aria-selected]="!register()" [class.on]="!register()" (click)="mode.set('login')">Đăng nhập</button>
          <button type="button" role="tab" [attr.aria-selected]="register()" [class.on]="register()" (click)="mode.set('register')">Đăng ký</button>
        </div>

        <form class="col" (submit)="$event.preventDefault(); submit()" novalidate>
          @if (register()) {
            <div class="field"><label for="a-name">Họ và tên</label><input id="a-name" class="input" [class.invalid]="tried() && !name().trim()" autocomplete="name" [value]="name()" (input)="name.set($any($event.target).value)" />@if (tried() && !name().trim()) { <span class="err">Nhập họ tên</span> }</div>
          }
          <div class="field"><label for="a-email">Email</label><input id="a-email" class="input" type="email" inputmode="email" autocomplete="email" [class.invalid]="tried() && !emailOk()" [value]="email()" (input)="email.set($any($event.target).value)" />@if (tried() && !emailOk()) { <span class="err">Email chưa hợp lệ</span> }</div>
          <div class="field"><label for="a-pw">Mật khẩu</label><input id="a-pw" class="input" type="password" [attr.autocomplete]="register() ? 'new-password' : 'current-password'" [class.invalid]="tried() && !pwOk()" [value]="pw()" (input)="pw.set($any($event.target).value)" />@if (register()) { <span class="xs" [class.err]="tried() && !pwOk()" [class.muted]="!(tried() && !pwOk())">Tối thiểu 8 ký tự</span> } @else if (tried() && !pwOk()) { <span class="err">Nhập mật khẩu</span> }</div>
          @if (register()) {
            <label class="row sample"><input type="checkbox" [checked]="sample()" (change)="sample.set(!sample())" /><span><span class="strong">Nạp dữ liệu mẫu</span><br /><span class="xs muted">Tài khoản, giao dịch, ngân sách… để dùng thử ngay. Xóa được bất cứ lúc nào trong Cài đặt.</span></span></label>
          }
          @if (error()) { <div class="alert" role="alert"><app-icon name="alert" [size]="16" />{{ error() }}</div> }
          <button class="btn primary lg block" type="submit" [disabled]="busy()">{{ busy() ? 'Đang xử lý…' : register() ? 'Tạo tài khoản' : 'Đăng nhập' }}</button>
        </form>
      </section>
    </main>`,
  styles: [`
    .wrap-auth { min-height: 100vh; min-height: 100dvh; display: grid; place-items: center; padding: 1.5rem 1rem; background: radial-gradient(60rem 30rem at 50% -10%, var(--accent-soft), transparent 70%), var(--bg); }
    .box { width: min(440px, 100%); display: flex; flex-direction: column; gap: 1rem; padding: 2rem 1.75rem; border-radius: 28px; }
    .brand { display: flex; align-items: center; gap: .7rem; } .name { font-weight: 800; font-size: 1.25rem; letter-spacing: -.02em; }
    .logo { width: 40px; height: 40px; border-radius: 14px; background: var(--accent); color: var(--on-accent); display: grid; place-items: center; transform: rotate(-6deg); }
    .seg { align-self: stretch; } .seg button { flex: 1; justify-content: center; }
    .sample { align-items: flex-start; gap: .7rem; } .sample input { margin-top: 2px; }
    .alert { display: flex; gap: .5rem; align-items: flex-start; padding: .7rem .9rem; border-radius: 14px; background: var(--expense-soft); color: var(--expense); font-size: .875rem; }
  `],
})
export class AuthPage {
  private auth = inject(Auth); private router = inject(Router);
  protected mode = signal<'login' | 'register'>('login');
  protected register = computed(() => this.mode() === 'register');
  protected name = signal(''); protected email = signal(''); protected pw = signal(''); protected sample = signal(true);
  protected tried = signal(false); protected busy = signal(false); protected error = signal('');
  protected emailOk = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email().trim()));
  protected pwOk = computed(() => (this.register() ? this.pw().length >= 8 : this.pw().length > 0));

  async submit() {
    this.tried.set(true); this.error.set('');
    if (!this.emailOk() || !this.pwOk() || (this.register() && !this.name().trim())) return;
    this.busy.set(true);
    try {
      if (this.register()) await this.auth.register(this.name().trim(), this.email().trim(), this.pw(), this.sample());
      else await this.auth.login(this.email().trim(), this.pw());
      await this.router.navigateByUrl('/');
    } catch (e) { this.error.set(errMsg(e)); }
    finally { this.busy.set(false); }
  }
}
