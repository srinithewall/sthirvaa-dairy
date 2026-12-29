'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bug, Check, ChevronDown, ChevronUp, ExternalLink, History, Loader2, Search, ShieldCheck, Stethoscope, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useNotification } from '@/components/NotificationContext';
import { AdviceCard, type Advice } from '@/components/DewormerAdvice';
import { STATE, type CoverRow } from './HerdCoverPanel';
import api, { formatImageUrl } from '@/lib/api';
import { OUTCOME, PROBLEMS, problemOf, rs, dayMonth, type TreatmentCaseView } from '@/lib/treatments';

interface HerdEvent { id: number; herdId: number; eventDate: string; eventType: string; title?: string | null; details?: string | null }
interface Herd { id: number; tagNumber?: string; animalName?: string; imageUrl?: string | null }

type Kind = 'TREATMENT' | 'DEWORMING' | 'VACCINATION';
const KINDS: { key: Kind; label: string; Icon: React.ElementType; on: string; cls: string }[] = [
  { key: 'TREATMENT', label: 'Treatments', Icon: Stethoscope, on: '#dc2626', cls: 'bg-red-50 text-red-700 border-red-200' },
  { key: 'DEWORMING', label: 'Deworming', Icon: Bug, on: '#ea580c', cls: 'bg-orange-50 text-orange-700 border-orange-200' },
  { key: 'VACCINATION', label: 'Vaccination', Icon: ShieldCheck, on: '#0d9488', cls: 'bg-teal-50 text-teal-700 border-teal-200' },
];
const EVENT_KIND: Record<string, Kind> = { DEWORMED: 'DEWORMING', DEWORMING_DONE: 'DEWORMING', VACCINATION_DONE: 'VACCINATION' };

/** One line of history, whatever it came from. */
interface Row {
  key: string; kind: Kind; date: string; herdId: number; name: string; tag?: string; imageUrl?: string | null;
  what: string; problem?: string; status?: string; cost?: number; view?: TreatmentCaseView;
}

