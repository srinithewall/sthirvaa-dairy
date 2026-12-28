'use client';

import React, { useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import api from '@/lib/api';
import { rupees } from '@/lib/efficiency';
import { Card } from '@/components/efficiency/ui';
import { Afford, Milestones, Receipt, Young, useBreakeven } from '@/components/efficiency/BreakevenParts';
import CostTrackerTab from '@/components/efficiency/CostTrackerTab';
import ExpensesTab from '@/components/efficiency/ExpensesTab';

interface CostReport {
  month: string; daysInMonth: number; price: number; locked: boolean;
  days: { day: number; milk: number; cost: number }[];
  crossedOn: string | null;
  totals: { milk: number; cost: number; left: number };
  heads: Record<string, number>;
  lastMonth: string; lastHeads: Record<string, number>;
  cows: { herdId: number; name: string; litres: number; days: number }[];
}

const thisMonth = () => new Date().toISOString().slice(0, 7);
const shift = (m: string, d: number) => {
  const [y, mo] = m.split('-').map(Number);
  const t = new Date(y, mo - 1 + d, 1);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
};
const monthName = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
const dayName = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** Efficiency → Cost: a month's milk against cost and each cow's milk against her feed; Analyzer and Milestones are their own tabs. */
export default function CostTab() {
  const [month, setMonth] = useState(thisMonth());
  const [data, setData] = useState<CostReport | null>(null);
  const [err, setErr] = useState('');
  const be = useBreakeven();

  useEffect(() => {
    setData(null);
    setErr('');
    api.get(`/reports/breakeven/cost/${month}`).then(r => setData(r.data)).catch(() => setErr("Couldn't load. Try again."));
  }, [month]);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setMonth(shift(month, -1))} className="p-2 rounded-lg border border-border-custom bg-white" aria-label="Previous month"><ChevronLeft size={16} /></button>
        <div className="w-28 text-center text-[16px] font-black text-text">{monthName(month)}</div>
        <button type="button" onClick={() => setMonth(shift(month, 1))} disabled={month >= thisMonth()} className="p-2 rounded-lg border border-border-custom bg-white disabled:opacity-30" aria-label="Next month"><ChevronRight size={16} /></button>
      </div>
      {err && <div className="py-8 text-center text-danger text-[13px]">{err}</div>}
      {!data ? (!err && <div className="py-16 text-center text-text3 text-[13px]">Loading…</div>) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
          <Crosser data={data} />
          <Cows data={data} feed={be.feed} fallbackPrice={be.report?.now.price ?? 0} />
        </div>
      )}
    </div>
  );
}

/** Efficiency → Analyzer. */
export function AnalyzerTab() {
  const be = useBreakeven();
  return <Analyzer be={be} />;
}

/** Efficiency → Milestones. */
export function MilestonesTab() {
  const be = useBreakeven();
  if (be.error) return <div className="py-16 text-center text-danger text-[13px]">{be.error}</div>;
  return be.report && be.n
    ? <Milestones report={be.report} n={be.n} onSaved={be.load} />
    : <div className="py-16 text-center text-text3 text-[13px]">Loading…</div>;
}

/* ------------------------------------------------------------------ breakeven crosser */

/** Milk money against cost as two labelled bars, what is left, and the day cost was covered. */
function Crosser({ data }: { data: CostReport }) {
  const t = data.totals;
  const max = Math.max(1, t.milk, t.cost);
  const lastDay = data.days.length ? data.days[data.days.length - 1].day : 0;
  const partial = lastDay > 0 && lastDay < data.daysInMonth;
  const bars = [
    { label: 'Milk', value: t.milk, cls: 'bg-brand' },
    { label: 'Cost', value: t.cost, cls: 'bg-text' },
  ];
  return (
    <Card className="px-4 py-3 space-y-3">
      {partial && <div className="text-[12px] font-bold text-text3">1–{lastDay} {monthName(data.month).split(' ')[0]}</div>}
      {bars.map(b => (
        <div key={b.label} className="flex items-center gap-3">
          <span className="w-12 text-[14px] font-black text-text">{b.label}</span>
          <div className="flex-1 h-5 rounded-md bg-surface2 overflow-hidden">
            <div className={`h-full rounded-md ${b.cls}`} style={{ width: `${(b.value / max) * 100}%` }} />
          </div>
          <span className="w-24 text-right text-[15px] font-black tabular-nums text-text">{rupees(b.value)}</span>
        </div>
      ))}
      <div className="flex items-center justify-between border-t border-border-custom pt-2.5">
        <span className={`text-[13px] font-black inline-flex items-center gap-1 ${data.crossedOn ? 'text-brand' : 'text-text3'}`}>
          {data.crossedOn ? <><Check size={15} /> Cost covered on {dayName(data.crossedOn)}</> : 'Cost not covered yet'}
        </span>
        <span className="text-[17px] font-black tabular-nums">
          <span className="text-[12px] text-text3 mr-1.5">Left</span>
          <span className={t.left < 0 ? 'text-danger' : 'text-brand'}>{rupees(t.left)}</span>
        </span>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ each cow */

function Cows({ data, feed, fallbackPrice }: { data: CostReport; feed: Map<number, number> | null; fallbackPrice: number }) {
  const price = data.price || fallbackPrice;
  const rows = data.cows.map(c => ({
    ...c,
    money: c.litres * price,
    feed: feed?.has(c.herdId) ? (feed.get(c.herdId) ?? 0) * c.days : null,
  }));
  if (!rows.length) return null;
  const max = Math.max(1, ...rows.map(r => Math.max(r.money, r.feed ?? 0)));
  return (
    <Card className="px-4 py-3 space-y-2">
      <div className="flex items-center gap-3 text-[11px] font-black text-text3 uppercase tracking-wider">
        <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-brand inline-block" />Milk</span>
        <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-text3 inline-block" />Feed</span>
      </div>
      {rows.map(r => (
        <div key={r.herdId} className="flex items-center gap-2">
          <span className="w-20 truncate text-[13px] font-bold text-text">{r.name}</span>
          <div className="flex-1 space-y-0.5">
            <div className="h-2 rounded-full bg-brand" style={{ width: `${(r.money / max) * 100}%` }} />
            {r.feed != null && <div className="h-2 rounded-full bg-text3" style={{ width: `${(r.feed / max) * 100}%` }} />}
          </div>
          <span className="w-24 text-right text-[12px] font-black tabular-nums text-text">
            {rupees(r.money)}
            {r.feed != null && <span className="block text-text3">{rupees(r.feed)}</span>}
          </span>
        </div>
      ))}
    </Card>
  );
}

/* ------------------------------------------------------------------ analyzer */

function Analyzer({ be }: { be: ReturnType<typeof useBreakeven> }) {
  const n = be.n;
  return (
    <div className="space-y-3 max-w-3xl">
      <CostTrackerTab />
      {be.error && <div className="text-danger text-[13px]">{be.error}</div>}
      {n && be.report && (
        <>
          <Receipt n={n} />
          {n.breakevenPerDay != null && (
            <Card className="px-4 py-3 flex items-baseline justify-between text-[14px] font-bold text-text">
              <span>Breakeven</span>
              <span className="tabular-nums">{Math.round(n.breakevenPerDay)} L a day <span className="text-text3">· now {Math.round(n.litresPerDay)} L</span></span>
            </Card>
          )}
          <Young report={be.report} />
          <Afford n={n} report={be.report} />
        </>
      )}
      <ExpensesTab />
    </div>
  );
}
