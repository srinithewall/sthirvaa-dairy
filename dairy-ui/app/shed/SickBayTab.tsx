'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import api, { formatImageUrl } from '@/lib/api';
import { Plus, Milk, Stethoscope, CalendarClock, BadgeIndianRupee, RefreshCw } from 'lucide-react';
import TreatmentCaseSheet from '@/components/TreatmentCaseSheet';
import { CaseCard } from '@/components/TreatmentCasesPanel';
import { PROBLEMS, rs, dayMonth, isoDay, type TreatmentCaseView, type MilkHold } from '@/lib/treatments';

/**
 * Monitor -> Sick bay: every open treatment case on the farm, whose milk is on hold, rechecks due,
 * and what treatment has cost this month. Closed cases are one tap away.
 */
export default function SickBayTab() {
  const router = useRouter();
  const [open, setOpen] = useState<TreatmentCaseView[] | null>(null);
  const [closed, setClosed] = useState<TreatmentCaseView[] | null>(null);
  const [holds, setHolds] = useState<MilkHold[]>([]);
  const [tab, setTab] = useState<'open' | 'closed'>('open');
  const [sheet, setSheet] = useState<{ view: TreatmentCaseView | null } | null>(null);

  const load = useCallback(() => {
    api.get('/herds/treatments?status=ALL').then(r => {
      const all: TreatmentCaseView[] = r.data ?? [];
      setOpen(all.filter(c => c.case.status === 'OPEN'));
      setClosed(all.filter(c => c.case.status !== 'OPEN'));
    }).catch(() => { setOpen([]); setClosed([]); });
    api.get('/herds/treatments/withdrawals').then(r => setHolds(r.data ?? [])).catch(() => setHolds([]));
  }, []);
  useEffect(load, [load]);

  const today = isoDay();
  const month = today.slice(0, 7);
  const all = useMemo(() => [...(open ?? []), ...(closed ?? [])], [open, closed]);
  const rechecks = (open ?? []).filter(c => c.case.followUpDate && c.case.followUpDate <= today).length;
  // Cost this month: cases opened this month (vet fee + medicines).
  const monthCost = all.filter(c => c.case.openedDate.startsWith(month)).reduce((s, c) => s + c.totalCost, 0);
  // Which problems keep coming back (last 12 months), as bars.
  const yearAgo = `${+today.slice(0, 4) - 1}${today.slice(4)}`;
  const byProblem = PROBLEMS.map(p => ({ p, n: all.filter(c => c.case.problem === p.key && c.case.openedDate >= yearAgo).length }))
    .filter(x => x.n > 0).sort((a, b) => b.n - a.n);
  const maxN = Math.max(1, ...byProblem.map(x => x.n));

  const stat = (icon: React.ReactNode, value: React.ReactNode, label: string, tone: string) => (
    <div className={`rounded-2xl p-3.5 ${tone}`}>
      <div className="flex items-center gap-1.5 text-[11px] font-black uppercase opacity-80">{icon}{label}</div>
      <div className="text-[26px] font-black tabular-nums leading-tight mt-1">{value}</div>
    </div>
  );

  const list = tab === 'open' ? open : closed;

  return (
    <div>
      <div className="flex items-center justify-end mb-3 gap-2">
        <button onClick={load} title="Refresh" className="p-2 rounded-lg border border-border-custom bg-white text-text3 hover:text-brand"><RefreshCw size={15} /></button>
        <button onClick={() => setSheet({ view: null })}
          className="bg-red-600 text-white flex items-center gap-1.5 py-2 px-3.5 rounded-lg font-black text-[12px] shadow-md active:scale-95">
          <Plus size={15} /> Sick animal
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        {stat(<Stethoscope size={13} />, open?.length ?? '—', 'Under treatment', 'bg-amber-100 text-amber-900')}
        {stat(<Milk size={13} />, holds.length, 'Milk on hold', holds.length ? 'bg-red-600 text-white' : 'bg-emerald-100 text-emerald-900')}
        {stat(<CalendarClock size={13} />, rechecks, 'Rechecks due', rechecks ? 'bg-orange-100 text-orange-900' : 'bg-surface2 text-text')}
        {stat(<BadgeIndianRupee size={13} />, rs(monthCost), 'This month', 'bg-sky-100 text-sky-900')}
      </div>

      {/* Milk on hold: the faces to keep out of the can */}
      {holds.length > 0 && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-3 mb-5">
          <div className="flex items-center gap-1.5 text-[11px] font-black text-red-800 uppercase mb-2"><Milk size={13} /> Discard milk</div>
          <div className="flex gap-3 overflow-x-auto pb-1">
            {holds.map(h => (
              <button key={h.herdId} onClick={() => router.push(`/herds?herdId=${h.herdId}&tab=health`)} title={h.medicines.join(', ')}
                className="flex flex-col items-center gap-1 shrink-0 w-20">
                <div className="w-14 h-14 rounded-2xl overflow-hidden bg-white ring-2 ring-red-500 grid place-items-center text-[12px] font-black text-text3">
                  {h.imageUrl ? <img src={formatImageUrl(h.imageUrl)} alt="" className="w-full h-full object-cover" /> : h.tagNumber}
                </div>
                <span className="text-[11px] font-black leading-tight truncate w-full text-center">{h.animalName || h.tagNumber}</span>
                <span className="text-[10px] font-black text-white bg-red-600 rounded px-1.5">till {dayMonth(h.milkHoldUntil)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid md:grid-cols-[1fr_280px] gap-5 items-start">
        <div>
          <div className="flex gap-2 mb-3">
            {(['open', 'closed'] as const).map(t => (
              <button key={t} onClick={() => setTab(t)}
                className={`px-3 py-1.5 rounded-lg text-[12px] font-black ${tab === t ? 'bg-brand text-white' : 'bg-white border border-border-custom text-text2'}`}>
                {t === 'open' ? `Open ${open?.length ?? ''}` : `Closed ${closed?.length ?? ''}`}
              </button>
            ))}
          </div>
          <div className="grid sm:grid-cols-2 gap-2.5">
            {list?.map(v => <CaseCard key={v.case.id} v={v} showAnimal onOpen={() => setSheet({ view: v })} />)}
          </div>
          {list && list.length === 0 && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 py-10 text-center text-emerald-700 font-black text-[14px]">
              {tab === 'open' ? '✓ No sick animals' : 'No closed cases yet'}
            </div>
          )}
        </div>

        {byProblem.length > 0 && (
          <div className="rounded-2xl border border-border-custom bg-white p-3.5">
            <div className="text-[11px] font-black text-text3 uppercase mb-2.5">Last 12 months</div>
            <div className="space-y-2">
              {byProblem.map(({ p, n }) => (
                <div key={p.key} className="flex items-center gap-2">
                  <div className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${p.color}`}><p.icon size={14} /></div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] font-black leading-tight">{p.label}</div>
                    <div className="h-2 rounded-full bg-surface2 mt-1 overflow-hidden">
                      <div className="h-full bg-red-400 rounded-full" style={{ width: `${(n / maxN) * 100}%` }} />
                    </div>
                  </div>
                  <span className="text-[13px] font-black tabular-nums w-6 text-right">{n}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {sheet && (
        <TreatmentCaseSheet initial={sheet.view} onClose={() => { setSheet(null); load(); }} onChanged={() => load()} />
      )}
    </div>
  );
}
