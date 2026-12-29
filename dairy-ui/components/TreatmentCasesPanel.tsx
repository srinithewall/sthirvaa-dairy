'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Milk, CalendarClock, ChevronRight, Stethoscope } from 'lucide-react';
import api from '@/lib/api';
import TreatmentCaseSheet, { type CaseAnimal } from '@/components/TreatmentCaseSheet';
import { problemOf, OUTCOME, rs, dayMonth, isoDay, type TreatmentCaseView } from '@/lib/treatments';

/** A case as a tappable card: problem, day N, medicines, milk hold, cost. */
export function CaseCard({ v, onOpen, showAnimal }: { v: TreatmentCaseView; onOpen: () => void; showAnimal?: boolean }) {
  const p = problemOf(v.case.problem);
  const open = v.case.status === 'OPEN';
  const recheckDue = open && v.case.followUpDate && v.case.followUpDate <= isoDay();
  return (
    <button onClick={onOpen} className={`w-full text-left rounded-2xl border bg-white overflow-hidden shadow-sm active:scale-[0.99] transition-all border-slate-200`}>
      <div className="flex items-center gap-3 px-3.5 py-3">
        <div className="w-11 h-11 rounded-xl grid place-items-center shrink-0 bg-surface2 text-text2"><p.icon size={20} /></div>
        <div className="flex-1 min-w-0">
          <div className="font-black text-[14px] leading-tight truncate">
            {showAnimal ? (v.animalName || v.tagNumber) : v.problemLabel}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] font-black">
            {showAnimal && <span className="text-text2">{v.problemLabel}</span>}
            <span className={`px-1.5 py-0.5 rounded ${open ? 'bg-surface2 text-text2' : OUTCOME[v.case.status].color}`}>
              {open ? `Day ${v.dayNumber}` : `${OUTCOME[v.case.status].label} · ${dayMonth(v.case.closedDate)}`}
            </span>
            {v.doses.length > 0 && <span className="px-1.5 py-0.5 rounded bg-surface2 text-text2">💊 {v.doses.length}</span>}
            {open && v.case.waitingVet && <span className="px-1.5 py-0.5 rounded border border-slate-300 text-text2">⏳ Technician</span>}
            {v.case.photoUrl && <span className="px-1.5 py-0.5 rounded bg-surface2 text-text2">📷</span>}
            {v.milkHoldActive && <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-red-600 text-white"><Milk size={10} /> {dayMonth(v.milkHoldUntil)}</span>}
            {open && v.case.followUpDate && (
              <span className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded ${recheckDue ? 'bg-red-50 text-red-600' : 'bg-surface2 text-text2'}`}>
                <CalendarClock size={10} /> {dayMonth(v.case.followUpDate)}
              </span>
            )}
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-[13px] font-black tabular-nums">{v.totalCost > 0 ? rs(v.totalCost) : ''}</div>
          <ChevronRight size={16} className="text-slate-300 ml-auto" />
        </div>
      </div>
    </button>
  );
}

/** Health tab: open cases first, a button for a new one, then past cases. */
export default function TreatmentCasesPanel({ animal, canEdit, onChanged }: {
  animal: CaseAnimal; canEdit: boolean; onChanged?: () => void;
}) {
  const [cases, setCases] = useState<TreatmentCaseView[] | null>(null);
  const [sheet, setSheet] = useState<{ view: TreatmentCaseView | null } | null>(null);
  const [showPast, setShowPast] = useState(false);

  const load = useCallback(() => {
    api.get(`/herds/treatments/herd/${animal.id}`).then(r => setCases(r.data ?? [])).catch(() => setCases([]));
  }, [animal.id]);
  useEffect(load, [load]);

  const open = (cases ?? []).filter(c => c.case.status === 'OPEN');
  const past = (cases ?? []).filter(c => c.case.status !== 'OPEN');
  const pastCost = past.reduce((s, c) => s + c.totalCost, 0);

  return (
    <section>
      <div className="flex items-center gap-2 mb-3">
        <Stethoscope size={14} className="text-slate-500" />
        <h2 className="text-[11px] font-bold text-slate-500 uppercase tracking-wide flex-1">Treatment cases</h2>
        {canEdit && (
          <button onClick={() => setSheet({ view: null })}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-[11px] font-black">
            <Plus size={13} /> Sick
          </button>
        )}
      </div>

      <div className="space-y-2">
        {open.map(v => <CaseCard key={v.case.id} v={v} onOpen={() => setSheet({ view: v })} />)}
        {cases && open.length === 0 && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[12px] font-black text-emerald-700">✓ No open case</div>
        )}
        {past.length > 0 && (
          <button onClick={() => setShowPast(s => !s)} className="w-full flex items-center gap-2 px-1 pt-1 text-[11px] font-black text-text3">
            <ChevronRight size={13} className={`transition-transform ${showPast ? 'rotate-90' : ''}`} />
            {past.length} past case{past.length > 1 ? 's' : ''}
            <span className="ml-auto tabular-nums">{rs(pastCost)}</span>
          </button>
        )}
        {showPast && past.map(v => <CaseCard key={v.case.id} v={v} onOpen={() => setSheet({ view: v })} />)}
      </div>

      {sheet && (
        <TreatmentCaseSheet initial={sheet.view} animal={sheet.view ? null : animal}
          onClose={() => { setSheet(null); load(); onChanged?.(); }}
          onChanged={() => load()} />
      )}
    </section>
  );
}
