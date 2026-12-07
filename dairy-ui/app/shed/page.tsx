'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Cctv, Camera, ChevronLeft, ChevronRight, Wifi, WifiOff, AlertTriangle, Check, Scale, Settings2, X, Copy, Trash2, RefreshCw, Loader2, Plus, ChartColumn, ListChecks, Stethoscope, HeartPulse } from 'lucide-react';
import VetTab from './VetTab';
import SickBayTab from './SickBayTab';
import AppLayout from '@/components/AppLayout';
import api from '@/lib/api';
import { useNotification } from '@/components/NotificationContext';

interface Snapshot { id: number; cameraId: number; takenAt: string; imageUrl: string; kind: string; quality: string; brightness?: number; sharpness?: number; }
interface CameraRow {
  id: number; deviceId: number; name: string; kind?: string; status?: string; lastError?: string | null;
  lastSnapshotAt?: string | null; sending: boolean; latest?: Snapshot | null;
  photosToday: number; usableToday: number; expectedToday: number;
  role?: 'SHED' | 'STORE'; bagCount?: number | null; bagCountAt?: string | null;
}
interface DeviceRow { id: number; name: string; lastSeenAt?: string | null; online: boolean; agentVersion?: string; captureRequested: boolean; }
interface Alert { id: number; type: string; severity: 'INFO' | 'WARNING' | 'CRITICAL'; message: string; firstSeenAt: string; lastSeenAt: string; repeatCount: number; acknowledgedAt?: string | null; resolvedAt?: string | null; }
interface FeedSummary { offeredKg: number; leftoverKg: number; entries: number; leftoverPct: number | null; }
interface Overview { serverTime: string; snapshotMinutes: number; devices: DeviceRow[]; cameras: CameraRow[]; alerts: Alert[]; feedToday: FeedSummary; }
interface Weighing { id: number; weighedAt: string; kind: 'OFFERED' | 'LEFTOVER'; feedName: string; stallNo?: number | null; grossKg: number; tareKg: number; netKg: number; source: string; }

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const time = (s?: string | null) => s ? new Date(s).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—';
const kg = (n: number) => `${+(n || 0).toFixed(1)} kg`;

