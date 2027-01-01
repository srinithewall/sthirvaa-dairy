'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, Ban, Check, ChevronLeft, ChevronRight, ClipboardCheck, Link2, ListTree, Lock, Undo2, Unlock, Wallet, Wand2, X } from 'lucide-react';
import Link from 'next/link';
import { openReview } from '@/components/MonthReviewModal';
import api from '@/lib/api';
import { carryWarnPercent } from '@/lib/carryWarning';

/** The partner accounts for one month (see SettlementService): sides, carry-forwards, pay, meeting lock. */
export interface Bill { id: number; date: string; category: string; description?: string | null; amount: number; group: string; feedType?: string | null }
export interface Carry {
  id: number; expenseId?: number | null; sourceDate?: string | null; purpose?: string | null; amount: number; fromMonth: string; toMonth: string;
  /** A bill of toMonth marked as the part of an earlier bill (split by hand): no total changes. */
  inLedger?: boolean;
  /** Cancelled by an admin: kept on record, struck through, no longer counted. */
  cancelled?: boolean; cancelledAt?: string; cancelledBy?: string; cancelReason?: string;
}
export interface Sheet {
  month: string; partner: string | null; sharePercent: number; minimum: number;
  milk: number;
  /** What the revenue is made of: milk by buyer, then any other income. */
  revenue?: { label: string; amount: number; litres: number | null; date: string | null }[];
  herd: Bill[]; herdBills: number; carriedIn: number; carriedOut: number;
  profit: number; share: number; topUpAdded: number; topUpRecovered: number; pay: number; owedBefore: number;
  young: Bill[]; youngBills: number; carries: Carry[]; topUps: { month: string; amount: number; recovered: number }[];
  /** expense id → HERD (lactation), YOUNG (heifers & calves), PARTNER (partner's own pay) or OUT (unaccounted). */
  sides: Record<string, string>;
  settled: { at: string; by: string; notes?: string | null } | null; canReopen: boolean;
  /** Carry to next month that leaves targetProfit (pays exactly the minimum); carryable = feed bills left to carry. */
  recommendCarry?: number; carryable?: number; targetProfit?: number; monthOver?: boolean;
  /** The partner's own pay bills this month (what was actually paid against the share). */
  /** Settings → Settlement switches. */
  features?: Partial<Record<'partnerShareLactation' | 'partnerShareHeifers' | 'carryForward' | 'paySalary' | 'monthlyMeeting' | 'monthlyReview', boolean>>;
  heifersShared?: boolean;
  partnerPaid?: number; paidToPartner?: { id: number; date: string | null; amount: number; description?: string | null }[];
}

const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
export const shiftMonth = (m: string, d: number) => {
  const [y, mo] = m.split('-').map(Number);
  const t = new Date(y, mo - 1 + d, 1);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
};
const monthName = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
const thisMonth = () => new Date().toISOString().slice(0, 7);

/** Loads the sheet for a month (null for "All time"), again whenever `refresh` changes. */
export function usePartnerSheet(month: string | null, refresh: unknown) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const load = useCallback(() => {
    if (!month) { setSheet(null); return; }
    api.get(`/settlement/${month}`).then(r => setSheet(r.data)).catch(() => setSheet(null));
  }, [month]);
  useEffect(() => { load(); }, [load, refresh]);
  const act = async (fn: () => Promise<{ data: Sheet }>) => {
    setBusy(true);
    setErr('');
    try { setSheet((await fn()).data); return true; }
    catch (e: any) { setErr(e?.response?.data?.message || "Couldn't save."); return false; }
    finally { setBusy(false); }
  };
  return { sheet, busy, err, act, reload: load };
}
export type PartnerSheet = ReturnType<typeof usePartnerSheet>;

/** From the 6th: last month (YYYY-MM) while its monthly meeting isn't ticked, else null. */
export function useMeetingDue() {
  const [due, setDue] = useState<string | null>(null);
  useEffect(() => {
    if (new Date().getDate() < 6) return;
    const last = shiftMonth(thisMonth(), -1);
    api.get(`/settlement/${last}`).then(r => setDue(r.data.settled || r.data.features?.monthlyMeeting === false ? null : last)).catch(() => setDue(null));
  }, []);
  return due;
}

/**
 * Bills to carry for a target amount: up to `max` bills, each time the one closest to what is still left
 * (it may go over by at most `tolerance`), and only while it brings the total closer to the target.
 * E.g. 50,000 → 46,840, then 2,900 for the 3,160 left, then 250 for the 260 left.
 */
export function pickClosest(bills: { id: number; left: number }[], target: number, max = 4, tolerance = 1000): number[] {
  const ids: number[] = [];
  let rem = Math.round(target);
  while (ids.length < max && rem > 0) {
    const best = bills
      .filter(b => b.left > 0 && !ids.includes(b.id) && b.left <= rem + tolerance)
      .sort((a, b) => Math.abs(a.left - rem) - Math.abs(b.left - rem))[0];
    if (!best || Math.abs(rem - best.left) >= rem) break;
    ids.push(best.id);
    rem -= best.left;
  }
  return ids;
}

