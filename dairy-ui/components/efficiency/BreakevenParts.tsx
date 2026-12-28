'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, ChevronUp, Pencil, Plus, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { rupees } from '@/lib/efficiency';
import { Card } from '@/components/efficiency/ui';
import { RationAnimal, RationGroup, RationPlan, StoreItemLite } from '@/lib/ration';
import {
  BreakevenReport, CashMonth, DIRECT_PRICE, MILKING_SHARE, Milestone, NormalMonth, Ways, feedPerDay, monthsAhead, monthsUntil,
  normalMonth, planFor, waysToEarn,
} from '@/lib/breakeven';

const L = (n: number) => `${Math.round(n)} L`;
const lakh = (n: number) => (n >= 100000 ? `₹${(n / 100000).toFixed(1)} lakh` : rupees(n));
const money = (n: number) => <span className={n < 0 ? 'text-danger' : 'text-brand'}>{rupees(n)}</span>;

/** Breakeven parts used by the Cost tab (receipt, helper box, calves & heifers, milestones).
 *  The Breakeven numbers: the report and each cow's daily feed cost from the ration plan. */
export function useBreakeven() {
  const [report, setReport] = useState<BreakevenReport | null>(null);
  const [feed, setFeed] = useState<Map<number, number> | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api.get('/reports/breakeven', { params: { months: 12 } })
      .then(r => setReport(r.data))
      .catch(() => setError("Couldn't load. Try again."));
  }, []);

  useEffect(() => {
    load();
    // Concentrate is priced cow by cow from the ration plan (Feeds → Ration plan).
    Promise.all([api.get('/ration'), api.get('/store/items').catch(() => ({ data: [] }))])
      .then(([r, s]) => {
        const groups: RationGroup[] = r.data.groups || [];
        const plan: RationPlan | null = r.data.plan || null;
        const animals: RationAnimal[] = r.data.animals || [];
        setFeed(feedPerDay(groups, plan, animals, (s.data || []) as StoreItemLite[], new Date().toISOString().slice(0, 10)));
      })
      .catch(() => setFeed(new Map()));
  }, [load]);

  const n = useMemo(() => (report && feed ? normalMonth(report, feed) : null), [report, feed]);
  return { report, feed, n, error, load };
}

/* ------------------------------------------------------------------ every month */

