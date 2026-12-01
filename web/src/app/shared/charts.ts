import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, computed, inject, input, output, signal } from '@angular/core';
import { Store } from '../core/store';

/** Tracks an element's pixel width so charts render crisp at any size (no scaled text). */
function trackWidth(el: ElementRef<HTMLElement>, w: (n: number) => void) {
  afterNextRender(() => {
    const e = el.nativeElement; w(Math.max(200, e.clientWidth));
    const ro = new ResizeObserver(() => w(Math.max(200, e.clientWidth))); ro.observe(e);
  });
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

function smooth(pts: [number, number][]): string {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]},${pts[0][1]}` : '';
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2; const t = 0.18;
    d += `C${p1[0] + (p2[0] - p0[0]) * t},${p1[1] + (p2[1] - p0[1]) * t} ${p2[0] - (p3[0] - p1[0]) * t},${p2[1] - (p3[1] - p1[1]) * t} ${p2[0]},${p2[1]}`;
  }
  return d;
}

export interface BarDatum { label: string; a: number; b?: number; key?: string; }
export interface PointDatum { label: string; v: number; key?: string; }

/* ───────────────────────── Grouped bars (income vs expense, daily spend…) ───────────────────────── */
@Component({
  selector: 'app-bars',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <div class="wrap" [style.height.px]="height()">
    @if (!hasData()) { <div class="nodata small muted">Chưa có dữ liệu trong khoảng này</div> }
    @else {
    <svg [attr.width]="w()" [attr.height]="height()" role="img" [attr.aria-label]="aria()">
      @for (t of ticks(); track t.v) {
        <line [attr.x1]="ml" [attr.x2]="w() - 4" [attr.y1]="t.y" [attr.y2]="t.y" class="grid" />
        <text [attr.x]="ml - 8" [attr.y]="t.y + 4" class="axis" text-anchor="end">{{ store.compact(t.v) }}</text>
      }
      @for (d of data(); track $index; let i = $index) {
        <g [class.dim]="hover() !== null && hover() !== i" (pointerenter)="hover.set(i)" (pointerleave)="hover.set(null)" (click)="pick.emit(d)" class="grp">
          <rect [attr.x]="gx(i) - 2" y="0" [attr.width]="band() " [attr.height]="height() - mb" fill="transparent" />
          @if (d.b !== undefined) {
            <rect class="bar" [attr.x]="gx(i) + band()/2 - bw() - 1.5" [attr.y]="y(d.a)" [attr.width]="bw()" [attr.height]="h(d.a)" rx="4" [attr.fill]="c1()" [style.animation-delay.ms]="i * 22" />
            <rect class="bar" [attr.x]="gx(i) + band()/2 + 1.5" [attr.y]="y(d.b)" [attr.width]="bw()" [attr.height]="h(d.b)" rx="4" [attr.fill]="c2()" [style.animation-delay.ms]="i * 22 + 40" />
          } @else {
            <rect class="bar" [attr.x]="gx(i) + (band() - bw()*1.4)/2" [attr.y]="y(d.a)" [attr.width]="bw()*1.4" [attr.height]="h(d.a)" rx="4" [attr.fill]="c1()" [style.animation-delay.ms]="i * 14" />
          }
        </g>
      }
      @for (l of labels(); track l.i) { <text [attr.x]="gx(l.i) + band()/2" [attr.y]="height() - 8" class="axis" text-anchor="middle">{{ l.t }}</text> }
    </svg>
    @if (hover() !== null) {
      <div class="chart-tip" [style.left.px]="tipX()" [style.top.px]="tipY()">
        <div class="strong">{{ data()[hover()!].label }}</div>
        @if (data()[hover()!].b !== undefined) {
          <div class="row gap-s"><i class="dot" [style.background]="c1()"></i>{{ nameA() }} {{ store.money(data()[hover()!].a) }}</div>
          <div class="row gap-s"><i class="dot" [style.background]="c2()"></i>{{ nameB() }} {{ store.money(data()[hover()!].b!) }}</div>
        } @else { <div>{{ store.money(data()[hover()!].a) }}</div> }
      </div>
    }
    }
  </div>`,
  styles: [`
    :host { display: block; min-width: 0; }
    .wrap { position: relative; width: 100%; overflow: hidden; }
    svg { display: block; overflow: visible; }
    .grid { stroke: var(--border); stroke-width: 1; stroke-dasharray: 2 4; }
    .axis { fill: var(--text-3); font-size: 11px; font-variant-numeric: tabular-nums; }
    .grp { cursor: pointer; transition: opacity 150ms; }
    .grp.dim { opacity: .45; }
    .bar { transform-box: fill-box; transform-origin: bottom; animation: grow 520ms var(--ease) both; }
    @keyframes grow { from { transform: scaleY(0); } }
    .dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
    .nodata { height: 100%; display: grid; place-items: center; }
  `],
})
export class Bars {
  protected store = inject(Store);
  readonly data = input.required<BarDatum[]>();
  readonly height = input(220);
  readonly color1 = input('var(--income)'); readonly color2 = input('var(--expense)');
  readonly nameA = input('Thu'); readonly nameB = input('Chi');
  readonly pick = output<BarDatum>();
  protected readonly c1 = computed(() => this.color1()); protected readonly c2 = computed(() => this.color2());
  protected w = signal(320); protected hover = signal<number | null>(null);
  protected readonly ml = 46; protected readonly mb = 26; private mt = 10;
  constructor() { trackWidth(inject(ElementRef), n => this.w.set(n)); }
  protected hasData = computed(() => this.data().some(d => d.a > 0 || (d.b ?? 0) > 0));
  protected max = computed(() => niceMax(Math.max(...this.data().flatMap(d => [d.a, d.b ?? 0]), 1)));
  protected band = computed(() => (this.w() - this.ml - 4) / Math.max(1, this.data().length));
  protected bw = computed(() => Math.max(3, Math.min(this.data()[0]?.b !== undefined ? 18 : 14, this.band() * (this.data()[0]?.b !== undefined ? 0.3 : 0.5))));
  gx = (i: number) => this.ml + i * this.band();
  protected plotH = computed(() => this.height() - this.mb - this.mt);
  y = (v: number) => this.mt + this.plotH() - (v / this.max()) * this.plotH();
  h = (v: number) => Math.max(v > 0 ? 2 : 0, (v / this.max()) * this.plotH());
  protected ticks = computed(() => [0, 1, 2, 3].map(i => { const v = (this.max() / 3) * i; return { v, y: this.y(v) }; }));
  protected labels = computed(() => {
    const n = this.data().length; const step = Math.max(1, Math.ceil(n / Math.max(1, Math.floor((this.w() - this.ml) / 46))));
    return this.data().map((d, i) => ({ i, t: d.label })).filter(x => x.i % step === 0);
  });
  protected tipX = computed(() => Math.min(this.w() - 70, Math.max(70, this.gx(this.hover() ?? 0) + this.band() / 2)));
  protected tipY = computed(() => { const d = this.data()[this.hover() ?? 0]; return Math.max(60, this.y(Math.max(d?.a ?? 0, d?.b ?? 0)) - 6); });
  protected aria = computed(() => 'Biểu đồ cột: ' + this.data().map(d => `${d.label} ${d.a}${d.b !== undefined ? '/' + d.b : ''}`).join(', '));
}

