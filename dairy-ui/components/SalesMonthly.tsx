'use client';

import React, { useState } from 'react';
import { X } from 'lucide-react';
import CalfBillBreakdown from '@/components/CalfBillBreakdown';

interface Sale {
  id: number;
  itemName: string;
  quantity: number;
  price?: number;
  buyerName?: string | null;
  herdId?: number | null;
  totalAmount: number;
  date: string;
  paymentStatus: string;
  customer?: { id: number; name: string };
}

type Bucket = { key: string; label: string; amount: number; litres: number; pending: number };

const COLOURS = ['bg-brand', 'bg-amber-400', 'bg-sky-400', 'bg-violet-400', 'bg-rose-400', 'bg-teal-400', 'bg-gray-400'];

/** Which column a sale falls in: each milk customer on its own, Direct Selling, Calf Milk, then anything else. */
function bucketOf(s: Sale): { key: string; label: string; order: number } {
  const name = s.customer?.name || 'Walk-in';
  if (s.itemName === 'Calf milk') return { key: 'calf', label: 'Calf Milk', order: 2 };
  if (!s.itemName?.toLowerCase().startsWith('milk')) return { key: 'other', label: 'Other', order: 3 };
  if (/direct/i.test(name)) return { key: 'direct', label: 'Direct Selling', order: 1 };
  return { key: 'c:' + name, label: name, order: 0 };
}

const monthLabel = (m: string) => new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const rupees = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

