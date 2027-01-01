'use client';

import React, { useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import SalesMonthly from '@/components/SalesMonthly';
import { Sale, dayLabel, isCalfMilk, isPaid, isSoldMilk, litresLabel, rupees } from '@/lib/sales';

export type SalesView = 'daily' | 'monthly' | 'pending';

const PAGE = 20;
const TITLES: Record<SalesView, string> = { daily: 'Daily Sales', monthly: 'Monthly Sales', pending: 'Pending Payments' };

/** The sales tables, in one pop-up: every day's sales, month by month, or only what is unpaid. */
export default function SalesListModal({ view, initialQuery = '', sales, onClose, onNew, onEdit, onDelete, onChanged }: {
  view: SalesView;
  initialQuery?: string;
  sales: Sale[];
  onClose: () => void;
  onNew: () => void;
  onEdit: (s: Sale) => void;
  onDelete: (id: number) => void;
  onChanged: () => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [date, setDate] = useState('');
  const [page, setPage] = useState(0);

  const q = query.trim().toLowerCase();
  const found = sales.filter(s => !q || [s.itemName, s.customer?.name, s.buyerName].some(v => v?.toLowerCase().includes(q)));
  // Calf milk is billed once per calf, so it shows under Monthly (and while unpaid), not Daily
  const rows = found
    .filter(s => (view === 'pending' ? !isPaid(s) : !isCalfMilk(s)) && (!date || s.date === date))
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.id - a.id);

  // Each day's total, shown on the day's header row
  const days = new Map<string, { amount: number; litres: number; count: number }>();
  rows.forEach(s => {
    const t = days.get(s.date) || { amount: 0, litres: 0, count: 0 };
    t.amount += s.totalAmount || 0;
    if (isSoldMilk(s) || isCalfMilk(s)) t.litres += s.quantity || 0;
    t.count++;
    days.set(s.date, t);
  });

  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const at = Math.min(page, pages - 1); // deleting the last row of the last page steps back
  const shown = rows.slice(at * PAGE, at * PAGE + PAGE);

  return (
    // Above the top bar and sidebar (up to 1001), below the sale form (2000)
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-2 sm:p-4" style={{ zIndex: 1500 }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={TITLES[view]} onClick={e => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="relative flex items-center gap-2 pl-4 pr-12 py-3 border-b border-border-custom flex-wrap shrink-0">
          {view === 'pending' ? <Clock size={20} className="text-brand" /> : <CalendarDays size={20} className="text-brand" />}
          <h2 className="font-bold text-lg text-text mr-auto">{TITLES[view]}</h2>
          <button onClick={onClose} aria-label="Close" className="absolute right-3 top-4 text-text3 hover:text-text p-1"><X size={20} /></button>
          <div className="relative w-full sm:w-auto">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text3" size={15} />
            <input type="text" placeholder="Search records..." aria-label="Search records" value={query}
              onChange={e => { setQuery(e.target.value); setPage(0); }}
              className="w-full sm:w-52 pl-9 pr-3 py-2 border border-border-custom rounded-lg text-[13px] focus:outline-none focus:border-brand" />
          </div>
          {view !== 'monthly' && (
            <div className="flex items-center gap-1">
              <input type="date" aria-label="Day" value={date} onChange={e => { setDate(e.target.value); setPage(0); }}
                className="px-3 py-2 border border-border-custom rounded-lg text-[13px] focus:outline-none focus:border-brand" />
              {date && <button onClick={() => setDate('')} className="px-2 py-2 text-[12px] font-bold text-brand">All days</button>}
            </div>
          )}
          {view === 'daily' && (
            <button onClick={onNew} className="bg-brand text-white flex items-center gap-1.5 py-2 px-3 rounded-lg font-bold text-[13px] hover:bg-brand-dark">
              <Plus size={15} /> New Sale
            </button>
          )}
        </div>

        {view === 'monthly' ? (
          <div className="flex-1 overflow-auto p-4 bg-surface2"><SalesMonthly sales={found} onChanged={onChanged} /></div>
        ) : <>
          <div className="flex-1 overflow-auto">
            <table className="w-full sm:min-w-[720px] text-[12px] sm:text-[13px] whitespace-nowrap text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-[#F5F9F6] text-text2 text-[12px] font-semibold">
                <tr>
                  <th className="px-1.5 sm:px-4 py-3">Customer</th>
                  <th className="hidden sm:table-cell px-1.5 sm:px-4 py-3">Product</th>
                  <th className="px-1.5 sm:px-4 py-3 text-right">Qty</th>
                  <th className="hidden sm:table-cell px-1.5 sm:px-4 py-3 text-right">Rate</th>
                  <th className="px-1.5 sm:px-4 py-3 text-right">Amount</th>
                  <th className="px-1.5 sm:px-4 py-3 text-center">Status</th>
                  <th className="px-1.5 sm:px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 && <tr><td colSpan={7} className="p-8 text-center text-text3">No sales</td></tr>}
                {shown.map((sale, i) => {
                  const t = days.get(sale.date)!;
                  return (
                    <React.Fragment key={sale.id}>
                      {(i === 0 || shown[i - 1].date !== sale.date) && (
                        <tr className="bg-brand/5 border-b border-border-custom text-[12px]">
                          <td className="px-1.5 sm:px-4 py-2 text-brand-dark">{dayLabel(sale.date)}</td>
                          <td className="hidden sm:table-cell" />
                          <td className="px-1.5 sm:px-4 py-2 text-right text-text2">{litresLabel(t.litres)}</td>
                          <td className="hidden sm:table-cell" />
                          <td className="px-1.5 sm:px-4 py-2 text-right text-brand-dark">{rupees(t.amount)}</td>
                          <td colSpan={2} className="px-1.5 sm:px-4 py-2 text-right text-[11px] text-text3">{t.count} {t.count === 1 ? 'sale' : 'sales'}</td>
                        </tr>
                      )}
                      <tr className="border-b border-border-custom hover:bg-surface2 transition-colors">
                        <td className="px-1.5 sm:px-4 py-3 text-text whitespace-normal">{sale.customer?.name || 'Walk-in'}{!isSoldMilk(sale) && !isCalfMilk(sale) && <div className="sm:hidden text-[11px] text-text3">{sale.itemName}</div>}{sale.buyerName && <div className="text-[11px] text-text3">{sale.buyerName}</div>}</td>
                        <td className="hidden sm:table-cell px-1.5 sm:px-4 py-3 text-text">{sale.itemName}</td>
                        <td className="px-1.5 sm:px-4 py-3 text-right">{isSoldMilk(sale) || isCalfMilk(sale) ? litresLabel(sale.quantity) : sale.quantity}</td>
                        <td className="hidden sm:table-cell px-1.5 sm:px-4 py-3 text-right text-text2">{rupees(sale.price)}</td>
                        <td className="px-1.5 sm:px-4 py-3 text-right text-brand-dark">{rupees(sale.totalAmount)}</td>
                        <td className="px-1.5 sm:px-4 py-3 text-center">
                          <span className={`inline-block px-2 sm:px-2.5 py-1 rounded-full text-[11px] ${isPaid(sale) ? 'bg-green-100 text-brand' : 'bg-amber-100 text-[#7a4e08]'}`}>
                            {isPaid(sale) ? 'Paid' : 'Pending'}
                          </span>
                        </td>
                        <td className="px-1.5 sm:px-4 py-3">
                          {/* Calf milk is rebuilt from the feeding log and marked paid calf by calf, under Monthly */}
                          {!isCalfMilk(sale) && (
                            <div className="flex items-center justify-end sm:gap-2">
                              <button onClick={() => onEdit(sale)} aria-label="Edit" title="Edit" className="p-1 sm:p-1.5 text-text3 hover:text-brand transition-colors"><Pencil size={16} /></button>
                              <button onClick={() => onDelete(sale.id)} aria-label="Delete" title="Delete" className="p-1 sm:p-1.5 text-text3 hover:text-danger transition-colors"><Trash2 size={16} /></button>
                            </div>
                          )}
                        </td>
                      </tr>
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between px-5 py-3 border-t border-border-custom text-[13px] text-text2">
            <span>{rows.length ? `${at * PAGE + 1} – ${at * PAGE + shown.length} of ${rows.length}` : '0'}</span>
            <div className="flex items-center gap-2">
              <button disabled={at === 0} onClick={() => setPage(at - 1)} aria-label="Previous page" className="p-1.5 rounded-lg border border-border-custom disabled:opacity-40"><ChevronLeft size={16} /></button>
              <span>{at + 1} / {pages}</span>
              <button disabled={at >= pages - 1} onClick={() => setPage(at + 1)} aria-label="Next page" className="p-1.5 rounded-lg border border-border-custom disabled:opacity-40"><ChevronRight size={16} /></button>
            </div>
          </div>
        </>}
      </div>
    </div>
  );
}
