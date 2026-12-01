import { HttpClient, HttpErrorResponse, HttpInterceptorFn, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { catchError, firstValueFrom, from, switchMap, throwError } from 'rxjs';
import { Auth } from './auth';
import { API_URL } from './config';


/** Pulls a human-readable message out of an RFC 7807 problem response (or a network failure). */
export function errMsg(e: unknown): string {
  if (e instanceof HttpErrorResponse) {
    if (e.status === 0) return 'Không kết nối được máy chủ. Kiểm tra mạng hoặc API rồi thử lại.';
    if (e.status === 429) return 'Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.';
    const b = e.error as { title?: string; detail?: string; errors?: Record<string, string[]> } | null;
    const first = b?.errors ? Object.values(b.errors)[0]?.[0] : undefined;
    return [b?.title, b?.detail ?? first].filter(Boolean).join(' — ') || `Lỗi ${e.status}`;
  }
  return e instanceof Error ? e.message : 'Đã có lỗi xảy ra';
}

/** Thin promise-based wrapper over HttpClient (auth + refresh are handled by the interceptor). */
@Injectable({ providedIn: 'root' })
export class Api {
  private http = inject(HttpClient);
  private url = (p: string) => `${API_URL}/api${p}`;
  private params(q?: Record<string, string | number | boolean | undefined | null>) {
    let p = new HttpParams(); for (const [k, v] of Object.entries(q ?? {})) if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v)); return p;
  }
  get<T>(path: string, q?: Record<string, string | number | boolean | undefined | null>) { return firstValueFrom(this.http.get<T>(this.url(path), { params: this.params(q) })); }
  post<T = void>(path: string, body?: unknown) { return firstValueFrom(this.http.post<T>(this.url(path), body ?? {})); }
  put<T>(path: string, body: unknown) { return firstValueFrom(this.http.put<T>(this.url(path), body)); }
  del<T = void>(path: string, q?: Record<string, string | number | boolean | undefined | null>, body?: unknown) { return firstValueFrom(this.http.delete<T>(this.url(path), { params: this.params(q), body })); }
  upload<T>(path: string, file: File) { const f = new FormData(); f.append('file', file, file.name); return firstValueFrom(this.http.post<T>(this.url(path), f)); }
  blob(path: string) { return firstValueFrom(this.http.get(this.url(path), { responseType: 'blob' })); }
}

/** Adds the bearer token and transparently refreshes it once on 401. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(API_URL)) return next(req);
  const auth = inject(Auth);
  const isAuthCall = req.url.includes('/api/auth/');
  const withToken = (r: typeof req) => { const t = auth.accessToken(); return t && !isAuthCall ? r.clone({ setHeaders: { Authorization: `Bearer ${t}` } }) : r; };
  return next(withToken(req)).pipe(
    catchError((err: HttpErrorResponse) => {
      if (err.status === 401 && !isAuthCall && auth.hasSession()) {
        return from(auth.refresh()).pipe(switchMap(ok => (ok ? next(withToken(req)) : throwError(() => err))));
      }
      return throwError(() => err);
    }),
  );
};
