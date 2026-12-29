'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bug, ShieldCheck, Droplets, Thermometer, Syringe, Pill, Leaf, Baby, Bandage, MilkOff, Info, ShoppingCart, ExternalLink, Stethoscope, Pencil, Trash2, Plus, X, Loader2, Package, Camera, ImageOff } from 'lucide-react';
import api from '@/lib/api';
import { useNotification } from '@/components/NotificationContext';
import PlansTab from './PlansTab';
import DewormTab from './DewormTab';

/** One shelf medicine. Doses are for a ~400 kg cow; costs are approx ₹ (whole rupees). Stored in vet_medicines. */
interface Medicine {
  id?: number; name: string; example: string; cat: string; route: string;
  dose: string; when: string; pack: string; packCost: number; doseCost: number;
  /** Days milk is thrown away after the last dose. -1 = not for milking cows. */
  milkDays: number; vetOnly?: boolean; about: string; sortOrder?: number; buyUrl?: string | null;
  /** Photo of the pack. */
  imageUrl?: string | null;
}

const CATS: { key: string; icon: React.ElementType; color: string }[] = [
  { key: 'Deworm', icon: Bug, color: 'bg-lime-100 text-lime-800' },
  { key: 'Vaccine', icon: ShieldCheck, color: 'bg-sky-100 text-sky-800' },
  { key: 'Udder', icon: Droplets, color: 'bg-pink-100 text-pink-800' },
  { key: 'Fever & pain', icon: Thermometer, color: 'bg-orange-100 text-orange-800' },
  { key: 'Antibiotic', icon: Syringe, color: 'bg-red-100 text-red-800' },
  { key: 'Supplement', icon: Pill, color: 'bg-violet-100 text-violet-800' },
  { key: 'Digestive', icon: Leaf, color: 'bg-emerald-100 text-emerald-800' },
  { key: 'Calving', icon: Baby, color: 'bg-amber-100 text-amber-800' },
  { key: 'Wound & ticks', icon: Bandage, color: 'bg-slate-200 text-slate-800' },
];
const ROUTES = ['Oral', 'Injection', 'Udder', 'Spray / skin', 'Bath'];
const catOf = (k: string) => CATS.find(c => c.key === k) || { key: k, icon: Package, color: 'bg-surface2 text-text2' };
/** The saved shop link, or a shopping search for the medicine and its brands. */
const buyLink = (m: Medicine) => {
  const u = (m.buyUrl || '').trim();
  if (u) return /^https?:\/\//i.test(u) ? u : `https://${u}`;
  const brand = (m.example || '').split('/')[0].trim();
  return `https://www.google.com/search?tbm=shop&q=${encodeURIComponent(`${brand || m.name} veterinary`)}`;
};
const rs = (n?: number | null) => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;

function CatIcon({ cat, size = 18, box = 'w-9 h-9' }: { cat: string; size?: number; box?: string }) {
  const c = catOf(cat);
  const Icon = c.icon;
  return <div title={cat} className={`${box} rounded-lg grid place-items-center shrink-0 ${c.color}`}><Icon size={size} /></div>;
}

/** The medicine's photo, or its group icon when there is none. */
function Thumb({ m, box = 'w-9 h-9', size = 18 }: { m: Medicine; box?: string; size?: number }) {
  const [bad, setBad] = useState(false);
  if (!m.imageUrl || bad) return <CatIcon cat={m.cat} size={size} box={box} />;
  return <img src={m.imageUrl} alt={m.name} onError={() => setBad(true)} className={`${box} rounded-lg object-cover shrink-0 border border-border-custom bg-white`} />;
}

