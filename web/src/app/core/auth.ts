import { HttpBackend, HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { API_URL } from './config';
import { AuthResponse, UserDto } from './api-types';
import { Store } from './store';

const AKEY = 'lumen.v1.auth';
interface Tokens { access: string; refresh: string; expires: string; }

/** Session handling: JWT access token (memory + storage) with a rotating refresh token. */
@Injectable({ providedIn: 'root' })
export class Auth {
  /** Bypasses the interceptor, so refresh/login calls can never recurse. */
  private raw = new HttpClient(inject(HttpBackend));
  private store = inject(Store);
  private router = inject(Router);
  private tokens: Tokens | null = this.read();
  private inflight: Promise<boolean> | null = null;

  readonly user = signal<UserDto | null>(null);
  readonly authed = computed(() => !!this.user());

  private read(): Tokens | null { try { const r = localStorage.getItem(AKEY); return r ? JSON.parse(r) as Tokens : null; } catch { return null; } }
  private write(t: Tokens | null) { this.tokens = t; try { t ? localStorage.setItem(AKEY, JSON.stringify(t)) : localStorage.removeItem(AKEY); } catch { /* storage unavailable */ } }
  private post<T>(path: string, body: unknown) { return firstValueFrom(this.raw.post<T>(`${API_URL}/api/auth/${path}`, body)); }

  accessToken = () => this.tokens?.access ?? null;
  hasSession = () => !!this.tokens?.refresh;

  private accept(r: AuthResponse) {
    this.write({ access: r.accessToken, refresh: r.refreshToken, expires: r.expiresAt });
    this.user.set(r.user); this.store.applyUser(r.user);
  }

  async login(email: string, password: string) { this.accept(await this.post<AuthResponse>('login', { email, password, device: navigator.userAgent.slice(0, 120) })); void this.store.load(); }
  async register(name: string, email: string, password: string, seedSample: boolean) {
    this.accept(await this.post<AuthResponse>('register', { name, email, password, seedSample })); void this.store.load();
  }

  /** Single-flight token rotation. Returns false (and signs out locally) if the refresh token is no longer valid. */
  refresh(): Promise<boolean> {
    if (this.inflight) return this.inflight;
    const rt = this.tokens?.refresh; if (!rt) return Promise.resolve(false);
    this.inflight = this.post<AuthResponse>('refresh', { refreshToken: rt })
      .then(r => { this.accept(r); return true; })
      .catch(() => { this.expire(); return false; })
      .finally(() => { this.inflight = null; });
    return this.inflight;
  }

  /** Called once at startup: resumes a stored session, if any. */
  async restore() {
    if (!this.tokens) return;
    if (await this.refresh()) void this.store.load();
  }

  async logout() {
    const rt = this.tokens?.refresh; if (rt) { try { await this.post('logout', { refreshToken: rt }); } catch { /* best effort */ } }
    this.expire();
  }
  /** Local sign-out (expired / revoked / explicit). */
  expire() { this.write(null); this.user.set(null); this.store.clear(); void this.router.navigate(['/login']); }
}

export const authGuard: CanActivateFn = () => inject(Auth).authed() || inject(Router).createUrlTree(['/login']);
export const guestGuard: CanActivateFn = () => (inject(Auth).authed() ? inject(Router).createUrlTree(['/']) : true);
