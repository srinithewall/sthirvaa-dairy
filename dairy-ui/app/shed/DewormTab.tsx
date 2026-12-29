'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Loader2 } from 'lucide-react';
import api, { formatImageUrl } from '@/lib/api';
import { useNotification } from '@/components/NotificationContext';
import { AdviceCard, TreatmentHistory, type Advice } from '@/components/DewormerAdvice';

interface RoundRow {
  herdId: number; tagNumber?: string; animalName?: string; animalStatus?: string; imageUrl?: string | null;
  age?: string; lastDewormedDate?: string | null; nextDueDate: string; daysOverdue: number; due: boolean; dewormedInRound: boolean;
}
interface VetRow { animal: RoundRow; advice: Advice | null }

const fmt = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** Monitor → Vet → Deworming: every animal due within a week, the drug and dose for each, one tap to record it. */
export default function DewormTab({ onCount }: { onCount?: (n: number) => void }) {
  const { showToast } = useNotification();
  const [rows, setRows] = useState<VetRow[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [saving, setSaving] = useState<number | null>(null);

  const load = useCallback(() => {
    api.get('/herds/reminders/deworming/vet')
      .then(r => { setRows(r.data || []); setError(''); onCount?.((r.data || []).filter((x: VetRow) => x.animal.due).length); })
      .catch(e => setError(e.response?.data?.message || 'Could not load'));
  }, [onCount]);
  useEffect(() => { load(); }, [load]);

  const give = async (row: VetRow) => {
    if (!row.advice) return;
    setSaving(row.animal.herdId);
    try {
      await api.post('/herds/reminders/deworming/dose', { herdId: row.animal.herdId, drug: row.advice.drug, amount: row.advice.amount });
      showToast(`${row.animal.animalName?.trim() || row.animal.tagNumber}: ${row.advice.doseText}`);
      load();
    } catch (e: any) {
      showToast(e.response?.data?.message || 'Could not save', 'error');
    } finally { setSaving(null); }
  };

  if (error) return <div className="text-danger font-bold text-[13px]">{error}</div>;
  if (!rows) return <div className="flex items-center gap-2 text-text3"><Loader2 className="animate-spin" size={16} /> Loading…</div>;

  const due = rows.filter(r => r.animal.due).length;
  const done = rows.filter(r => r.animal.dewormedInRound).length;
  const soon = rows.length - due - done;
  const milkHold = rows.filter(r => r.animal.due && (r.advice?.milkDays || 0) > 0).length;
  const cost = rows.filter(r => r.animal.due).reduce((a, r) => a + (r.advice?.cost || 0), 0);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-4 gap-2">
        {[
          { n: due, l: 'Due', c: 'text-red-700' },
          { n: soon, l: '7 days', c: 'text-amber-700' },
          { n: done, l: 'Done today', c: 'text-emerald-700' },
          { n: `₹${Math.round(cost).toLocaleString('en-IN')}`, l: milkHold ? `${milkHold} milk hold` : 'Cost', c: 'text-brand' },
        ].map(s => (
          <div key={s.l} className="bg-white border border-border-custom rounded-lg p-2 text-center">
            <div className={`text-lg font-black tabular-nums ${s.c}`}>{s.n}</div>
            <div className="text-[10px] font-bold text-text3 uppercase">{s.l}</div>
          </div>
        ))}
      </div>

      {rows.length === 0 && <div className="text-center p-6 bg-white border border-border-custom rounded-lg text-text3 text-sm">✓ Nothing due</div>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 items-start">
        {rows.map(row => {
          const a = row.animal;
          const img = a.imageUrl ? formatImageUrl(a.imageUrl) : null;
          const isOpen = open === a.herdId;
          const pill = a.dewormedInRound ? { t: '✓', c: 'bg-emerald-100 text-emerald-700' }
            : a.daysOverdue > 0 ? { t: `${a.daysOverdue}d late`, c: 'bg-red-100 text-red-700' }
            : a.daysOverdue === 0 ? { t: 'Today', c: 'bg-amber-100 text-amber-700' }
            : { t: fmt(a.nextDueDate), c: 'bg-slate-100 text-slate-600' };
          return (
            <div key={a.herdId} className={`bg-white rounded-xl border p-2.5 space-y-2 ${a.dewormedInRound ? 'border-emerald-200 opacity-70' : 'border-border-custom'}`}>
              <div className="flex items-center gap-2.5">
                {img ? <img src={img} alt="" className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0" />
                  : <div className="w-10 h-10 rounded-lg bg-emerald-100 text-emerald-700 grid place-items-center font-black shrink-0">{(a.animalName || a.tagNumber || '#').trim()[0]?.toUpperCase()}</div>}
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-[13px] text-text truncate">{a.animalName?.trim() || a.tagNumber}</div>
                  <div className="text-[11px] text-text3 truncate">{a.tagNumber} · {a.animalStatus || ''}{a.lastDewormedDate ? ` · ${fmt(a.lastDewormedDate)}` : ''}</div>
                </div>
                <span className={`px-2 py-0.5 text-[10px] font-bold rounded-md whitespace-nowrap ${pill.c}`}>{pill.t}</span>
              </div>

              {row.advice && <AdviceCard a={row.advice} compact={!isOpen} />}
              {isOpen && <TreatmentHistory herdId={a.herdId} type="DEWORMING_DUE" />}

              <div className="flex gap-2">
                <button onClick={() => setOpen(isOpen ? null : a.herdId)} title="History"
                  className="px-2.5 py-1.5 rounded-md border border-border-custom text-text2 text-[12px] font-bold inline-flex items-center gap-1">
                  {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
                {!a.dewormedInRound && row.advice && (
                  <button onClick={() => give(row)} disabled={saving === a.herdId}
                    className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-brand text-white text-[12px] font-black disabled:opacity-50">
                    {saving === a.herdId ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Given {row.advice.doseText}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