/* ───────────────────────── Smooth line / area ───────────────────────── */
@Component({
  selector: 'app-area',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <div class="wrap" [style.height.px]="height()">
    @if (data().length < 2 || !hasData()) { <div class="nodata small muted">Chưa đủ dữ liệu để vẽ biểu đồ</div> }
    @else {
    <svg [attr.width]="w()" [attr.height]="height()" role="img" [attr.aria-label]="aria()" (pointermove)="move($event)" (pointerleave)="hover.set(null)" (click)="clicked()">
      <defs>
        <linearGradient [attr.id]="gid" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" [attr.stop-color]="color()" stop-opacity=".22" /><stop offset="1" [attr.stop-color]="color()" stop-opacity="0" />
        </linearGradient>
      </defs>
      @for (t of ticks(); track t.v) {
        <line [attr.x1]="ml" [attr.x2]="w() - 6" [attr.y1]="t.y" [attr.y2]="t.y" class="grid" [class.zero]="t.v === 0" />
        <text [attr.x]="ml - 8" [attr.y]="t.y + 4" class="axis" text-anchor="end">{{ money() ? store.compact(t.v) : (t.v * 100).toFixed(0) + '%' }}</text>
      }
      <g class="reveal">
        @if (fill()) { <path [attr.d]="areaPath()" [attr.fill]="'url(#' + gid + ')'" /> }
        <path [attr.d]="linePath()" fill="none" [attr.stroke]="color()" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" />
        @if (line2()) { <path [attr.d]="line2Path()" fill="none" [attr.stroke]="color2()" stroke-width="2" stroke-dasharray="4 4" stroke-linecap="round" /> }
      </g>
      @for (l of labels(); track l.i) { <text [attr.x]="x(l.i)" [attr.y]="height() - 8" class="axis" text-anchor="middle">{{ l.t }}</text> }
      @if (hover() !== null) {
        <line [attr.x1]="x(hover()!)" [attr.x2]="x(hover()!)" [attr.y1]="mt" [attr.y2]="height() - mb" class="cross" />
        <circle [attr.cx]="x(hover()!)" [attr.cy]="y(data()[hover()!].v)" r="4.5" [attr.fill]="color()" stroke="var(--card)" stroke-width="2" />
      }
    </svg>
    @if (hover() !== null) {
      <div class="chart-tip" [style.left.px]="tipX()" [style.top.px]="y(data()[hover()!].v) - 10">
        <div class="strong">{{ data()[hover()!].label }}</div>
        <div>{{ fmtFn()(data()[hover()!].v) }}</div>
        @if (line2() && data()[hover()!].v2 !== undefined) { <div class="faint">{{ name2() }}: {{ fmtFn()(data()[hover()!].v2!) }}</div> }
      </div>
    }
    }
  </div>`,
  styles: [`
    :host { display: block; min-width: 0; }
    .wrap { position: relative; width: 100%; }
    svg { display: block; overflow: visible; cursor: crosshair; }
    .grid { stroke: var(--border); stroke-width: 1; stroke-dasharray: 2 4; } .grid.zero { stroke-dasharray: none; stroke: var(--border-strong); }
    .axis { fill: var(--text-3); font-size: 11px; font-variant-numeric: tabular-nums; }
    .cross { stroke: var(--border-strong); stroke-width: 1; }
    .reveal { animation: reveal 800ms var(--ease) both; }
    @keyframes reveal { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(-10px -10px -10px -10px); } }
    .nodata { height: 100%; display: grid; place-items: center; }
  `],
})
export class Area {
  protected store = inject(Store);
  readonly data = input.required<(PointDatum & { v2?: number })[]>();
  readonly height = input(220);
  readonly color = input('var(--chart-1)'); readonly color2 = input('var(--text-3)');
  readonly fill = input(true); readonly line2 = input(false); readonly name2 = input('');
  readonly money = input(true);
  readonly pick = output<PointDatum>();
  protected gid = 'g' + Math.random().toString(36).slice(2, 8);
  protected w = signal(320); protected hover = signal<number | null>(null);
  protected readonly ml = 46; protected readonly mb = 26; protected readonly mt = 10;
  constructor() { trackWidth(inject(ElementRef), n => this.w.set(n)); }
  protected fmtFn = computed(() => (this.money() ? (n: number) => this.store.money(n) : (n: number) => (n * 100).toFixed(0) + '%'));
  protected hasData = computed(() => this.data().some(d => d.v !== 0));
  protected dom = computed(() => {
    const vals = this.data().flatMap(d => [d.v, ...(this.line2() && d.v2 !== undefined ? [d.v2] : [])]); const hi = Math.max(0, ...vals), lo = Math.min(0, ...vals);
    const top = niceMax(hi || 1); const bot = lo < 0 ? -niceMax(-lo) : 0; return { top, bot };
  });
  x = (i: number) => this.ml + 6 + (i / Math.max(1, this.data().length - 1)) * (this.w() - this.ml - 18);
  y = (v: number) => { const { top, bot } = this.dom(); const H = this.height() - this.mb - this.mt; return this.mt + H - ((v - bot) / (top - bot || 1)) * H; };
  protected ticks = computed(() => { const { top, bot } = this.dom(); const n = 3; return Array.from({ length: n + 1 }, (_, i) => bot + ((top - bot) / n) * i).map(v => ({ v, y: this.y(v) })); });
  protected pts = computed(() => this.data().map((d, i) => [this.x(i), this.y(d.v)] as [number, number]));
  protected linePath = computed(() => smooth(this.pts()));
  protected areaPath = computed(() => { const p = this.pts(); if (!p.length) return ''; const z = this.y(0); return `${smooth(p)}L${p[p.length - 1][0]},${z}L${p[0][0]},${z}Z`; });
  protected line2Path = computed(() => smooth(this.data().map((d, i) => [this.x(i), this.y(d.v2 ?? 0)] as [number, number])));
  protected labels = computed(() => { const n = this.data().length; const step = Math.max(1, Math.ceil(n / Math.max(1, Math.floor((this.w() - this.ml) / 52)))); return this.data().map((d, i) => ({ i, t: d.label })).filter(l => l.i % step === 0); });
  protected tipX = computed(() => Math.min(this.w() - 70, Math.max(70, this.x(this.hover() ?? 0))));
  protected aria = computed(() => 'Biểu đồ đường: ' + this.data().map(d => `${d.label} ${d.v}`).join(', '));
  move(e: PointerEvent) {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect(); const px = e.clientX - r.left; const n = this.data().length;
    const i = Math.round(((px - this.ml - 6) / (this.w() - this.ml - 18)) * (n - 1)); this.hover.set(Math.min(n - 1, Math.max(0, i)));
  }
  clicked() { const i = this.hover(); if (i !== null) this.pick.emit(this.data()[i]); }
}

/* ───────────────────────── Donut ───────────────────────── */
export interface Slice { id: string; name: string; value: number; color: string; }
@Component({
  selector: 'app-donut',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <div class="d" [style.width.px]="size()" [style.height.px]="size()">
    <svg [attr.width]="size()" [attr.height]="size()" viewBox="0 0 100 100" role="img" [attr.aria-label]="'Biểu đồ tròn: ' + aria()">
      <circle cx="50" cy="50" r="38" fill="none" stroke="var(--card-2)" stroke-width="12" />
      @for (s of arcs(); track s.id) {
        <circle class="arc" cx="50" cy="50" r="38" fill="none" [attr.stroke]="s.color" [attr.stroke-width]="hover() === s.id ? 14 : 12"
          [attr.stroke-dasharray]="s.dash" [attr.stroke-dashoffset]="s.off" transform="rotate(-90 50 50)" [style.opacity]="hover() && hover() !== s.id ? .35 : 1"
          (pointerenter)="hover.set(s.id)" (pointerleave)="hover.set(null)" (click)="pick.emit(s.slice)" />
      }
    </svg>
    <div class="center">
      @if (active(); as a) { <div class="xs muted trunc">{{ a.name }}</div><div class="v num">{{ store.compact(a.value) }}</div><div class="xs faint">{{ (a.value / total() * 100).toFixed(0) }}%</div> }
      @else { <div class="xs muted">{{ label() }}</div><div class="v num">{{ store.compact(total()) }}</div> }
    </div>
  </div>`,
  styles: [`
    .d { position: relative; flex-shrink: 0; }
    .arc { cursor: pointer; transition: opacity 150ms, stroke-width 150ms; animation: sweep 700ms var(--ease) both; }
    @keyframes sweep { from { stroke-dasharray: 0 240; } }
    .center { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 22%; pointer-events: none; }
    .center .v { font-weight: 600; font-size: 1.15rem; line-height: 1.2; letter-spacing: -.01em; }
    .center .trunc { max-width: 100%; }
  `],
})
export class Donut {
  protected store = inject(Store);
  readonly slices = input.required<Slice[]>();
  readonly size = input(180); readonly label = input('Tổng chi');
  readonly pick = output<Slice>();
  protected hover = signal<string | null>(null);
  protected total = computed(() => this.slices().reduce((a, s) => a + s.value, 0));
  protected active = computed(() => this.slices().find(s => s.id === this.hover()));
  protected aria = computed(() => this.slices().map(s => `${s.name} ${s.value}`).join(', '));
  protected arcs = computed(() => {
    const C = 2 * Math.PI * 38; const tot = this.total() || 1; let cum = 0;
    return this.slices().filter(s => s.value > 0).map(s => { const f = s.value / tot; const gap = this.slices().length > 1 ? 1.6 : 0; const dash = `${Math.max(0, f * C - gap)} ${C}`; const off = -cum * C; cum += f; return { id: s.id, color: s.color, dash, off, slice: s }; });
  });
}

