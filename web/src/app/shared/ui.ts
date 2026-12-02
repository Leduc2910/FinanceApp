import { ChangeDetectionStrategy, Component, ElementRef, HostListener, OnDestroy, afterNextRender, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { Store } from '../core/store';
import { parseAmount } from '../core/util';
import { Icon } from './icon';

/* ───────────── Sheet: centered modal ≥768px, bottom sheet on mobile, optional right drawer ───────────── */
@Component({
  selector: 'app-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
  <div class="overlay" [class.right]="variant() === 'drawer'" (pointerdown)="down($event)" (click)="backdrop($event)">
    <div class="sheet" [class.wide]="variant() === 'wide'" [class.drawer]="variant() === 'drawer'" role="dialog" aria-modal="true" [attr.aria-label]="title()" tabindex="-1" #box>
      <div class="grabber"></div>
      <div class="sheet-head">
        <h2>{{ title() }}</h2>
        <div class="row gap-s"><ng-content select="[head]" /><button class="btn ghost icon sm" (click)="closed.emit()" aria-label="Đóng"><app-icon name="x" /></button></div>
      </div>
      <div class="sheet-body"><ng-content /></div>
      <ng-content select="[foot]" />
    </div>
  </div>`,
})
export class Sheet implements OnDestroy {
  readonly title = input('');
  readonly variant = input<'' | 'wide' | 'drawer'>('');
  readonly closed = output<void>();
  private el = inject(ElementRef<HTMLElement>);
  private downOnBackdrop = false;
  constructor() {
    document.body.style.overflow = 'hidden';
    afterNextRender(() => {
      const host = this.el.nativeElement as HTMLElement;
      const first = host.querySelector<HTMLElement>('input:not([type=checkbox]), select, textarea');
      (matchMedia('(pointer: fine)').matches ? first : null)?.focus?.() ?? host.querySelector<HTMLElement>('.sheet')?.focus();
    });
  }
  ngOnDestroy() { document.body.style.overflow = ''; }
  down(e: PointerEvent) { this.downOnBackdrop = (e.target as HTMLElement).classList.contains('overlay'); }
  backdrop(e: MouseEvent) { if (this.downOnBackdrop && (e.target as HTMLElement).classList.contains('overlay')) this.closed.emit(); }
  @HostListener('document:keydown.escape', ['$event']) esc(e: Event) { if (this.isTop()) { e.stopPropagation(); this.closed.emit(); } }
  private isTop() { const all = document.querySelectorAll('app-sheet'); return all[all.length - 1] === this.el.nativeElement; }
}

/* ───────────── Money input: formats thousands while typing, understands 250k / 1,5tr ───────────── */
@Component({
  selector: 'app-money-input',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <div class="mi" [class.invalid]="invalid()" [class.big]="big()">
    <input class="num" [attr.inputmode]="noKbd() ? 'none' : 'decimal'" autocomplete="off" [placeholder]="placeholder()" [value]="text()" (input)="onInput($any($event.target).value)" (blur)="commit()" [attr.aria-label]="label()" />
    <span class="cur">{{ store.currency() === 'VND' ? '₫' : store.currency() }}</span>
  </div>`,
  styles: [`
    .mi { display: flex; align-items: center; height: 46px; border: 1.5px solid var(--border); border-radius: var(--r); background: var(--card-2); padding: 0 1rem; gap: .5rem; transition: border-color 180ms, box-shadow 180ms; }
    .mi:focus-within { border-color: var(--accent); background: var(--card); box-shadow: 0 0 0 4px var(--accent-soft); }
    .mi.invalid { border-color: var(--expense); }
    input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; font-size: 1rem; height: 100%; text-align: right; }
    .cur { color: var(--text-3); font-weight: 500; }
    .big { height: 64px; border: 0; background: transparent; padding: 0; justify-content: center; }
    .big:focus-within { box-shadow: none; }
    .big input { font-size: 2.4rem; font-weight: 600; letter-spacing: -.02em; text-align: center; flex: 0 1 auto; width: 100%; max-width: 360px; }
    .big .cur { font-size: 1.4rem; }
    @media (max-width: 767px) { .mi:not(.big) { height: 46px; } input { font-size: 16px; } .big input { font-size: 2.2rem; } }
  `],
})
export class MoneyInput {
  protected store = inject(Store);
  readonly value = model<number>(0);
  readonly placeholder = input('0'); readonly invalid = input(false); readonly big = input(false); readonly label = input('Số tiền');
  readonly keypad = input(false);
  protected text = signal('');
  /** When a custom keypad is shown on touch screens, suppress the OS keyboard. */
  protected noKbd = () => this.keypad() && matchMedia('(max-width: 767px)').matches;
  constructor() {
    // keep text in sync when value changes from outside (keypad, presets, edit-load)
    effect(() => {
      const v = this.value();
      untracked(() => { const t = this.text(); if (!/[a-zA-Zỷ]/.test(t) && parseAmount(t) !== v) this.text.set(this.fmt(v)); });
    });
  }
  private fmt(n: number) { return n ? new Intl.NumberFormat(this.store.settings().locale).format(n) : ''; }
  onInput(raw: string) {
    const clean = raw.replace(/[^\d.,kKtrTRmMbBỷỶyY]/g, '');
    if (/[a-zA-Zỷ]/.test(clean)) { const v = parseAmount(clean); this.text.set(clean); this.value.set(Number.isFinite(v) ? v : 0); return; }
    // Plain digits: separators are only grouping marks from our own formatting (e.g. "4.450" + "0").
    const n = Number(clean.replace(/\D/g, '')) || 0; this.value.set(n); this.text.set(n ? this.fmt(n) : '');
  }
  commit() { const v = this.value(); this.text.set(this.fmt(v)); }
}

/* ───────────── Category / account icon chip ───────────── */
@Component({
  selector: 'app-ico',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `<span class="ico-box" [class.sm]="size() === 'sm'" [class.lg]="size() === 'lg'" [style.background]="'color-mix(in srgb, ' + color() + ' var(--ico-bg-pct), var(--card))'" [style.color]="'color-mix(in srgb, ' + color() + ' var(--ico-fg-pct), var(--ico-ink))'"><app-icon [name]="name()" [size]="size() === 'sm' ? 16 : size() === 'lg' ? 24 : 20" /></span>`,
  styles: [`:host { display: inline-flex; }`],
})
export class Ico {
  readonly name = input.required<string>(); readonly color = input('#8a8f9a'); readonly size = input<'sm' | 'md' | 'lg'>('md');
}

/* ───────────── Empty state ───────────── */
@Component({
  selector: 'app-empty',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `<div class="empty"><span class="ico-box"><app-icon [name]="icon()" [size]="24" /></span><h3>{{ title() }}</h3><p>{{ body() }}</p><ng-content /></div>`,
})
export class Empty { readonly icon = input('sparkles'); readonly title = input.required<string>(); readonly body = input(''); }

/* ───────────── Segmented tabs ───────────── */
@Component({
  selector: 'app-seg',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="seg" role="tablist" [class]="tone()">@for (o of options(); track o.v) { <button role="tab" [attr.aria-selected]="o.v === value()" [class.on]="o.v === value()" (click)="value.set(o.v)">{{ o.l }}</button> }</div>`,
})
export class Seg { readonly options = input.required<{ v: string; l: string }[]>(); readonly value = model<string>(''); readonly tone = input(''); }
