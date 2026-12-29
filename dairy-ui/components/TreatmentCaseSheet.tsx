'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  X, Check, Search, Info, Plus, Minus, Trash2, Milk, Stethoscope, CalendarClock, HeartPulse, Pill, Flag,
  ShieldCheck, Skull, BadgeIndianRupee, RotateCcw, AlertTriangle, Camera, Hourglass, Loader2, Home, CircleCheck, Circle, ClipboardList,
} from 'lucide-react';
import api, { formatImageUrl } from '@/lib/api';
import { useNotification } from '@/components/NotificationContext';
import { isPoultryType } from '@/lib/poultry';
import { herdCardOrder } from '@/lib/herdOrder';
import {
  PROBLEMS, problemOf, VITAL_RANGES, vitalTone, OUTCOME, rs, dayMonth, isoDay, addDaysIso,
  type TreatmentCaseView, type TreatmentCaseRecord, type TreatmentDose,
} from '@/lib/treatments';
import { usePlans, groupPlan, schedule, HOME_ROUTE, type PlanItem } from '@/lib/treatmentPlans';

export interface CaseAnimal { id: number; tagNumber: string; animalName?: string; imageUrl?: string | null; animalType?: string; status?: string; animalStatus?: string; birthDate?: string }

interface ShelfMedicine {
  id: number; name: string; example?: string; cat: string; route?: string; dose?: string;
  doseCost?: number; milkDays?: number; vetOnly?: boolean;
}

type Step = 'problem' | 'vitals' | 'medicines' | 'vet' | 'close';

const STEPS: { key: Step; label: string; icon: React.ElementType }[] = [
  { key: 'problem', label: 'Problem', icon: Flag },
  { key: 'vitals', label: 'Vitals', icon: HeartPulse },
  { key: 'medicines', label: 'Medicines', icon: Pill },
  { key: 'vet', label: 'Vet & recheck', icon: Stethoscope },
  { key: 'close', label: 'Close', icon: ShieldCheck },
];

const LEVELS: Record<'rumen' | 'appetite', { v: string; label: string; tone: string }[]> = {
  rumen: [
    { v: 'NORMAL', label: 'Normal', tone: 'bg-emerald-600 text-white' },
    { v: 'SLOW', label: 'Slow', tone: 'bg-amber-500 text-white' },
    { v: 'NONE', label: 'Stopped', tone: 'bg-red-600 text-white' },
  ],
  appetite: [
    { v: 'NORMAL', label: 'Eating', tone: 'bg-emerald-600 text-white' },
    { v: 'LOW', label: 'Less', tone: 'bg-amber-500 text-white' },
    { v: 'NONE', label: 'Not eating', tone: 'bg-red-600 text-white' },
  ],
};

const EMPTY_RECORD = (herdId: number): Partial<TreatmentCaseRecord> => ({
  herdId, problem: '', symptoms: '', openedDate: isoDay(),
});

/**
 * One treatment case, step by step: what's wrong, vitals, medicines (milk hold worked out from the
 * shelf), who treated and when to recheck, and how it ended. New cases start on the Problem step.
 */
