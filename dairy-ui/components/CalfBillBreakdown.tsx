'use client';

import React, { useEffect, useState } from 'react';
import api, { formatImageUrl } from '@/lib/api';
import { Milk, Pencil, RefreshCw, X } from 'lucide-react';
import { useNotification } from '@/components/NotificationContext';

interface CalfSale { herdId?: number | null; buyerName?: string | null; totalAmount: number; paymentStatus: string; paidOn?: string | null; }
interface CalfRow {
  herdId: number; animalName?: string; tagNumber?: string; imageUrl?: string | null; birthDate?: string;
  daily: { date: string; litres: number }[];
}
interface MonthLine { month: string; litres: number; rate: number; amount: number; from: string; to: string; }

const rupees = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const day = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const monthName = (m: string) => new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
// Local calendar dates: toISOString would shift them back a day in IST
const ymd = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
const addDays = (d: string, n: number) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return ymd(x); };

/**
 * Calf milk billed in one month, calf by calf: what she was fed each month (litres x that month's paid
 * rate), the day she turned 90 days (when the milk is paid for) and whether it is paid.
 */
export default function CalfBillBreakdown({ month, sales, onClose, onChanged }: { month: string; sales: CalfSale[]; onClose: () => void; onChanged?: () => void }) {
  const [saving, setSaving] = useState<number | null>(null);
  const { showToast } = useNotification();
  // The calf whose payment is being entered, and its date
  const [paying, setPaying] = useState<{ herdId: number; date: string } | null>(null);
  const today = ymd(new Date());
  // Paid calf milk is booked as income on the payment date, so it counts in that month's revenue
  const setPaid = async (herdId: number, paid: boolean, paidOn?: string) => {
    setSaving(herdId);
    try {
      await api.post('/milk-dispatch/calf-milk/status', null, { params: { herdId, month, paid, paidOn } });
      setPaying(null);
      onChanged?.();
    } catch (e: any) {
      showToast(e?.response?.data?.message || "Couldn't save the payment", 'error');
    } finally {
      setSaving(null);
    }
  };
  const [calves, setCalves] = useState<CalfRow[] | null>(null);
  const [rates, setRates] = useState<Record<string, number>>({});
  const [billDays, setBillDays] = useState(90);
  const [freeDays, setFreeDays] = useState(10);
  const [billingFrom, setBillingFrom] = useState('2026-10-01');

  const monthEnd = (() => { const d = new Date(month + '-01T00:00:00'); d.setMonth(d.getMonth() + 1); d.setDate(0); return ymd(d); })();

  useEffect(() => {
    api.get('/milk-dispatch/calf-billing', { params: { from: '2026-01-01', to: monthEnd } }).then(b => {
      setRates(b.data.rates || {});
      setBillDays(b.data.billDays || 90);
      setFreeDays(b.data.freeDays ?? 10);
      const start = b.data.billingFrom || '2026-10-01';
      setBillingFrom(start);
      return api.get('/milk-dispatch/calves', { params: { from: start, to: monthEnd } });
    }).then(r => setCalves(r.data || [])).catch(() => setCalves([]));
  }, [month, monthEnd]);

  const ids = new Set(sales.map(s => s.herdId).filter(Boolean) as number[]);
  const cards = (calves || []).filter(c => ids.has(c.herdId)).map(c => {
    const due = c.birthDate ? addDays(c.birthDate, billDays) : null;
    const firstBilled = c.birthDate ? addDays(c.birthDate, freeDays) : null;
    // Feeding billed in this month: before her 90th day it is billed on that day, after it on the day fed
    const billed = c.daily.filter(d => d.date >= billingFrom && (!firstBilled || d.date >= firstBilled) && (due && d.date <= due ? due : d.date).startsWith(month));
    const byMonth = new Map<string, MonthLine>();
    billed.forEach(d => {
      const m = d.date.slice(0, 7);
      const line = byMonth.get(m) || { month: m, litres: 0, rate: rates[m] || 0, amount: 0, from: d.date, to: d.date };
      line.litres += d.litres;
      line.amount += d.litres * (rates[m] || 0);
      if (d.date < line.from) line.from = d.date;
      if (d.date > line.to) line.to = d.date;
      byMonth.set(m, line);
    });
    const lines = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
    const mine = sales.filter(s => s.herdId === c.herdId);
    return {
      calf: c, due, lines,
      litres: lines.reduce((a, l) => a + l.litres, 0),
      amount: mine.reduce((a, s) => a + (s.totalAmount || 0), 0),
      paid: mine.length > 0 && mine.every(s => s.paymentStatus === 'PAID'),
      paidOn: mine.map(s => s.paidOn || '').sort().pop() || null,
    };
  });
  const total = cards.reduce((a, c) => a + c.amount, 0);

  return (
    <div className="fixed inset-0 z-[3000] bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-border-custom">
          <div>
            <h2 className="font-bold text-text">Calf Milk · {monthName(month)}</h2>
            <div className="text-[12px] text-text3">{cards.length} {cards.length === 1 ? 'calf' : 'calves'} · {rupees(total)}</div>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-text3 hover:text-text"><X size={20} /></button>
        </div>

        <div className="flex-1 overflow-auto p-4 space-y-3">
          {calves === null ? (
            <div className="flex items-center justify-center p-6 text-text3 text-sm"><RefreshCw size={16} className="animate-spin mr-2" /> Loading…</div>
          ) : cards.map(({ calf, due, lines, litres, amount, paid, paidOn }) => {
            const editing = paying?.herdId === calf.herdId;
            const img = calf.imageUrl ? formatImageUrl(calf.imageUrl) : null;
            return (
              <div key={calf.herdId} className="rounded-xl border border-border-custom p-3">
                <div className="flex items-center gap-3">
                  {img
                    ? <img src={img} alt="" className="w-11 h-11 rounded-full object-cover border border-border-custom" />
                    : <div className="w-11 h-11 rounded-full bg-sky-50 flex items-center justify-center text-sky-500"><Milk size={18} /></div>}
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-text truncate">{calf.animalName || calf.tagNumber || `#${calf.herdId}`}</div>
                    <div className="text-[11px] text-text3">{calf.tagNumber}{calf.birthDate ? ` · born ${day(calf.birthDate)}` : ''}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-black text-brand-dark">{rupees(amount)}</div>
                    {paid ? (
                      <button onClick={() => setPaying(editing ? null : { herdId: calf.herdId, date: paidOn || today })} disabled={saving === calf.herdId}
                        aria-expanded={editing} title="Change the payment"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-green-100 text-brand disabled:opacity-50">
                        ✓ Paid{paidOn ? ` ${day(paidOn)}` : ''} <Pencil size={11} />
                      </button>
                    ) : (
                      <button onClick={() => setPaying(editing ? null : { herdId: calf.herdId, date: today })} disabled={saving === calf.herdId}
                        aria-expanded={editing}
                        className="inline-block px-3 py-1 rounded-full text-[11px] font-bold bg-brand text-white disabled:opacity-50">
                        Mark paid
                      </button>
                    )}
                  </div>
                </div>

                {editing && (
                  <div className="mt-3 flex items-center gap-2 flex-wrap rounded-lg bg-surface2 p-2.5">
                    <label className="flex items-center gap-2 text-[12px] font-bold text-text">
                      Paid on
                      <input type="date" value={paying!.date} max={today} onChange={e => setPaying({ herdId: calf.herdId, date: e.target.value })}
                        className="px-2 py-1.5 bg-white border border-border-custom rounded-lg text-[13px] focus:outline-none focus:border-brand" />
                    </label>
                    <div className="flex gap-2 ml-auto">
                      {paid && (
                        <button onClick={() => setPaid(calf.herdId, false)} disabled={saving === calf.herdId}
                          className="px-3 py-1.5 rounded-lg text-[12px] font-bold border border-border-custom bg-white text-text2 disabled:opacity-50">Not paid</button>
                      )}
                      <button onClick={() => setPaid(calf.herdId, true, paying!.date)}
                        disabled={saving === calf.herdId || !paying!.date || paying!.date > today || (paid && paying!.date === paidOn)}
                        className="px-3 py-1.5 rounded-lg text-[12px] font-bold bg-brand text-white disabled:opacity-50">
                        {saving === calf.herdId ? 'Saving…' : 'Save'}
                      </button>
                    </div>
                  </div>
                )}

                {due && (
                  <div className="mt-2 inline-flex items-center gap-1.5 px-2 py-1 rounded-full bg-sky-50 text-sky-700 text-[11px] font-bold">
                    {billDays} days old on {day(due)}{paid ? '' : ' · payment due'}
                  </div>
                )}

                <table className="w-full text-[12px] mt-2">
                  <thead>
                    <tr className="text-[10px] text-text3 uppercase text-left">
                      <th className="font-bold py-1">Fed</th>
                      <th className="font-bold py-1 text-right">Litres</th>
                      <th className="font-bold py-1 text-right">Rate</th>
                      <th className="font-bold py-1 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map(l => (
                      <tr key={l.month} className="border-t border-border-custom">
                        <td className="py-1.5 text-text2">{day(l.from)} – {day(l.to)}</td>
                        <td className="py-1.5 text-right">{Math.round(l.litres * 10) / 10} L</td>
                        <td className="py-1.5 text-right text-text3">₹{Math.round(l.rate)}</td>
                        <td className="py-1.5 text-right font-bold text-text">{rupees(l.amount)}</td>
                      </tr>
                    ))}
                    <tr className="border-t-2 border-border-custom">
                      <td className="py-1.5 font-black text-text">Total</td>
                      <td className="py-1.5 text-right font-black">{Math.round(litres * 10) / 10} L</td>
                      <td />
                      <td className="py-1.5 text-right font-black text-brand-dark">{rupees(amount)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
