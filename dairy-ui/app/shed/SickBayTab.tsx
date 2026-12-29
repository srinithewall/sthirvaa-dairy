'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import api, { formatImageUrl } from '@/lib/api';
import { Plus, Milk, Stethoscope, CalendarClock, BadgeIndianRupee, RefreshCw, History } from 'lucide-react';
import TreatmentCaseSheet from '@/components/TreatmentCaseSheet';
import { CaseCard } from '@/components/TreatmentCasesPanel';
import { rs, dayMonth, isoDay, type TreatmentCaseView, type MilkHold } from '@/lib/treatments';
import MedicalHistoryModal from './MedicalHistoryModal';
import HerdCoverPanel, { SickBayMascot, type CoverRow, type CoverKind } from './HerdCoverPanel';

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
  const [history, setHistory] = useState<{ kind?: CoverKind; q?: string } | null>(null);
  const [cover, setCover] = useState<CoverRow[]>([]);

  const load = useCallback(() => {
    api.get('/herds/treatments?status=ALL').then(r => {
      const all: TreatmentCaseView[] = r.data ?? [];
      setOpen(all.filter(c => c.case.status === 'OPEN'));
      setClosed(all.filter(c => c.case.status !== 'OPEN'));
    }).catch(() => { setOpen([]); setClosed([]); });
    api.get('/herds/treatments/withdrawals').then(r => setHolds(r.data ?? [])).catch(() => setHolds([]));
    api.get('/herds/reminders/cover').then(r => setCover(r.data ?? [])).catch(() => setCover([]));
  }, []);
  useEffect(load, [load]);

  const today = isoDay();
  const month = today.slice(0, 7);
  const all = useMemo(() => [...(open ?? []), ...(closed ?? [])], [open, closed]);
  const rechecks = (open ?? []).filter(c => c.case.followUpDate && c.case.followUpDate <= today).length;
  // Cost this month: cases opened this month (vet fee + medicines).
  const monthCost = all.filter(c => c.case.openedDate.startsWith(month)).reduce((s, c) => s + c.totalCost, 0);
  // Neutral cards; the number turns red only when something needs doing.
  const stat = (icon: React.ReactNode, value: React.ReactNode, label: string, alert = false) => (
    <div className="rounded-2xl p-3.5 bg-white border border-border-custom">
      <div className="flex items-center gap-1.5 text-[11px] font-black uppercase text-text3">{icon}{label}</div>
      <div className={`text-[26px] font-black tabular-nums leading-tight mt-1 ${alert ? 'text-red-600' : 'text-text'}`}>{value}</div>
    </div>
  );

  const list = tab === 'open' ? open : closed;

  return (
    <div>
      <div className="flex items-center mb-3 gap-2">
        <div className="flex items-center gap-2 mr-auto min-w-0">
          <SickBayMascot size={36} />
          <h2 className="text-[18px] font-black text-text whitespace-nowrap">Sick Bay</h2>
        </div>
        <button onClick={load} title="Refresh" aria-label="Refresh"
          className="h-9 w-9 shrink-0 grid place-items-center rounded-lg border border-border-custom bg-white text-text3 hover:text-brand"><RefreshCw size={15} /></button>
        <button onClick={() => setHistory({})} title="History" aria-label="History"
          className="h-9 shrink-0 flex items-center gap-1.5 px-2.5 sm:px-3 rounded-lg border border-border-custom bg-white text-text2 font-black text-[12px] hover:text-brand">
          <History size={15} /> <span className="hidden sm:inline">History</span>
        </button>
        <button onClick={() => setSheet({ view: null })}
          className="h-9 shrink-0 bg-red-600 text-white flex items-center gap-1.5 px-3 rounded-lg font-black text-[12px] shadow-md active:scale-95 whitespace-nowrap">
          <Plus size={15} /> Sick animal
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mb-5">
        {stat(<Stethoscope size={13} />, open?.length ?? '—', 'Under treatment')}
        {stat(<Milk size={13} />, holds.length, 'Milk on hold', holds.length > 0)}
        {stat(<CalendarClock size={13} />, rechecks, 'Rechecks due', rechecks > 0)}
        {stat(<BadgeIndianRupee size={13} />, rs(monthCost), 'This month')}
        <HerdCoverPanel rows={cover} onOpen={kind => setHistory({ kind })} />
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

      <div>
        <div className="flex gap-2 mb-3">
          {(['open', 'closed'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)}
              className={`px-3 py-1.5 rounded-lg text-[12px] font-black ${tab === t ? 'bg-brand text-white' : 'bg-white border border-border-custom text-text2'}`}>
              {t === 'open' ? `Case opened ${open?.length ?? ''}` : `Case closed ${closed?.length ?? ''}`}
            </button>
          ))}
        </div>
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {list?.map(v => <CaseCard key={v.case.id} v={v} showAnimal onOpen={() => setSheet({ view: v })} />)}
        </div>
        {list && list.length === 0 && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 py-10 text-center text-emerald-700 font-black text-[14px]">
            {tab === 'open' ? '✓ No sick animals' : 'No closed cases yet'}
          </div>
        )}
      </div>

      {history && (
        <MedicalHistoryModal cases={all} cover={cover} initialKind={history.kind} initialQuery={history.q}
          onClose={() => setHistory(null)} onChanged={load}
          onOpenCase={v => { setHistory(null); setSheet({ view: v }); }} />
      )}

      {sheet && (
        <TreatmentCaseSheet initial={sheet.view} onClose={() => { setSheet(null); load(); }} onChanged={() => load()} />
      )}
    </div>
  );
}