export default function TreatmentCaseSheet({ initial, animal, onClose, onChanged }: {
  initial?: TreatmentCaseView | null;
  /** The animal for a new case; leave out to pick one. */
  animal?: CaseAnimal | null;
  onClose: () => void;
  onChanged: (view: TreatmentCaseView | null) => void;
}) {
  const { showToast, confirm } = useNotification();
  const [view, setView] = useState<TreatmentCaseView | null>(initial ?? null);
  const [picked, setPicked] = useState<CaseAnimal | null>(animal ?? null);
  const [form, setForm] = useState<Partial<TreatmentCaseRecord>>(initial?.case ?? EMPTY_RECORD(animal?.id ?? 0));
  const [step, setStep] = useState<Step>(initial ? (initial.case.status === 'OPEN' ? 'medicines' : 'close') : 'problem');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  const caseId = view?.case.id;
  const isOpen = !view || view.case.status === 'OPEN';
  const set = <K extends keyof TreatmentCaseRecord>(k: K, v: TreatmentCaseRecord[K] | null) => {
    setForm(f => ({ ...f, [k]: v }));
    setDirty(true);
  };

  const apply = (v: TreatmentCaseView) => {
    setView(v);
    setForm(v.case);
    setDirty(false);
    onChanged(v);
  };

  const fail = (e: any, msg: string) => showToast(e?.response?.data?.message || msg, 'error');

  /** Creates the case (first save) or saves the changed fields. */
  const save = async (next?: Step) => {
    if (!caseId) {
      if (!picked) { showToast('Pick the animal', 'error'); return; }
      if (!form.problem) { showToast('Pick the problem', 'error'); return; }
      setSaving(true);
      try {
        const res = await api.post('/herds/treatments', { ...form, herdId: picked.id });
        apply(res.data);
        showToast('Case opened');
        setStep(next ?? 'vitals');
      } catch (e) { fail(e, 'Could not open the case'); } finally { setSaving(false); }
      return;
    }
    if (dirty) {
      setSaving(true);
      try {
        const res = await api.put(`/herds/treatments/${caseId}`, form);
        apply(res.data);
        showToast('Saved');
      } catch (e) { fail(e, 'Could not save'); setSaving(false); return; }
      setSaving(false);
    }
    if (next) setStep(next);
  };

  const goTo = (s: Step) => {
    if (!caseId) return; // a new case starts with the problem
    if (dirty) save(s); else setStep(s);
  };

  const done: Record<Step, boolean> = {
    problem: !!view,
    vitals: !!(view?.case.temperature || view?.case.heartRate || view?.case.breathRate || view?.case.rumen || view?.case.appetite),
    medicines: (view?.doses.length ?? 0) > 0,
    vet: !!(view?.case.vetName || view?.case.vetFee || view?.case.followUpDate || view?.case.waitingVet),
    close: !!view && view.case.status !== 'OPEN',
  };

  const prob = problemOf(form.problem);
  const who = view ? { tag: view.tagNumber, name: view.animalName, img: view.imageUrl } : { tag: picked?.tagNumber, name: picked?.animalName, img: picked?.imageUrl };

  return (
    <div className="fixed inset-0 z-[3000] bg-black/40 flex sm:items-center sm:justify-center sm:p-3" onClick={onClose}>
      <div className="bg-white sm:rounded-xl w-full max-w-2xl h-[100dvh] sm:h-auto sm:max-h-[94vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        {/* Header: the animal, the problem, day N, cost and milk hold at a glance */}
        <div className={`shrink-0 flex items-center gap-3 px-4 py-3 ${form.problem ? prob.color : 'bg-surface2'}`}>
          <div className="w-12 h-12 rounded-xl overflow-hidden bg-white/70 grid place-items-center shrink-0">
            {who.img ? <img src={formatImageUrl(who.img)} alt="" className="w-full h-full object-cover" /> : form.problem ? <prob.icon size={22} /> : <Stethoscope size={22} className="text-red-600" />}
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-black text-[16px] leading-tight truncate">
              {who.name || who.tag || 'New treatment case'}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] font-black">
              {form.problem && <span className="inline-flex items-center gap-1"><prob.icon size={13} />{view && view.case.problem === form.problem ? view.problemLabel : prob.label}</span>}
              {view && <span className={`px-1.5 py-0.5 rounded ${OUTCOME[view.case.status].color}`}>Day {view.dayNumber} · {OUTCOME[view.case.status].label}</span>}
              {view && view.totalCost > 0 && <span className="px-1.5 py-0.5 rounded bg-white/70">{rs(view.totalCost)}</span>}
              {view?.milkHoldActive && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-600 text-white">
                  <Milk size={12} /> Discard till {dayMonth(view.milkHoldUntil)}
                </span>
              )}
              {view?.case.waitingVet && view.case.status === 'OPEN' && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500 text-white"><Hourglass size={12} /> Waiting for technician</span>
              )}
              {view?.notForMilking && <span className="px-1.5 py-0.5 rounded bg-red-600 text-white">Not for milking cows</span>}
            </div>
          </div>
          <button onClick={onClose} className="p-1 opacity-70 hover:opacity-100 shrink-0" aria-label="Close"><X size={20} /></button>
        </div>

        {/* Step tabs with ticks */}
        <div className="shrink-0 flex overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden bg-slate-800 text-white text-[12px] font-bold">
          {STEPS.map(s => {
            const active = s.key === step;
            const Icon = done[s.key] ? Check : s.icon;
            return (
              <button key={s.key} onClick={() => goTo(s.key)} disabled={!caseId && s.key !== 'problem'}
                className={`flex-1 min-w-[76px] shrink-0 flex flex-col items-center gap-1 px-2 py-2.5 border-b-2 transition-colors disabled:opacity-40
                  ${active ? 'border-emerald-400 bg-slate-700' : 'border-transparent hover:bg-slate-700/60'}`}>
                <span className={`w-6 h-6 rounded-full grid place-items-center ${done[s.key] ? 'bg-emerald-500' : 'bg-slate-600'}`}><Icon size={13} /></span>
                <span className="whitespace-nowrap">{s.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {step === 'problem' && (
            <ProblemStep form={form} set={set} picked={picked} setPicked={animal || view ? null : setPicked} locked={!isOpen} />
          )}
          {step === 'vitals' && <VitalsStep form={form} set={set} locked={!isOpen} />}
          {step === 'medicines' && view && (
            <MedicinesStep view={view} locked={!isOpen} onView={apply} fail={fail} confirm={confirm} />
          )}
          {step === 'vet' && view && <VetStep form={form} set={set} view={view} locked={!isOpen} />}
          {step === 'close' && view && (
            <CloseStep view={view} onView={apply} fail={fail} confirm={confirm}
              onDeleted={() => { onChanged(null); onClose(); }} />
          )}
        </div>

        {/* Footer: open (new case) or save / next */}
        {!caseId && (
          <div className="shrink-0 border-t border-border-custom p-3">
            <button onClick={() => save()} disabled={saving || !picked || !form.problem}
              className="w-full rounded-lg bg-red-600 text-white py-3 text-[14px] font-black disabled:bg-slate-300">
              {saving ? 'Opening…' : !picked ? 'Pick the animal' : !form.problem ? 'Pick the problem' : 'Open case →'}
            </button>
          </div>
        )}
        {caseId && isOpen && step !== 'close' && step !== 'medicines' && (
          <div className="shrink-0 border-t border-border-custom p-3 flex gap-2">
            <button onClick={() => save()} disabled={saving || !dirty}
              className="flex-1 rounded-lg border border-border-custom py-2.5 text-[13px] font-black disabled:opacity-40">
              Save
            </button>
            <button onClick={() => save(STEPS[STEPS.findIndex(s => s.key === step) + 1].key)} disabled={saving}
              className="flex-1 rounded-lg bg-brand text-white py-2.5 text-[13px] font-black disabled:opacity-50">
              {saving ? 'Saving…' : 'Next →'}
            </button>
          </div>
        )}
        {caseId && isOpen && step === 'medicines' && (
          <div className="shrink-0 border-t border-border-custom p-3">
            <button onClick={() => setStep('vet')} className="w-full rounded-lg bg-brand text-white py-2.5 text-[13px] font-black">Next →</button>
          </div>
        )}
      </div>
    </div>
  );
}

type SetFn = <K extends keyof TreatmentCaseRecord>(k: K, v: TreatmentCaseRecord[K] | null) => void;

/* ─── Step 1: animal + problem ─── */
function ProblemStep({ form, set, picked, setPicked, locked }: {
  form: Partial<TreatmentCaseRecord>; set: SetFn; picked: CaseAnimal | null;
  setPicked: ((a: CaseAnimal | null) => void) | null; locked: boolean;
}) {
  if (setPicked && !picked) return <AnimalPicker picked={null} onPick={setPicked} />;
  return (
    <div className="space-y-4">
      {setPicked && <AnimalPicker picked={picked} onPick={setPicked} />}
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
        {PROBLEMS.map(p => {
          const on = form.problem === p.key;
          return (
            <button key={p.key} disabled={locked} onClick={() => set('problem', p.key)}
              className={`flex flex-col items-center gap-1.5 rounded-xl p-2.5 border-2 transition-all active:scale-[0.97]
                ${on ? 'border-brand ' + p.color : 'border-transparent bg-surface2 text-text2'}`}>
              <p.icon size={22} />
              <span className="text-[11px] font-black leading-tight text-center">{p.label}</span>
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <textarea disabled={locked} value={form.symptoms ?? ''} onChange={e => set('symptoms', e.target.value)} rows={2}
          placeholder="What did you see? (optional)" className="w-full border border-border-custom rounded-lg px-3 py-2 text-[13px]" />
        <input type="date" disabled={locked} value={form.openedDate ?? ''} max={isoDay()} onChange={e => set('openedDate', e.target.value)}
          className="border border-border-custom rounded-lg px-2 py-2 text-[13px] self-start" title="Day it was noticed" />
      </div>
      <CasePhoto url={form.photoUrl ?? null} onChange={u => set('photoUrl', u)} locked={locked} />
    </div>
  );
}

/** One photo of what was seen; tap to replace, ✕ to remove. Saved with the case. */
function CasePhoto({ url, onChange, locked }: { url: string | null; onChange: (u: string | null) => void; locked: boolean }) {
  const { showToast } = useNotification();
  const [busy, setBusy] = useState(false);
  const [big, setBig] = useState(false);
  const pick = async (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { showToast('Pick a photo', 'error'); return; }
    setBusy(true);
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await api.post('/files/upload?type=treatments', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      onChange(res.data.url);
    } catch { showToast('Photo upload failed', 'error'); } finally { setBusy(false); }
  };
  return (
    <div className="flex items-center gap-3">
      {url ? (
        <div className="relative w-24 h-24 rounded-xl overflow-hidden border border-border-custom shrink-0">
          <img src={formatImageUrl(url)} alt="Problem photo" className="w-full h-full object-cover cursor-zoom-in" onClick={() => setBig(true)} />
          {!locked && <button type="button" onClick={() => onChange(null)} className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/60 text-white grid place-items-center"><X size={13} /></button>}
        </div>
      ) : null}
      {!locked && (
        <label className={`flex items-center gap-2 px-3 py-2.5 rounded-lg border-2 border-dashed border-border-custom text-[13px] font-black text-text2 cursor-pointer ${busy ? 'opacity-50' : ''}`}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />} {url ? 'Change photo' : 'Add photo'}
          <input type="file" accept="image/*" capture="environment" className="hidden" disabled={busy} onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
      )}
      {big && url && (
        <div className="fixed inset-0 z-[3100] bg-black/80 grid place-items-center p-4" onClick={() => setBig(false)}>
          <img src={formatImageUrl(url)} alt="Problem photo" className="max-w-full max-h-full rounded-lg" />
        </div>
      )}
    </div>
  );
}

function AnimalPicker({ picked, onPick }: { picked: CaseAnimal | null; onPick: (a: CaseAnimal | null) => void }) {
  const [all, setAll] = useState<CaseAnimal[] | null>(null);
  const [q, setQ] = useState('');
  // Same order as the Herds screen: milking cows by DIM (freshest first), other cows, young stock oldest first, buffalo.
  useEffect(() => {
    Promise.all([api.get('/herds'), api.get('/herds/events/all').catch(() => ({ data: [] }))]).then(([res, ev]) => {
      const list: CaseAnimal[] = res.data?.herds || res.data || [];
      const live = list.filter(h => (h.status ?? 'ACTIVE').toUpperCase() === 'ACTIVE' && !isPoultryType(h.animalType));
      setAll(live.sort(herdCardOrder(ev.data || [])));
    }).catch(() => setAll([]));
  }, []);
  const shown = useMemo(() => {
    if (!all) return null;
    const s = q.trim().toLowerCase();
    return (s ? all.filter(h => `${h.tagNumber} ${h.animalName ?? ''}`.toLowerCase().includes(s)) : all);
  }, [all, q]);

  if (picked) {
    return (
      <button onClick={() => onPick(null)} className="w-full flex items-center gap-3 rounded-xl border-2 border-brand bg-emerald-50 p-2 text-left">
        <Face a={picked} />
        <div className="flex-1 font-black text-[14px]">{picked.animalName || picked.tagNumber}</div>
        <span className="text-[11px] font-bold text-text3 pr-1">Change</span>
      </button>
    );
  }
  return (
    <div className="space-y-2">
      <div className="relative">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text3" />
        <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Which animal?"
          className="w-full border border-border-custom rounded-lg pl-9 pr-3 py-2.5 text-[14px]" />
      </div>
      <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
        {!shown && Array.from({ length: 12 }, (_, i) => <div key={i} className="aspect-[4/5] rounded-lg bg-surface2 animate-pulse" />)}
        {shown?.map(h => (
          <button key={h.id} onClick={() => onPick(h)} className="min-w-0 self-start flex flex-col rounded-lg overflow-hidden bg-surface2 hover:ring-2 hover:ring-brand active:scale-[0.97] transition-all">
            <div className="relative aspect-square w-full overflow-hidden bg-white grid place-items-center text-[11px] font-black text-text3">
              {h.imageUrl ? <img src={formatImageUrl(h.imageUrl)} alt="" className="absolute inset-0 w-full h-full object-cover" /> : (h.animalName || h.tagNumber).slice(0, 2).toUpperCase()}
            </div>
            <span className="px-1 py-1 text-[11px] font-black leading-tight text-center truncate">{h.animalName || h.tagNumber}</span>
          </button>
        ))}
        {shown?.length === 0 && <div className="col-span-full py-8 text-center text-[12px] text-text3">No animal matches</div>}
      </div>
    </div>
  );
}

function Face({ a, size = 'w-10 h-10' }: { a: { imageUrl?: string | null; tagNumber?: string }; size?: string }) {
  return (
    <div className={`${size} rounded-lg overflow-hidden bg-white grid place-items-center text-[11px] font-black text-text3 shrink-0`}>
      {a.imageUrl ? <img src={formatImageUrl(a.imageUrl)} alt="" className="w-full h-full object-cover" /> : a.tagNumber}
    </div>
  );
}

/* ─── Step 2: vitals ─── */
/** How to take each reading, behind the ⓘ next to its name. */
const HOW_TO_MEASURE: Record<'temperature' | 'heartRate' | 'breathRate' | 'rumen' | 'appetite', string> = {
  temperature: 'Digital thermometer in the rectum, tip against the wall, 1 minute.',
  heartRate: 'Stethoscope on the left chest behind the elbow; count beats for 15 s × 4.',
  breathRate: 'Watch the right flank rise while she stands calm; count for 30 s × 2.',
  rumen: 'Fist or stethoscope in the hollow of the left flank for 2 minutes: 2–3 rolls = normal, 1 = slow, none = stopped.',
  appetite: 'Offer fresh fodder and watch for 10 minutes; check if she is chewing the cud.',
};

function HowTo({ k, open, onToggle }: { k: keyof typeof HOW_TO_MEASURE; open: string | null; onToggle: (k: string | null) => void }) {
  return (
    <button type="button" title="How to measure" onClick={() => onToggle(open === k ? null : k)}
      className={`w-4 h-4 rounded-full grid place-items-center ${open === k ? 'bg-sky-600 text-white' : 'text-sky-700'}`}><Info size={12} /></button>
  );
}

function VitalsStep({ form, set, locked }: { form: Partial<TreatmentCaseRecord>; set: SetFn; locked: boolean }) {
  const [how, setHow] = useState<string | null>(null);
  const num = (k: 'temperature' | 'heartRate' | 'breathRate', step: number, start: number, decimals = 0) => {
    const r = VITAL_RANGES[k];
    const v = form[k];
    const bump = (d: number) => set(k, +(((v ?? start) + d).toFixed(decimals)));
    return (
      <div className="rounded-xl bg-surface2 px-1.5 py-2.5 flex flex-col items-center gap-1 min-w-0">
        <div className="flex items-center gap-1 text-[11px] font-black text-text3 uppercase">{r.label}<HowTo k={k} open={how} onToggle={setHow} /></div>
        <input disabled={locked} inputMode="decimal" value={v ?? ''} placeholder="—"
          onChange={e => set(k, e.target.value === '' ? null : Number(e.target.value))}
          className={`w-full min-w-0 text-center text-[22px] font-black bg-transparent tabular-nums ${vitalTone(v, k)}`} />
        <div className="flex items-center gap-2">
          <button disabled={locked} onClick={() => bump(-step)} className="w-8 h-8 rounded-full bg-white grid place-items-center"><Minus size={14} /></button>
          <button disabled={locked} onClick={() => bump(step)} className="w-8 h-8 rounded-full bg-white grid place-items-center"><Plus size={14} /></button>
        </div>
        <div className="text-[10px] font-bold text-text3 tabular-nums">{r.min}–{r.max}{r.unit}</div>
      </div>
    );
  };
  const pick = (k: 'rumen' | 'appetite', title: string) => (
    <div>
      <div className="flex items-center gap-1 text-[11px] font-black text-text3 uppercase mb-1.5">{title}<HowTo k={k} open={how} onToggle={setHow} /></div>
      {how === k && <div className="mb-1.5 rounded-lg bg-sky-50 text-sky-900 px-2.5 py-1.5 text-[12px] font-bold">{HOW_TO_MEASURE[k]}</div>}
      <div className="grid grid-cols-3 gap-2">
        {LEVELS[k].map(o => (
          <button key={o.v} disabled={locked} onClick={() => set(k, form[k] === o.v ? null : o.v)}
            className={`rounded-lg py-2.5 text-[13px] font-black ${form[k] === o.v ? o.tone : 'bg-surface2 text-text2'}`}>{o.label}</button>
        ))}
      </div>
    </div>
  );
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        {num('temperature', 0.2, 101.5, 1)}
        {num('heartRate', 2, 66)}
        {num('breathRate', 2, 36)}
      </div>
      {how && how !== 'rumen' && how !== 'appetite' && (
        <div className="-mt-2 rounded-lg bg-sky-50 text-sky-900 px-2.5 py-1.5 text-[12px] font-bold">{HOW_TO_MEASURE[how as keyof typeof HOW_TO_MEASURE]}</div>
      )}
      {pick('rumen', 'Rumen')}
      {pick('appetite', 'Appetite')}
    </div>
  );
}

/* ─── Step 3: medicines from the shelf ─── */
function MedicinesStep({ view, locked, onView, fail, confirm }: {
  view: TreatmentCaseView; locked: boolean; onView: (v: TreatmentCaseView) => void;
  fail: (e: any, msg: string) => void; confirm: (msg: string, fn: () => void, tone?: any) => void;
}) {
  const [adding, setAdding] = useState(false);
  const remove = (d: TreatmentDose) => confirm(`Remove ${d.medicineName}?`, async () => {
    try { onView((await api.delete(`/herds/treatments/${view.case.id}/doses/${d.id}`)).data); }
    catch (e) { fail(e, 'Could not remove'); }
  }, 'danger');

  return (
    <div className="space-y-3">
      <PlanCard view={view} locked={locked} onView={onView} fail={fail} confirm={confirm} />
      {view.doses.map(d => {
        const holdLive = d.milkHoldUntil && d.milkHoldUntil >= isoDay();
        return (
          <div key={d.id} className="rounded-xl border border-border-custom p-3 flex items-start gap-3">
            <div className={`w-9 h-9 rounded-lg grid place-items-center shrink-0 ${d.route === HOME_ROUTE ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
              {d.route === HOME_ROUTE ? <Home size={17} /> : <Pill size={17} />}</div>
            <div className="flex-1 min-w-0">
              <div className="font-black text-[14px] leading-tight">{d.medicineName}</div>
              <div className="text-[12px] text-text2">{d.dose}</div>
              <div className="flex flex-wrap gap-1.5 mt-1.5 text-[10px] font-black">
                <span className="px-1.5 py-0.5 rounded bg-surface2">{d.timesPerDay}×/day · {d.days} day{d.days > 1 ? 's' : ''}</span>
                <span className="px-1.5 py-0.5 rounded bg-surface2">{dayMonth(d.startDate)} → {dayMonth(d.lastDoseDate)}</span>
                {d.milkHoldUntil && (
                  <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded ${holdLive ? 'bg-red-600 text-white' : 'bg-surface2 text-text3'}`}>
                    <Milk size={11} /> till {dayMonth(d.milkHoldUntil)}
                  </span>
                )}
                {d.milkDays < 0 && <span className="px-1.5 py-0.5 rounded bg-red-600 text-white">Not for milking cows</span>}
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="font-black text-[14px] tabular-nums">{rs(d.cost)}</div>
              {!locked && <button onClick={() => remove(d)} className="mt-1 p-1 text-red-300 hover:text-red-600"><Trash2 size={14} /></button>}
            </div>
          </div>
        );
      })}
      {view.doses.length > 0 && (
        <div className="flex justify-end gap-4 text-[12px] font-black px-1">
          <span className="text-text3">Medicines</span><span className="tabular-nums">{rs(view.medicineCost)}</span>
        </div>
      )}
      {!locked && (adding
        ? <AddDose caseId={view.case.id} onAdded={v => { onView(v); setAdding(false); }} onCancel={view.doses.length ? () => setAdding(false) : undefined} fail={fail} />
        : <button onClick={() => setAdding(true)} className="w-full rounded-xl border-2 border-dashed border-border-custom py-3 text-[13px] font-black text-brand flex items-center justify-center gap-2"><Plus size={16} /> Add medicine</button>)}
    </div>
  );
}

/**
 * The plan for the case's problem (Monitor → Vet → Treatment plans): home remedies and shelf medicines,
 * each with a Given tick that records it on the case (and untick to take it off), and when to call the vet.
 */
function PlanCard({ view, locked, onView, fail, confirm }: {
  view: TreatmentCaseView; locked: boolean; onView: (v: TreatmentCaseView) => void;
  fail: (e: any, msg: string) => void; confirm: (msg: string, fn: () => void, tone?: any) => void;
}) {
  const { items } = usePlans();
  const [shelf, setShelf] = useState<ShelfMedicine[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { api.get('/shed/medicines').then(r => setShelf(r.data?.items ?? [])).catch(() => setShelf([])); }, []);
  const plan = groupPlan(items ?? [], view.case.problem);
  if (!plan) return null;
  const prob = problemOf(view.case.problem);

  const doseOf = (i: PlanItem) => view.doses.find(d => d.medicineName === i.name && (i.kind === 'HOME') === (d.route === HOME_ROUTE));
  const toggle = async (i: PlanItem) => {
    const given = doseOf(i);
    if (given) {
      confirm(`Not given: ${i.name}?`, async () => {
        try { onView((await api.delete(`/herds/treatments/${view.case.id}/doses/${given.id}`)).data); }
        catch (e) { fail(e, 'Could not undo'); }
      }, 'danger');
      return;
    }
    setBusy(i.name);
    try {
      const base = { timesPerDay: i.timesPerDay ?? 1, days: i.days ?? 1, startDate: isoDay() };
      const med = i.kind === 'MEDICINE' ? shelf.find(m => m.name === i.name) : undefined;
      const body = i.kind === 'HOME'
        ? { ...base, medicineName: i.name, route: HOME_ROUTE, dose: i.how ?? '', cost: 0, milkDays: 0 }
        : med ? { ...base, medicineId: med.id } : { ...base, medicineName: i.name, dose: i.how ?? '' };
      onView((await api.post(`/herds/treatments/${view.case.id}/doses`, body)).data);
    } catch (e) { fail(e, 'Could not record it'); } finally { setBusy(null); }
  };

  const row = (i: PlanItem) => {
    const given = doseOf(i);
    const med = i.kind === 'MEDICINE' ? shelf.find(m => m.name === i.name) : undefined;
    const detail = i.kind === 'HOME' ? i.how : [med?.dose, i.how].filter(Boolean).join(' · ');
    return (
      <div key={i.id ?? `${i.kind}-${i.name}`} className="flex items-start gap-2.5 py-2 border-t first:border-t-0 border-border-custom">
        <div className="flex-1 min-w-0">
          <div className="font-black text-[13px] leading-tight">{i.name}</div>
          {detail && <div className="text-[11px] text-text2">{detail}</div>}
          <div className="flex flex-wrap gap-1 mt-1 text-[10px] font-black">
            <span className="px-1.5 py-0.5 rounded bg-surface2">{schedule(i)}</span>
            {(med?.milkDays ?? 0) > 0 && <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-red-50 text-red-700"><Milk size={10} /> {med!.milkDays} d</span>}
            {(med?.milkDays ?? 0) < 0 && <span className="px-1.5 py-0.5 rounded bg-red-50 text-red-700">Dry only</span>}
          </div>
        </div>
        <button type="button" disabled={locked || busy === i.name} onClick={() => toggle(i)}
          className={`shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] font-black border disabled:opacity-50 ${given ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-text2 border-border-custom'}`}>
          {given ? <CircleCheck size={14} /> : <Circle size={14} />} Given
        </button>
      </div>
    );
  };

  return (
    <div className="rounded-xl border border-border-custom overflow-hidden">
      <div className={`flex items-center gap-2 px-3 py-2 text-[13px] font-black ${prob.color}`}>
        <ClipboardList size={15} /> Treatment plan · {prob.label}
      </div>
      <div className="px-3 py-1">
        {plan.home.length > 0 && <div className="pt-2 text-[10px] font-black text-text3 uppercase flex items-center gap-1"><Home size={12} /> a) Home remedies</div>}
        {plan.home.map(row)}
        {plan.medicines.length > 0 && <div className="pt-3 text-[10px] font-black text-text3 uppercase flex items-center gap-1"><Pill size={12} /> b) General medicine</div>}
        {plan.medicines.map(row)}
      </div>
      {plan.vetIf.length > 0 && (
        <div className="bg-red-50 px-3 py-2">
          <div className="text-[10px] font-black text-red-700 uppercase flex items-center gap-1"><Stethoscope size={12} /> Call the vet if</div>
          <ul className="mt-1 space-y-0.5">{plan.vetIf.map(v => <li key={v.id ?? v.name} className="text-[12px] font-bold text-red-800">• {v.name}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

function AddDose({ caseId, onAdded, onCancel, fail }: {
  caseId: number; onAdded: (v: TreatmentCaseView) => void; onCancel?: () => void; fail: (e: any, msg: string) => void;
}) {
  const [shelf, setShelf] = useState<ShelfMedicine[]>([]);
  const [q, setQ] = useState('');
  const [med, setMed] = useState<ShelfMedicine | null>(null);
  const [times, setTimes] = useState(1);
  const [days, setDays] = useState(3);
  const [start, setStart] = useState(isoDay());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get('/shed/medicines').then(res => setShelf(res.data?.items ?? [])).catch(() => setShelf([]));
  }, []);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? shelf.filter(m => `${m.name} ${m.example ?? ''} ${m.cat}`.toLowerCase().includes(s)) : shelf;
  }, [shelf, q]);

  const milkDays = med?.milkDays ?? 0;
  const lastDose = addDaysIso(start, days - 1);
  const holdUntil = milkDays > 0 ? addDaysIso(lastDose, milkDays) : null;
  const cost = Math.round((med?.doseCost ?? 0) * times * days);

  const add = async () => {
    if (!med) return;
    setSaving(true);
    try {
      const res = await api.post(`/herds/treatments/${caseId}/doses`, { medicineId: med.id, timesPerDay: times, days, startDate: start });
      onAdded(res.data);
    } catch (e) { fail(e, 'Could not add the medicine'); } finally { setSaving(false); }
  };

  if (!med) {
    return (
      <div className="rounded-xl border border-border-custom p-3 space-y-2">
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text3" />
          <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search the medicine shelf"
            className="w-full border border-border-custom rounded-lg pl-9 pr-3 py-2.5 text-[14px]" />
        </div>
        <div className="max-h-64 overflow-y-auto divide-y divide-border-custom">
          {shown.map(m => (
            <button key={m.id} onClick={() => setMed(m)} className="w-full flex items-center gap-2 py-2 text-left hover:bg-surface2 px-1 rounded">
              <div className="flex-1 min-w-0">
                <div className="font-black text-[13px] leading-tight">{m.name}</div>
                <div className="text-[11px] text-text3 truncate">{m.cat} · {m.dose}</div>
              </div>
              {(m.milkDays ?? 0) > 0 && <span className="inline-flex items-center gap-0.5 text-[10px] font-black text-red-700 bg-red-50 px-1.5 py-0.5 rounded"><Milk size={10} />{m.milkDays}d</span>}
              {(m.milkDays ?? 0) < 0 && <span className="text-[10px] font-black text-red-700 bg-red-50 px-1.5 py-0.5 rounded">Dry only</span>}
              <span className="text-[12px] font-black tabular-nums w-14 text-right">{m.doseCost ? rs(m.doseCost) : '—'}</span>
            </button>
          ))}
          {shown.length === 0 && <div className="py-6 text-center text-[12px] text-text3">No match on the shelf</div>}
        </div>
        {onCancel && <button onClick={onCancel} className="w-full text-[12px] font-bold text-text3 py-1">Cancel</button>}
      </div>
    );
  }

  const stepper = (label: string, v: number, setV: (n: number) => void, min: number, max: number) => (
    <div className="rounded-xl bg-surface2 p-2.5 flex flex-col items-center gap-1">
      <div className="text-[10px] font-black text-text3 uppercase">{label}</div>
      <div className="flex items-center gap-2">
        <button onClick={() => setV(Math.max(min, v - 1))} className="w-8 h-8 rounded-full bg-white grid place-items-center"><Minus size={14} /></button>
        <span className="w-8 text-center text-[22px] font-black tabular-nums">{v}</span>
        <button onClick={() => setV(Math.min(max, v + 1))} className="w-8 h-8 rounded-full bg-white grid place-items-center"><Plus size={14} /></button>
      </div>
    </div>
  );

  return (
    <div className="rounded-xl border-2 border-brand p-3 space-y-3">
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <div className="font-black text-[14px]">{med.name}</div>
          <div className="text-[12px] text-text2">{med.dose}{med.route ? ` · ${med.route}` : ''}</div>
        </div>
        <button onClick={() => setMed(null)} className="text-[11px] font-bold text-text3">Change</button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {stepper('Times / day', times, setTimes, 1, 4)}
        {stepper('Days', days, setDays, 1, 30)}
        <div className="rounded-xl bg-surface2 p-2.5 flex flex-col items-center gap-1">
          <div className="text-[10px] font-black text-text3 uppercase">Start</div>
          <input type="date" value={start} onChange={e => setStart(e.target.value || isoDay())} className="w-full bg-white rounded px-1 py-1 text-[12px]" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[12px] font-black">
        {holdUntil
          ? <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-600 text-white"><Milk size={13} /> Discard milk till {dayMonth(holdUntil)}</span>
          : milkDays < 0
            ? <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-600 text-white"><AlertTriangle size={13} /> Not for milking cows</span>
            : <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-100 text-emerald-800"><Milk size={13} /> No milk hold</span>}
        <span className="ml-auto tabular-nums text-[15px]">{rs(cost)}</span>
      </div>
      <div className="flex gap-2">
        {onCancel && <button onClick={onCancel} className="flex-1 rounded-lg border border-border-custom py-2.5 text-[13px] font-black">Cancel</button>}
        <button onClick={add} disabled={saving} className="flex-1 rounded-lg bg-brand text-white py-2.5 text-[13px] font-black disabled:opacity-50">
          {saving ? 'Adding…' : 'Add'}
        </button>
      </div>
    </div>
  );
}

/* ─── Step 4: vet, fee, recheck ─── */
interface VetOption { name: string; phone?: string }

/** Who can treat: Emergency Contacts whose role is vet / doctor / AI technician / paravet, then names used on earlier cases. */
function useVetOptions(): [VetOption[] | null, () => void] {
  const [opts, setOpts] = useState<VetOption[] | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    Promise.all([
      api.get('/emergency-contacts').catch(() => ({ data: [] })),
      api.get('/herds/treatments?status=ALL').catch(() => ({ data: [] })),
    ]).then(([c, t]) => {
      const out: VetOption[] = [];
      const seen = new Set<string>();
      const add = (name?: string | null, phone?: string) => {
        const n = (name || '').trim();
        if (!n || seen.has(n.toLowerCase())) return;
        seen.add(n.toLowerCase());
        out.push({ name: n, phone });
      };
      for (const x of c.data || []) if (/vet|doctor|\bdr\b|technician|\bai\b|paravet/i.test(`${x.role || ''} ${x.name || ''}`)) add(x.name, x.phone);
      for (const v of t.data || []) add(v.case?.vetName);
      setOpts(out);
    });
  }, [tick]);
  return [opts, () => setTick(t => t + 1)];
}

function VetPicker({ value, onChange, locked }: { value: string; onChange: (v: string | null) => void; locked: boolean }) {
  const [opts, reload] = useVetOptions();
  const { showToast } = useNotification();
  const [typing, setTyping] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [adding, setAdding] = useState(false);

  /** Uses the typed name; with a phone it is also saved to Emergency Contacts as a Vet. */
  const addNew = async () => {
    const name = newName.trim();
    if (!name) return;
    const phone = newPhone.replace(/\D/g, '');
    if (phone) {
      setAdding(true);
      try { await api.post('/emergency-contacts', { name, role: 'Vet', phone }); reload(); showToast('Saved to Emergency Contacts'); }
      catch { showToast('Could not save the contact; the name is still used', 'error'); }
      finally { setAdding(false); }
    }
    onChange(name);
    setTyping(false); setNewName(''); setNewPhone('');
  };
  const known = !value || (opts ?? []).some(o => o.name.toLowerCase() === value.toLowerCase());
  const list = [...(opts ?? [])];
  if (value && !known) list.push({ name: value }); // a name typed earlier shows as a chip too
  const initials = (n: string) => n.replace(/^dr\.?\s*/i, '').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();

  return (
    <div>
      <div className="flex items-center gap-1.5 text-[11px] font-black text-text3 uppercase mb-1.5"><Stethoscope size={13} /> Vet who treated</div>
      <div className="flex flex-wrap gap-2">
        {opts === null && <div className="h-10 w-32 rounded-full bg-surface2 animate-pulse" />}
        {list.map(o => {
          const on = value.toLowerCase() === o.name.toLowerCase();
          return (
            <button key={o.name} disabled={locked} onClick={() => { setTyping(false); onChange(on ? null : o.name); }}
              className={`flex items-center gap-2 rounded-full pl-1 pr-3 py-1 border-2 transition-all ${on ? 'border-brand bg-emerald-50' : 'border-transparent bg-surface2'}`}>
              <span className={`w-8 h-8 rounded-full grid place-items-center text-[11px] font-black ${on ? 'bg-brand text-white' : 'bg-white text-text2'}`}>
                {on ? <Check size={14} /> : initials(o.name)}
              </span>
              <span className="text-left">
                <span className="block text-[13px] font-black leading-tight">{o.name}</span>
                {o.phone && <span className="block text-[10px] text-text3 tabular-nums">{o.phone}</span>}
              </span>
            </button>
          );
        })}
        {!locked && !typing && (
          <button onClick={() => setTyping(true)}
            className="flex items-center gap-1.5 rounded-full px-3 py-2 border-2 border-dashed border-border-custom text-[13px] font-black text-brand">
            <Plus size={14} /> New vet
          </button>
        )}
      </div>
      {typing && (
        <div className="mt-2 rounded-xl border-2 border-brand p-2.5 space-y-2">
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <input autoFocus placeholder="Vet's name" value={newName} onChange={e => setNewName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') addNew(); }}
              className="min-w-0 border border-border-custom rounded-lg px-3 py-2.5 text-[14px]" />
            <input placeholder="Phone (optional)" inputMode="tel" value={newPhone} onChange={e => setNewPhone(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') addNew(); }}
              className="w-40 border border-border-custom rounded-lg px-3 py-2.5 text-[14px] tabular-nums" />
          </div>
          <div className="flex gap-2">
            <button onClick={() => { setTyping(false); setNewName(''); setNewPhone(''); }} className="flex-1 rounded-lg border border-border-custom py-2 text-[13px] font-black">Cancel</button>
            <button onClick={addNew} disabled={!newName.trim() || adding} className="flex-1 rounded-lg bg-brand text-white py-2 text-[13px] font-black disabled:opacity-40">
              {adding ? 'Saving…' : newPhone.replace(/\D/g, '') ? 'Add & save contact' : 'Use name'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function VetStep({ form, set, view, locked }: { form: Partial<TreatmentCaseRecord>; set: SetFn; view: TreatmentCaseView; locked: boolean }) {
  const today = isoDay();
  const choices = [1, 2, 3, 5, 7].map(n => ({ n, d: addDaysIso(today, n) }));
  const other = form.followUpDate && !choices.some(c => c.d === form.followUpDate) ? form.followUpDate : null;
  return (
    <div className="space-y-5">
      <button type="button" disabled={locked} onClick={() => set('waitingVet', !form.waitingVet)}
        className={`w-full flex items-center gap-2 px-3 py-2.5 rounded-lg border-2 text-[14px] font-black ${form.waitingVet ? 'bg-amber-500 border-amber-500 text-white' : 'border-border-custom text-text2'}`}>
        <Hourglass size={16} /> Waiting for technician / vet
        <span className="ml-auto">{form.waitingVet ? <CircleCheck size={18} /> : <Circle size={18} />}</span>
      </button>
      <VetPicker value={form.vetName ?? ''} onChange={v => set('vetName', v)} locked={locked} />

      <div>
        <div className="flex items-center gap-1.5 text-[11px] font-black text-text3 uppercase mb-1.5"><BadgeIndianRupee size={13} /> Vet fee</div>
        <div className="relative w-40">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[15px] font-black text-text3">₹</span>
          <input disabled={locked} inputMode="numeric" value={form.vetFee ?? ''} placeholder="0"
            onChange={e => set('vetFee', e.target.value === '' ? null : Math.round(Number(e.target.value.replace(/\D/g, '')) || 0))}
            className="w-full border border-border-custom rounded-lg pl-8 pr-2 py-2.5 text-[15px] font-black tabular-nums" />
        </div>
      </div>

      <div>
        <div className="flex items-center gap-1.5 text-[11px] font-black text-text3 uppercase mb-1.5"><CalendarClock size={13} /> Check again in</div>
        <div className="grid grid-cols-5 gap-2">
          {choices.map(({ n, d }) => (
            <button key={n} disabled={locked} onClick={() => set('followUpDate', form.followUpDate === d ? null : d)}
              className={`rounded-lg py-2 flex flex-col items-center ${form.followUpDate === d ? 'bg-brand text-white' : 'bg-surface2 text-text2'}`}>
              <span className="text-[14px] font-black leading-tight">{n} day{n > 1 ? 's' : ''}</span>
              <span className="text-[10px] font-bold opacity-80">{dayMonth(d)}</span>
            </button>
          ))}
        </div>
        {other && (
          <button disabled={locked} onClick={() => set('followUpDate', null)}
            className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-brand text-white px-3 py-1.5 text-[12px] font-black">
            <CalendarClock size={13} /> {dayMonth(other)} <X size={13} className="opacity-80" />
          </button>
        )}
      </div>

      <textarea disabled={locked} value={form.notes ?? ''} onChange={e => set('notes', e.target.value)} rows={2} placeholder="Notes (optional)"
        className="w-full border border-border-custom rounded-lg px-3 py-2 text-[13px]" />

      <CostBar view={view} vetFee={form.vetFee ?? 0} />
    </div>
  );
}

function CostBar({ view, vetFee }: { view: TreatmentCaseView; vetFee: number }) {
  const total = view.medicineCost + (vetFee || 0);
  const medPct = total > 0 ? (view.medicineCost / total) * 100 : 0;
  return (
    <div className="rounded-xl bg-surface2 p-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-black text-text3 uppercase">Case cost</span>
        <span className="text-[20px] font-black tabular-nums">{rs(total)}</span>
      </div>
      <div className="h-3 rounded-full bg-white overflow-hidden flex">
        {total > 0 && <>
          <div className="bg-red-400" style={{ width: `${medPct}%` }} />
          <div className="bg-sky-400 flex-1" />
        </>}
      </div>
      <div className="flex justify-between text-[11px] font-black">
        <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-red-400" /> <Pill size={11} /> {rs(view.medicineCost)}</span>
        <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-sky-400" /> <Stethoscope size={11} /> {rs(vetFee)}</span>
      </div>
    </div>
  );
}

/* ─── Step 5: outcome ─── */
function CloseStep({ view, onView, fail, confirm, onDeleted }: {
  view: TreatmentCaseView; onView: (v: TreatmentCaseView) => void; fail: (e: any, msg: string) => void;
  confirm: (msg: string, fn: () => void, tone?: any) => void; onDeleted: () => void;
}) {
  const [date, setDate] = useState(isoDay());
  const [busy, setBusy] = useState(false);
  const closed = view.case.status !== 'OPEN';

  const close = (outcome: string) => {
    const run = async () => {
      setBusy(true);
      try { onView((await api.post(`/herds/treatments/${view.case.id}/close`, { outcome, closedDate: date })).data); }
      catch (e) { fail(e, 'Could not close the case'); } finally { setBusy(false); }
    };
    if (outcome === 'RECOVERED') run(); else confirm(`Mark as ${OUTCOME[outcome].label.toLowerCase()}?`, run, 'danger');
  };
  const reopen = async () => {
    setBusy(true);
    try { onView((await api.post(`/herds/treatments/${view.case.id}/reopen`)).data); }
    catch (e) { fail(e, 'Could not reopen'); } finally { setBusy(false); }
  };
  const remove = () => confirm('Delete this case and its medicines?', async () => {
    try { await api.delete(`/herds/treatments/${view.case.id}`); onDeleted(); }
    catch (e) { fail(e, 'Could not delete'); }
  }, 'danger');

  return (
    <div className="space-y-4">
      {closed ? (
        <div className={`rounded-xl p-4 flex items-center gap-3 ${OUTCOME[view.case.status].color}`}>
          {view.case.status === 'RECOVERED' ? <ShieldCheck size={28} /> : view.case.status === 'DIED' ? <Skull size={28} /> : <BadgeIndianRupee size={28} />}
          <div className="flex-1">
            <div className="font-black text-[16px]">{OUTCOME[view.case.status].label}</div>
            <div className="text-[12px] font-bold opacity-80">{dayMonth(view.case.closedDate)} · {view.dayNumber} day{view.dayNumber > 1 ? 's' : ''} · {rs(view.totalCost)}</div>
          </div>
          <button onClick={reopen} disabled={busy} className="flex items-center gap-1 text-[12px] font-black bg-white/70 rounded-lg px-2.5 py-1.5"><RotateCcw size={13} /> Reopen</button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            <button disabled={busy} onClick={() => close('RECOVERED')} className="rounded-xl bg-emerald-600 text-white py-4 flex flex-col items-center gap-1.5 font-black text-[13px]"><ShieldCheck size={26} /> Recovered</button>
            <button disabled={busy} onClick={() => close('SOLD')} className="rounded-xl bg-slate-600 text-white py-4 flex flex-col items-center gap-1.5 font-black text-[13px]"><BadgeIndianRupee size={26} /> Sold</button>
            <button disabled={busy} onClick={() => close('DIED')} className="rounded-xl bg-red-600 text-white py-4 flex flex-col items-center gap-1.5 font-black text-[13px]"><Skull size={26} /> Died</button>
          </div>
          <input type="date" value={date} max={isoDay()} onChange={e => setDate(e.target.value || isoDay())}
            className="border border-border-custom rounded-lg px-2 py-2 text-[13px]" />
        </>
      )}
      {view.milkHoldActive && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-3 flex items-center gap-2 text-red-800 font-black text-[13px]">
          <Milk size={18} /> Discard milk till {dayMonth(view.milkHoldUntil)}
        </div>
      )}
      <button onClick={remove} className="flex items-center gap-1.5 text-[12px] font-bold text-red-400 hover:text-red-600"><Trash2 size={13} /> Delete case</button>
    </div>
  );
}
