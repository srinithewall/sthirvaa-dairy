'use client';

import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, ChevronLeft, ChevronRight } from 'lucide-react';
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

/** Efficiency → Cost: a month's breakeven crosser, cost movement and each cow's milk against her feed. */
export default function CostTab() {
  const [month, setMonth] = useState(thisMonth());
  const [view, setView] = useState<'month' | 'analyzer' | 'milestones'>('month');
  const [data, setData] = useState<CostReport | null>(null);
  const [err, setErr] = useState('');
  const be = useBreakeven();

  useEffect(() => {
    setData(null);
    setErr('');
    api.get(`/reports/breakeven/cost/${month}`).then(r => setData(r.data)).catch(() => setErr("Couldn't load. Try again."));
  }, [month]);

  if (view === 'milestones') {
    return be.report && be.n
      ? <Milestones report={be.report} n={be.n} onBack={() => setView('month')} onSaved={be.load} />
      : <div className="py-16 text-center text-text3 text-[13px]">Loading…</div>;
  }
  if (view === 'analyzer') return <Analyzer be={be} onBack={() => setView('month')} />;

  return (
    <div className="space-y-3 max-w-xl">
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => setMonth(shift(month, -1))} className="p-2 rounded-lg border border-border-custom bg-white" aria-label="Previous month"><ChevronLeft size={16} /></button>
        <div className="text-[16px] font-black text-text">{monthName(month)}</div>
        <button type="button" onClick={() => setMonth(shift(month, 1))} disabled={month >= thisMonth()} className="p-2 rounded-lg border border-border-custom bg-white disabled:opacity-30" aria-label="Next month"><ChevronRight size={16} /></button>
      </div>
      {err && <div className="py-8 text-center text-danger text-[13px]">{err}</div>}
      {!data ? (!err && <div className="py-16 text-center text-text3 text-[13px]">Loading…</div>) : (
        <>
          <Crosser data={data} />
          <Movement data={data} />
          <Cows data={data} feed={be.feed} fallbackPrice={be.report?.now.price ?? 0} />
        </>
      )}
      <div className="grid grid-cols-2 gap-2">
        {([['analyzer', 'Analyzer'], ['milestones', 'Milestones']] as const).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setView(k)}
            className="flex items-center justify-between px-4 py-3.5 rounded-radius-custom-lg border border-border-custom bg-white hover:border-brand">
            <span className="text-[14px] font-black text-text">{label}</span>
            <ChevronRight size={18} className="text-text3" />
          </button>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ breakeven crosser */

function Crosser({ data }: { data: CostReport }) {
  const W = 320, H = 130, P = 4;
  const days = data.days;
  const max = Math.max(1, ...days.map(d => Math.max(d.milk, d.cost)));
  const x = (day: number) => P + ((day - 1) / Math.max(1, data.daysInMonth - 1)) * (W - 2 * P);
  const y = (v: number) => H - P - (v / max) * (H - 2 * P);
  const path = (k: 'milk' | 'cost') => days.map((d, i) => `${i ? 'L' : 'M'}${x(d.day).toFixed(1)},${y(d[k]).toFixed(1)}`).join(' ');
  const cross = data.crossedOn ? days.find(d => d.day === Number(data.crossedOn!.slice(8))) : null;
  const t = data.totals;
  return (
    <Card className="px-4 py-3">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-3 text-[11px] font-black text-text3 uppercase tracking-wider">
          <span className="inline-flex items-center gap-1"><span className="w-3 h-0.5 bg-brand inline-block" />Milk</span>
          <span className="inline-flex items-center gap-1"><span className="w-3 h-0.5 bg-text3 inline-block" />Cost</span>
        </div>
        <div className={`text-[13px] font-black ${data.crossedOn ? 'text-brand' : 'text-text3'}`}>
          {data.crossedOn ? <span className="inline-flex items-center gap-1"><Check size={14} />{dayName(data.crossedOn)}</span> : 'Not crossed'}
        </div>
      </div>
      {days.length > 0 ? (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Milk money and cost through the month">
          <path d={path('cost')} fill="none" stroke="var(--text3)" strokeWidth={2} />
          <path d={path('milk')} fill="none" stroke="var(--brand)" strokeWidth={2.5} />
          {cross && <circle cx={x(cross.day)} cy={y(cross.milk)} r={4.5} fill="var(--brand)" stroke="#fff" strokeWidth={2} />}
        </svg>
      ) : <div className="h-24" />}
      <div className="grid grid-cols-3 gap-2 mt-2 text-center">
        {([['Milk', t.milk], ['Cost', t.cost], ['Left', t.left]] as const).map(([label, v]) => (
          <div key={label}>
            <div className="text-[11px] font-black text-text3 uppercase">{label}</div>
            <div className={`text-[15px] font-black tabular-nums ${label === 'Left' ? (v < 0 ? 'text-danger' : 'text-brand') : 'text-text'}`}>{rupees(v)}</div>
          </div>
        ))}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ cost movement */

function Movement({ data }: { data: CostReport }) {
  const heads = ['Feed', 'Fodder', 'Salary', 'Vet', 'Transport'].filter(h => (data.heads[h] ?? 0) !== 0 || (data.lastHeads[h] ?? 0) !== 0);
  return (
    <Card className="px-4 py-2">
      <div className="flex justify-end text-[11px] font-black text-text3 uppercase tracking-wider pt-1">vs {monthName(data.lastMonth)}</div>
      {heads.map(h => {
        const now = data.heads[h] ?? 0, diff = now - (data.lastHeads[h] ?? 0);
        return (
          <div key={h} className="flex items-baseline justify-between gap-3 py-1.5 text-[14px] font-bold text-text">
            <span>{h}</span>
            <span className="flex items-baseline gap-3 tabular-nums">
              {rupees(now)}
              <span className={`w-20 text-right text-[12px] font-black ${diff > 0 ? 'text-danger' : diff < 0 ? 'text-brand' : 'text-text3'}`}>
                {diff > 0 ? '▲' : diff < 0 ? '▼' : ''} {diff !== 0 ? rupees(Math.abs(diff)) : '='}
              </span>
            </span>
          </div>
        );
      })}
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

function Analyzer({ be, onBack }: { be: ReturnType<typeof useBreakeven>; onBack: () => void }) {
  const n = be.n;
  return (
    <div className="space-y-3 max-w-xl">
      <button type="button" onClick={onBack} className="flex items-center gap-1.5 text-[14px] font-black text-text">
        <ArrowLeft size={18} /> Analyzer
      </button>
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