function Tags({ m }: { m: Medicine }) {
  return (
    <>
      {m.milkDays > 0 && <span title="Throw milk away for these days" className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 inline-flex items-center gap-1 whitespace-nowrap"><MilkOff size={11} /> {m.milkDays} d</span>}
      {m.milkDays < 0 && <span title="Not for milking cows" className="px-1.5 py-0.5 rounded bg-red-100 text-red-800 inline-flex items-center gap-1 whitespace-nowrap"><MilkOff size={11} /> dry only</span>}
      {m.vetOnly && <span title="Given by the vet" className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 inline-flex items-center gap-1"><Stethoscope size={11} /> vet</span>}
    </>
  );
}

function EditButtons({ m, onEdit, onDelete }: { m: Medicine; onEdit: (m: Medicine) => void; onDelete: (m: Medicine) => void }) {
  return (
    <span className="inline-flex" onClick={e => e.stopPropagation()}>
      <button title="Edit" onClick={() => onEdit(m)} className="p-1.5 text-text3 hover:text-brand"><Pencil size={14} /></button>
      <button title="Delete" onClick={() => onDelete(m)} className="p-1.5 text-text3 hover:text-danger"><Trash2 size={14} /></button>
    </span>
  );
}

/** Phone: one card per medicine; tap for the description. */
type RowProps = { m: Medicine; canEdit: boolean; onEdit: (m: Medicine) => void; onDelete: (m: Medicine) => void; onInfo: (m: Medicine) => void };

function InfoButton({ m, onInfo }: { m: Medicine; onInfo: (m: Medicine) => void }) {
  return (
    <button title="What is it for?" onClick={e => { e.stopPropagation(); onInfo(m); }}
      className="w-6 h-6 rounded-full grid place-items-center text-sky-700 bg-sky-50 hover:bg-sky-100 shrink-0"><Info size={14} /></button>
  );
}

function MedicineCard({ m, canEdit, onEdit, onDelete, onInfo }: RowProps) {
  return (
    <div onClick={() => onInfo(m)} className="cursor-pointer bg-white rounded-radius-custom-lg border border-border-custom card-shadow p-3 flex flex-col gap-2 min-w-0">
      <div className="flex items-start gap-2.5">
        <Thumb m={m} box="w-12 h-12" />
        <div className="flex-1 min-w-0">
          <div className="font-black text-[14px] leading-tight">{m.name}</div>
          <div className="text-[11px] text-text3 truncate">{m.example}</div>
        </div>
        <div className="text-right shrink-0">
          <div className="font-black text-[15px] tabular-nums">{m.packCost ? rs(m.packCost) : 'Free'}</div>
          <div className="text-[10px] text-text3 tabular-nums">{m.pack}</div>
        </div>
      </div>
      <div className="rounded-lg bg-surface2 px-2.5 py-1.5">
        <div className="text-[13px] font-black">{m.dose}</div>
        <div className="text-[11px] text-text2">{m.when}</div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
        <span className="px-1.5 py-0.5 rounded bg-surface2 text-text2">{m.route}</span>
        <Tags m={m} />
        <span className="ml-auto text-text3 tabular-nums">{m.doseCost ? `${rs(m.doseCost)}/cow` : ''}</span>
        {canEdit && <EditButtons m={m} onEdit={onEdit} onDelete={onDelete} />}
        <InfoButton m={m} onInfo={onInfo} />
      </div>
    </div>
  );
}

/** Desktop: one row per medicine; click for the description. */
function MedicineRow({ m, canEdit, onEdit, onDelete, onInfo }: RowProps) {
  return (
    <>
      <tr onClick={() => onInfo(m)} className="cursor-pointer border-t border-border-custom hover:bg-surface2/60 align-middle">
        <td className="pl-3 py-2 w-14"><Thumb m={m} size={15} box="w-10 h-10" /></td>
        <td className="py-2 pr-3">
          <div className="flex items-center gap-1.5"><span className="font-black text-[13px] leading-tight">{m.name}</span><InfoButton m={m} onInfo={onInfo} /></div>
          <div className="text-[11px] text-text3">{m.example}</div>
        </td>
        <td className="py-2 pr-3 text-[13px] font-bold">{m.dose}</td>
        <td className="py-2 pr-3 text-[12px] text-text2">{m.when}</td>
        <td className="py-2 pr-3 text-[11px] font-bold"><span className="px-1.5 py-0.5 rounded bg-surface2 text-text2 whitespace-nowrap">{m.route}</span></td>
        <td className="py-2 pr-3 text-[10px] font-bold"><div className="flex flex-wrap gap-1"><Tags m={m} /></div></td>
        <td className="py-2 pr-3 text-right whitespace-nowrap">
          <div className="font-black text-[13px] tabular-nums">{m.packCost ? rs(m.packCost) : 'Free'}</div>
          <div className="text-[10px] text-text3">{m.pack}</div>
        </td>
        <td className="py-2 pr-3 text-right text-[13px] font-bold tabular-nums whitespace-nowrap">{m.doseCost ? rs(m.doseCost) : '—'}</td>
        <td className="py-2 pr-2 text-right whitespace-nowrap">
          {canEdit && <EditButtons m={m} onEdit={onEdit} onDelete={onDelete} />}
        </td>
      </tr>
    </>
  );
}

/** The "i": what the medicine is for, with its dose, in a popup. */
function InfoModal({ m, onClose }: { m: Medicine; onClose: () => void }) {
  const c = catOf(m.cat);
  return (
    <div className="fixed inset-0 z-[2100] bg-black/40 flex items-end sm:items-center justify-center sm:p-3" onClick={onClose}>
      <div className="bg-white rounded-t-2xl sm:rounded-xl w-full sm:max-w-md max-h-[90dvh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className={`flex items-center gap-3 p-4 ${c.color}`}>
          <CatIcon cat={m.cat} size={22} box="w-11 h-11 bg-white/70" />
          <div className="flex-1 min-w-0">
            <div className="font-black text-[16px] leading-tight">{m.name}</div>
            <div className="text-[12px] opacity-80">{m.example}</div>
          </div>
          <button onClick={onClose} className="p-1 opacity-70 hover:opacity-100"><X size={18} /></button>
        </div>
        {m.imageUrl && (
          <a href={m.imageUrl} target="_blank" rel="noopener noreferrer" title="Open full photo" className="block bg-surface2">
            <img src={m.imageUrl} alt={m.name} className="w-full max-h-72 object-contain" />
          </a>
        )}
        <div className="p-4 space-y-3">
          <div className="flex gap-2.5">
            <Info size={18} className="text-sky-700 shrink-0 mt-0.5" />
            <div className="text-[14px] text-text leading-relaxed">{m.about || '—'}</div>
          </div>
          <div className="rounded-lg bg-surface2 px-3 py-2">
            <div className="text-[14px] font-black">{m.dose}</div>
            <div className="text-[12px] text-text2">{m.when}</div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
            <span className="px-1.5 py-0.5 rounded bg-surface2 text-text2">{m.route}</span>
            <Tags m={m} />
            <span className="ml-auto text-[13px] font-black tabular-nums">{m.packCost ? rs(m.packCost) : 'Free'} <span className="text-[11px] text-text3 font-bold">/ {m.pack}</span></span>
          </div>
          {!m.vetOnly && m.packCost > 0 && (
            <a href={buyLink(m)} target="_blank" rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 w-full rounded-lg bg-brand text-white py-2.5 text-[14px] font-black">
              <ShoppingCart size={16} /> {m.buyUrl ? 'Buy online' : 'Find online'} <ExternalLink size={13} className="opacity-70" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

const EMPTY: Medicine = { name: '', example: '', cat: 'Deworm', route: 'Oral', dose: '', when: '', pack: '', packCost: 0, doseCost: 0, milkDays: 0, vetOnly: false, about: '' };

function EditModal({ med, onClose, onSaved }: { med: Medicine; onClose: () => void; onSaved: () => void }) {
  const { showToast } = useNotification();
  const [f, setF] = useState<Medicine>(med);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof Medicine>(k: K, v: Medicine[K]) => setF(p => ({ ...p, [k]: v }));
  const hold = f.milkDays < 0 ? 'dry' : f.milkDays > 0 ? 'days' : 'none';
  const [uploading, setUploading] = useState(false);

  const pickPhoto = async (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { showToast('Pick a photo', 'error'); return; }
    setUploading(true);
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await api.post('/files/upload?type=medicines', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      set('imageUrl', res.data.url);
    } catch {
      showToast('Photo upload failed', 'error');
    } finally { setUploading(false); }
  };

  const save = async () => {
    setSaving(true);
    try {
      const body = { ...f, packCost: Math.round(+f.packCost || 0), doseCost: Math.round(+f.doseCost || 0), milkDays: Math.round(+f.milkDays || 0) };
      if (f.id) await api.put(`/shed/medicines/${f.id}`, body); else await api.post('/shed/medicines', body);
      showToast(f.id ? 'Medicine updated' : 'Medicine added');
      onSaved();
    } catch (e: any) {
      showToast(e.response?.data?.message || 'Could not save', 'error');
    } finally { setSaving(false); }
  };

  const input = 'w-full border border-border-custom rounded-md px-2 py-1.5 text-[13px]';
  const label = 'text-[11px] font-bold text-text3 uppercase';
  return (
    <div className="fixed inset-0 z-[2100] bg-black/40 flex items-end sm:items-center justify-center sm:p-3" onClick={onClose}>
      <div className="bg-white rounded-t-2xl sm:rounded-xl w-full sm:max-w-2xl max-h-[90dvh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4 pt-4 pb-2 shrink-0 border-b border-border-custom">
          <CatIcon cat={f.cat} />
          <div className="font-black text-[16px] flex-1">{f.id ? 'Edit medicine' : 'New medicine'}</div>
          <button onClick={onClose} className="p-1 text-text3"><X size={18} /></button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3">

        <div className="flex flex-wrap gap-1.5">
          {CATS.map(c => {
            const Icon = c.icon;
            return (
              <button key={c.key} onClick={() => set('cat', c.key)} title={c.key}
                className={`flex items-center gap-1 px-2 py-1 rounded-full text-[12px] font-bold border ${f.cat === c.key ? 'bg-brand text-white border-brand' : 'bg-white border-border-custom text-text2'}`}>
                <Icon size={13} /> {c.key}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1"><div className={label}>Name</div><input className={input} value={f.name} onChange={e => set('name', e.target.value)} /></label>
          <label className="space-y-1"><div className={label}>Brands</div><input className={input} value={f.example || ''} onChange={e => set('example', e.target.value)} /></label>
          <label className="space-y-1"><div className={label}>Dose</div><input className={input} value={f.dose || ''} onChange={e => set('dose', e.target.value)} /></label>
          <label className="space-y-1"><div className={label}>When</div><input className={input} value={f.when || ''} onChange={e => set('when', e.target.value)} /></label>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {ROUTES.map(r => (
            <button key={r} onClick={() => set('route', r)}
              className={`px-2.5 py-1 rounded-md text-[12px] font-bold border ${f.route === r ? 'bg-brand text-white border-brand' : 'bg-white border-border-custom text-text2'}`}>{r}</button>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-3">
          <label className="space-y-1"><div className={label}>Pack</div><input className={input} value={f.pack || ''} onChange={e => set('pack', e.target.value)} /></label>
          <label className="space-y-1"><div className={label}>Pack ₹</div><input type="number" min={0} step={1} className={`${input} tabular-nums`} value={f.packCost ?? 0} onChange={e => set('packCost', Math.round(+e.target.value))} /></label>
          <label className="space-y-1"><div className={label}>₹ / cow</div><input type="number" min={0} step={1} className={`${input} tabular-nums`} value={f.doseCost ?? 0} onChange={e => set('doseCost', Math.round(+e.target.value))} /></label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <MilkOff size={15} className="text-text3" />
          {([['none', 'No hold'], ['days', 'Hold days'], ['dry', 'Dry cows only']] as const).map(([k, l]) => (
            <button key={k} onClick={() => set('milkDays', k === 'none' ? 0 : k === 'dry' ? -1 : Math.max(1, f.milkDays))}
              className={`px-2.5 py-1 rounded-md text-[12px] font-bold border ${hold === k ? 'bg-brand text-white border-brand' : 'bg-white border-border-custom text-text2'}`}>{l}</button>
          ))}
          {hold === 'days' && <input type="number" min={1} step={1} className="w-16 border border-border-custom rounded-md px-2 py-1 text-[13px] tabular-nums" value={f.milkDays} onChange={e => set('milkDays', Math.max(1, Math.round(+e.target.value)))} />}
          <button onClick={() => set('vetOnly', !f.vetOnly)}
            className={`ml-auto flex items-center gap-1 px-2.5 py-1 rounded-md text-[12px] font-bold border ${f.vetOnly ? 'bg-sky-600 text-white border-sky-600' : 'bg-white border-border-custom text-text2'}`}>
            <Stethoscope size={13} /> Vet only
          </button>
        </div>

        <label className="block space-y-1"><div className={`${label} flex items-center gap-1`}><ShoppingCart size={12} /> Buy link</div>
          <input className={input} placeholder="https://…" value={f.buyUrl || ''} onChange={e => set('buyUrl', e.target.value)} /></label>

        <div className="flex gap-3 items-start min-w-0">
          <div className="shrink-0 space-y-1">
            <div className={label}>Photo</div>
            <label title="Take or pick a photo" className="relative w-28 h-28 rounded-lg border-2 border-dashed border-border-custom grid place-items-center cursor-pointer overflow-hidden bg-surface2 hover:border-brand">
              {f.imageUrl
                ? <img src={f.imageUrl} alt="" className="w-full h-full object-cover" />
                : <Camera size={26} className="text-text3" />}
              {uploading && <div className="absolute inset-0 bg-white/70 grid place-items-center"><Loader2 size={20} className="animate-spin text-brand" /></div>}
              <input type="file" accept="image/*" className="hidden" onChange={e => { pickPhoto(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {f.imageUrl && (
              <button onClick={() => set('imageUrl', '')} className="flex items-center gap-1 text-[11px] font-bold text-text3 hover:text-danger"><ImageOff size={12} /> Remove</button>
            )}
          </div>
          <label className="flex-1 min-w-0 block space-y-1"><div className={label}>Description</div>
            <textarea rows={5} className={input} value={f.about || ''} onChange={e => set('about', e.target.value)} /></label>
        </div>

        </div>
        <div className="flex justify-end gap-2 px-4 py-3 shrink-0 border-t border-border-custom">
          <button onClick={onClose} className="px-3 py-1.5 rounded-md border border-border-custom text-[13px] font-bold text-text2">Cancel</button>
          <button onClick={save} disabled={saving || uploading || !f.name.trim()} className="flex items-center gap-1 px-4 py-1.5 rounded-md bg-brand text-white text-[13px] font-black disabled:opacity-40">
            {saving && <Loader2 size={14} className="animate-spin" />} Save
          </button>
        </div>
      </div>
    </div>
  );
}

/** Monitor → Vet: dewormings due, the medicine shelf, and the problem → remedy / medicine plans. */
export default function VetTab() {
  const [view, setView] = useState<'deworm' | 'shelf' | 'plans'>('deworm');
  const [due, setDue] = useState<number | null>(null);
  useEffect(() => {
    api.get('/herds/reminders/deworming/vet')
      .then(r => setDue((r.data || []).filter((x: { animal: { due: boolean } }) => x.animal.due).length))
      .catch(() => {});
  }, []);
  return (
    <div className="space-y-3">
      <div className="inline-flex rounded-lg border border-border-custom bg-white p-0.5">
        {([['deworm', 'Deworming'], ['shelf', 'Medicines'], ['plans', 'Treatment plans']] as const).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setView(k)}
            className={`px-3 py-1.5 rounded-md text-[12px] font-black inline-flex items-center gap-1.5 ${view === k ? 'bg-brand text-white' : 'text-text2'}`}>
            {k === 'deworm' && <Bug size={13} />}{label}
            {k === 'deworm' && !!due && <span className={`px-1.5 rounded-full text-[10px] tabular-nums ${view === k ? 'bg-white/25' : 'bg-red-100 text-red-700'}`}>{due}</span>}
          </button>
        ))}
      </div>
      {view === 'deworm' ? <DewormTab onCount={setDue} /> : view === 'shelf' ? <MedicineShelf /> : <PlansTab />}
    </div>
  );
}

function MedicineShelf() {
  const { ask, showToast } = useNotification();
  const [items, setItems] = useState<Medicine[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [error, setError] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const [editing, setEditing] = useState<Medicine | null>(null);
  const [info, setInfo] = useState<Medicine | null>(null);

  const load = useCallback(() => {
    api.get('/shed/medicines')
      .then(r => { setItems(r.data.items); setCanEdit(!!r.data.canEdit); setError(''); })
      .catch(e => setError(e.response?.data?.message || 'Could not load medicines'));
  }, []);
  useEffect(() => { load(); }, [load]);

  const all = items || [];
  const list = useMemo(() => (cat ? all.filter(m => m.cat === cat) : all), [all, cat]);
  const kitCost = list.reduce((a, m) => a + (m.packCost || 0), 0);
  const counts = useMemo(() => Object.fromEntries(CATS.map(c => [c.key, all.filter(m => m.cat === c.key).length])), [all]);

  const remove = async (m: Medicine) => {
    if (!(await ask(`Delete ${m.name}?`, 'danger'))) return;
    try { await api.delete(`/shed/medicines/${m.id}`); showToast('Medicine deleted'); load(); }
    catch (e: any) { showToast(e.response?.data?.message || 'Could not delete', 'error'); }
  };

  if (error) return <div className="text-danger font-bold text-[13px]">{error}</div>;
  if (!items) return <div className="flex items-center gap-2 text-text3"><Loader2 className="animate-spin" size={16} /> Loading…</div>;

  const props = { canEdit, onEdit: setEditing, onDelete: remove, onInfo: setInfo };
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1.5">
        <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1 flex-1 min-w-0">
          <button onClick={() => setCat(null)}
            className={`shrink-0 px-3 py-1.5 rounded-full text-[12px] font-black border ${!cat ? 'bg-brand text-white border-brand' : 'bg-white border-border-custom text-text2'}`}>
            All {all.length}
          </button>
          {CATS.map(c => {
            const Icon = c.icon;
            const on = cat === c.key;
            return (
              <button key={c.key} title={c.key} onClick={() => setCat(on ? null : c.key)}
                className={`shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[12px] font-black border ${on ? 'bg-brand text-white border-brand' : 'bg-white border-border-custom text-text2'}`}>
                <Icon size={14} /> <span className="hidden xl:inline">{c.key}</span> <span className="tabular-nums opacity-70">{counts[c.key]}</span>
              </button>
            );
          })}
        </div>
        <div title="Cost of one pack of each" className="shrink-0 pb-1 text-[13px] font-black text-brand tabular-nums flex items-center gap-1"><Package size={14} /> {rs(kitCost)}</div>
        {canEdit && (
          <button onClick={() => setEditing({ ...EMPTY, cat: cat || 'Deworm' })} title="Add medicine"
            className="shrink-0 mb-1 flex items-center gap-1 bg-brand text-white rounded-md px-2.5 py-1.5 text-[12px] font-black"><Plus size={14} /> Add</button>
        )}
      </div>

      {/* Phone / tablet: cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3 items-start lg:hidden">
        {list.map(m => <MedicineCard key={m.id ?? m.name} m={m} {...props} />)}
      </div>

      {/* Desktop: rows */}
      <div className="hidden lg:block bg-white rounded-radius-custom-lg border border-border-custom card-shadow overflow-hidden">
        <table className="w-full text-left">
          <thead>
            <tr className="text-[10px] font-bold text-text3 uppercase tracking-wide bg-surface2/50">
              <th className="pl-3 py-2" /><th className="py-2 pr-3">Medicine</th><th className="py-2 pr-3">Dose</th><th className="py-2 pr-3">When</th>
              <th className="py-2 pr-3">How</th><th className="py-2 pr-3"><MilkOff size={12} /></th>
              <th className="py-2 pr-3 text-right">Pack</th><th className="py-2 pr-3 text-right">₹/cow</th><th />
            </tr>
          </thead>
          <tbody>{list.map(m => <MedicineRow key={m.id ?? m.name} m={m} {...props} />)}</tbody>
        </table>
      </div>

      <div className="flex items-center gap-1.5 text-[11px] text-text3">
        <Stethoscope size={12} /> ~400 kg cow · approx ₹ · confirm with the vet
      </div>

      {info && <InfoModal m={info} onClose={() => setInfo(null)} />}
      {editing && <EditModal med={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </div>
  );
}