/** The settlement window: Lactation | Revenue, carry-forwards, salary, monthly meeting tick. */
export default function SettlementWindow({ ps, isAdmin, onClose, onFilter, onMonth }: {
  ps: PartnerSheet; isAdmin: boolean; onClose: () => void; onFilter: (side: 'HERD' | 'YOUNG') => void;
  /** Step the window to the previous (-1) or next (+1) month. */
  onMonth?: (delta: number) => void;
}) {
  const { sheet, busy, err, act } = ps;
  const [showPay, setShowPay] = useState(false);
  const [cancelling, setCancelling] = useState<Carry | null>(null);
  const [billOf, setBillOf] = useState<Carry | null>(null);
  const [payConfirm, setPayConfirm] = useState(false);
  const [tick, setTick] = useState(false);
  const [notes, setNotes] = useState('');
  const [breakdown, setBreakdown] = useState<'EXPENSES' | 'REVENUE' | null>(null);
  const [carryAmt, setCarryAmt] = useState('');
  const [picked, setPicked] = useState<number[]>([]);
  const [expenseIn, setExpenseIn] = useState('');
  /** The percent crossed, while asking before a large carry-forward. */
  const [warnAt, setWarnAt] = useState<number | null>(null);
  const [view, setView] = useState<'HERD' | 'YOUNG'>('HERD');
  useEffect(() => { setTick(false); setNotes(''); setBreakdown(null); setCarryAmt(''); setPicked([]); setExpenseIn(''); setPayConfirm(false); setWarnAt(null); }, [sheet?.month]);
  if (!sheet) return null;
  const m = sheet.month;
  const locked = !!sheet.settled;
  const carriedIn = sheet.carries.filter(c => c.toMonth === m);
  const carriedOut = sheet.carries.filter(c => c.fromMonth === m);
  const live = (c: Carry) => !c.cancelled;
  const revenueGap = locked ? sheet.milk - (sheet.revenue ?? []).reduce((t, r) => t + r.amount, 0) : 0;
  const next = shiftMonth(m, 1);
  // What is left of each of the month's lactation bills after what is already carried out.
  const outOf = (id: number) => carriedOut.filter(c => live(c) && c.expenseId === id).reduce((u, c) => u + c.amount, 0);
  // A bill of this month marked as carried in (split by hand) can be carried on too.
  const inBills = carriedIn.filter(c => live(c) && c.inLedger && c.expenseId != null);
  const lefts = [
    ...sheet.herd.map(b => ({ id: b.id, left: Math.round(b.amount - outOf(b.id)) })),
    ...inBills.map(c => ({ id: c.expenseId as number, left: Math.round(c.amount - outOf(c.expenseId as number)) })),
  ];
  const lactation = sheet.herdBills - sheet.carriedOut + sheet.carriedIn;
  const leftTotal = lefts.reduce((t, b) => t + Math.max(0, b.left), 0);
  const pickedTotal = lefts.filter(b => picked.includes(b.id)).reduce((t, b) => t + b.left, 0);
  // Recommended: what leaves the profit that pays exactly the minimum.
  const recommended = Math.min(leftTotal, Math.max(0, Math.round((sheet.targetProfit ?? 0) - sheet.profit)));
  const feat = (k: keyof NonNullable<Sheet['features']>) => sheet.features?.[k] !== false && (k !== 'partnerShareHeifers' || !!sheet.features?.[k]);
  const carryOn = feat('carryForward');
  const canCarry = !locked && carryOn && leftTotal > 0;
  const carryNum = Math.max(0, Math.round(Number(carryAmt) || 0));
  const expenseShown = expenseIn !== '' ? expenseIn : String(Math.round(lactation - carryNum));
  // Profit from what is ticked (what will actually move), else from the amount typed.
  const moving = picked.length > 0 ? pickedTotal : carryNum;
  const profitAfter = Math.round(sheet.milk - (lactation - moving) - (sheet.heifersShared ? sheet.youngBills : 0));
  // Partner share: their percent of the profit (after any carry being set up); blank when there is no profit.
  const shareNow = locked ? sheet.share : Math.round(profitAfter * sheet.sharePercent / 100);
  const pick = (amount: string) => {
    setCarryAmt(amount);
    const n = Math.round(Number(amount) || 0);
    setPicked(n > 0 ? pickClosest(lefts, n) : []);
    if (n > 0) setBreakdown('EXPENSES');
  };
  const carryPicked = async () => {
    setWarnAt(null);
    if (await act(() => api.post(`/settlement/${m}/carry-bills`, { expenseIds: picked }))) { setPicked([]); setCarryAmt(''); setExpenseIn(''); }
  };
  // Ask first when this carry moves more than the Settings percent of the expenses still in the month.
  const askThenCarry = async () => {
    const percent = await carryWarnPercent();
    if (pickedTotal * 100 > percent * lactation) setWarnAt(percent);
    else await carryPicked();
  };
  const toggle = (id: number) => {
    const nextPicked = picked.includes(id) ? picked.filter(x => x !== id) : [...picked, id];
    setPicked(nextPicked);
    setCarryAmt(String(lefts.filter(b => nextPicked.includes(b.id)).reduce((t, b) => t + b.left, 0) || ''));
    setExpenseIn('');
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <div className="bg-white w-full max-w-sm rounded-[24px] overflow-hidden shadow-2xl max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <Band onClose={onClose} sticky title={
          <>
            {onMonth && (
              <button type="button" onClick={() => onMonth(-1)} aria-label="Previous month" className="p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/10">
                <ChevronLeft size={22} />
              </button>
            )}
            <span className="inline-flex items-center gap-2 min-w-[150px] justify-center">{monthName(m)}{locked && <Lock size={18} />}</span>
            {onMonth && (
              <button type="button" onClick={() => onMonth(1)} disabled={m >= thisMonth()} aria-label="Next month"
                className="p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent">
                <ChevronRight size={22} />
              </button>
            )}
          </>
        } />

        {/* The partners' monthly review for this month: summary, leg checks, sign-off. */}
        <button type="button" onClick={() => openReview(m)}
          className="mx-4 mt-3 flex items-center justify-center gap-1.5 rounded-xl border border-border-custom py-2 text-[13px] font-black text-brand hover:bg-surface2">
          <ClipboardCheck size={15} /> Monthly review <ChevronRight size={14} />
        </button>

        {/* Lactation (shared with the partner) | Heifers (the company's own) */}
        <div className="px-4 pt-3 pb-1">
          <div className="flex rounded-lg border border-border-custom overflow-hidden text-[11px] font-black uppercase tracking-widest" role="group">
            {(['HERD', 'YOUNG'] as const).map(v => (
              <button key={v} type="button" onClick={() => setView(v)} aria-pressed={view === v}
                className={`flex-1 py-2 ${view === v ? 'bg-[#1b4332] text-white' : 'bg-white text-text2'}`}>
                {v === 'HERD' ? 'Lactation' : 'Heifers'}
              </button>
            ))}
          </div>
        </div>

        {view === 'YOUNG' ? (
          <div className="border-b border-border-custom">
            <button type="button" onClick={() => onFilter('YOUNG')} className="w-full px-4 py-3 text-left hover:bg-surface2">
              <div className="text-[10px] font-black text-text3 uppercase tracking-widest">Heifers</div>
              <div className="text-[20px] font-black text-text tabular-nums">{rupees(sheet.youngBills)}</div>
            </button>
            <div className="px-4 pb-2">
              {[...sheet.young].sort((x, y) => y.amount - x.amount).map(b => (
                <div key={b.id} className="flex items-center gap-2 py-1 text-[12px] font-bold text-text">
                  <div className="flex-1 min-w-0">
                    <div className="truncate">{b.description || b.category}</div>
                    <div className="text-[11px] text-text3">{b.date}</div>
                  </div>
                  <span className="tabular-nums">{rupees(b.amount)}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <>
        {/* Lactation costs (tap to list those bills) | this month's milk money */}
        <div className="grid grid-cols-2 divide-x divide-border-custom border-b border-border-custom">
          <div className="relative">
            <button type="button" onClick={() => onFilter('HERD')} className="w-full p-4 text-left hover:bg-surface2">
              <div className="text-[10px] font-black text-text3 uppercase tracking-widest">Expenses</div>
              <div className="text-[20px] font-black text-text tabular-nums">{rupees(sheet.herdBills - sheet.carriedOut + sheet.carriedIn)}</div>
            </button>
            <BreakdownButton label="Expenses breakdown" open={breakdown === 'EXPENSES'} onClick={() => setBreakdown(b => b === 'EXPENSES' ? null : 'EXPENSES')} />
          </div>
          <div className="relative p-4">
            {(sheet.revenue ?? []).length > 0 && (
              <BreakdownButton label="Revenue breakdown" open={breakdown === 'REVENUE'} onClick={() => setBreakdown(b => b === 'REVENUE' ? null : 'REVENUE')} />
            )}
            <div className="text-[10px] font-black text-text3 uppercase tracking-widest">Revenue</div>
            <div className="text-[20px] font-black text-text tabular-nums">{rupees(sheet.milk)}</div>
          </div>
        </div>

        {breakdown === 'REVENUE' && (
          <div className="border-b border-border-custom bg-surface2/40 px-4 py-2">
            {(sheet.revenue ?? []).map((r, i) => (
              <div key={i} className="flex items-center gap-2 py-1 text-[12px] font-bold text-text">
                <div className="flex-1 min-w-0">
                  <div className="truncate">{r.label}</div>
                  {(r.date || r.litres != null) && (
                    <div className="text-[11px] text-text3">
                      {r.date ?? `${r.litres!.toLocaleString('en-IN')} L${r.litres! > 0 ? ` × ${rupees(r.amount / r.litres!)}` : ''}`}
                    </div>
                  )}
                </div>
                <span className="tabular-nums">{rupees(r.amount)}</span>
              </div>
            ))}
            {/* A locked month keeps the agreed revenue; income entered since shows as the difference */}
            {Math.abs(revenueGap) > 2 && (
              <div className="flex justify-between py-1 text-[12px] font-bold text-text3">
                <span>Changed after lock</span><span className="tabular-nums">{revenueGap < 0 ? '−' : ''}{rupees(Math.abs(revenueGap))}</span>
              </div>
            )}
          </div>
        )}

        {breakdown === 'EXPENSES' && (
          <div className="border-b border-border-custom bg-surface2/40">
            {carriedIn.some(live) && (
              <div className="px-4 py-2 border-b border-border-custom">
                <div className="flex justify-between text-[10px] font-black text-text3 uppercase tracking-widest py-1">
                  <span>Carried in</span><span className="tabular-nums">{rupees(sheet.carriedIn)}</span>
                </div>
                {carriedIn.filter(live).map(c => {
                  const id = c.inLedger && c.expenseId != null ? c.expenseId : null;
                  const out = id == null ? [] : carriedOut.filter(o => live(o) && o.expenseId === id);
                  const left = id == null ? 0 : Math.round(c.amount - outOf(id));
                  return (
                    <label key={c.id} className={`flex items-center gap-2 py-1 text-[12px] font-bold ${id != null && left <= 0 ? 'text-text3' : 'text-text'} ${id != null && left > 0 ? 'cursor-pointer' : ''}`}>
                      {!locked && carryOn && (
                        <input type="checkbox" disabled={id == null || left <= 0 || busy} checked={id != null && picked.includes(id)}
                          aria-label={`Carry to ${monthName(next)}`} onChange={() => id != null && toggle(id)}
                          className="w-4 h-4 accent-[#1b4332] shrink-0" />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="truncate">{c.purpose || '—'}</div>
                        <div className="text-[11px] text-text3">
                          {c.sourceDate ?? ''} · {monthName(c.fromMonth)}
                          <button type="button" aria-label="Original bill" title="Original bill"
                            onClick={e => { e.preventDefault(); e.stopPropagation(); setBillOf(c); }}
                            className="ml-1.5 align-middle text-brand hover:text-text"><Link2 size={13} className="inline" /></button>
                          {out.map(o => (
                            <Carried key={o.id} carry={o} canUndo={isAdmin && !locked} busy={busy} onUndo={() => setCancelling(o)} />
                          ))}
                        </div>
                      </div>
                      <span className={`tabular-nums ${id != null && left <= 0 ? 'line-through' : ''}`}>{rupees(id != null && left > 0 ? left : c.amount)}</span>
                    </label>
                  );
                })}
              </div>
            )}
            <div className="px-4 py-2">
              <div className="flex justify-between text-[10px] font-black text-text3 uppercase tracking-widest py-1">
                <span>{monthName(m)}</span><span className="tabular-nums">{rupees(sheet.herdBills - sheet.carriedOut)}</span>
              </div>
              {[...sheet.herd].sort((x, y) => y.amount - x.amount).map(b => {
                const out = carriedOut.filter(c => live(c) && c.expenseId === b.id);
                const moved = out.reduce((t, c) => t + c.amount, 0);
                const left = Math.round(b.amount - moved);
                const on = picked.includes(b.id);
                return (
                  <label key={b.id} className={`flex items-center gap-2 py-1 text-[12px] font-bold ${left > 0 ? 'text-text cursor-pointer' : 'text-text3'}`}>
                    {!locked && carryOn && (
                      <input type="checkbox" disabled={left <= 0 || busy} checked={on} aria-label={`Carry to ${monthName(next)}`}
                        onChange={() => toggle(b.id)}
                        className="w-4 h-4 accent-[#1b4332] shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="truncate">{b.description || b.category}</div>
                      <div className="text-[11px] text-text3">
                        {b.date}
                        {out.map(c => (
                            <Carried key={c.id} carry={c} canUndo={isAdmin && !locked} busy={busy} onUndo={() => setCancelling(c)} />
                          ))}
                      </div>
                    </div>
                    <span className={`tabular-nums ${left <= 0 ? 'line-through' : ''}`}>{rupees(left > 0 ? left : b.amount)}</span>
                  </label>
                );
              })}
              {canCarry && (
                <div className="mt-2 pt-2 border-t border-border-custom space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="w-16 text-[10px] font-black text-text3 uppercase tracking-widest">Carry</span>
                    <div className="flex items-center flex-1 bg-white border border-border-custom rounded-lg px-2.5">
                      <span className="text-text3 font-bold">₹</span>
                      <input type="number" min={0} max={leftTotal} step={1} value={carryAmt}
                        onChange={e => { setExpenseIn(''); pick(e.target.value); }}
                        aria-label={`Carry to ${monthName(next)}`} placeholder="0"
                        className="w-full py-1.5 pl-1 text-[14px] font-bold text-text tabular-nums outline-none" />
                    </div>
                    <button type="button" onClick={() => { setExpenseIn(''); pick(String(recommended)); }}
                      aria-label="Recommended" title={`Recommended: ${rupees(recommended)} for ${rupees(sheet.targetProfit ?? 0)} profit${sheet.monthOver ? '' : ' (milk so far)'}`}
                      className={`p-1.5 rounded-lg border ${sheet.monthOver ? 'border-brand text-brand' : 'border-border-custom text-text3'}`}>
                      <Wand2 size={16} />
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-16 text-[10px] font-black text-text3 uppercase tracking-widest">Expense</span>
                    <div className="flex items-center flex-1 bg-white border border-border-custom rounded-lg px-2.5">
                      <span className="text-text3 font-bold">₹</span>
                      <input type="number" min={0} max={lactation} step={1} value={expenseShown}
                        onChange={e => {
                          setExpenseIn(e.target.value);
                          const v = Math.round(Number(e.target.value) || 0);
                          pick(String(Math.max(0, Math.round(lactation - v))));
                        }}
                        aria-label="Expense" className="w-full py-1.5 pl-1 text-[14px] font-bold text-text tabular-nums outline-none" />
                    </div>
                    <span className="w-[30px]" />
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-16 text-[10px] font-black text-text3 uppercase tracking-widest">Profit</span>
                    <span className={`flex-1 px-2.5 text-[16px] font-black tabular-nums ${profitAfter < 0 ? 'text-danger' : 'text-text'}`}>{rupees(profitAfter)}</span>
                  </div>
                </div>
              )}
              {picked.length > 0 && !locked && carryOn && (
                <button type="button" disabled={busy}
                  onClick={askThenCarry}
                  className="mt-2 w-full py-2.5 rounded-lg bg-brand text-white text-[13px] font-black disabled:opacity-60 inline-flex items-center justify-center gap-2">
                  <ArrowRight size={14} /> {monthName(next)} <span className="tabular-nums">{rupees(pickedTotal)}</span> · {picked.length}
                </button>
              )}
            </div>
          </div>
        )}
          </>
        )}

        <div className="p-6 space-y-3">
          {((view === 'HERD' && feat('partnerShareLactation')) || (view === 'YOUNG' && feat('partnerShareHeifers'))) && (<>
          <button type="button" onClick={() => setShowPay(true)}
            className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg border border-border-custom text-[13px] font-black text-text hover:border-brand">
            <span>Partner Share</span><span className="tabular-nums">{rupees(Math.max(0, shareNow))}</span>
          </button>
          {(() => {
            const balance = Math.max(0, shareNow) - (sheet.partnerPaid ?? 0);
            const last = `${m}-${String(new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate()).padStart(2, '0')}`;
            const today = new Date().toISOString().slice(0, 10);
            const payDate = today < last ? today : last;
            const canPay = !locked && !!sheet.monthOver && balance > 0;
            if (!feat('paySalary') && (sheet.paidToPartner ?? []).length === 0) return null;
            const payButton = (
              <div className="flex gap-2">
                <button type="button" disabled={!canPay || busy}
                  title={!sheet.monthOver ? `From ${dayMonth(last)}` : undefined}
                  onClick={() => setPayConfirm(true)}
                  className="flex-1 py-2.5 rounded-lg bg-brand text-white text-[13px] font-black disabled:opacity-40 inline-flex items-center justify-center gap-2">
                  <Wallet size={15} /> Pay {balance > 0 ? rupees(balance) : ''}
                </button>
                {payConfirm && canPay && (
                  <button type="button" disabled={busy} aria-label={`Confirm pay ${rupees(balance)} on ${dayMonth(payDate)}`}
                    onClick={async () => {
                      const ok = await act(async () => {
                        await api.post('/expenses', {
                          category: 'Salary', amount: balance, date: payDate, segment: 'CATTLE',
                          description: `${sheet.partner ?? 'Partner'} Salary ${monthName(m)}`,
                        });
                        return api.get(`/settlement/${m}`);
                      });
                      if (ok) setPayConfirm(false);
                    }}
                    className="px-3 rounded-lg border-2 border-brand text-brand text-[12px] font-black inline-flex items-center gap-1">
                    <Check size={14} /> {dayMonth(payDate)}
                  </button>
                )}
              </div>
            );
            if ((sheet.paidToPartner ?? []).length === 0) return payButton;
            return (
              <div className="px-3 space-y-1 text-[13px] font-bold">
                {(sheet.paidToPartner ?? []).map(p => (
                  <div key={p.id} className="flex justify-between text-text2" title={p.description ?? undefined}>
                    <span>Paid · {dayMonth(p.date)}</span><span className="tabular-nums">{rupees(p.amount)}</span>
                  </div>
                ))}
                <div className={`flex justify-between pt-1 border-t border-border-custom font-black ${balance > 0 ? 'text-danger' : 'text-text3'}`}>
                  <span>Balance</span><span className="tabular-nums">{balance === 0 ? '' : `${balance < 0 ? '−' : ''}${rupees(Math.abs(balance))}`}</span>
                </div>
                {balance > 0 && feat('paySalary') && <div className="pt-1">{payButton}</div>}
              </div>
            );
          })()}
          </>)}

          {locked ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[13px] font-black text-brand"><Check size={15} /> Monthly meeting held</span>
                {isAdmin && sheet.canReopen && (
                  <button type="button" disabled={busy} onClick={() => act(() => api.delete(`/settlement/${m}/settle`))}
                    aria-label="Unlock" className="p-2 rounded-lg border border-border-custom text-text2"><Unlock size={14} /></button>
                )}
              </div>
              {sheet.settled?.notes && <div className="text-[12px] font-bold text-text2 whitespace-pre-wrap">{sheet.settled.notes}</div>}
              <div className="text-[11px] font-bold text-text3">
                {sheet.settled!.by} · {new Date(sheet.settled!.at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
              </div>
            </div>
          ) : !feat('monthlyMeeting') ? null : (
            <>
              <label className="flex items-center gap-2 text-[13px] font-black text-text cursor-pointer">
                <input type="checkbox" checked={tick} onChange={e => setTick(e.target.checked)} className="w-4 h-4 accent-[#1b4332]" />
                Monthly meeting held
              </label>
              {tick && (
                <>
                  <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3} placeholder="Notes" aria-label="Meeting notes"
                    className="w-full bg-surface2 border border-border-custom rounded-lg px-3 py-2 text-[13px] text-text" />
                  <button type="button" disabled={busy} onClick={() => act(() => api.post(`/settlement/${m}/settle`, { notes }))}
                    className="w-full py-2.5 rounded-lg bg-brand text-white text-[13px] font-black disabled:opacity-60 inline-flex items-center justify-center gap-2">
                    <Lock size={14} /> Lock
                  </button>
                </>
              )}
            </>
          )}
          {err && <div className="text-[12px] font-bold text-danger">{err}</div>}
        </div>
      </div>
      {warnAt != null && (
        <div className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={e => { e.stopPropagation(); setWarnAt(null); }}>
          <div role="alertdialog" aria-label="Carry forward warning" className="bg-white w-full max-w-sm rounded-[24px] shadow-2xl p-6 space-y-4 text-center" onClick={e => e.stopPropagation()}>
            <AlertTriangle size={28} className="mx-auto text-danger" />
            <div className="text-[15px] font-black text-text">Are you sure you want to carry forward &gt;{warnAt}% of the outstanding amount?</div>
            <div className="text-[20px] font-black text-text tabular-nums">{rupees(pickedTotal)} <span className="text-text3 text-[13px]">of {rupees(lactation)}</span></div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setWarnAt(null)} className="flex-1 py-2.5 rounded-lg border border-border-custom text-[13px] font-black text-text2">No</button>
              <button type="button" disabled={busy} onClick={carryPicked} className="flex-1 py-2.5 rounded-lg bg-brand text-white text-[13px] font-black disabled:opacity-60">Yes</button>
            </div>
          </div>
        </div>
      )}
      {showPay && (
        <PayModal sheet={sheet} carrying={locked ? 0 : moving} profit={locked ? sheet.profit : profitAfter} share={shareNow} onClose={() => setShowPay(false)} />
      )}
      {billOf && <OriginalBill carry={billOf} onClose={() => setBillOf(null)} />}
      {cancelling && (
        <CancelCarry carry={cancelling} busy={busy} onClose={() => setCancelling(null)}
          onConfirm={async reason => {
            if (await act(() => api.post(`/settlement/${m}/carry/${cancelling.id}/cancel`, { reason }))) setCancelling(null);
          }} />
      )}
    </div>
  );
}

/** The small button beside an amount that opens what it is made of. */
function BreakdownButton({ label, open, onClick }: { label: string; open: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} aria-expanded={open} title={label}
      className={`absolute top-3 right-3 p-1.5 rounded-lg border ${open ? 'border-brand text-brand' : 'border-border-custom text-text2'} hover:text-brand`}>
      <ListTree size={14} />
    </button>
  );
}

/**
 * The partner share step by step: milk money, costs, carries, profit, share. `carrying` is what is being
 * set up to carry in the window but not saved yet; profit and share already count it, as the window does.
 */
function PayModal({ sheet, carrying, profit, share, onClose }: {
  sheet: Sheet; carrying: number; profit: number; share: number; onClose: () => void;
}) {
  const next = monthName(shiftMonth(sheet.month, 1));
  const Step = ({ label, note, value, strong, sign }: { label: string; note?: string; value: number; strong?: boolean; sign?: string }) => (
    <div className={`flex items-baseline justify-between gap-3 py-1.5 ${strong ? 'text-[16px] font-black' : 'text-[14px] font-bold'} text-text`}>
      <span>{label}{note && <span className="block text-[11px] text-[#7a4e08]">{note}</span>}</span>
      <span className="tabular-nums whitespace-nowrap">{sign ?? (value < 0 ? '− ' : '')}{rupees(Math.abs(value))}</span>
    </div>
  );
  return (
    <div className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={e => { e.stopPropagation(); onClose(); }}>
      <div className="bg-white w-full max-w-sm rounded-[24px] overflow-hidden shadow-2xl max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <Band title={`${sheet.partner ?? 'Partner Share'} · ${monthName(sheet.month)}`} onClose={onClose} />
        <div className="p-6">
        <Step label="Milk money" value={sheet.milk} />
        <Step label="Lactation costs" value={sheet.herdBills} sign="− " />
        {sheet.heifersShared && sheet.youngBills > 0 && <Step label="Heifer costs" value={sheet.youngBills} sign="− " />}
        {sheet.carriedIn > 0 && <Step label="Carried in" value={sheet.carriedIn} sign="− " />}
        {sheet.carriedOut > 0 && <Step label="Carried forward" value={sheet.carriedOut} sign="+ " />}
        {carrying > 0 && <Step label={`Carry forward to ${next}`} note="Not saved yet" value={carrying} sign="+ " />}
        <div className="border-t-2 border-text" />
        <Step label="Profit" value={profit} strong />
        <div className="border-t-2 border-text" />
        <Step label={`Partner Share · ${Math.round(sheet.sharePercent)}%`} value={Math.max(0, share)} strong />
        </div>
      </div>
    </div>
  );
}

/** The coloured band at the top of the Ledger's windows: title in white capitals, close at the right. */
function Band({ title, onClose, sticky }: { title: React.ReactNode; onClose: () => void; sticky?: boolean }) {
  return (
    <div className={`p-6 text-center text-white flex flex-col items-center gap-2 bg-brand ${sticky ? 'sticky top-0 z-10' : ''}`}>
      <div className="w-full flex justify-end mb-[-24px]">
        <button type="button" onClick={onClose} aria-label="Close" className="text-white/80 hover:text-white"><X size={24} /></button>
      </div>
      <div className="text-xl font-extrabold uppercase tracking-widest inline-flex items-center gap-2">{title}</div>
    </div>
  );
}

/** "→ Jan ₹x" on a carried bill; an admin can tap it to undo (with the effect shown and a reason). */
function Carried({ carry, canUndo, busy, onUndo }: { carry: Carry; canUndo: boolean; busy: boolean; onUndo: () => void }) {
  const label = <>→ {monthName(carry.toMonth)} <span className="tabular-nums">{rupees(carry.amount)}</span></>;
  if (!canUndo) return <span className="ml-1 text-brand">{label}</span>;
  return (
    <button type="button" disabled={busy} title="Undo" aria-label={`Undo carry to ${monthName(carry.toMonth)}`}
      onClick={e => { e.preventDefault(); e.stopPropagation(); onUndo(); }}
      className="ml-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-brand/40 text-brand hover:bg-brand hover:text-white align-middle">
      {label} <Undo2 size={11} />
    </button>
  );
}

interface OriginalBillData {
  billNo: string | null; supplier?: string | null; date?: string | null; total: number | null; paid: number; balance: number | null;
  lines?: { item: string | null; qty: number | null; unitCost: number | null; amount: number | null }[];
  payments: { id: number; date: string | null; amount: number; description?: string | null; thisLine: boolean }[];
}

const dayMonth = (d: string | null) => d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';

/** The supplier's bill behind a carried-in line: its items, what was paid and when, and the balance left. */
function OriginalBill({ carry, onClose }: { carry: Carry; onClose: () => void }) {
  const [bill, setBill] = useState<OriginalBillData | null>(null);
  const [loadErr, setLoadErr] = useState('');
  useEffect(() => {
    api.get(`/settlement/carry/${carry.id}/bill`).then(r => setBill(r.data))
      .catch(e => setLoadErr(e?.response?.data?.message || 'Could not load'));
  }, [carry.id]);
  return (
    <div className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={e => { e.stopPropagation(); onClose(); }}>
      <div className="bg-white w-full max-w-sm rounded-[24px] overflow-hidden shadow-2xl max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <Band title={bill?.billNo ? `Bill ${bill.billNo}` : rupees(carry.amount)} onClose={onClose} sticky />
        <div className="p-6 space-y-4">
          {loadErr && <div className="text-[12px] font-bold text-danger">{loadErr}</div>}
          {!bill && !loadErr && <div className="h-24 rounded-lg bg-surface2 animate-pulse" />}
          {bill && (
            <>
              {(bill.supplier || bill.date) && (
                <div className="text-[11px] font-bold text-text3 uppercase">{[bill.supplier, bill.date].filter(Boolean).join(' · ')}</div>
              )}
              {bill.lines && bill.lines.length > 0 && (
                <div className="divide-y divide-border-custom border-y border-border-custom">
                  {bill.lines.map((l, i) => (
                    <div key={i} className="flex items-center gap-2 py-1.5 text-[12px] font-bold text-text">
                      <span className="flex-1 min-w-0 truncate">{l.item}</span>
                      <span className="text-text3 tabular-nums">{l.qty != null ? Math.round(l.qty) : ''} × {l.unitCost != null ? rupees(l.unitCost) : ''}</span>
                      <span className="w-20 text-right tabular-nums">{l.amount != null ? rupees(l.amount) : ''}</span>
                    </div>
                  ))}
                  {bill.total != null && (
                    <div className="flex justify-between py-1.5 text-[13px] font-black text-text">
                      <span>Bill</span><span className="tabular-nums">{rupees(bill.total)}</span>
                    </div>
                  )}
                </div>
              )}
              <div className="space-y-1">
                {bill.payments.map(p => (
                  <div key={p.id} className={`flex justify-between text-[13px] font-black ${p.thisLine ? 'text-text' : 'text-text2'}`}>
                    <span>Paid · {dayMonth(p.date)}</span><span className="tabular-nums">{rupees(p.amount)}</span>
                  </div>
                ))}
              </div>
              {bill.balance != null && (
                <div className={`flex justify-between pt-2 border-t-2 border-text text-[15px] font-black ${bill.balance > 0 ? 'text-danger' : 'text-brand'}`}>
                  <span>Balance</span><span className="tabular-nums">{rupees(bill.balance)}</span>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

interface CancelEffect { month: string; lactationNow: number; lactationAfter: number; payNow: number; payAfter: number; locked: boolean }

/** Cancel a carry-forward (admin): shows what it does to each month's costs and pay first; a reason is required. */
function CancelCarry({ carry, busy, onClose, onConfirm }: {
  carry: Carry; busy: boolean; onClose: () => void; onConfirm: (reason: string) => void;
}) {
  const [effect, setEffect] = useState<CancelEffect[] | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [reason, setReason] = useState('');
  const [needReason, setNeedReason] = useState(false);
  useEffect(() => {
    api.get(`/settlement/carry/${carry.id}/cancel-preview`).then(r => setEffect(r.data))
      .catch(e => setLoadErr(e?.response?.data?.message || 'Could not load'));
  }, [carry.id]);
  const change = (a: number, b: number) => (
    <span className="tabular-nums">
      {rupees(a)} <ArrowRight size={11} className="inline text-text3" />{' '}
      <span className={b === a ? 'text-text' : 'text-danger'}>{rupees(b)}</span>
    </span>
  );
  return (
    <div className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={e => { e.stopPropagation(); onClose(); }}>
      <div className="bg-white w-full max-w-sm rounded-[24px] overflow-hidden shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="p-6 text-center text-white flex flex-col items-center gap-1 bg-danger">
          <div className="w-full flex justify-end mb-[-24px]">
            <button type="button" onClick={onClose} aria-label="Close" className="text-white/80 hover:text-white"><X size={24} /></button>
          </div>
          <Ban size={22} />
          <div className="text-xl font-extrabold uppercase tracking-widest tabular-nums">{rupees(carry.amount)}</div>
          <div className="text-[12px] font-bold text-white/80 truncate max-w-full">{carry.purpose}</div>
        </div>
        <div className="p-6 space-y-4">
          {loadErr && <div className="text-[12px] font-bold text-danger">{loadErr}</div>}
          {!effect && !loadErr && <div className="h-16 rounded-lg bg-surface2 animate-pulse" />}
          {effect && (
            <div className="rounded-lg border border-border-custom divide-y divide-border-custom">
              <div className="grid grid-cols-[1fr_auto] gap-x-3 px-3 py-1.5 text-[10px] font-black text-text3 uppercase tracking-widest">
                <span /><span>Lactation · Partner Share</span>
              </div>
              {effect.map(r => (
                <div key={r.month} className="grid grid-cols-[1fr_auto] gap-x-3 px-3 py-2 text-[12px] font-bold text-text items-center">
                  <span className="font-black">{monthName(r.month)}</span>
                  <div className="text-right space-y-0.5">
                    <div>{change(r.lactationNow, r.lactationAfter)}</div>
                    <div>{change(r.payNow, r.payAfter)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div>
            <textarea value={reason} onChange={e => { setReason(e.target.value); setNeedReason(false); }} rows={2} placeholder="Reason" aria-label="Reason"
              className={`w-full bg-surface2 border rounded-lg px-3 py-2 text-[13px] text-text ${needReason ? 'border-danger' : 'border-border-custom'}`} />
            {needReason && <div className="text-[12px] font-bold text-danger mt-1">Enter a reason</div>}
          </div>
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={onClose} className="px-3 py-2 rounded-lg border border-border-custom text-[12px] font-bold text-text2">Keep</button>
            <button type="button" disabled={busy} onClick={() => { if (!reason.trim()) { setNeedReason(true); return; } onConfirm(reason.trim()); }}
              className="px-4 py-2 rounded-lg bg-danger text-white text-[12px] font-black disabled:opacity-50 inline-flex items-center gap-1">
              <Undo2 size={14} /> Undo
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Carry part of a bill to a later month (→), or mark the bill as the part of an earlier month's bill
 * already split by hand (←: carried in, no total changes).
 */
export function CarryDialog({ bill, month, busy, onClose, onSave }: {
  bill: { id: number; date: string; amount: number; description?: string | null }; month: string; busy: boolean;
  onClose: () => void; onSave: (to: 'later' | 'earlier', body: object) => void;
}) {
  const [mode, setMode] = useState<'later' | 'earlier'>('later');
  const [amount, setAmount] = useState(String(Math.round(bill.amount)));
  const [to, setTo] = useState(shiftMonth(month, 1));
  const [from, setFrom] = useState(shiftMonth(month, -1));
  const [purpose, setPurpose] = useState(bill.description ?? '');
  const input = 'w-full bg-white border border-border-custom rounded-lg px-2.5 py-2 text-[14px] font-bold text-text';
  const tab = (on: boolean) => `flex-1 py-2 inline-flex items-center justify-center ${on ? 'bg-[#1b4332] text-white' : 'bg-white text-text2'}`;
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <div className="bg-white w-full max-w-sm rounded-[24px] overflow-hidden shadow-2xl" onClick={e => e.stopPropagation()}>
        <Band title={rupees(bill.amount)} onClose={onClose} />
        <div className="p-6 space-y-3">
          <div className="text-[11px] font-bold text-text3 uppercase">{bill.date}</div>
          <div className="flex rounded-lg border border-border-custom overflow-hidden" role="group">
            <button type="button" className={tab(mode === 'earlier')} onClick={() => setMode('earlier')} aria-label="Carried in from an earlier month" title="Carried in from an earlier month">
              <ArrowLeft size={16} />
            </button>
            <button type="button" className={tab(mode === 'later')} onClick={() => setMode('later')} aria-label="Carry to a later month" title="Carry to a later month">
              <ArrowRight size={16} />
            </button>
          </div>
          {mode === 'later' ? (
            <div className="flex gap-2">
              <div className="flex items-center flex-1 bg-white border border-border-custom rounded-lg px-2.5">
                <span className="text-text3 font-bold">₹</span>
                <input type="number" min={1} max={bill.amount} value={amount} onChange={e => setAmount(e.target.value)} aria-label="Amount"
                  className="w-full py-2 pl-1 text-[14px] font-bold text-text tabular-nums outline-none" />
              </div>
              <ArrowRight size={18} className="self-center text-text3" />
              <input type="month" min={shiftMonth(month, 1)} value={to} onChange={e => setTo(e.target.value)} aria-label="To month" className={`${input} flex-1`} />
            </div>
          ) : (
            <div className="flex gap-2">
              <input type="month" max={shiftMonth(month, -1)} value={from} onChange={e => setFrom(e.target.value)} aria-label="From month" className={`${input} flex-1`} />
              <ArrowRight size={18} className="self-center text-text3" />
              <div className="flex-1 self-center text-[14px] font-black text-text">{monthName(month)}</div>
            </div>
          )}
          <input value={purpose} onChange={e => setPurpose(e.target.value)} placeholder="Purpose" aria-label="Purpose" className={input} />
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={onClose} className="px-3 py-2 rounded-lg border border-border-custom text-[12px] font-bold text-text2">Cancel</button>
            <button type="button" disabled={busy}
              onClick={() => onSave(mode, mode === 'later'
                ? { expenseId: bill.id, amount: Number(amount), toMonth: to, purpose }
                : { expenseId: bill.id, fromMonth: from, purpose })}
              className="px-4 py-2 rounded-lg bg-brand text-white text-[12px] font-black disabled:opacity-60 inline-flex items-center gap-1">
              <Check size={14} /> Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
