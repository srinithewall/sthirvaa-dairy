'use client';

import React from 'react';

interface Sale {
  id: number;
  itemName: string;
  quantity: number;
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
export default function SalesMonthly({ sales }: { sales: Sale[] }) {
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
                <div key={b.key} className="rounded-lg border border-border-custom p-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-text2 truncate">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${COLOURS[i % COLOURS.length]}`} />
                    <span className="truncate">{b.label}</span>
                  </div>
                  <div className="text-[15px] font-black text-text mt-0.5">{rupees(b.amount)}</div>
                  <div className="text-[11px] text-text3">
                    {b.key !== 'other' && `${Math.round(b.litres * 10) / 10} L`}
                    {b.pending > 0 && <span className="text-[#7a4e08] font-bold">{b.key !== 'other' ? ' · ' : ''}{rupees(b.pending)} pending</span>}
                  </div>
                </div>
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
    </div>
  );
}
