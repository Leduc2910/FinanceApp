import { Injectable, signal } from '@angular/core';
import { Txn } from './models';

export interface Toast { id: number; msg: string; kind: 'ok' | 'err' | 'info'; action?: { label: string; fn: () => void }; }
export interface ConfirmReq { title: string; body: string; ok: string; danger?: boolean; resolve: (v: boolean) => void; }
export type TxnDraft = Partial<Txn> & { _editing?: boolean; /** confirming this recurring item: saving records its occurrence */ _recurringId?: string };

/** Cross-cutting UI state: toasts, confirm dialog, global overlays. */
@Injectable({ providedIn: 'root' })
export class Ui {
  readonly toasts = signal<Toast[]>([]);
  readonly confirmReq = signal<ConfirmReq | null>(null);
  readonly txnEditor = signal<TxnDraft | null>(null);
  readonly txnDetail = signal<string | null>(null);
  readonly palette = signal(false);
  readonly notifOpen = signal(false);
  readonly moreOpen = signal(false);
  readonly importOpen = signal(false);
  private n = 0;

  toast(msg: string, opts: { kind?: Toast['kind']; action?: Toast['action']; ms?: number } = {}) {
    const id = ++this.n;
    this.toasts.update(t => [...t.slice(-2), { id, msg, kind: opts.kind ?? 'ok', action: opts.action }]);
    setTimeout(() => this.dismiss(id), opts.ms ?? (opts.action ? 6000 : 3200));
  }
  dismiss(id: number) { this.toasts.update(t => t.filter(x => x.id !== id)); }

  confirm(title: string, body: string, ok = 'Xác nhận', danger = false): Promise<boolean> {
    return new Promise(resolve => this.confirmReq.set({ title, body, ok, danger, resolve }));
  }
  answer(v: boolean) { const r = this.confirmReq(); this.confirmReq.set(null); r?.resolve(v); }

  openTxn(draft: TxnDraft = {}) { this.txnEditor.set(draft); }
  closeTxn() { this.txnEditor.set(null); }
}
