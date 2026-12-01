import { Frequency } from './models';

export const uid = () => (crypto?.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

/* ───── dates (always local, yyyy-mm-dd strings) ───── */
const p2 = (n: number) => String(n).padStart(2, '0');
export const ymd = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const parseYmd = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const todayStr = () => ymd(new Date());
export const nowTime = () => { const d = new Date(); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
export const addDays = (s: string, n: number) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
export const addMonths = (s: string, n: number) => {
  const d = parseYmd(s); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); d.setDate(Math.min(day, last)); return ymd(d);
};
export const startOfMonth = (s: string) => s.slice(0, 7) + '-01';
export const endOfMonth = (s: string) => { const d = parseYmd(s); return ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0)); };
export const daysBetween = (a: string, b: string) => Math.round((parseYmd(b).getTime() - parseYmd(a).getTime()) / 86400000);
export const monthKey = (s: string) => s.slice(0, 7);
export const startOfWeek = (s: string) => { const d = parseYmd(s); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return ymd(d); };

export interface Range { from: string; to: string; label: string; }
export type RangeKey = '7d' | 'month' | 'lastMonth' | '3m' | '6m' | 'year' | 'custom';

/** Financial month aware: with startDay=25, "this month" runs 25th → 24th. */
export function monthRange(ref: string, startDay = 1): { from: string; to: string } {
  if (startDay <= 1) return { from: startOfMonth(ref), to: endOfMonth(ref) };
  const d = parseYmd(ref);
  const base = d.getDate() >= startDay ? ref : addMonths(startOfMonth(ref), -1);
  const from = base.slice(0, 7) + '-' + p2(startDay);
  const to = addDays(addMonths(from, 1), -1);
  return { from, to };
}

export function rangeFor(key: RangeKey, today: string, startDay = 1, custom?: { from: string; to: string }): Range {
  switch (key) {
    case '7d': return { from: addDays(today, -6), to: today, label: '7 ngày qua' };
    case 'month': { const r = monthRange(today, startDay); return { ...r, label: 'Tháng này' }; }
    case 'lastMonth': { const r = monthRange(addMonths(today, -1), startDay); return { ...r, label: 'Tháng trước' }; }
    case '3m': return { from: startOfMonth(addMonths(today, -2)), to: today, label: '3 tháng' };
    case '6m': return { from: startOfMonth(addMonths(today, -5)), to: today, label: '6 tháng' };
    case 'year': return { from: today.slice(0, 4) + '-01-01', to: today, label: 'Năm nay' };
    default: return { from: custom?.from ?? addDays(today, -29), to: custom?.to ?? today, label: 'Tùy chọn' };
  }
}

export function nextOccurrence(from: string, f: Frequency, every = 1): string {
  switch (f) {
    case 'daily': return addDays(from, 1);
    case 'weekly': return addDays(from, 7);
    case 'monthly': return addMonths(from, 1);
    case 'yearly': return addMonths(from, 12);
    default: return addDays(from, Math.max(1, every));
  }
}

/* ───── formatting ───── */
export function fmtDate(s: string, pattern = 'dd/MM/yyyy'): string {
  if (!s) return '';
  const [y, m, d] = s.split('-');
  return pattern.replace('yyyy', y).replace('MM', m).replace('dd', d);
}
const WEEKDAYS = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
export function friendlyDate(s: string, today: string, pattern: string): string {
  const diff = daysBetween(s, today);
  if (diff === 0) return 'Hôm nay';
  if (diff === 1) return 'Hôm qua';
  const wd = WEEKDAYS[parseYmd(s).getDay()];
  return diff > 0 && diff < 7 ? `${wd}, ${fmtDate(s, pattern).slice(0, pattern.startsWith('yyyy') ? 10 : 5)}` : `${wd}, ${fmtDate(s, pattern)}`;
}
export const monthLabel = (key: string) => { const [y, m] = key.split('-'); return `T${Number(m)}/${y.slice(2)}`; };
export const monthLong = (key: string) => { const [y, m] = key.split('-'); return `Tháng ${Number(m)}, ${y}`; };

const CURRENCY_SYMBOL: Record<string, string> = { VND: '₫', USD: '$', EUR: '€', JPY: '¥' };
export function fmtMoney(n: number, currency = 'VND', locale = 'vi-VN', opts: { sign?: boolean; symbol?: boolean } = {}): string {
  const dec = currency === 'VND' || currency === 'JPY' ? 0 : 2;
  const abs = new Intl.NumberFormat(locale, { minimumFractionDigits: dec === 0 ? 0 : 2, maximumFractionDigits: dec }).format(Math.abs(n));
  const sym = opts.symbol === false ? '' : (CURRENCY_SYMBOL[currency] ?? currency);
  const body = currency === 'VND' ? (sym ? `${abs} ${sym}` : abs) : `${sym}${abs}`;
  const sign = n < 0 ? '−' : opts.sign && n > 0 ? '+' : '';
  return sign + body;
}
/** Short money for chart axes: 35 tr, 1,2 tỷ, 850k */
export function fmtCompact(n: number, currency = 'VND', locale = 'vi-VN'): string {
  const a = Math.abs(n); const s = n < 0 ? '−' : '';
  const nf = (v: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: v >= 100 ? 0 : 1 }).format(v);
  if (currency !== 'VND') return s + new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(a);
  if (a >= 1e9) return `${s}${nf(a / 1e9)} tỷ`;
  if (a >= 1e6) return `${s}${nf(a / 1e6)} tr`;
  if (a >= 1e3) return `${s}${nf(a / 1e3)}k`;
  return s + nf(a);
}
export const fmtPct = (n: number, d = 0) => `${(n * 100).toFixed(d).replace('.', ',')}%`;
export const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Parse user-typed amount: "1.250.000", "1,5tr", "250k" → number */
export function parseAmount(input: string): number {
  const s = input.trim().toLowerCase().replace(/\s/g, '');
  if (!s) return 0;
  const m = s.match(/^([\d.,]+)(k|tr|m|tỷ|ty|b)?$/);
  if (!m) return NaN;
  let num = m[1];
  const mult = m[2] === 'k' ? 1e3 : m[2] === 'tr' || m[2] === 'm' ? 1e6 : m[2] ? 1e9 : 1;
  if (mult > 1) num = num.replace(',', '.'); else num = num.replace(/[.,](?=\d{3}(\D|$))/g, '');
  return Math.round(parseFloat(num.replace(/,/g, '.')) * mult);
}

/* ───── deterministic PRNG for sample data ───── */
export function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* ───── files ───── */
export function download(name: string, content: string | Blob, mime = 'text/plain') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime + ';charset=utf-8' });
  const url = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const csvEscape = (v: unknown) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toCsv = (rows: unknown[][]) => '﻿' + rows.map(r => r.map(csvEscape).join(',')).join('\r\n');

export function parseCsv(text: string): string[][] {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const delim = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : (first.match(/\t/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? '\t' : ',';
  const rows: string[][] = []; let row: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}
