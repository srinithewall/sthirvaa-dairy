'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Home, Pill, Stethoscope, Pencil, Plus, Trash2, X, Loader2, ChevronUp, ChevronDown } from 'lucide-react';
import api from '@/lib/api';
import { useNotification } from '@/components/NotificationContext';
import { PROBLEMS } from '@/lib/treatments';
import { usePlans, schedule, type PlanItem, type PlanKind } from '@/lib/treatmentPlans';

interface ShelfMed { id: number; name: string; dose?: string; route?: string; milkDays?: number }

/** Monitor → Vet → Plans: the problem → home remedy / medicine table a sick-bay case follows. */
export default function PlansTab() {
  const { items, canEdit, reload } = usePlans();
  const [shelf, setShelf] = useState<ShelfMed[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  useEffect(() => { api.get('/shed/medicines').then(r => setShelf(r.data?.items ?? [])).catch(() => setShelf([])); }, []);
  const shelfBy = useMemo(() => new Map(shelf.map(m => [m.name, m])), [shelf]);

  if (!items) return <div className="flex items-center gap-2 text-text3"><Loader2 className="animate-spin" size={16} /> Loading…</div>;

  const rows = PROBLEMS.filter(p => p.key !== 'OTHER');
  const of = (key: string, kind: PlanKind) => items.filter(i => i.problem === key && i.kind === kind);

  return (
    <div className="bg-white rounded-radius-custom-lg border border-border-custom card-shadow overflow-x-auto">
      <table className="w-full text-left min-w-[760px]">
        <thead>
          <tr className="text-[10px] font-bold text-text3 uppercase tracking-wide bg-surface2/50">
            <th className="pl-3 py-2 w-40">Problem</th>
            <th className="py-2 pr-3"><span className="inline-flex items-center gap-1"><Home size={12} /> Home remedy</span></th>
            <th className="py-2 pr-3"><span className="inline-flex items-center gap-1"><Pill size={12} /> Medicine</span></th>
            <th className="py-2 pr-3"><span className="inline-flex items-center gap-1"><Stethoscope size={12} /> Call the vet if</span></th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map(p => {
            const Icon = p.icon;
            return (
              <tr key={p.key} className="border-t border-border-custom align-top">
                <td className="pl-3 py-2.5">
                  <span className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[12px] font-black ${p.color}`}><Icon size={13} /> {p.label}</span>
                </td>
                <td className="py-2.5 pr-3 space-y-1.5">
                  {of(p.key, 'HOME').map(i => (
                    <div key={i.id ?? i.name}>
                      <div className="text-[12px] font-black leading-tight">{i.name}</div>
                      <div className="text-[11px] text-text2">{i.how}</div>
                      <div className="text-[10px] font-bold text-text3">{schedule(i)}</div>
                    </div>
                  ))}
                </td>
                <td className="py-2.5 pr-3 space-y-1.5">
                  {of(p.key, 'MEDICINE').map(i => {
                    const m = shelfBy.get(i.name);
                    return (
                      <div key={i.id ?? i.name}>
                        <div className={`text-[12px] font-black leading-tight ${m ? '' : 'text-danger'}`} title={m ? '' : 'Not on the medicine shelf'}>{i.name}</div>
                        <div className="text-[11px] text-text2">{[m?.dose, i.how].filter(Boolean).join(' · ')}</div>
                        <div className="text-[10px] font-bold text-text3">{schedule(i)}{m && (m.milkDays ?? 0) > 0 ? ` · milk ${m.milkDays} d` : ''}</div>
                      </div>
                    );
                  })}
                </td>
                <td className="py-2.5 pr-3">
                  <ul className="space-y-1">
                    {of(p.key, 'VET_IF').map(i => <li key={i.id ?? i.name} className="text-[11px] font-bold text-red-700">• {i.name}</li>)}
                  </ul>
                </td>
                <td className="py-2.5 pr-2 text-right">
                  {canEdit && <button title="Edit" onClick={() => setEditing(p.key)} className="p-1.5 text-text3 hover:text-brand"><Pencil size={14} /></button>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {editing && <EditPlan problem={editing} items={items.filter(i => i.problem === editing)} shelf={shelf}
        onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </div>
  );
}

const KIND_LABEL: Record<PlanKind, { label: string; icon: React.ElementType }> = {
  HOME: { label: 'Home remedies', icon: Home },
  MEDICINE: { label: 'Medicines', icon: Pill },
  VET_IF: { label: 'Call the vet if', icon: Stethoscope },
};

function EditPlan({ problem, items, shelf, onClose, onSaved }: {
  problem: string; items: PlanItem[]; shelf: ShelfMed[]; onClose: () => void; onSaved: () => void;
}) {
  const { showToast } = useNotification();
  const [rows, setRows] = useState<PlanItem[]>(items.map(i => ({ ...i })));
  const [saving, setSaving] = useState(false);
  const p = PROBLEMS.find(x => x.key === problem)!;

  const update = (idx: number, patch: Partial<PlanItem>) => setRows(r => r.map((x, i) => (i === idx ? { ...x, ...patch } : x)));
  const move = (idx: number, d: number) => setRows(r => {
    const j = idx + d;
    if (j < 0 || j >= r.length || r[j].kind !== r[idx].kind) return r;
    const c = [...r]; [c[idx], c[j]] = [c[j], c[idx]]; return c;
  });
  const add = (kind: PlanKind) => setRows(r => [...r, { problem, kind, name: kind === 'MEDICINE' ? (shelf[0]?.name ?? '') : '', how: '', timesPerDay: 1, days: 1 }]);

  const save = async () => {
    setSaving(true);
    try {
      await api.put(`/herds/treatment-plans/${problem}`, rows.filter(r => r.name.trim()));
      showToast('Plan saved');
      onSaved();
    } catch (e: any) {
      showToast(e.response?.data?.message || 'Could not save', 'error');
    } finally { setSaving(false); }
  };

  const input = 'w-full border border-border-custom rounded-md px-2 py-1.5 text-[13px]';
  const num = 'w-14 border border-border-custom rounded-md px-1.5 py-1.5 text-[13px] tabular-nums text-center';
  return (
    <div className="fixed inset-0 z-[2100] bg-black/40 flex items-end sm:items-center justify-center sm:p-3" onClick={onClose}>
      <div className="bg-white rounded-t-2xl sm:rounded-xl w-full sm:max-w-2xl max-h-[90dvh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className={`flex items-center gap-2 px-4 py-3 shrink-0 ${p.color}`}>
          <p.icon size={18} /><div className="font-black text-[16px] flex-1">{p.label}</div>
          <button onClick={onClose} className="p-1 opacity-70"><X size={18} /></button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-4">
          {(['HOME', 'MEDICINE', 'VET_IF'] as PlanKind[]).map(kind => {
            const K = KIND_LABEL[kind];
            return (
              <div key={kind} className="space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-black text-text3 uppercase"><K.icon size={13} /> {K.label}</div>
                {rows.map((r, idx) => r.kind !== kind ? null : (
                  <div key={idx} className="flex items-start gap-1.5">
                    <div className="flex flex-col">
                      <button onClick={() => move(idx, -1)} className="text-text3 hover:text-brand"><ChevronUp size={14} /></button>
                      <button onClick={() => move(idx, 1)} className="text-text3 hover:text-brand"><ChevronDown size={14} /></button>
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                      {kind === 'MEDICINE'
                        ? <select className={input} value={r.name} onChange={e => update(idx, { name: e.target.value })}>
                            {!shelf.some(m => m.name === r.name) && <option value={r.name}>{r.name || 'Pick a medicine'}</option>}
                            {shelf.map(m => <option key={m.id} value={m.name}>{m.name}</option>)}
                          </select>
                        : <input className={input} value={r.name} placeholder={kind === 'HOME' ? 'Remedy' : 'Sign'} onChange={e => update(idx, { name: e.target.value })} />}
                      {kind !== 'VET_IF' && <input className={input} value={r.how ?? ''} placeholder={kind === 'HOME' ? 'How much, how to give' : 'Note (optional)'} onChange={e => update(idx, { how: e.target.value })} />}
                    </div>
                    {kind !== 'VET_IF' && (
                      <>
                        <label className="text-center"><div className="text-[9px] font-black text-text3">×/DAY</div>
                          <input type="number" min={1} max={6} className={num} value={r.timesPerDay ?? 1} onChange={e => update(idx, { timesPerDay: Math.max(1, Math.round(+e.target.value || 1)) })} /></label>
                        <label className="text-center"><div className="text-[9px] font-black text-text3">DAYS</div>
                          <input type="number" min={1} max={30} className={num} value={r.days ?? 1} onChange={e => update(idx, { days: Math.max(1, Math.round(+e.target.value || 1)) })} /></label>
                      </>
                    )}
                    <button onClick={() => setRows(x => x.filter((_, i) => i !== idx))} className="p-1.5 text-text3 hover:text-danger mt-1"><Trash2 size={14} /></button>
                  </div>
                ))}
                <button onClick={() => add(kind)} className="flex items-center gap-1 text-[12px] font-black text-brand"><Plus size={13} /> Add</button>
              </div>
            );
          })}
        </div>
        <div className="flex justify-end gap-2 px-4 py-3 shrink-0 border-t border-border-custom">
          <button onClick={onClose} className="px-3 py-1.5 rounded-md border border-border-custom text-[13px] font-bold text-text2">Cancel</button>
          <button onClick={save} disabled={saving} className="flex items-center gap-1 px-4 py-1.5 rounded-md bg-brand text-white text-[13px] font-black disabled:opacity-40">
            {saving && <Loader2 size={14} className="animate-spin" />} Save
          </button>
        </div>
      </div>
    </div>
  );
}