function Row({ label, sub, value, strong }: { label: string; sub?: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-2 ${strong ? 'text-[16px] font-black' : 'text-[14px] font-bold'}`}>
      <div className="text-text">{label}{sub && <span className="ml-2 text-[12px] font-bold text-text3">{sub}</span>}</div>
      <div className="tabular-nums text-text">{value}</div>
    </div>
  );
}

export function Receipt({ n }: { n: NormalMonth }) {
  const feedTotal = (n.concentrate ?? 0) + n.fodder;
  return (
    <Card className="px-4 py-2">
      <div className="text-[11px] font-black text-text3 uppercase tracking-wider pt-2">Every month</div>
      <Row label="Milk" sub={`${L(n.litresPerDay)} × ₹${Math.round(n.price)} × 30`} value={rupees(n.earned)} />
      <div className="border-t border-border-custom" />
      {n.concentrate != null && <Row label="Feed" value={`− ${rupees(n.concentrate)}`} />}
      <Row label={n.concentrate != null ? 'Fodder' : 'Feed'} value={`− ${rupees(n.concentrate != null ? n.fodder : feedTotal)}`} />
      <Row label="Salary" value={`− ${rupees(n.salary)}`} />
      <Row label="Vet" value={`− ${rupees(n.vet)}`} />
      <div className="border-t-2 border-text" />
      <Row label="Left" value={money(n.profit)} strong />
    </Card>
  );
}

/* ------------------------------------------------------------------ calves and heifers */

/** The owner's young stock: a month's cost (outside Left) and each animal's cost to raise so far. */
export function Young({ report }: { report: BreakevenReport }) {
  const [open, setOpen] = useState(false);
  const list = report.young ?? [];
  const max = Math.max(1, ...list.map(a => a.cost));
  if (!list.length && !report.normal.young) return null;
  return (
    <Card className="px-4 py-1">
      <button type="button" onClick={() => setOpen(o => !o)} className="w-full">
        <Row label="Calves & heifers" sub={`${list.length}`}
          value={<span className="inline-flex items-center gap-1">{rupees(report.normal.young)}
            {open ? <ChevronUp size={15} className="text-text3" /> : <ChevronDown size={15} className="text-text3" />}</span>} />
      </button>
      {open && (
        <div className="pb-3 space-y-1.5">
          {list.map(a => (
            <div key={a.herdId} className="flex items-center gap-2 text-[13px] font-bold text-text">
              <span className="w-20 truncate">{a.name}</span>
              <div className="flex-1 h-2 rounded-full bg-surface2 overflow-hidden">
                <div className="h-full bg-text3" style={{ width: `${(a.cost / max) * 100}%` }} />
              </div>
              <span className="w-20 text-right tabular-nums">{rupees(a.cost)}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ can we afford it? */

function WaysList({ w }: { w: Ways }) {
  const items = [
    Number.isFinite(w.litres) ? `+${L(w.litres)} milk a day` : null,
    w.direct != null && w.directPrice != null ? `${L(w.direct)} a day sold at ₹${Math.round(w.directPrice)}` : null,
    w.cows != null && w.cows > 0 ? `+${w.cows} cow${w.cows > 1 ? 's' : ''}${w.capital != null ? ` · ${lakh(w.capital)}` : ''}` : null,
  ].filter(Boolean) as string[];
  return (
    <div className="divide-y divide-border-custom">
      {items.map((t, i) => (
        <div key={t} className="flex items-center gap-2 py-1.5 text-[13px] font-bold text-text">
          {i > 0 && <span className="text-[11px] font-black text-text3 w-5">or</span>}
          {i === 0 && <span className="w-5" />}
          {t}
        </div>
      ))}
    </div>
  );
}

export function Afford({ n, report }: { n: NormalMonth; report: BreakevenReport }) {
  const [name, setName] = useState('Helper');
  const [amount, setAmount] = useState(15000);
  const left = n.profit - amount;
  const ways = waysToEarn(-left, n, report.now.directPrice, report.money.cowPrice);
  return (
    <Card className="px-4 py-3 space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-[16px] font-black text-text3">+</span>
        <input value={name} onChange={e => setName(e.target.value)} aria-label="New cost"
          className="flex-1 min-w-0 bg-surface2 rounded-lg px-2.5 py-1.5 text-[14px] font-bold text-text" />
        <div className="flex items-center bg-surface2 rounded-lg px-2.5">
          <span className="text-[14px] font-bold text-text3">₹</span>
          <input type="number" min={0} step={1000} value={amount} onChange={e => setAmount(Math.max(0, Number(e.target.value) || 0))}
            aria-label="Monthly amount" className="w-24 bg-transparent py-1.5 pl-1 text-[14px] font-bold text-text tabular-nums" />
        </div>
      </div>
      <Row label="Left" value={money(left)} strong />
      {left < 0 && <WaysList w={ways} />}
    </Card>
  );
}

/* ------------------------------------------------------------------ milestones */

export function Milestones({ report, n, onSaved }: { report: BreakevenReport; n: NormalMonth; onSaved: () => void }) {
  // The first milestone not yet ticked starts open; the rest are folded.
  const firstOpen = Math.max(0, report.milestones.findIndex(m => !m.achieved));
  const [editing, setEditing] = useState<Milestone[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const save = async () => {
    if (!editing) return;
    setSaving(true);
    setErr('');
    try {
      await api.put('/reports/breakeven/milestones', editing.filter(m => m.name.trim()));
      setEditing(null);
      onSaved();
    } catch {
      setErr("Couldn't save.");
    } finally {
      setSaving(false);
    }
  };

  /** Tick or target date changed on a card: save the whole list with that one change. */
  const quickSave = async (i: number, patch: Partial<Milestone>) => {
    setErr('');
    try {
      await api.put('/reports/breakeven/milestones', report.milestones.map((m, j) => (j === i ? { ...m, ...patch } : m)));
      onSaved();
    } catch {
      setErr("Couldn't save.");
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-end gap-2 max-w-3xl">
        {editing ? (
          <div className="flex gap-2">
            <button type="button" onClick={() => setEditing(null)} className="px-3 py-1.5 rounded-lg border border-border-custom text-[12px] font-bold text-text2">Cancel</button>
            <button type="button" onClick={save} disabled={saving} className="px-3 py-1.5 rounded-lg bg-brand text-white text-[12px] font-black disabled:opacity-60">{saving ? 'Saving…' : 'Save'}</button>
          </div>
        ) : (
          <button type="button" onClick={() => setEditing(report.milestones.map(m => ({ ...m })))} aria-label="Edit milestones"
            className="p-2 rounded-lg border border-border-custom text-text2 hover:border-brand"><Pencil size={14} /></button>
        )}
      </div>
      {err && <div className="text-[12px] text-danger">{err}</div>}

      {editing ? <MilestoneEditor list={editing} onChange={setEditing} /> : (
        <ol className="space-y-2 max-w-3xl">
          {report.milestones.map((ms, i) => (
            <li key={i}>
              <MilestoneCard ms={ms} i={i} n={n} report={report} startOpen={i === firstOpen} onChange={patch => quickSave(i, patch)} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/* One milestone: the facts against it, est. date / target date, the achieved tick, and the ways to get there. */
function MilestoneCard({ ms, i, n, report, startOpen, onChange }: {
  ms: Milestone; i: number; n: NormalMonth; report: BreakevenReport; startOpen: boolean; onChange: (patch: Partial<Milestone>) => void;
}) {
  const [open, setOpen] = useState(startOpen);
  const p = planFor(ms, n, report);
  const isBreakeven = ms.kind === 'PROFIT' && ms.target <= 0;
  const now = n.litresPerDay;
  const gap = Math.max(0, p.needPerDay - now);
  const directPrice = report.now.directPrice ?? DIRECT_PRICE;
  const extra = ms.kind === 'PROFIT' ? Math.max(0, ms.target - n.profit) : gap * n.price * 30;
  const direct = directPrice > n.price && extra > 0 ? extra / (directPrice - n.price) / 30 : null;
  const est = p.reached ? null : p.months == null ? null : p.months > 36 ? '3+ years' : monthsAhead(report.today, p.months);
  const left = ms.targetDate ? monthsUntil(report.today, ms.targetDate) : null;
  const pace = ms.targetDate && gap > 0 && left != null && left > 0 ? gap / left : null;

  return (
    <Card className="px-4 py-3 space-y-3">
      <div className="flex items-center gap-3 cursor-pointer" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <div className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-[14px] font-black ${ms.achieved ? 'bg-brand text-white' : 'border-2 border-border-custom text-text2'}`}>
          {ms.achieved ? <Check size={16} /> : i + 1}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[16px] font-black text-text">{ms.name}</div>
          <div className="text-[12px] font-bold text-text3">
            {ms.kind === 'PROFIT' ? (ms.target > 0 ? `${rupees(ms.target)} left a month` : 'Milk pays the month') : `${L(ms.target)} a day`}
          </div>
        </div>
        {!open && (
          <span className="hidden sm:block text-[13px] font-black text-text2 whitespace-nowrap">
            {ms.achieved ? 'Done' : ms.targetDate ? monthsAhead(ms.targetDate, 0) : p.reached ? 'Now' : est ?? ''}
          </span>
        )}
        <label className="flex items-center gap-1.5 cursor-pointer select-none" onClick={e => e.stopPropagation()}>
          <input type="checkbox" checked={!!ms.achieved} onChange={e => onChange({ achieved: e.target.checked })} className="w-5 h-5 accent-[var(--brand)]" />
          <span className="text-[12px] font-black text-text2">Achieved</span>
        </label>
        {open ? <ChevronUp size={18} className="text-text3 shrink-0" /> : <ChevronDown size={18} className="text-text3 shrink-0" />}
      </div>

      {open && (<div className="space-y-3">

      {isBreakeven && <MonthTable report={report} />}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <Fact label="Milk a day" value={L(now)} />
        <Fact label="Needed" value={L(p.needPerDay)} tone={p.reached ? 'good' : 'bad'} />
        <Fact label="Est. date" value={p.reached ? 'Now' : est ?? '—'} />
        <div className="rounded-lg bg-surface2 px-2.5 py-1.5">
          <div className="text-[10px] font-black text-text3 uppercase">Target date</div>
          <input type="month" value={ms.targetDate ? ms.targetDate.slice(0, 7) : ''}
            onChange={e => onChange({ targetDate: e.target.value ? `${e.target.value}-01` : null })}
            className="w-full bg-transparent text-[14px] font-black text-text" aria-label="Target date" />
        </div>
      </div>

      {!p.reached && !ms.achieved && (
        <div className="space-y-1.5">
          <Criterion n={1} text={`Milk ${L(now)} → ${L(p.needPerDay)} a day`} sub={`+${L(gap)}${pace != null ? ` · +${pace.toFixed(1)} L every month to hit the target date` : ''}`} />
          {direct != null && (
            <Criterion n={2} text={`Sell ${L(direct)} a day direct at ₹${Math.round(directPrice)}`} sub="📄 Milk lab certificate + FSSAI registration" />
          )}
          {p.ways.cows != null && n.cow && (
            <Criterion n={3} text={`+${p.ways.cows} cow${p.ways.cows > 1 ? 's' : ''} giving ${L(n.cow.litres / MILKING_SHARE)} a day`}
              sub={p.ways.capital != null ? lakh(p.ways.capital) : undefined} />
          )}
        </div>
      )}

      {(ms.note || ms.legal) && (
        <div className="space-y-1 text-[12px] font-bold">
          {ms.note && <div className="text-text2">{ms.note}</div>}
          {ms.legal && <div className="text-text">📄 {ms.legal}</div>}
        </div>
      )}
      </div>)}
    </Card>
  );
}

