'use client';

import React from 'react';
import { ArrowRight, CheckCircle2, Clock } from 'lucide-react';
import { Sale, isPaid, rupees, shortDate, ymd } from '@/lib/sales';

const TOP = 4;

/** Whole days from `date` to today; negative while the date is still ahead (calf milk falls due at 90 days old). */
function daysSince(date: string) {
  return Math.round((new Date(ymd(new Date()) + 'T00:00:00').getTime() - new Date(date + 'T00:00:00').getTime()) / 86400000);
}
function waiting(date: string) {
  const n = daysSince(date);
  if (n === 0) return 'Today';
  return n < 0 ? `In ${-n} ${n === -1 ? 'day' : 'days'}` : `${n} ${n === 1 ? 'day' : 'days'}`;
}

const shortMonth = (m: string) => new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short' });

/** Who owes what: unpaid sales added up per customer, biggest first. */
export default function PendingPayments({ sales, onOpen }: { sales: Sale[]; onOpen: (customer?: string) => void }) {
  const customers = new Map<string, { name: string; amount: number; count: number; oldest: string; months: Map<string, number> }>();
  for (const s of sales) {
    if (isPaid(s) || !s.date) continue;
    const name = s.customer?.name || 'Walk-in';
    const c = customers.get(name) || { name, amount: 0, count: 0, oldest: s.date, months: new Map<string, number>() };
    c.amount += s.totalAmount || 0;
    c.count++;
    const m = s.date.slice(0, 7);
    c.months.set(m, (c.months.get(m) || 0) + (s.totalAmount || 0));
    if (s.date < c.oldest) c.oldest = s.date;
    customers.set(name, c);
  }
  const list = [...customers.values()].sort((a, b) => b.amount - a.amount);
  const total = list.reduce((a, c) => a + c.amount, 0);

  return (
    <section className="bg-white rounded-2xl border border-border-custom card-shadow p-4">
      <div className="flex items-center gap-2 pb-3 border-b border-border-custom">
        <Clock size={20} className="text-brand" />
        <h2 className="font-bold text-lg text-text mr-auto">Pending Payments</h2>
        {list.length > 0 && (
          <button onClick={() => onOpen()} className="flex items-center gap-1 text-[13px] font-bold text-blue-700 hover:underline">View All <ArrowRight size={15} /></button>
        )}
      </div>

      {list.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-brand font-bold"><CheckCircle2 size={36} className="mb-2" /> All paid</div>
      ) : <>
        <div className="grid grid-cols-3 divide-x divide-border-custom py-3">
          <div className="pr-3">
            <div className="text-xl sm:text-2xl font-black text-red-700">{rupees(total)}</div>
            <div className="text-[12px] text-text2">Outstanding</div>
          </div>
          <div className="px-3">
            <div className="text-xl sm:text-2xl font-black text-text">{list.length}</div>
            <div className="text-[12px] text-text2">{list.length === 1 ? 'Customer' : 'Customers'}</div>
          </div>
          <div className="pl-3">
            <div className="text-[14px] sm:text-base font-black text-red-700 leading-8">{shortDate(list.reduce((a, c) => (c.oldest < a ? c.oldest : a), list[0].oldest))}</div>
            <div className="text-[12px] text-text2">Oldest unpaid</div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-[13px] text-left">
            <thead className="bg-surface2 text-text2 text-[12px]">
              <tr>
                <th className="px-2 py-2 font-bold">Customer</th>
                <th className="px-2 py-2 font-bold text-right">Amount</th>
                <th className="px-2 py-2 font-bold text-right">Sales</th>
                <th className="px-2 py-2 font-bold text-right hidden sm:table-cell lg:hidden xl:table-cell">Since</th>
                <th className="px-2 py-2 font-bold text-right">Waiting</th>
              </tr>
            </thead>
            <tbody>
              {list.slice(0, TOP).map(c => (
                <tr key={c.name} onClick={() => onOpen(c.name)} className="border-b border-border-custom last:border-0 hover:bg-surface2 cursor-pointer">
                  <td className="px-2 py-2.5 font-semibold text-text"><button type="button" className="text-left">{c.name}</button>
                    {/* Dues from more than one month are split, so each part matches that month's overview */}
                    {c.months.size > 1 && (
                      <div className="text-[12px] font-normal text-text2">
                        {[...c.months].sort(([a], [b]) => a.localeCompare(b)).map(([m, v]) => `${shortMonth(m)} ${rupees(v)}`).join(' + ')}
                      </div>
                    )}
                  </td>
                  <td className="px-2 py-2.5 text-right font-bold text-text">{rupees(c.amount)}</td>
                  <td className="px-2 py-2.5 text-right">{c.count}</td>
                  <td className="px-2 py-2.5 text-right whitespace-nowrap hidden sm:table-cell lg:hidden xl:table-cell">{shortDate(c.oldest)}</td>
                  <td className="px-2 py-2.5 text-right"><span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap bg-amber-100 text-[#7a4e08]">{waiting(c.oldest)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>}
    </section>
  );
}