function ago(s: string | null | undefined, now: number) {
  if (!s) return 'never';
  const m = Math.round((now - new Date(s).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 24) return `${Math.floor(m / 60)} h ${m % 60} min ago`;
  return new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

const QUALITY: Record<string, string> = { OK: 'bg-green-100 text-green-800', DARK: 'bg-slate-800 text-white', BLURRED: 'bg-amber-100 text-amber-800' };
const SEVERITY: Record<string, string> = { CRITICAL: 'border-red-300 bg-red-50 text-red-800', WARNING: 'border-amber-300 bg-amber-50 text-amber-800', INFO: 'border-sky-200 bg-sky-50 text-sky-800' };

function Tile({ icon, label, value, sub, tone }: { icon: React.ReactNode; label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: 'good' | 'bad' | 'warn' }) {
  const ring = tone === 'good' ? 'text-brand' : tone === 'bad' ? 'text-danger' : tone === 'warn' ? 'text-warn' : 'text-text';
  return (
    <div className="bg-white rounded-radius-custom-lg p-3 border border-border-custom card-shadow min-w-0">
      <div className="flex items-center gap-1.5 text-[11px] font-bold text-text3 uppercase tracking-wide">{icon}{label}</div>
      <div className={`text-xl sm:text-2xl font-black mt-1 tabular-nums ${ring}`}>{value}</div>
      {sub && <div className="text-[11px] text-text3 mt-0.5 truncate">{sub}</div>}
    </div>
  );
}

/** A bar of usable / blurred-or-dark / missing photos today, against what the camera should have sent. */
function CoverageBar({ c }: { c: CameraRow }) {
  const exp = Math.max(c.expectedToday, c.photosToday, 1);
  const ok = (c.usableToday / exp) * 100;
  const bad = ((c.photosToday - c.usableToday) / exp) * 100;
  return (
    <div title={`${c.usableToday} usable, ${c.photosToday - c.usableToday} dark/blurred, ${Math.max(0, exp - c.photosToday)} missing`}>
      <div className="flex h-2 rounded-full overflow-hidden bg-red-100">
        <div className="bg-green-400" style={{ width: `${ok}%` }} />
        <div className="bg-slate-400" style={{ width: `${bad}%` }} />
      </div>
      <div className="flex justify-between text-[10px] text-text3 mt-0.5 tabular-nums">
        <span>{c.usableToday}/{exp} usable today</span><span>{Math.round(ok)}%</span>
      </div>
    </div>
  );
}

function CameraCard({ cam, device, now, day, refresh, onOpen, onCapture, onLive, onDeleted, onStats }: {
  cam: CameraRow; device?: DeviceRow; now: number; day: string; refresh: number;
  onOpen: (s: Snapshot, list: Snapshot[]) => void; onCapture: (deviceId: number) => void; onLive: (c: CameraRow) => void;
  onDeleted: () => void; onStats: (c: CameraRow) => void;
}) {
  const { ask } = useNotification();
  const [strip, setStrip] = useState<Snapshot[]>([]);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    api.get(`/shed/snapshots?cameraId=${cam.id}&date=${day}`).then(r => setStrip(r.data)).catch(() => setStrip([]));
  }, [cam.id, day, cam.lastSnapshotAt, refresh]);

  const deleteDay = async () => {
    const label = new Date(day + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    if (!(await ask(`Delete all ${strip.length} photos from ${cam.name} on ${label}?`, 'danger'))) return;
    setDeleting(true);
    await api.delete(`/shed/snapshots?cameraId=${cam.id}&date=${day}`).catch(() => {});
    setDeleting(false);
    onDeleted();
  };
  const latest = cam.latest;
  const waiting = device?.captureRequested;

  return (
    <div className="bg-white rounded-radius-custom-lg border border-border-custom card-shadow overflow-hidden">
      <div className="relative bg-slate-900 aspect-video">
        {latest ? (
          <button className="w-full h-full" onClick={() => onOpen(latest, strip.length ? strip : [latest])}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={latest.imageUrl} alt={cam.name} className="w-full h-full object-contain" />
          </button>
        ) : (
          <div className="w-full h-full flex items-center justify-center text-slate-400"><Camera size={40} /></div>
        )}
        <div className="absolute top-2 left-2 flex gap-1.5">
          <span className={`px-2 py-0.5 rounded-full text-[11px] font-black ${cam.sending ? 'bg-green-500 text-white' : 'bg-red-500 text-white'}`}>
            {cam.sending ? '● ON' : '● OFF'}
          </span>
          {latest && <span className={`px-2 py-0.5 rounded-full text-[11px] font-black ${QUALITY[latest.quality] || QUALITY.OK}`}>{latest.quality}</span>}
        </div>
        <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/60 text-white text-[12px] font-bold tabular-nums">
          {latest ? `${time(latest.takenAt)} · ${ago(latest.takenAt, now)}` : 'no photo yet'}
        </div>
        <button
          onClick={() => onLive(cam)}
          disabled={!device?.online}
          className="absolute top-2 right-2 flex items-center gap-1 px-2.5 py-1 rounded-md bg-red-600 text-white text-[12px] font-black disabled:opacity-40"
          title={device?.online ? 'Watch live' : 'Farm computer offline'}
        >
          <span className="w-2 h-2 rounded-full bg-white" /> Live
        </button>
        <button
          onClick={() => onCapture(cam.deviceId)}
          disabled={!device?.online || waiting}
          className="absolute bottom-2 right-2 flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/90 text-[12px] font-black text-text disabled:opacity-50"
          title={device?.online ? 'Take photo now' : 'Farm computer offline'}
        >
          {waiting ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />} {waiting ? 'Asked…' : 'Now'}
        </button>
      </div>
      <div className="p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="font-black text-[14px] text-text truncate">{cam.name}</div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-text3 uppercase font-bold">{cam.kind}</span>
            {cam.role === 'STORE' ? (
              <button onClick={() => onStats(cam)} disabled={!cam.latest}
                className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-500 text-white text-[12px] font-black disabled:opacity-40" title="Feed bags in the store room">
                📦 {cam.bagCount ?? '—'} bags
              </button>
            ) : (
              <button onClick={() => onStats(cam)} disabled={!cam.latest}
                className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-brand text-white text-[12px] font-black disabled:opacity-40" title="Count cows in the last photo">
                <ChartColumn size={13} /> Stats
              </button>
            )}
          </div>
        </div>
        {cam.status === 'ERROR' && cam.lastError && (
          <div className="text-[11px] text-danger font-bold truncate" title={cam.lastError}>⚠ {cam.lastError}</div>
        )}
        <CoverageBar c={cam} />
        {strip.length > 0 && (
          <div className="flex items-center justify-between text-[11px] font-bold text-text3">
            <span className="tabular-nums">{strip.length} photos</span>
            <button onClick={deleteDay} disabled={deleting} className="flex items-center gap-1 hover:text-danger disabled:opacity-40" title="Delete all photos from this day">
              {deleting ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />} Delete day
            </button>
          </div>
        )}
        {strip.length > 0 && (
          <div className="flex gap-1 overflow-x-auto pb-1">
            {[...strip].reverse().map(s => (
              <button key={s.id} onClick={() => onOpen(s, strip)} className="shrink-0 relative" title={`${time(s.takenAt)} ${s.quality}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.imageUrl} alt="" loading="lazy" className={`h-12 w-20 object-cover rounded ${s.quality !== 'OK' ? 'opacity-40' : ''}`} />
                <span className="absolute bottom-0 left-0 right-0 text-[9px] font-bold text-white bg-black/50 text-center tabular-nums">{time(s.takenAt)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Viewer({ list: initial, start, onClose, onDeleted }: { list: Snapshot[]; start: Snapshot; onClose: () => void; onDeleted: () => void }) {
  const { ask, showToast } = useNotification();
  const [list, setList] = useState(initial);
  const [i, setI] = useState(() => Math.max(0, initial.findIndex(s => s.id === start.id)));
  const [busy, setBusy] = useState(false);
  const s = list[i] || start;
  const remove = async () => {
    if (!(await ask('Delete this photo?', 'danger'))) return;
    setBusy(true);
    try {
      await api.delete(`/shed/snapshots/${s.id}`);
      const next = list.filter(x => x.id !== s.id);
      onDeleted();
      if (next.length === 0) { onClose(); return; }
      setList(next);
      setI(x => Math.min(x, next.length - 1));
    } catch { showToast('Could not delete the photo', 'error'); } finally { setBusy(false); }
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') setI(x => Math.max(0, x - 1));
      if (e.key === 'ArrowRight') setI(x => Math.min(list.length - 1, x + 1));
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [list.length, onClose]);
  return (
    <div className="fixed inset-0 z-[2100] bg-black/90 flex flex-col" onClick={onClose}>
      <div className="flex items-center justify-between p-3 text-white" onClick={e => e.stopPropagation()}>
        <div className="font-black tabular-nums">{new Date(s.takenAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
          <span className={`ml-2 px-2 py-0.5 rounded-full text-[11px] ${QUALITY[s.quality] || QUALITY.OK}`}>{s.quality}</span>
          <span className="ml-2 text-[11px] text-white/60">{s.kind.toLowerCase()}</span>
        </div>
        <div className="flex items-center gap-4">
          <button onClick={remove} disabled={busy} className="flex items-center gap-1 text-[12px] font-bold text-white/80 hover:text-red-400 disabled:opacity-40" title="Delete this photo">
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />} Delete
          </button>
          <button onClick={onClose}><X /></button>
        </div>
      </div>
      <div className="flex-1 flex items-center justify-center gap-2 px-2 min-h-0" onClick={e => e.stopPropagation()}>
        <button className="text-white disabled:opacity-20" disabled={i === 0} onClick={() => setI(i - 1)}><ChevronLeft size={36} /></button>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={s.imageUrl} alt="" className="max-h-full max-w-full object-contain" />
        <button className="text-white disabled:opacity-20" disabled={i >= list.length - 1} onClick={() => setI(i + 1)}><ChevronRight size={36} /></button>
      </div>
      <div className="text-center text-white/50 text-[12px] p-2 tabular-nums">{i + 1} / {list.length}</div>
    </div>
  );
}

type Breed = string;
/** The farm's own breeds come first in the picker; the server sends the full list. */
const FARM_BREEDS: Breed[] = ['HF', 'Jersey', 'Gir', 'Buffalo'];
type Style = { border: string; bg: string; dot: string };
/** Box and tile colour per breed; grey for a cow the camera isn't sure of. */
const BREED_STYLE: Record<string, Style> = {
  HF: { border: 'border-sky-400', bg: 'bg-sky-500', dot: 'bg-sky-400' },
  Jersey: { border: 'border-amber-400', bg: 'bg-amber-500', dot: 'bg-amber-400' },
  Gir: { border: 'border-rose-500', bg: 'bg-rose-600', dot: 'bg-rose-500' },
  Buffalo: { border: 'border-violet-400', bg: 'bg-violet-500', dot: 'bg-violet-400' },
  none: { border: 'border-gray-400', bg: 'bg-gray-500', dot: 'bg-gray-400' },
};
const OTHER_STYLE: Style = { border: 'border-teal-400', bg: 'bg-teal-600', dot: 'bg-teal-400' };
const styleOf = (b?: string | null): Style => (b ? BREED_STYLE[b] || OTHER_STYLE : BREED_STYLE.none);
/** COLOUR: coat settled it · TAUGHT: matched cows staff named · GUESS: picture model, ≥60% sure · UNSURE: under 60%, no breed given · STAFF: named by staff · PARTIAL: cut off at the edge */
type BreedBy = 'COLOUR' | 'TAUGHT' | 'GUESS' | 'UNSURE' | 'STAFF' | 'PARTIAL';
interface CowBox { x: number; y: number; w: number; h: number; score: number; label: string; breed?: Breed | null; breedScore?: number | null; coat?: string | null; breedBy?: BreedBy | null; posture?: 'STANDING' | 'LYING' | null; postureScore?: number | null; }
interface Stats {
  available: boolean; breedAvailable?: boolean; snapshot: (Snapshot & { countMs?: number | null }) | null; cowCount?: number | null;
  detections?: CowBox[]; trusted?: boolean; ageMinutes?: number;
  breeds?: Breed[]; breedCounts?: Record<Breed, number>; unnamed?: number; herdBreeds?: Record<Breed, number>; taughtCount?: number;
  postureCounts?: { STANDING: number; LYING: number; UNSURE: number };
}
/** What a box says: its breed and sureness, or why there is none. */
const boxLabel = (b: CowBox) => b.breed
  ? `${b.breed}${b.breedBy === 'STAFF' ? ' ✓' : b.breedScore != null && b.breedBy !== 'COLOUR' ? ` ${Math.round(b.breedScore * 100)}%` : ''}`
  : b.breedBy === 'PARTIAL' ? 'Cut off' : 'Not sure';
/** Standing / lying mark on a box; "?" when the camera isn't 60% sure. */
const postureMark = (b: CowBox) => b.breedBy === 'PARTIAL' ? '' : b.posture === 'STANDING' ? ' · 🧍 Standing' : b.posture === 'LYING' ? ' · 🛌 Lying' : ' · posture ?';

/** Cow count and breed mix on the camera's last photo, each cow outlined; tap a cow to name its breed. */
function StatsModal({ cam, onClose }: { cam: CameraRow; onClose: () => void }) {
  const { showToast } = useNotification();
  const [data, setData] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  const [picking, setPicking] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const load = useCallback(() => {
    setError('');
    setData(null);
    setPicking(null);
    api.get(`/shed/cameras/${cam.id}/stats`).then(r => setData(r.data))
      .catch(e => setError(e.response?.data?.message || 'Could not count the cows'));
  }, [cam.id]);
  useEffect(() => { load(); }, [load]);

  const s = data?.snapshot;
  const boxes = data?.detections || [];
  const avg = boxes.length ? Math.round((boxes.reduce((a, b) => a + b.score, 0) / boxes.length) * 100) : null;
  const herd = data?.herdBreeds;
  const herdTotal = herd ? Object.values(herd).reduce((a, b) => a + b, 0) : 0;
  const allBreeds: Breed[] = data?.breeds?.length ? data.breeds : FARM_BREEDS;
  /** Picker: the farm's breeds first, then the rest. */
  const pickList = [...FARM_BREEDS, ...allBreeds.filter(b => !FARM_BREEDS.includes(b))];

  const teach = async (index: number, breed: Breed) => {
    if (!s) return;
    setSaving(true);
    try {
      const r = await api.post(`/shed/snapshots/${s.id}/boxes/${index}/breed`, { breed });
      setData(r.data);
      setPicking(null);
      showToast(`Cow ${index + 1} saved as ${breed}`);
    } catch (e: any) {
      showToast(e.response?.data?.message || 'Could not save the breed', 'error');
    } finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-[2100] bg-black flex flex-col" onClick={onClose}>
      <div className="flex items-center gap-3 p-3 text-white" onClick={e => e.stopPropagation()}>
        <ChartColumn size={18} />
        <span className="font-black truncate">{cam.name}</span>
        <button onClick={load} className="ml-auto text-white/70 hover:text-white" title="Count again"><RefreshCw size={16} /></button>
        <button onClick={onClose}><X /></button>
      </div>
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3 px-3 pb-3 overflow-y-auto lg:overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="shrink-0 lg:shrink lg:flex-1 lg:min-h-0 min-w-0 w-full flex items-center justify-center overflow-hidden">
          {!data && !error && <div className="flex items-center gap-2 text-white/70"><Loader2 className="animate-spin" /> Counting…</div>}
          {error && <div className="text-red-300 font-bold">{error}</div>}
          {data && !s && <div className="text-white/70">No photo yet</div>}
          {s && (
            <div className="relative max-w-full">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.imageUrl} alt="" className="block max-h-[60vh] lg:max-h-[80vh] max-w-full w-auto h-auto" />
              {boxes.map((b, i) => {
                const st = styleOf(b.breed);
                return (
                  <div key={i} role="button" title="Tap to name the breed"
                    onClick={() => data?.breedAvailable && setPicking(picking === i ? null : i)}
                    className={`absolute border-[3px] rounded-sm cursor-pointer ${st.border} ${picking === i ? 'ring-4 ring-white/70' : ''}`}
                    style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}>
                    <span className={`absolute left-[-3px] top-0 -translate-y-full px-1.5 rounded-t text-[11px] font-black text-white tabular-nums whitespace-nowrap ${st.bg}`}>
                      {i + 1} · {boxLabel(b)}{postureMark(b)}
                    </span>
                    {picking === i && (
                      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 w-max grid grid-cols-3 gap-1.5 p-2 rounded-xl bg-black/90 shadow-xl"
                        onClick={e => e.stopPropagation()}>
                        {pickList.map(br => (
                          <button key={br} disabled={saving} onClick={() => teach(i, br)}
                            className={`px-3 py-2 rounded-lg text-[13px] font-black text-white disabled:opacity-50 ${styleOf(br).bg} ${b.breed === br ? 'ring-2 ring-white' : ''}`}>
                            {br}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
        {s && (
          <div className="lg:w-64 shrink-0 grid grid-cols-3 lg:grid-cols-1 gap-2 content-start">
            <div className="rounded-xl bg-white/10 p-3 text-white col-span-3 lg:col-span-1">
              <div className="text-[11px] font-bold uppercase text-white/60">Cows seen</div>
              <div className="flex items-baseline gap-2">
                <div className="text-5xl font-black tabular-nums">{data?.cowCount ?? '—'}</div>
                {herdTotal > 0 && <div className="text-[13px] font-bold text-white/60 tabular-nums">/ {herdTotal} in herd</div>}
              </div>
              {!data?.trusted && (
                <div className="mt-1 text-[12px] font-bold text-amber-300">⚠ Photo is {s.quality.toLowerCase()} — count not reliable</div>
              )}
            </div>
            {data?.breedAvailable && data.postureCounts && (
              <div className="rounded-xl bg-white/10 p-3 text-white col-span-3 lg:col-span-1">
                <div className="text-[11px] font-bold uppercase text-white/60">Posture</div>
                <div className="mt-1 grid grid-cols-3 gap-1.5 text-center">
                  {([['STANDING', '🧍', 'Standing'], ['LYING', '🛌', 'Lying'], ['UNSURE', '❔', 'Not sure']] as const).map(([k, icon, name]) => (
                    <div key={k} className={`rounded-lg py-1.5 ${k === 'UNSURE' ? 'bg-white/5 text-white/60' : 'bg-white/10'}`}>
                      <div className="text-[16px] leading-none">{icon}</div>
                      <div className="text-2xl font-black tabular-nums">{data.postureCounts![k]}</div>
                      <div className="text-[10px] font-bold uppercase text-white/60">{name}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {data?.breedAvailable && data.breedCounts && (
              <div className="rounded-xl bg-white/10 p-3 text-white col-span-3 lg:col-span-1">
                <div className="flex text-[11px] font-bold uppercase text-white/60">
                  <span>Breed</span><span className="ml-auto w-10 text-right">Seen</span><span className="w-10 text-right">Herd</span>
                </div>
                {allBreeds.map(br => {
                  const seen = data.breedCounts![br] || 0, inHerd = herd?.[br] || 0;
                  if (!seen && !inHerd) return null;
                  const max = Math.max(1, ...allBreeds.map(x => Math.max(data.breedCounts![x] || 0, herd?.[x] || 0)));
                  return (
                    <div key={br} className="mt-1.5">
                      <div className="flex items-center text-[13px] font-black tabular-nums">
                        <span className={`w-2.5 h-2.5 rounded-full mr-1.5 ${styleOf(br).dot}`} />{br}
                        <span className="ml-auto w-10 text-right text-lg">{seen}</span>
                        <span className="w-10 text-right text-white/60">{inHerd}</span>
                      </div>
                      <div className="relative h-1.5 rounded bg-white/10 mt-0.5">
                        <div className="absolute inset-y-0 left-0 rounded bg-white/25" style={{ width: `${(inHerd / max) * 100}%` }} />
                        <div className={`absolute inset-y-0 left-0 rounded ${styleOf(br).dot}`} style={{ width: `${(seen / max) * 100}%` }} />
                      </div>
                    </div>
                  );
                })}
                {(data.unnamed || 0) > 0 && (
                  <div className="mt-1.5 flex items-center text-[13px] font-black tabular-nums text-white/70">
                    <span className="w-2.5 h-2.5 rounded-full mr-1.5 bg-gray-400" />Not sure<span className="ml-auto w-10 text-right text-lg">{data.unnamed}</span><span className="w-10" />
                  </div>
                )}
                {(herd?.Other || 0) > 0 && (
                  <div className="mt-1.5 flex items-center text-[13px] font-black tabular-nums text-white/60">
                    <span className="w-2.5 h-2.5 rounded-full mr-1.5 bg-white/30" />Other<span className="ml-auto w-10" /><span className="w-10 text-right">{herd!.Other}</span>
                  </div>
                )}
                <div className="mt-2 text-[11px] text-white/50">👆 Tap a cow to name it · {data.taughtCount || 0} named</div>
              </div>
            )}
            <div className="rounded-xl bg-white/10 p-3 text-white">
              <div className="text-[11px] font-bold uppercase text-white/60">Photo</div>
              <div className="font-black tabular-nums">{time(s.takenAt)}</div>
              <div className="text-[11px] text-white/60">{data?.ageMinutes != null ? (data.ageMinutes < 1 ? 'just now' : `${data.ageMinutes} min ago`) : ''}</div>
            </div>
            <div className="rounded-xl bg-white/10 p-3 text-white">
              <div className="text-[11px] font-bold uppercase text-white/60">Sureness</div>
              <div className="font-black tabular-nums">{avg != null ? `${avg}%` : '—'}</div>
              <div className="text-[11px] text-white/60">average</div>
            </div>
            <div className="rounded-xl bg-white/10 p-3 text-white">
              <div className="text-[11px] font-bold uppercase text-white/60">Counted in</div>
              <div className="font-black tabular-nums">{s.countMs != null ? `${s.countMs} ms` : '—'}</div>
              <div className="text-[11px] text-white/60">on the server</div>
            </div>
            {!data?.available && <div className="col-span-3 lg:col-span-1 text-[12px] text-amber-300 font-bold">Counting model not installed on the server</div>}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Live view relayed through the server as one MJPEG stream: frames appear as soon as the farm
 * computer sends them. A ticket from the API (which checks the sign-in) opens the stream once.
 */
function LiveViewer({ cam, onClose }: { cam: CameraRow; onClose: () => void }) {
  const [src, setSrc] = useState<string | null>(null);
  const [maxMs, setMaxMs] = useState(5 * 60 * 1000);
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(() => Date.now());
  const [paused, setPaused] = useState(false);

  const open = useCallback(() => {
    setLoaded(false);
    setFailed(false);
    setPaused(false);
    setSrc(null);
    api.get(`/shed/cameras/${cam.id}/live-ticket`)
      .then(r => {
        setMaxMs((r.data.maxSeconds || 300) * 1000);
        setStartedAt(Date.now());
        setSrc(`/api/shed/stream/${r.data.ticket}`);
      })
      .catch(() => setFailed(true));
  }, [cam.id]);

  useEffect(() => { open(); }, [open]);
  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // The server ends a stream after maxMs to save the farm's data; offer to carry on.
  useEffect(() => {
    if (src && !paused && tick - startedAt > maxMs) { setPaused(true); setSrc(null); }
  }, [tick, startedAt, maxMs, src, paused]);
  // Tell the farm computer to stop at once when the viewer closes.
  useEffect(() => () => { api.delete(`/shed/cameras/${cam.id}/live`).catch(() => {}); }, [cam.id]);

  const waited = tick - startedAt;
  const left = Math.max(0, Math.round((maxMs - waited) / 1000));
  const state = paused ? 'PAUSED' : failed ? 'NO PICTURE' : loaded ? '● LIVE' : waited < 10000 ? 'CONNECTING' : 'NO PICTURE';

  return (
    <div className="fixed inset-0 z-[2100] bg-black flex flex-col">
      <div className="flex items-center gap-2 p-3 text-white">
        <span className={`px-2 py-0.5 rounded-full text-[11px] font-black ${state === '● LIVE' ? 'bg-red-600 animate-pulse' : state === 'PAUSED' ? 'bg-slate-600' : 'bg-amber-500'}`}>{state}</span>
        <span className="font-black truncate">{cam.name}</span>
        <span className="ml-auto text-[11px] text-white/60 tabular-nums">{!paused && `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`}</span>
        <button onClick={onClose} className="ml-2"><X /></button>
      </div>
      <div className="flex-1 flex items-center justify-center min-h-0 relative">
        {src && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="live" onLoad={() => setLoaded(true)} onError={() => setFailed(true)}
            className={`max-h-full max-w-full object-contain ${loaded ? '' : 'hidden'}`} />
        )}
        {!loaded && !paused && (
          <div className="flex flex-col items-center gap-2 text-white/70">
            {state === 'CONNECTING' ? <Loader2 className="animate-spin" size={32} /> : <WifiOff size={32} />}
            <span className="text-[12px]">{state === 'CONNECTING' ? 'Waking the farm computer…' : 'No picture from the camera — check it is on and connected'}</span>
            {state !== 'CONNECTING' && <button onClick={open} className="mt-2 px-3 py-1.5 rounded-md bg-white text-text text-[12px] font-black">Try again</button>}
          </div>
        )}
        {paused && (
          <button onClick={open} className="absolute px-4 py-2 rounded-lg bg-white text-text font-black text-[14px]">Keep watching</button>
        )}
      </div>
    </div>
  );
}

function FeedCard({ summary, onChange }: { summary: FeedSummary; onChange: () => void }) {
  const [kind, setKind] = useState<'OFFERED' | 'LEFTOVER'>('OFFERED');
  const [feedName, setFeedName] = useState('');
  const [gross, setGross] = useState('');
  const [tare, setTare] = useState(() => (typeof window !== 'undefined' && localStorage.getItem('shed_basin_kg')) || '');
  const [stall, setStall] = useState('');
  const [feeds, setFeeds] = useState<string[]>([]);
  const [items, setItems] = useState<Weighing[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api.get('/shed/feed-weighings').then(r => setItems(r.data.items)).catch(() => setItems([]));
  }, []);
  useEffect(() => {
    load();
    api.get('/feeds').then(r => setFeeds((r.data as { feed: { feedName: string } }[]).map(f => f.feed?.feedName).filter(Boolean))).catch(() => {});
  }, [load]);

  const net = (parseFloat(gross) || 0) - (parseFloat(tare) || 0);
  const save = async () => {
    setError('');
    setSaving(true);
    try {
      await api.post('/shed/feed-weighings', {
        kind, feedName, grossKg: parseFloat(gross), tareKg: parseFloat(tare) || 0, stallNo: stall ? parseInt(stall, 10) : null,
      });
      if (tare) localStorage.setItem('shed_basin_kg', tare);
      setGross('');
      setStall('');
      load();
      onChange();
    } catch (e: any) {
      setError(e.response?.data?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };
  const remove = async (id: number) => {
    await api.delete(`/shed/feed-weighings/${id}`).catch(() => {});
    load();
    onChange();
  };

  const offered = summary.offeredKg, left = summary.leftoverKg;
  const pct = summary.leftoverPct;
  // 5-10% left over usually means the cows had enough; near 0 they may want more; a lot is waste.
  const tone = pct == null ? 'text-text3' : pct < 3 ? 'text-danger' : pct <= 12 ? 'text-brand' : 'text-warn';

  return (
    <div className="bg-white rounded-radius-custom-lg border border-border-custom card-shadow p-3 sm:p-4 space-y-3">
      <div className="flex items-center gap-2 font-black text-[14px] text-text"><Scale size={16} className="text-brand" /> Feed weighed today</div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-surface2 p-2"><div className="text-[10px] font-bold text-text3 uppercase">Given</div><div className="font-black text-lg tabular-nums">{kg(offered)}</div></div>
        <div className="rounded-lg bg-surface2 p-2"><div className="text-[10px] font-bold text-text3 uppercase">Left over</div><div className="font-black text-lg tabular-nums">{kg(left)}</div></div>
        <div className="rounded-lg bg-surface2 p-2" title="5–10% left over usually means enough feed"><div className="text-[10px] font-bold text-text3 uppercase">Left %</div><div className={`font-black text-lg tabular-nums ${tone}`}>{pct == null ? (offered > 0 ? 'not weighed' : '—') : `${pct}%`}</div></div>
      </div>
      {offered > 0 && pct != null && (
        <div className="relative h-2 rounded-full bg-surface2 overflow-hidden" title="Green band: 5–10% left over">
          <div className="absolute inset-y-0 bg-green-200" style={{ left: '5%', width: '5%' }} />
          <div className="absolute inset-y-0 left-0 bg-orange-400 rounded-full" style={{ width: `${Math.min(100, (left / offered) * 100)}%` }} />
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
        <div className="col-span-2 flex rounded-md border border-border-custom overflow-hidden text-[12px] font-black">
          {(['OFFERED', 'LEFTOVER'] as const).map(k => (
            <button key={k} onClick={() => setKind(k)} className={`flex-1 py-2 ${kind === k ? 'bg-brand text-white' : 'bg-white text-text2'}`}>
              {k === 'OFFERED' ? 'Given' : 'Left over'}
            </button>
          ))}
        </div>
        <input list="shed-feeds" value={feedName} onChange={e => setFeedName(e.target.value)} placeholder="Feed"
          className="col-span-2 border border-border-custom rounded-md px-2 py-2 text-[13px]" />
        <datalist id="shed-feeds">{feeds.map(f => <option key={f} value={f} />)}</datalist>
        <input type="number" inputMode="decimal" value={gross} onChange={e => setGross(e.target.value)} placeholder="Scale kg"
          className="border border-border-custom rounded-md px-2 py-2 text-[13px]" />
        <input type="number" inputMode="decimal" value={tare} onChange={e => setTare(e.target.value)} placeholder="Basin kg"
          className="border border-border-custom rounded-md px-2 py-2 text-[13px]" />
        <input type="number" inputMode="numeric" value={stall} onChange={e => setStall(e.target.value)} placeholder="Stall #"
          className="border border-border-custom rounded-md px-2 py-2 text-[13px]" />
        <button onClick={save} disabled={saving || !feedName || !gross}
          className="sm:col-span-1 flex items-center justify-center gap-1 bg-brand text-white rounded-md py-2 text-[13px] font-black disabled:opacity-40">
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} {net > 0 ? kg(net) : 'Save'}
        </button>
      </div>
      {error && <div className="text-[12px] text-danger font-bold">{error}</div>}

      {items.length > 0 && (
        <div className="divide-y divide-border-custom text-[12px]">
          {items.map(w => (
            <div key={w.id} className="flex items-center gap-2 py-1.5">
              <span className="w-12 text-text3 tabular-nums">{time(w.weighedAt)}</span>
              <span className={`px-1.5 rounded text-[10px] font-black ${w.kind === 'OFFERED' ? 'bg-green-100 text-green-800' : 'bg-orange-100 text-orange-800'}`}>{w.kind === 'OFFERED' ? 'GIVEN' : 'LEFT'}</span>
              <span className="flex-1 font-bold text-text truncate">{w.feedName}{w.stallNo ? ` · stall ${w.stallNo}` : ''}</span>
              <span className="font-black tabular-nums">{kg(w.netKg)}</span>
              {w.source === 'SCALE' ? <span className="text-[10px] text-text3">scale</span> :
                <button onClick={() => remove(w.id)} className="text-text3 hover:text-danger"><Trash2 size={13} /></button>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface BagChange { id: number; changedAt: string; confirmedAt?: string | null; fromCount: number | null; toCount: number; delta: number | null; imageUrl?: string | null; beforeImageUrl?: string | null; }
interface StoreData {
  available: boolean; bagCount: number | null; bagCountAt?: string | null; pending: number | null;
  snapshot: (Snapshot & { bagCount?: number | null; bagSkip?: string | null }) | null; detections: CowBox[]; history: BagChange[];
}
const SKIP_TEXT: Record<string, string> = { DARK: 'too dark', BLURRED: 'blurred', PERSON: 'someone in the way' };
const dayTime = (s?: string | null) => s ? new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

/** Store room camera: feed bags counted every hour; each confirmed change goes to History. */
function StoreModal({ cam, onClose }: { cam: CameraRow; onClose: () => void }) {
  const [data, setData] = useState<StoreData | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'now' | 'history'>('now');
  const [photo, setPhoto] = useState<string | null>(null);
  const load = useCallback(() => {
    setError('');
    api.get(`/shed/cameras/${cam.id}/store`).then(r => setData(r.data))
      .catch(e => setError(e.response?.data?.message || 'Could not load the store room'));
  }, [cam.id]);
  useEffect(() => { load(); }, [load]);

  const s = data?.snapshot;
  const boxes = data?.detections || [];
  const history = data?.history || [];
  const inToday = history.filter(h => (h.delta ?? 0) > 0 && new Date(h.changedAt).toDateString() === new Date().toDateString()).reduce((a, h) => a + (h.delta || 0), 0);
  const outToday = history.filter(h => (h.delta ?? 0) < 0 && new Date(h.changedAt).toDateString() === new Date().toDateString()).reduce((a, h) => a - (h.delta || 0), 0);

  return (
    <div className="fixed inset-0 z-[2100] bg-black flex flex-col" onClick={onClose}>
      <div className="flex items-center gap-3 p-3 text-white" onClick={e => e.stopPropagation()}>
        <span className="text-[18px]">📦</span>
        <span className="font-black truncate">{cam.name}</span>
        <div className="ml-auto flex rounded-lg bg-white/10 p-0.5 text-[12px] font-black">
          {(['now', 'history'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)} className={`px-3 py-1 rounded-md ${tab === t ? 'bg-white text-black' : 'text-white/70'}`}>
              {t === 'now' ? 'Now' : `History${history.length ? ` (${history.length})` : ''}`}
            </button>
          ))}
        </div>
        <button onClick={load} className="text-white/70 hover:text-white" title="Reload"><RefreshCw size={16} /></button>
        <button onClick={onClose}><X /></button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-3" onClick={e => e.stopPropagation()}>
        {!data && !error && <div className="flex items-center gap-2 text-white/70"><Loader2 className="animate-spin" /> Loading…</div>}
        {error && <div className="text-red-300 font-bold">{error}</div>}
        {data && !data.available && <div className="text-amber-300 font-bold text-[13px] mb-2">Bag counting model not installed on the server</div>}

        {data && tab === 'now' && (
          <div className="flex flex-col lg:flex-row gap-3">
            <div className="flex-1 min-w-0 flex items-center justify-center">
              {s ? (
                <div className="relative max-w-full">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.imageUrl} alt="" className="block max-h-[60vh] lg:max-h-[78vh] max-w-full w-auto h-auto" />
                  {boxes.map((b, i) => (
                    <div key={i} className="absolute border-2 border-amber-400 rounded-sm"
                      style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}>
                      <span className="absolute left-[-2px] top-0 -translate-y-full px-1 rounded-t bg-amber-500 text-[10px] font-black text-white tabular-nums">{i + 1}</span>
                    </div>
                  ))}
                </div>
              ) : <div className="text-white/70">No photo yet</div>}
            </div>
            <div className="lg:w-64 shrink-0 grid grid-cols-2 lg:grid-cols-1 gap-2 content-start">
              <div className="rounded-xl bg-white/10 p-3 text-white col-span-2 lg:col-span-1">
                <div className="text-[11px] font-bold uppercase text-white/60">Bags in store</div>
                <div className="text-5xl font-black tabular-nums">{data.bagCount ?? '—'}</div>
                <div className="text-[11px] text-white/60">since {dayTime(data.bagCountAt)}</div>
                {data.pending != null && (
                  <div className="mt-1 text-[12px] font-bold text-amber-300">⏳ {data.pending} seen once – checking next photo</div>
                )}
              </div>
              <div className="rounded-xl bg-white/10 p-3 text-white">
                <div className="text-[11px] font-bold uppercase text-white/60">Today</div>
                <div className="font-black tabular-nums"><span className="text-green-300">+{inToday}</span> <span className="text-red-300">−{outToday}</span></div>
                <div className="text-[11px] text-white/60">in · out</div>
              </div>
              <div className="rounded-xl bg-white/10 p-3 text-white">
                <div className="text-[11px] font-bold uppercase text-white/60">Last photo</div>
                <div className="font-black tabular-nums">{s ? time(s.takenAt) : '—'}</div>
                <div className="text-[11px] text-white/60">
                  {s?.bagSkip ? `not counted: ${SKIP_TEXT[s.bagSkip] || s.bagSkip}` : s?.bagCount != null ? `${s.bagCount} bags seen` : 'every hour'}
                </div>
              </div>
            </div>
          </div>
        )}

        {data && tab === 'history' && (
          <div className="max-w-2xl mx-auto space-y-1.5">
            {history.length === 0 && <div className="text-white/60 text-center py-8">No changes yet</div>}
            {history.map(h => {
              const up = (h.delta ?? 0) > 0, start = h.fromCount == null;
              return (
                <div key={h.id} className="flex items-center gap-3 rounded-xl bg-white/10 px-3 py-2 text-white">
                  <div className={`w-14 shrink-0 text-center text-xl font-black tabular-nums ${start ? 'text-white/70' : up ? 'text-green-300' : 'text-red-300'}`}>
                    {start ? '▶' : `${up ? '+' : '−'}${Math.abs(h.delta || 0)}`}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-black tabular-nums text-[14px]">
                      {start ? `Start: ${h.toCount} bags` : <>{h.fromCount} → {h.toCount} bags</>}
                    </div>
                    <div className="text-[11px] text-white/60 tabular-nums">{dayTime(h.changedAt)}</div>
                  </div>
                  {h.beforeImageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={h.beforeImageUrl} alt="before" title="Before" onClick={() => setPhoto(h.beforeImageUrl!)}
                      className="w-14 h-10 object-cover rounded cursor-pointer opacity-70" />
                  )}
                  {h.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={h.imageUrl} alt="after" title="After" onClick={() => setPhoto(h.imageUrl!)}
                      className="w-14 h-10 object-cover rounded cursor-pointer" />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      {photo && (
        <div className="fixed inset-0 z-[2200] bg-black/90 flex items-center justify-center p-3" onClick={e => { e.stopPropagation(); setPhoto(null); }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo} alt="" className="max-h-full max-w-full" />
        </div>
      )}
    </div>
  );
}

/**
 * What the shed camera can work out on its own, one rule at a time (docs/Shed_Smart_Rules.md).
 * ON = built and running; HOLD = not built yet.
 */
const SMART_RULES: { n: number; icon: string; name: string; example: string; on: boolean }[] = [
  { n: 1, icon: '🐄', name: 'Cow count', example: '7 cows', on: true },
  { n: 2, icon: '🧬', name: 'Breed count', example: 'HF 2 · Jersey 1 · Not sure 1', on: true },
  { n: 3, icon: '❓', name: 'Missing / extra cow', example: '1 HF missing since 14:10', on: false },
  { n: 4, icon: '🔗', name: 'Stall check', example: 'Stall 3: wrong cow', on: false },
  { n: 5, icon: '🏷️', name: 'Which cow (tag)', example: 'Stall 2 = Tag 1043', on: false },
  { n: 6, icon: '🛏️', name: 'Standing / lying', example: '5 standing · 2 lying', on: true },
  { n: 7, icon: '🌾', name: 'Manger fill level', example: 'Empty · Low · Full', on: false },
  { n: 8, icon: '🪣', name: 'Feed supplied', example: '06:00 feed at 06:12', on: false },
  { n: 9, icon: '✅', name: 'Feed eaten', example: 'Eaten · Not eaten · Not given', on: false },
  { n: 10, icon: '⏱️', name: 'Eating time', example: 'Tag 1043: ~3 h', on: false },
  { n: 11, icon: '⏳', name: 'Empty-manger hours', example: 'Empty 2 h before 18:00', on: false },
  { n: 12, icon: '💧', name: 'Drinking', example: 'Tag 1043: 6 visits', on: false },
  { n: 13, icon: '⚠️', name: 'Lying long / not eating', example: 'Lying 5 h – please check', on: false },
  { n: 14, icon: '🧑‍🌾', name: 'Staff in shed', example: '05:50–06:30', on: false },
  { n: 15, icon: '📷', name: 'Camera dirty / blocked', example: 'Cam-1: clean lens', on: false },
  { n: 16, icon: '📡', name: 'Camera / internet offline', example: 'Offline 25 min', on: true },
  { n: 17, icon: '📋', name: 'Daily shed report', example: 'One card per day', on: false },
  { n: 18, icon: '📦', name: 'Store room feed bags', example: '42 bags · −3 at 09:00', on: true },
];

function RulesModal({ onClose }: { onClose: () => void }) {
  const on = SMART_RULES.filter(r => r.on).length;
  return (
    <div className="fixed inset-0 z-[2100] bg-black/40 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl p-4 space-y-3 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div className="font-black text-[15px] flex items-center gap-2"><ListChecks size={16} /> Camera smart rules</div>
          <button onClick={onClose}><X size={18} /></button>
        </div>
        <div>
          <div className="flex items-baseline gap-3 text-[13px] font-black tabular-nums">
            <span className="text-brand">{on} Enabled</span>
            <span className="text-text3">{SMART_RULES.length - on} Hold</span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-surface2 overflow-hidden">
            <div className="h-full bg-brand rounded-full" style={{ width: `${(on / SMART_RULES.length) * 100}%` }} />
          </div>
        </div>
        <div className="space-y-1.5">
          {SMART_RULES.map(r => (
            <div key={r.n} className={`flex items-center gap-2.5 rounded-lg border px-2.5 py-2 ${r.on ? 'border-brand/30 bg-brand/5' : 'border-border-custom'}`}>
              <span className="w-6 text-center text-[11px] font-black text-text3 tabular-nums">{r.n}</span>
              <span className="text-[18px] leading-none">{r.icon}</span>
              <div className="flex-1 min-w-0">
                <div className={`text-[13px] font-black truncate ${r.on ? 'text-text' : 'text-text2'}`}>{r.name}</div>
                <div className="text-[11px] text-text3 truncate">{r.example}</div>
              </div>
              {r.on
                ? <span className="shrink-0 px-2 py-0.5 rounded-full bg-brand text-white text-[11px] font-black">Enabled</span>
                : <span className="shrink-0 px-2 py-0.5 rounded-full bg-surface2 text-text3 text-[11px] font-black" title="Not implemented yet">Hold</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function SetupModal({ onClose, onChange, now }: { onClose: () => void; onChange: () => void; now: number }) {
  const { ask } = useNotification();
  const [devices, setDevices] = useState<(DeviceRow & { lastIp?: string })[]>([]);
  const [name, setName] = useState('Farm laptop');
  const [token, setToken] = useState<{ name: string; token: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const load = useCallback(() => { api.get('/shed/devices').then(r => setDevices(r.data)).catch(() => setDevices([])); }, []);
  useEffect(load, [load]);

  const add = async () => {
    const r = await api.post('/shed/devices', { name });
    setToken({ name: r.data.device.name, token: r.data.token });
    load(); onChange();
  };
  const rotate = async (d: DeviceRow) => {
    if (!(await ask(`New token for ${d.name}? The old one stops working.`))) return;
    const r = await api.post(`/shed/devices/${d.id}/token`);
    setToken({ name: d.name, token: r.data.token });
  };
  const retire = async (d: DeviceRow) => {
    if (!(await ask(`Remove ${d.name}? It will stop sending photos.`, 'danger'))) return;
    await api.delete(`/shed/devices/${d.id}`);
    load(); onChange();
  };

  return (
    <div className="fixed inset-0 z-[2100] bg-black/40 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl p-4 space-y-3 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div className="font-black text-[15px] flex items-center gap-2"><Settings2 size={16} /> Farm computers</div>
          <button onClick={onClose}><X size={18} /></button>
        </div>
        {devices.map(d => (
          <div key={d.id} className="flex items-center gap-2 border border-border-custom rounded-lg p-2.5">
            {d.lastSeenAt && new Date(d.lastSeenAt).getTime() > now - 3 * 60000 ? <Wifi size={16} className="text-brand" /> : <WifiOff size={16} className="text-danger" />}
            <div className="flex-1 min-w-0">
              <div className="font-bold text-[13px] truncate">{d.name}</div>
              <div className="text-[11px] text-text3">{d.lastSeenAt ? ago(d.lastSeenAt, now) : 'never connected'}{d.agentVersion ? ` · v${d.agentVersion}` : ''}</div>
            </div>
            <button title="New token" onClick={() => rotate(d)} className="p-1.5 text-text3 hover:text-text"><RefreshCw size={14} /></button>
            <button title="Remove" onClick={() => retire(d)} className="p-1.5 text-text3 hover:text-danger"><Trash2 size={14} /></button>
          </div>
        ))}
        <div className="flex gap-2">
          <input value={name} onChange={e => setName(e.target.value)} className="flex-1 border border-border-custom rounded-md px-2 py-2 text-[13px]" />
          <button onClick={add} disabled={!name.trim()} className="flex items-center gap-1 bg-brand text-white rounded-md px-3 text-[13px] font-black disabled:opacity-40"><Plus size={14} /> Add</button>
        </div>
        {token && (
          <div className="rounded-lg border-2 border-amber-300 bg-amber-50 p-3 space-y-2">
            <div className="text-[12px] font-black text-amber-900">Token for {token.name} — shown once. Paste it into shed-agent/config.toml.</div>
            <div className="flex gap-2">
              <code className="flex-1 bg-white border border-amber-200 rounded px-2 py-1.5 text-[12px] break-all">{token.token}</code>
              <button onClick={() => { navigator.clipboard.writeText(token.token); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
                className="px-2 rounded bg-amber-200 text-amber-900">{copied ? <Check size={14} /> : <Copy size={14} />}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function ShedPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [day, setDay] = useState(() => iso(new Date()));
  const [viewer, setViewer] = useState<{ list: Snapshot[]; start: Snapshot } | null>(null);
  /** Bumped after photos are deleted so the camera strips reload. */
  const [refresh, setRefresh] = useState(0);
  const [setup, setSetup] = useState(false);
  const [live, setLive] = useState<CameraRow | null>(null);
  const [statsFor, setStatsFor] = useState<CameraRow | null>(null);
  const [rules, setRules] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [tab, setTabState] = useState<'shed' | 'sick' | 'vet'>('shed');
  const setTab = (t: 'shed' | 'sick' | 'vet') => { setTabState(t); history.replaceState(null, '', t === 'shed' ? location.pathname + location.search : `#${t}`); };

  const load = useCallback(() => {
    api.get('/shed/overview')
      .then(r => { setData(r.data); setError(''); setNow(Date.now()); })
      .catch(e => setError(e.response?.data?.message || 'Could not load the shed'));
  }, []);

  useEffect(() => {
    if (location.hash === '#vet') setTabState('vet');
    else if (location.hash === '#sick') setTabState('sick');
    try { setIsAdmin(JSON.parse(localStorage.getItem('user') || '{}').role === 'ADMIN'); } catch { /* not signed in */ }
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  const devices = useMemo(() => new Map((data?.devices || []).map(d => [d.id, d])), [data]);
  const online = (data?.devices || []).filter(d => d.online).length;
  const cams = data?.cameras || [];
  const sending = cams.filter(c => c.sending).length;
  const usable = cams.reduce((a, c) => a + c.usableToday, 0);
  const expected = cams.reduce((a, c) => a + Math.max(c.expectedToday, c.photosToday), 0);
  const isToday = day === iso(new Date());

  const capture = async (deviceId: number) => {
    await api.post(`/shed/devices/${deviceId}/capture`).catch(() => {});
    load();
    // The agent picks the request up within ~2 s and sends the photo a few seconds later.
    [4000, 8000, 15000, 30000].forEach(ms => setTimeout(load, ms));
  };
  const afterDelete = () => { setRefresh(r => r + 1); load(); };
  const ack = async (id: number) => { await api.post(`/shed/alerts/${id}/ack`).catch(() => {}); load(); };
  const shiftDay = (n: number) => { const d = new Date(day + 'T00:00:00'); d.setDate(d.getDate() + n); setDay(iso(d)); };

  return (
    <AppLayout headerAction={isAdmin ? (
      <button onClick={() => setSetup(true)} className="flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-border-custom bg-white text-[12px] font-bold text-text2">
        <Settings2 size={14} /> Setup
      </button>
    ) : undefined}>
      <div className="space-y-3 sm:space-y-4">
        <div className="flex items-center gap-2 text-[18px] font-black text-text">
          <Cctv size={20} className="text-brand" /> Monitor
          <div className="flex gap-0.5 p-0.5 ml-1 rounded-lg bg-surface2">
            {([['shed', Cctv, 'Shed cameras'], ['sick', HeartPulse, 'Sick bay'], ['vet', Stethoscope, 'Vet medicines']] as const).map(([k, Icon, label]) => (
              <button key={k} title={label} onClick={() => setTab(k)}
                className={`p-1.5 rounded-md ${tab === k ? 'bg-white text-brand card-shadow' : 'text-text3'}`}>
                <Icon size={17} />
              </button>
            ))}
          </div>
          {tab === 'shed' && <button onClick={() => setRules(true)}
            className="ml-auto flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-border-custom bg-white text-[12px] font-bold text-text2">
            <ListChecks size={14} /> Rules
          </button>}
        </div>
        {tab === 'vet' ? <VetTab /> : tab === 'sick' ? <SickBayTab /> : <>
        {error && <div className="text-danger font-bold text-[13px]">{error}</div>}
        {!data && !error && <div className="flex items-center gap-2 text-text3"><Loader2 className="animate-spin" size={16} /> Loading…</div>}

        {data && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
              <Tile icon={online ? <Wifi size={13} /> : <WifiOff size={13} />} label="Farm computer"
                value={data.devices.length === 0 ? '—' : online === data.devices.length ? 'Online' : 'Offline'}
                tone={data.devices.length === 0 ? undefined : online === data.devices.length ? 'good' : 'bad'}
                sub={data.devices[0] ? ago(data.devices[0].lastSeenAt, now) : 'not set up'} />
              <Tile icon={<Camera size={13} />} label="Cameras" value={`${sending}/${cams.length}`}
                tone={cams.length === 0 ? undefined : sending === cams.length ? 'good' : 'bad'} sub={`photo every ${data.snapshotMinutes} min`} />
              <Tile icon={<Check size={13} />} label="Usable photos" value={expected ? `${Math.round((usable / expected) * 100)}%` : '—'}
                tone={!expected ? undefined : usable / expected >= 0.9 ? 'good' : usable / expected >= 0.7 ? 'warn' : 'bad'} sub={`${usable} of ${expected} today`} />
              <Tile icon={<Scale size={13} />} label="Feed given" value={kg(data.feedToday.offeredKg)}
                sub={data.feedToday.leftoverPct != null ? `${data.feedToday.leftoverPct}% left over` : `${data.feedToday.entries} weighings`} />
            </div>

            {data.alerts.length > 0 && (
              <div className="space-y-1.5">
                {data.alerts.map(a => (
                  <div key={a.id} className={`flex items-center gap-2 border rounded-lg px-3 py-2 text-[13px] ${SEVERITY[a.severity]}`}>
                    <AlertTriangle size={15} className="shrink-0" />
                    <span className="flex-1 font-bold">{a.message}</span>
                    <span className="text-[11px] opacity-70 tabular-nums">{time(a.firstSeenAt)}</span>
                    {a.acknowledgedAt ? <Check size={15} className="opacity-60" /> :
                      <button onClick={() => ack(a.id)} className="px-2 py-0.5 rounded bg-white/70 text-[11px] font-black">Seen</button>}
                  </div>
                ))}
              </div>
            )}

            {cams.length === 0 ? (
              <div className="bg-white rounded-radius-custom-lg border border-dashed border-border-custom p-8 flex flex-col items-center gap-2 text-text3">
                <Cctv size={40} />
                <div className="font-bold text-[13px]">No camera yet</div>
                {isAdmin && <button onClick={() => setSetup(true)} className="mt-1 px-3 py-1.5 rounded-md bg-brand text-white text-[12px] font-black">Set up farm computer</button>}
              </div>
            ) : (
              <>
                <div className="flex items-center justify-end gap-1 text-[12px] font-bold text-text2">
                  <button onClick={() => shiftDay(-1)} className="p-1 rounded hover:bg-surface2"><ChevronLeft size={16} /></button>
                  <span className="tabular-nums w-24 text-center">{isToday ? 'Today' : new Date(day + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                  <button onClick={() => shiftDay(1)} disabled={isToday} className="p-1 rounded hover:bg-surface2 disabled:opacity-30"><ChevronRight size={16} /></button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {cams.map(c => (
                    <CameraCard key={c.id} cam={c} device={devices.get(c.deviceId)} now={now} day={day}
                      refresh={refresh} onDeleted={afterDelete}
                      onOpen={(s, list) => setViewer({ start: s, list })} onCapture={capture} onLive={setLive} onStats={setStatsFor} />
                  ))}
                </div>
              </>
            )}

            <FeedCard summary={data.feedToday} onChange={load} />
          </>
        )}
        </>}
      </div>
      {viewer && <Viewer list={viewer.list} start={viewer.start} onClose={() => setViewer(null)} onDeleted={afterDelete} />}
      {live && <LiveViewer cam={live} onClose={() => setLive(null)} />}
      {statsFor && (statsFor.role === 'STORE'
        ? <StoreModal cam={statsFor} onClose={() => setStatsFor(null)} />
        : <StatsModal cam={statsFor} onClose={() => setStatsFor(null)} />)}
      {rules && <RulesModal onClose={() => setRules(false)} />}
      {setup && <SetupModal onClose={() => setSetup(false)} onChange={load} now={now} />}
    </AppLayout>
  );
}
