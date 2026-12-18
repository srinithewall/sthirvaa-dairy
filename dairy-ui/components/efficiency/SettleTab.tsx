'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Lock, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { rupees } from '@/lib/efficiency';
import { Card } from '@/components/efficiency/ui';
import { feedTypeLabel } from '@/components/ExpenseFeedFields';

interface Bill { id: number; date: string; category: string; description?: string | null; amount: number; group: string; feedType?: string | null }
interface Carry { id: number; expenseId?: number | null; sourceDate?: string | null; purpose?: string | null; amount: number; fromMonth: string; toMonth: string }
interface TopUp { month: string; amount: number; recovered: number }
interface Sheet {
  month: string; partner: string | null; sharePercent: number; minimum: number;
  milk: number; herd: Bill[]; herdBills: number; carriedIn: number; carriedOut: number;
  profit: number; share: number; topUpAdded: number; topUpRecovered: number; pay: number; owedBefore: number;
  young: Bill[]; youngBills: number; carries: Carry[]; topUps: TopUp[];
  settled: { at: string; by: string } | null; canReopen: boolean;
}

const shift = (m: string, d: number) => {
  const [y, mo] = m.split('-').map(Number);
  const t = new Date(y, mo - 1 + d, 1);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
};
const monthName = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
const thisMonth = () => new Date().toISOString().slice(0, 7);

/** Bills grouped as the family reads them. */
function headOf(b: Bill): string {
  if (b.group === 'FEED') {
    const t = b.feedType;
    return t === 'DRY_FODDER' || t === 'GREEN_FODDER' || t === 'BRAN' ? 'Fodder' : 'Feed';
  }
  return ({ VET: 'Vet', LABOUR: 'Salary', TRANSPORT: 'Transport' } as Record<string, string>)[b.group] ?? 'Other';
}