function Fact({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="rounded-lg bg-surface2 px-2.5 py-1.5">
      <div className="text-[10px] font-black text-text3 uppercase">{label}</div>
      <div className={`text-[14px] font-black tabular-nums ${tone === 'good' ? 'text-brand' : tone === 'bad' ? 'text-danger' : 'text-text'}`}>{value}</div>
    </div>
  );
}

function Criterion({ n, text, sub }: { n: number; text: string; sub?: string }) {
  return (
    <div className="flex gap-2.5 items-start">
      <span className="w-5 h-5 shrink-0 rounded-full border border-border-custom flex items-center justify-center text-[11px] font-black text-text2">{n}</span>
      <div>
        <div className="text-[13px] font-black text-text">{text}</div>
        {sub && <div className="text-[12px] font-bold text-text3">{sub}</div>}
      </div>
    </div>
  );
}

/* Each month: running cost, milk a day, milk money, and whether milk paid the month. Average of full months at the bottom. */
function MonthTable({ report }: { report: BreakevenReport }) {
  const rows = report.months.slice(-6);
  const full = rows.filter(m => !m.partial);
  const avg = (f: (m: CashMonth) => number) => (full.length ? full.reduce((t, m) => t + f(m), 0) / full.length : 0);
  const a = { running: avg(m => m.running), litres: avg(m => m.litresPerDay), revenue: avg(m => m.revenue) };
  const name = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'short' });
  const cell = 'py-1.5 text-right tabular-nums';
  return (
    <table className="w-full text-[13px] font-bold text-text">
      <thead>
        <tr className="text-[10px] font-black text-text3 uppercase">
          <th className="text-left font-black">Month</th><th className="text-right font-black">Cost</th>
          <th className="text-right font-black">Milk/day</th><th className="text-right font-black">Milk ₹</th><th className="text-right font-black">Pays?</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border-custom">
        {rows.map(m => (
          <tr key={m.month} className={m.partial ? 'text-text3' : ''}>
            <td className="py-1.5">{name(m.month)}{m.partial ? ' *' : ''}</td>
            <td className={cell}>{rupees(m.running)}</td>
            <td className={cell}>{L(m.litresPerDay)}</td>
            <td className={cell}>{rupees(m.revenue)}</td>
            <td className="py-1.5 text-right">{m.revenue >= m.running ? <Check size={15} className="inline text-brand" /> : <span className="text-danger font-black">✕</span>}</td>
          </tr>
        ))}
        {full.length > 0 && (
          <tr className="font-black border-t-2 border-text">
            <td className="py-1.5">Avg</td>
            <td className={cell}>{rupees(a.running)}</td>
            <td className={cell}>{L(a.litres)}</td>
            <td className={cell}>{rupees(a.revenue)}</td>
            <td className="py-1.5 text-right">{a.revenue >= a.running ? <Check size={15} className="inline text-brand" /> : <span className="text-danger font-black">✕</span>}</td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

function MilestoneEditor({ list, onChange }: { list: Milestone[]; onChange: (l: Milestone[]) => void }) {
  const set = (i: number, patch: Partial<Milestone>) => onChange(list.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const input = 'w-full bg-white border border-border-custom rounded-lg px-2.5 py-1.5 text-[13px] text-text';
  return (
    <div className="space-y-2">
      {list.map((m, i) => (
        <Card key={i} className="p-3 space-y-2">
          <div className="flex gap-1.5">
            <input className={`${input} font-bold`} value={m.name} placeholder="Name" onChange={e => set(i, { name: e.target.value })} aria-label="Name" />
            <button type="button" onClick={() => move(i, -1)} className="px-1.5 text-text3" aria-label="Move up"><ChevronUp size={16} /></button>
            <button type="button" onClick={() => move(i, 1)} className="px-1.5 text-text3" aria-label="Move down"><ChevronDown size={16} /></button>
            <button type="button" onClick={() => onChange(list.filter((_, j) => j !== i))} className="px-1.5 text-danger" aria-label="Delete"><Trash2 size={15} /></button>
          </div>
          <div className="flex gap-1.5">
            <input className={`${input} w-32 tabular-nums`} type="number" min={0} value={m.target} onChange={e => set(i, { target: Number(e.target.value) || 0 })} aria-label="Target" />
            <select className={input} value={m.kind} onChange={e => set(i, { kind: e.target.value as Milestone['kind'] })} aria-label="Target is">
              <option value="PROFIT">₹ left a month</option>
              <option value="LITRES">L milk a day</option>
            </select>
          </div>
          <input className={input} value={m.note ?? ''} placeholder="Action" onChange={e => set(i, { note: e.target.value })} aria-label="Action" />
          <input className={input} value={m.legal ?? ''} placeholder="📄 Licence / paperwork" onChange={e => set(i, { legal: e.target.value })} aria-label="Paperwork" />
        </Card>
      ))}
      <button type="button" onClick={() => onChange([...list, { name: '', kind: 'PROFIT', target: 0, note: '', legal: '' }])}
        className="w-full flex items-center justify-center gap-1 py-2.5 rounded-lg border border-dashed border-border-custom text-[13px] font-bold text-text2 hover:border-brand">
        <Plus size={14} /> Add
      </button>
    </div>
  );
}