const monthLabel = (iso: string) => new Date(iso.slice(0, 7) + '-01T00:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const DRUGS = ['Fenbendazole', 'Albendazole', 'Ivermectin', 'Oxyclozanide', 'Levamisole', 'Piperazine'];
/** "Fenbendazole · 2.5 bolus" out of a saved title/details, else the title. */
const eventWhat = (e: HerdEvent) => {
  const text = `${e.title || ''} ${e.details || ''}`;
  const drug = DRUGS.find(d => text.toLowerCase().includes(d.toLowerCase()));
  const dose = text.match(/(\d+(?:\.\d+)?)\s*(bolus|ml)\b/i);
  if (drug) return dose ? `${drug} · ${dose[1]} ${dose[2]}` : drug;
  const t = (e.title || '').replace(/\(routine\)|deworming done|vaccination done|done/gi, '').replace(/[()]/g, '').trim();
  return t || 'Routine';
};

/** Monitor → Sick bay → History: every treatment, deworming and vaccination on the farm, newest first. */
export default function MedicalHistoryModal({ cases, cover = [], initialKind, initialQuery, onClose, onOpenCase, onChanged }: {
  cases: TreatmentCaseView[]; cover?: CoverRow[]; initialKind?: 'deworming' | 'vaccination'; initialQuery?: string;
  onClose: () => void; onOpenCase: (v: TreatmentCaseView) => void; onChanged?: () => void;
}) {
  const [events, setEvents] = useState<HerdEvent[] | null>(null);
  const [herds, setHerds] = useState<Record<number, Herd>>({});
  const [kind, setKind] = useState<Kind>(initialKind === 'deworming' ? 'DEWORMING' : initialKind === 'vaccination' ? 'VACCINATION' : 'TREATMENT');
  const [problem, setProblem] = useState<string | null>(null);
  const [q, setQ] = useState(initialQuery || '');

  const loadEvents = () => api.get('/herds/events/all').then(r => setEvents(r.data ?? [])).catch(() => setEvents([]));
  /** After a dose is recorded: new history row here, new ring counts on the screen behind. */
  const refresh = () => { loadEvents(); onChanged?.(); };

  useEffect(() => {
    loadEvents();
    api.get('/herds').then(r => {
      const m: Record<number, Herd> = {};
      const list: Herd[] = Array.isArray(r.data) ? r.data : (r.data?.herds ?? []);
      list.forEach(h => { m[h.id] = h; });
      setHerds(m);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = cases.map(v => ({
      key: `c${v.case.id}`, kind: 'TREATMENT', date: v.case.openedDate, herdId: v.case.herdId,
      name: v.animalName?.trim() || v.tagNumber || `#${v.case.herdId}`, tag: v.tagNumber, imageUrl: v.imageUrl,
      what: v.problemLabel || problemOf(v.case.problem).label, problem: v.case.problem, status: v.case.status,
      cost: v.totalCost, view: v,
    }));
    // The round and the animal page can both save the same dose: one per animal, kind and day.
    const seen = new Set<string>();
    for (const e of events ?? []) {
      const k = EVENT_KIND[(e.eventType || '').toUpperCase()];
      if (!k || !e.eventDate) continue;
      const id = `${k}-${e.herdId}-${e.eventDate}`;
      const what = eventWhat(e);
      if (seen.has(id)) {
        // Keep the one that names the drug.
        const i = out.findIndex(r => r.key === id);
        if (i >= 0 && out[i].what === 'Routine' && what !== 'Routine') out[i] = { ...out[i], what };
        continue;
      }
      seen.add(id);
      const h = herds[e.herdId];
      out.push({ key: id, kind: k, date: e.eventDate, herdId: e.herdId, name: h?.animalName?.trim() || h?.tagNumber || `#${e.herdId}`,
        tag: h?.tagNumber, imageUrl: h?.imageUrl, what });
    }
    return out.sort((a, b) => b.date.localeCompare(a.date));
  }, [cases, events, herds]);

  const counts = Object.fromEntries(KINDS.map(k => [k.key, rows.filter(r => r.kind === k.key).length])) as Record<Kind, number>;
  const ofKind = rows.filter(r => r.kind === kind);
  const problems = kind === 'TREATMENT'
    ? PROBLEMS.map(p => ({ p, n: ofKind.filter(r => r.problem === p.key).length })).filter(x => x.n > 0).sort((a, b) => b.n - a.n)
    : [];
  const needle = q.trim().toLowerCase();
  const list = ofKind
    .filter(r => !problem || r.problem === problem)
    .filter(r => !needle || r.name.toLowerCase().includes(needle) || (r.tag || '').toLowerCase().includes(needle));
  const cost = list.reduce((s, r) => s + (r.cost || 0), 0);
  // Due or missed: animals whose next dose is soon or past, for deworming and vaccination.
  const coverKey = kind === 'DEWORMING' ? 'deworming' : kind === 'VACCINATION' ? 'vaccination' : null;
  const due = coverKey ? cover
    .filter(c => c[coverKey].state !== 'DONE')
    .filter(c => !needle || (c.animalName || '').toLowerCase().includes(needle) || (c.tagNumber || '').toLowerCase().includes(needle))
    .sort((a, b) => (a[coverKey].state === 'OVERDUE' ? 0 : 1) - (b[coverKey].state === 'OVERDUE' ? 0 : 1)) : [];

  const byMonth: { month: string; rows: Row[] }[] = [];
  for (const r of list) {
    const m = r.date.slice(0, 7);
    if (byMonth.length && byMonth[byMonth.length - 1].month === m) byMonth[byMonth.length - 1].rows.push(r);
    else byMonth.push({ month: m, rows: [r] });
  }

  return createPortal(
    <div className="fixed inset-0 z-[3000] bg-black/40 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl flex flex-col max-h-[92vh]" onClick={e => e.stopPropagation()}>
        <div className="p-4 pb-3 space-y-3 border-b border-border-custom">
          <div className="flex items-center gap-2">
            <History size={19} className="text-brand" />
            <div className="font-black text-[17px] flex-1">History</div>
            {kind === 'TREATMENT' && <span className="text-[13px] font-black text-sky-800 tabular-nums">{rs(cost)}</span>}
            <button onClick={onClose} className="p-1.5 text-text3 hover:text-text"><X size={18} /></button>
          </div>

          <div className="flex gap-2 overflow-x-auto pb-0.5">
            {KINDS.map(k => {
              const on = kind === k.key;
              return (
                <button key={k.key} onClick={() => { setKind(k.key); setProblem(null); }} aria-pressed={on}
                  style={on ? { backgroundColor: k.on, borderColor: k.on, color: '#ffffff' } : undefined}
                  className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-black ${on ? '' : k.cls}`}>
                  <k.Icon size={14} /> {k.label} <span className="tabular-nums opacity-80">{counts[k.key]}</span>
                </button>
              );
            })}
          </div>

          {problems.length > 0 && (
            <div className="flex gap-1.5 overflow-x-auto pb-0.5">
              {problems.map(({ p, n }) => {
                const on = problem === p.key;
                return (
                  <button key={p.key} onClick={() => setProblem(on ? null : p.key)} aria-pressed={on}
                    className={`shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-black ${on ? 'ring-2 ring-offset-1 ring-slate-700' : ''} ${p.color}`}>
                    <p.icon size={12} /> {p.label} <span className="tabular-nums">{n}</span>
                  </button>
                );
              })}
            </div>
          )}

          <label className="flex items-center gap-2 border border-border-custom rounded-lg px-2.5 py-1.5">
            <Search size={14} className="text-text3" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Animal or tag" className="flex-1 text-[13px] outline-none bg-transparent" />
          </label>
        </div>

        <div className="overflow-y-auto p-4 pt-2">
          {due.length > 0 && coverKey && (
            <div className="mt-2">
              <div className="flex items-center gap-2 text-[11px] font-black text-red-700 uppercase py-1.5">
                <STATE.OVERDUE.Icon size={12} /> <span className="tabular-nums">{due.length}</span>
              </div>
              <div className="space-y-1.5">
                {due.map(c => <DueRow key={`due${c.herdId}`} c={c} kind={coverKey} onDone={refresh} />)}
              </div>
            </div>
          )}

          {events === null && kind !== 'TREATMENT' ? (
            <div className="py-8 text-center text-text3 text-sm">Loading…</div>
          ) : list.length === 0 && due.length === 0 ? (
            <div className="py-8 text-center text-text3 text-sm font-bold">0</div>
          ) : byMonth.map(g => (
            <div key={g.month} className="mt-2">
              <div className="flex items-center gap-2 text-[11px] font-black text-text3 uppercase py-1.5">
                {monthLabel(g.month)} <span className="tabular-nums">{g.rows.length}</span>
              </div>
              <div className="space-y-1.5">
                {g.rows.map(r => {
                  const p = r.problem ? problemOf(r.problem) : null;
                  const K = KINDS.find(k => k.key === r.kind)!;
                  const Icon = p ? p.icon : K.Icon;
                  const img = r.imageUrl ? formatImageUrl(r.imageUrl) : null;
                  const out = r.status ? OUTCOME[r.status] : null;
                  return (
                    <button key={r.key} disabled={!r.view} onClick={() => r.view && onOpenCase(r.view)}
                      className="w-full flex items-center gap-2.5 p-2 rounded-xl border border-border-custom bg-white text-left enabled:hover:border-brand/40">
                      <span className="w-11 text-[11px] font-black text-text2 tabular-nums shrink-0">{dayMonth(r.date)}</span>
                      {img ? <img src={img} alt="" className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0" />
                        : <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700 grid place-items-center font-black text-[13px] shrink-0">{r.name[0]?.toUpperCase()}</div>}
                      <div className="flex-1 min-w-0">
                        <div className="font-bold text-[13px] truncate">{r.name}</div>
                        <div className="flex items-center gap-1 text-[11px] text-text3 min-w-0">
                          <span className={`w-4 h-4 rounded grid place-items-center shrink-0 ${p ? p.color : K.cls}`}><Icon size={10} /></span>
                          <span className="truncate">{r.what}</span>
                        </div>
                      </div>
                      {out && <span className={`px-1.5 py-0.5 rounded text-[10px] font-black whitespace-nowrap ${out.color}`}>{out.label}</span>}
                      {r.kind !== 'TREATMENT' && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-black whitespace-nowrap inline-flex items-center gap-1 bg-emerald-100 text-emerald-800">
                          <Check size={11} strokeWidth={3} /> Done
                        </span>
                      )}
                      {r.cost ? <span className="text-[12px] font-black tabular-nums w-14 text-right">{rs(r.cost)}</span> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** A due or missed animal: tap to open the dose to give, record it, or go to the animal. */
function DueRow({ c, kind, onDone }: { c: CoverRow; kind: 'deworming' | 'vaccination'; onDone: () => void }) {
  const router = useRouter();
  const { showToast } = useNotification();
  const [open, setOpen] = useState(false);
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [saving, setSaving] = useState(false);
  const cov = c[kind];
  const st = STATE[cov.state];
  const img = c.imageUrl ? formatImageUrl(c.imageUrl) : null;
  const name = c.animalName?.trim() || c.tagNumber || '#';

  useEffect(() => {
    if (!open || kind !== 'deworming' || advice) return;
    api.get('/herds/reminders/dewormer', { params: { herdId: c.herdId } }).then(r => setAdvice(r.data)).catch(() => {});
  }, [open, kind, advice, c.herdId]);

  const record = async () => {
    setSaving(true);
    try {
      if (kind === 'deworming') {
        if (!advice) return;
        await api.post('/herds/reminders/deworming/dose', { herdId: c.herdId, drug: advice.drug, amount: advice.amount });
        showToast(`${name}: ${advice.doseText}`);
      } else {
        const d = new Date();
        const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        await api.post(`/herds/${c.herdId}/events`, { eventDate: today, eventType: 'VACCINATION_DONE', title: `${cov.name || 'Routine'} Vaccination Done` });
        showToast(`${name}: vaccinated`);
      }
      onDone();
    } catch (e: any) {
      showToast(e.response?.data?.message || 'Could not save', 'error');
    } finally { setSaving(false); }
  };

  return (
    <div className="rounded-xl border-2 bg-white overflow-hidden" style={{ borderColor: st.hex }}>
      <button onClick={() => setOpen(o => !o)} className="w-full flex items-center gap-2.5 p-2 text-left">
        <span className={`w-11 text-[11px] font-black tabular-nums shrink-0 ${st.text}`}>{cov.next ? dayMonth(cov.next) : '—'}</span>
        {img ? <img src={img} alt="" className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0" />
          : <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700 grid place-items-center font-black text-[13px] shrink-0">{name[0]?.toUpperCase()}</div>}
        <div className="flex-1 min-w-0 font-bold text-[13px] truncate">{name}</div>
        <span className="text-[10px] text-text3 tabular-nums whitespace-nowrap">{cov.last ? `✓ ${dayMonth(cov.last)}` : '✗'}</span>
        <span className={`px-1.5 py-0.5 rounded text-[10px] font-black text-white whitespace-nowrap inline-flex items-center gap-1 ${st.bg}`}>
          <st.Icon size={11} /> {cov.state === 'OVERDUE' ? 'Missed' : 'Due'}
        </span>
        {open ? <ChevronUp size={15} className="text-text3 shrink-0" /> : <ChevronDown size={15} className="text-text3 shrink-0" />}
      </button>

      {open && (
        <div className="px-2 pb-2 space-y-2">
          {kind === 'deworming' && (advice ? <AdviceCard a={advice} /> :
            <div className="flex justify-center p-2 text-text3"><Loader2 size={15} className="animate-spin" /></div>)}
          <div className="flex gap-2">
            <button onClick={() => router.push(`/herds?herdId=${c.herdId}&tab=health`)}
              className="flex-1 flex items-center justify-center gap-1.5 h-9 rounded-lg border border-border-custom text-[12px] font-black text-text2">
              <ExternalLink size={14} /> Animal
            </button>
            <button onClick={record} disabled={saving || (kind === 'deworming' && !advice)}
              className="flex-[2] flex items-center justify-center gap-1.5 h-9 rounded-lg bg-brand text-white text-[12px] font-black disabled:opacity-50">
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} strokeWidth={3} />}
              {kind === 'deworming' ? (advice ? `Dewormed · ${advice.doseText}` : 'Dewormed') : 'Vaccinated today'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