/** One card per month: total, a bar split by customer / direct / calf, and each part's rupees and litres. */
export default function SalesMonthly({ sales, onChanged }: { sales: Sale[]; onChanged?: () => void }) {
  const [open, setOpen] = useState<{ month: string; key: string; label: string } | null>(null);
  const months = new Map<string, Map<string, Bucket & { order: number }>>();
  for (const s of sales) {
    if (!s.date) continue;
    const m = s.date.slice(0, 7);
    const b = bucketOf(s);
    const map = months.get(m) || new Map();
    const cur = map.get(b.key) || { key: b.key, label: b.label, order: b.order, amount: 0, litres: 0, pending: 0 };
    cur.amount += s.totalAmount || 0;
    if (b.key !== 'other') cur.litres += s.quantity || 0;
    if (s.paymentStatus !== 'PAID') cur.pending += s.totalAmount || 0;
    map.set(b.key, cur);
    months.set(m, map);
  }
  const keys = [...months.keys()].sort().reverse();
  if (keys.length === 0) return <div className="p-8 text-center text-text3 text-sm">No sales</div>;

  return (
    <div className="space-y-4">
      {keys.map(m => {
        const buckets = [...months.get(m)!.values()].sort((a, b) => a.order - b.order || b.amount - a.amount);
        const total = buckets.reduce((a, b) => a + b.amount, 0);
        const litres = buckets.reduce((a, b) => a + b.litres, 0);
        const pending = buckets.reduce((a, b) => a + b.pending, 0);
        return (
          <div key={m} className="bg-white rounded-radius-custom-lg border border-border-custom card-shadow p-4">
            <div className="flex items-end justify-between gap-3 flex-wrap">
              <div>
                <div className="text-[11px] text-text3 uppercase font-bold tracking-wider">{monthLabel(m)}</div>
                <div className="text-2xl font-black text-brand-dark">{rupees(total)}</div>
              </div>
              <div className="flex gap-2 text-[11px] font-bold">
                <span className="px-2 py-1 rounded-full bg-surface2 text-text2">{Math.round(litres).toLocaleString('en-IN')} L</span>
                {pending > 0 && <span className="px-2 py-1 rounded-full bg-amber-100 text-[#7a4e08]">Pending {rupees(pending)}</span>}
              </div>
            </div>

            <div className="flex h-3 rounded-full overflow-hidden mt-3 bg-surface2">
              {buckets.map((b, i) => total > 0 && b.amount > 0 && (
                <div key={b.key} className={COLOURS[i % COLOURS.length]} style={{ width: `${(b.amount / total) * 100}%` }} title={`${b.label}: ${rupees(b.amount)}`} />
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
              {buckets.map((b, i) => (
                <button key={b.key} type="button" onClick={() => setOpen({ month: m, key: b.key, label: b.label })}
                  className="text-left rounded-lg border border-border-custom p-2.5 hover:border-brand hover:bg-brand/5 transition-colors">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-text2 truncate">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${COLOURS[i % COLOURS.length]}`} />
                    <span className="truncate">{b.label}</span>
                  </div>
                  <div className="text-[15px] font-black text-text mt-0.5">{rupees(b.amount)}</div>
                  <div className="text-[11px] text-text3">
                    {b.key !== 'other' && `${Math.round(b.litres * 10) / 10} L`}
                    {b.pending > 0 && <span className="text-[#7a4e08] font-bold">{b.key !== 'other' ? ' · ' : ''}{rupees(b.pending)} pending</span>}
                  </div>
                </button>
              ))}
              <div className="rounded-lg bg-brand-dark text-white p-2.5">
                <div className="text-[11px] font-bold opacity-80">Total</div>
                <div className="text-[15px] font-black mt-0.5">{rupees(total)}</div>
                <div className="text-[11px] opacity-80">{Math.round(litres).toLocaleString('en-IN')} L</div>
              </div>
            </div>
          </div>
        );
      })}
      {open?.key === 'calf' && (
        <CalfBillBreakdown month={open.month}
          sales={sales.filter(s => s.date?.startsWith(open.month) && bucketOf(s).key === 'calf')}
          onClose={() => setOpen(null)} onChanged={onChanged} />
      )}
      {open && open.key !== 'calf' && (
        <Breakdown title={`${open.label} · ${monthLabel(open.month)}`}
          rows={sales.filter(s => s.date?.startsWith(open.month) && bucketOf(s).key === open.key)}
          onClose={() => setOpen(null)} />
      )}
    </div>
  );
}

/** Every sale behind one tile: date, buyer or calf, litres, rate, amount and whether it is paid. */
function Breakdown({ title, rows, onClose }: { title: string; rows: Sale[]; onClose: () => void }) {
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
  const total = sorted.reduce((a, s) => a + (s.totalAmount || 0), 0);
  const litres = sorted.reduce((a, s) => a + (s.quantity || 0), 0);
  const pending = sorted.filter(s => s.paymentStatus !== 'PAID').reduce((a, s) => a + (s.totalAmount || 0), 0);
  const day = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return (
    <div className="fixed inset-0 z-[3000] bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-border-custom">
          <h2 className="font-bold text-text truncate">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="text-text3 hover:text-text"><X size={20} /></button>
        </div>
        <div className="grid grid-cols-3 gap-2 px-5 pt-4">
          <div className="rounded-lg bg-surface2 p-2.5"><div className="text-[10px] font-bold text-text3 uppercase">Total</div><div className="font-black text-brand-dark">{rupees(total)}</div></div>
          <div className="rounded-lg bg-surface2 p-2.5"><div className="text-[10px] font-bold text-text3 uppercase">Litres</div><div className="font-black text-text">{Math.round(litres * 10) / 10} L</div></div>
          <div className="rounded-lg bg-amber-50 p-2.5"><div className="text-[10px] font-bold text-[#7a4e08] uppercase">Pending</div><div className="font-black text-[#7a4e08]">{rupees(pending)}</div></div>
        </div>
        <div className="flex-1 overflow-auto px-5 py-3">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-[10px] text-text3 uppercase text-left">
                <th className="font-bold pb-2">Date</th>
                <th className="font-bold pb-2">Buyer</th>
                <th className="font-bold pb-2 text-right">L</th>
                <th className="font-bold pb-2 text-right">Rate</th>
                <th className="font-bold pb-2 text-right">Amount</th>
                <th className="font-bold pb-2 text-right"></th>
              </tr>
            </thead>
            <tbody>
              {sorted.map(s => (
                <tr key={s.id} className="border-t border-border-custom">
                  <td className="py-2 text-text2 whitespace-nowrap">{day(s.date)}</td>
                  <td className="py-2 font-semibold text-text truncate max-w-[120px]">{s.buyerName || '–'}</td>
                  <td className="py-2 text-right">{Math.round((s.quantity || 0) * 10) / 10}</td>
                  <td className="py-2 text-right text-text3">{s.price != null ? `₹${Math.round(s.price)}` : ''}</td>
                  <td className="py-2 text-right font-black text-brand-dark">{rupees(s.totalAmount || 0)}</td>
                  <td className="py-2 text-right">
                    <span className={`inline-block w-2 h-2 rounded-full ${s.paymentStatus === 'PAID' ? 'bg-brand' : 'bg-amber-400'}`} title={s.paymentStatus} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
