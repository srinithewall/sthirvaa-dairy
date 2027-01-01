'use client';

import React, { useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { MonthDetail } from '@/components/SalesMonthly';
import { Sale, bucketColours, bucketsByMonth, litresLabel, monthLabel, rupees } from '@/lib/sales';

const R = 40;
const LENGTH = 2 * Math.PI * R;
const GAP = 1.2;

/** One month's sales as a donut, split by customer / direct / calf; a row opens what is behind it. */
export default function MonthlyOverview({ sales, month, onMonth, onChanged }: { sales: Sale[]; month: string; onMonth: (m: string) => void; onChanged: () => void }) {
  const [hover, setHover] = useState<string | null>(null);
  const [open, setOpen] = useState<{ bucket: string; label: string } | null>(null);

  const months = bucketsByMonth(sales);
  const colour = bucketColours(sales);
  const buckets = months.get(month) || [];
  const total = buckets.reduce((a, b) => a + b.amount, 0);
  const options = [...new Set([month, ...months.keys()])].sort().reverse();
  const pct = (v: number) => `${total ? Math.round((v / total) * 1000) / 10 : 0}%`;
  const focus = buckets.find(b => b.key === hover);

  let start = 0;
  const arcs = buckets.filter(b => b.amount > 0).map(b => {
    const len = (b.amount / total) * LENGTH;
    const arc = { ...b, start, len };
    start += len;
    return arc;
  });

  return (
    <section className="bg-white rounded-2xl border border-border-custom card-shadow p-4">
      <div className="flex items-center gap-2 pb-3 border-b border-border-custom flex-wrap">
        <BarChart3 size={20} className="text-brand" />
        <h2 className="font-bold text-lg text-text mr-auto">Monthly Sales Overview</h2>
        <select value={month} onChange={e => onMonth(e.target.value)} aria-label="Month"
          className="bg-white text-[13px] font-bold text-text border border-border-custom rounded-lg px-2 py-1.5 focus:outline-none focus:border-brand">
          {options.map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </select>
      </div>

      <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-5 pt-4">
        <div className="relative w-48 h-48 xl:w-40 xl:h-40 2xl:w-48 2xl:h-48 shrink-0">
          <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90" role="img" aria-label={`${monthLabel(month)}: ${rupees(total)}`}>
            <circle cx="50" cy="50" r={R} fill="none" stroke="#EEF3EF" strokeWidth="16" />
            {arcs.map(a => {
              const len = arcs.length > 1 ? Math.max(0.8, a.len - GAP) : a.len;
              return (
                <circle key={a.key} cx="50" cy="50" r={R} fill="none" stroke={colour(a.key)} strokeWidth="16"
                  strokeDasharray={`${len} ${LENGTH - len}`} strokeDashoffset={-a.start}
                  opacity={hover && hover !== a.key ? 0.35 : 1} className="transition-opacity"
                  onMouseEnter={() => setHover(a.key)} onMouseLeave={() => setHover(null)} />
              );
            })}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-8">
            <div className="text-xl font-black text-text">{rupees(focus ? focus.amount : total)}</div>
            <div className="text-[11px] text-text2 leading-tight">{focus ? `${focus.label} · ${pct(focus.amount)}` : 'Total Sales'}</div>
          </div>
        </div>

        <div className="flex-1 w-full min-w-0">
          {buckets.length === 0 && <div className="text-center text-text3 text-sm">No sales</div>}
          {buckets.map(b => (
            <button key={b.key} type="button" onClick={() => setOpen({ bucket: b.key, label: b.label })}
              onMouseEnter={() => setHover(b.key)} onMouseLeave={() => setHover(null)}
              className="w-full flex items-center gap-3 text-left px-2 py-2 rounded-lg hover:bg-surface2 transition-colors">
              <span className="w-3 h-3 rounded-full shrink-0" style={{ background: colour(b.key) }} />
              <span className="flex-1 min-w-0">
                <span className="block text-[13px] font-semibold text-text truncate" title={b.label}>{b.label}</span>
                {b.key !== 'other' && <span className="block text-[12px] text-text2">{litresLabel(b.litres)}</span>}
              </span>
              <span className="text-[15px] font-black text-text">{rupees(b.amount)}</span>
              <span className="w-14 text-right text-[13px] font-bold text-text2">{pct(b.amount)}</span>
            </button>
          ))}
          {buckets.length > 0 && (
            <div className="flex items-center gap-3 px-2 pt-2 mt-1 border-t border-border-custom font-black text-text">
              <span className="flex-1 text-[14px]">Total</span>
              <span className="text-[15px]">{rupees(total)}</span>
              <span className="w-14 text-right text-[13px]">100%</span>
            </div>
          )}
        </div>
      </div>

      {open && <MonthDetail sales={sales} month={month} {...open} onClose={() => setOpen(null)} onChanged={onChanged} />}
    </section>
  );
}