function Line({ label, value, strong, muted }: { label: React.ReactNode; value: React.ReactNode; strong?: boolean; muted?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-1.5 ${strong ? 'text-[16px] font-black' : 'text-[14px] font-bold'} ${muted ? 'text-text3' : 'text-text'}`}>
      <div className="min-w-0">{label}</div>
      <div className="tabular-nums whitespace-nowrap">{value}</div>
    </div>
  );
}

/** The monthly settlement: milking herd (shared) vs calves & heifers (owner), carry-forwards, partner pay, Settle. */
export default function SettleTab() {
  const [month, setMonth] = useState(thisMonth());
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [carryFor, setCarryFor] = useState<Bill | null>(null);

  const load = useCallback((m: string) => {
    setSheet(null);
    setErr('');
    api.get(`/settlement/${m}`).then(r => setSheet(r.data)).catch(() => setErr("Couldn't load. Try again."));
  }, []);
  useEffect(() => { load(month); }, [month, load]);

  const act = async (fn: () => Promise<{ data: Sheet }>) => {
    setBusy(true);
    setErr('');
    try { setSheet((await fn()).data); }
    catch (e: any) { setErr(e?.response?.data?.message || "Couldn't save."); }
    finally { setBusy(false); }
  };

  const heads = useMemo(() => {
    const m = new Map<string, Bill[]>();
    (sheet?.herd ?? []).forEach(b => m.set(headOf(b), [...(m.get(headOf(b)) ?? []), b]));
    return ['Feed', 'Fodder', 'Salary', 'Vet', 'Transport', 'Other'].filter(h => m.has(h)).map(h => ({ head: h, bills: m.get(h)! }));
  }, [sheet]);

  const locked = !!sheet?.settled;

  return (
    <div className="space-y-3 max-w-xl">
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => setMonth(shift(month, -1))} className="p-2 rounded-lg border border-border-custom" aria-label="Previous month"><ChevronLeft size={16} /></button>
        <div className="text-[16px] font-black text-text flex items-center gap-2">{monthName(month)}{locked && <Lock size={14} className="text-brand" />}</div>
        <button type="button" onClick={() => setMonth(shift(month, 1))} disabled={month >= thisMonth()} className="p-2 rounded-lg border border-border-custom disabled:opacity-30" aria-label="Next month"><ChevronRight size={16} /></button>
      </div>
      {err && <div className="text-[12px] font-bold text-danger">{err}</div>}
      {!sheet ? <div className="py-16 text-center text-text3 text-[13px]">{err ? '' : 'Loading…'}</div> : (
        <>
          {/* Milking herd: shared */}
          <Card className="px-4 py-2">
            <div className="text-[11px] font-black text-text3 uppercase tracking-wider pt-2">Milking herd</div>
            <Line label="Milk" value={rupees(sheet.milk)} />
            <div className="border-t border-border-custom" />
            {heads.map(({ head, bills }) => {
              const total = bills.reduce((t, b) => t + b.amount, 0);
              const isOpen = open === head;
              return (
                <div key={head}>
                  <button type="button" className="w-full" onClick={() => setOpen(isOpen ? null : head)}>
                    <Line label={<span className="inline-flex items-center gap-1">{head}{isOpen ? <ChevronUp size={14} className="text-text3" /> : <ChevronDown size={14} className="text-text3" />}</span>}
                      value={`− ${rupees(total)}`} />
                  </button>
                  {isOpen && (
                    <div className="pb-2 pl-3 space-y-1">
                      {bills.map(b => (
                        <div key={b.id} className="flex items-center gap-2 text-[12px] font-bold text-text2">
                          <span className="w-12 shrink-0 text-text3">{b.date.slice(8)}/{b.date.slice(5, 7)}</span>
                          <span className="flex-1 min-w-0 truncate" title={b.description ?? ''}>{feedTypeLabel(b.feedType) ?? b.category} · {b.description}</span>
                          <span className="tabular-nums">{rupees(b.amount)}</span>
                          {!locked && (
                            <button type="button" onClick={() => setCarryFor(b)} aria-label="Carry to a later month"
                              className="p-1 rounded border border-border-custom text-text3 hover:text-brand hover:border-brand"><ArrowRight size={12} /></button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            {sheet.carriedOut > 0 && <Line label="Carried to later" value={`+ ${rupees(sheet.carriedOut)}`} muted />}
            {sheet.carriedIn > 0 && <Line label="Carried in" value={`− ${rupees(sheet.carriedIn)}`} />}
            <div className="border-t-2 border-text" />
            <Line label="Profit" value={<span className={sheet.profit < 0 ? 'text-danger' : 'text-brand'}>{rupees(sheet.profit)}</span>} strong />
          </Card>

          {/* Partner pay */}
          <Card className="px-4 py-2">
            <div className="text-[11px] font-black text-text3 uppercase tracking-wider pt-2">{sheet.partner ?? 'Partner'}</div>
            <Line label={`${Math.round(sheet.sharePercent)}%`} value={rupees(sheet.share)} />
            {sheet.minimum > 0 && <Line label="Minimum" value={rupees(sheet.minimum)} muted />}
            {sheet.topUpAdded > 0 && <Line label="Top-up, carried forward" value={`+ ${rupees(sheet.topUpAdded)}`} muted />}
            {sheet.topUpRecovered > 0 && <Line label="Top-up back" value={`− ${rupees(sheet.topUpRecovered)}`} muted />}
            <div className="border-t-2 border-text" />
            <Line label="Pay" value={rupees(sheet.pay)} strong />
          </Card>

          {/* Calves & heifers: the owner's */}
          <Card className="px-4 py-1">
            <button type="button" className="w-full" onClick={() => setOpen(open === 'young' ? null : 'young')}>
              <Line label={<span className="inline-flex items-center gap-1">Calves &amp; heifers{open === 'young' ? <ChevronUp size={14} className="text-text3" /> : <ChevronDown size={14} className="text-text3" />}</span>}
                value={rupees(sheet.youngBills)} />
            </button>
            {open === 'young' && (
              <div className="pb-2 pl-3 space-y-1">
                {sheet.young.map(b => (
                  <div key={b.id} className="flex items-center gap-2 text-[12px] font-bold text-text2">
                    <span className="w-12 shrink-0 text-text3">{b.date.slice(8)}/{b.date.slice(5, 7)}</span>
                    <span className="flex-1 min-w-0 truncate">{feedTypeLabel(b.feedType) ?? b.category} · {b.description}</span>
                    <span className="tabular-nums">{rupees(b.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Carry-forwards */}
          {(sheet.carries.length > 0 || sheet.topUps.length > 0) && (
            <Card className="px-4 py-2">
              <div className="text-[11px] font-black text-text3 uppercase tracking-wider pt-2 pb-1">Carry-forward</div>
              {sheet.carries.map(c => (
                <div key={c.id} className="flex items-center gap-2 py-1.5 text-[12px] font-bold text-text border-t border-border-custom first:border-t-0">
                  <div className="flex-1 min-w-0">
                    <div className="truncate">{c.purpose || '—'}</div>
                    <div className="text-text3 text-[11px]">{c.sourceDate ? `${c.sourceDate} · ` : ''}{monthName(c.fromMonth)} → {monthName(c.toMonth)}</div>
                  </div>
                  <span className="tabular-nums">{rupees(c.amount)}</span>
                  {!locked && (
                    <button type="button" aria-label="Remove" disabled={busy}
                      onClick={() => act(() => api.delete(`/settlement/${month}/carry/${c.id}`))}
                      className="p-1 text-text3 hover:text-danger"><Trash2 size={13} /></button>
                  )}
                </div>
              ))}
              {sheet.topUps.map(t => (
                <div key={`t${t.month}`} className="flex items-center gap-2 py-1.5 text-[12px] font-bold text-text border-t border-border-custom">
                  <div className="flex-1 min-w-0">
                    <div>Minimum pay top-up</div>
                    <div className="text-text3 text-[11px]">{monthName(t.month)} · back {rupees(t.recovered)}</div>
                  </div>
                  <span className="tabular-nums">{rupees(t.amount - t.recovered)}</span>
                </div>
              ))}
            </Card>
          )}

          {/* Settle */}
          {locked ? (
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-[12px] font-bold text-brand inline-flex items-center gap-1.5"><Lock size={13} />
                {sheet.settled!.by} · {new Date(sheet.settled!.at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</span>
              {sheet.canReopen && (
                <button type="button" disabled={busy} onClick={() => act(() => api.delete(`/settlement/${month}/settle`))}
                  className="px-3 py-1.5 rounded-lg border border-border-custom text-[12px] font-bold text-text2">Reopen</button>
              )}
            </div>
          ) : (
            <button type="button" disabled={busy} onClick={() => act(() => api.post(`/settlement/${month}/settle`))}
              className="w-full py-3 rounded-radius-custom-lg bg-brand text-white text-[14px] font-black disabled:opacity-60 inline-flex items-center justify-center gap-2">
              <Lock size={15} /> Settle {monthName(month)} · {rupees(sheet.pay)}
            </button>
          )}
        </>
      )}

      {carryFor && sheet && (
        <CarryDialog bill={carryFor} month={month} busy={busy} onClose={() => setCarryFor(null)}
          onSave={body => act(() => api.post(`/settlement/${month}/carry`, body)).then(() => setCarryFor(null))} />
      )}
    </div>
  );
}

function CarryDialog({ bill, month, busy, onClose, onSave }: {
  bill: Bill; month: string; busy: boolean; onClose: () => void; onSave: (b: object) => void;
}) {
  const [amount, setAmount] = useState(String(bill.amount));
  const [to, setTo] = useState(shift(month, 1));
  const [purpose, setPurpose] = useState(bill.description ?? '');
  const input = 'w-full bg-white border border-border-custom rounded-lg px-2.5 py-2 text-[14px] font-bold text-text';
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50" onClick={onClose}>
      <div className="bg-white w-full max-w-sm rounded-[20px] p-5 space-y-3" onClick={e => e.stopPropagation()}>
        <div className="text-[14px] font-black text-text">{bill.date} · {rupees(bill.amount)}</div>
        <div className="flex gap-2">
          <div className="flex items-center flex-1 bg-white border border-border-custom rounded-lg px-2.5">
            <span className="text-text3 font-bold">₹</span>
            <input type="number" min={1} max={bill.amount} value={amount} onChange={e => setAmount(e.target.value)} aria-label="Amount"
              className="w-full py-2 pl-1 text-[14px] font-bold text-text tabular-nums outline-none" />
          </div>
          <ArrowRight size={18} className="self-center text-text3" />
          <input type="month" min={shift(month, 1)} value={to} onChange={e => setTo(e.target.value)} aria-label="To month" className={`${input} flex-1`} />
        </div>
        <input value={purpose} onChange={e => setPurpose(e.target.value)} placeholder="Purpose" aria-label="Purpose" className={input} />
        <div className="flex gap-2 justify-end">
          <button type="button" onClick={onClose} className="px-3 py-2 rounded-lg border border-border-custom text-[12px] font-bold text-text2">Cancel</button>
          <button type="button" disabled={busy} onClick={() => onSave({ expenseId: bill.id, amount: Number(amount), toMonth: to, purpose })}
            className="px-4 py-2 rounded-lg bg-brand text-white text-[12px] font-black disabled:opacity-60">Carry</button>
        </div>
      </div>
    </div>
  );
}