/* ───────────────────────── Sparkline ───────────────────────── */
@Component({
  selector: 'app-spark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<svg [attr.width]="width()" [attr.height]="height()" aria-hidden="true"><path [attr.d]="d()" fill="none" [attr.stroke]="color()" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" /></svg>`,
  styles: [`:host { display: inline-flex; line-height: 0; } svg { overflow: visible; }`],
})
export class Spark {
  readonly values = input.required<number[]>(); readonly width = input(96); readonly height = input(28); readonly color = input('var(--accent)');
  protected d = computed(() => {
    const v = this.values(); if (v.length < 2) return ''; const lo = Math.min(...v), hi = Math.max(...v); const w = this.width(), h = this.height();
    return smooth(v.map((x, i) => [(i / (v.length - 1)) * w, h - 3 - ((x - lo) / (hi - lo || 1)) * (h - 6)] as [number, number]));
  });
}

/* ───────────────────────── Circular progress ───────────────────────── */
@Component({
  selector: 'app-ring',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="r" [style.width.px]="size()" [style.height.px]="size()"><svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" fill="none" stroke="var(--card-2)" stroke-width="4.5"/><circle class="p" cx="20" cy="20" r="16" fill="none" [attr.stroke]="color()" stroke-width="4.5" stroke-linecap="round" [attr.stroke-dasharray]="dash()" transform="rotate(-90 20 20)"/></svg><span class="num">{{ (pct()*100).toFixed(0) }}%</span></div>`,
  styles: [`.r { position: relative; } svg { width: 100%; height: 100%; } span { position: absolute; inset: 0; display: grid; place-items: center; font-size: .78rem; font-weight: 600; } .p { transition: stroke-dasharray 700ms var(--ease); }`],
})
export class Ring {
  readonly pct = input.required<number>(); readonly size = input(64); readonly color = input('var(--accent)');
  protected dash = computed(() => { const C = 2 * Math.PI * 16; return `${Math.max(0, Math.min(1, this.pct())) * C} ${C}`; });
}
