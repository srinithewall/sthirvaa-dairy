'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, ChevronRight, ChevronUp, Pencil, Plus, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { rupees } from '@/lib/efficiency';
import { Card } from '@/components/efficiency/ui';
import { RationAnimal, RationGroup, RationPlan, StoreItemLite } from '@/lib/ration';
import {
  BreakevenReport, Milestone, NormalMonth, Ways, feedPerDay, monthsAhead, normalMonth, planFor, waysToEarn,
} from '@/lib/breakeven';

const L = (n: number) => `${Math.round(n)} L`;
const lakh = (n: number) => (n >= 100000 ? `₹${(n / 100000).toFixed(1)} lakh` : rupees(n));
const money = (n: number) => <span className={n < 0 ? 'text-danger' : 'text-brand'}>{rupees(n)}</span>;

/** Every month in one receipt, what a new cost needs, and the milestones on their own page. */
export default function BreakevenTab() {
  const [report, setReport] = useState<BreakevenReport | null>(null);
  const [feed, setFeed] = useState<Map<number, number> | null>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState<'month' | 'milestones'>('month');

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

  if (error) return <div className="py-16 text-center text-danger text-[13px]">{error}</div>;
  if (!report || !n) return <div className="py-16 text-center text-text3 text-[13px]">Loading…</div>;

  return view === 'milestones'
    ? <Milestones report={report} n={n} onBack={() => setView('month')} onSaved={load} />
    : (
      <div className="space-y-3 max-w-xl">
        <Receipt n={n} />
        <Young report={report} />
        <Afford n={n} report={report} />
        <button type="button" onClick={() => setView('milestones')}
          className="w-full flex items-center justify-between px-4 py-3.5 rounded-radius-custom-lg border border-border-custom bg-white hover:border-brand">
          <span className="text-[14px] font-black text-text">Milestones</span>
          <ChevronRight size={18} className="text-text3" />
        </button>
      </div>
    );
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

function Receipt({ n }: { n: NormalMonth }) {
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
function Young({ report }: { report: BreakevenReport }) {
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

function Afford({ n, report }: { n: NormalMonth; report: BreakevenReport }) {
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

function Milestones({ report, n, onBack, onSaved }: { report: BreakevenReport; n: NormalMonth; onBack: () => void; onSaved: () => void }) {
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

  return (
    <div className="space-y-3 max-w-xl">
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={onBack} className="flex items-center gap-1.5 text-[14px] font-black text-text">
          <ArrowLeft size={18} /> Milestones
        </button>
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
        <ol className="space-y-2">
          {report.milestones.map((ms, i) => {
            const p = planFor(ms, n, report);
            return (
              <li key={i}>
                <Card className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-[13px] font-black ${p.reached ? 'bg-brand text-white' : 'border-2 border-border-custom text-text2'}`}>
                      {p.reached ? <Check size={15} /> : i + 1}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[15px] font-black text-text">{ms.name}</div>
                      <div className="text-[12px] font-bold text-text3">
                        {ms.kind === 'PROFIT' ? (ms.target > 0 ? `${rupees(ms.target)} left a month` : '₹0 left a month') : `${L(ms.target)} a day`}
                      </div>
                    </div>
                    <div className="text-right text-[13px] font-black text-text whitespace-nowrap">
                      {p.reached ? <span className="text-brand">Done</span>
                        : p.months == null ? '—' : p.months > 36 ? '3+ years' : monthsAhead(report.today, p.months)}
                    </div>
                  </div>
                  {!p.reached && (
                    <div className="mt-2 pl-10">
                      <WaysList w={p.ways} />
                    </div>
                  )}
                  {(ms.note || ms.legal) && (
                    <div className="mt-2 pl-10 space-y-1 text-[12px] font-bold">
                      {ms.note && <div className="text-text2">{ms.note}</div>}
                      {ms.legal && <div className="text-text">📄 {ms.legal}</div>}
                    </div>
                  )}
                </Card>
              </li>
            );
          })}
        </ol>
      )}
    </div>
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
