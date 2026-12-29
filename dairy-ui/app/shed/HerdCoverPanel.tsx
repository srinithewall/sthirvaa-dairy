'use client';

import React, { useState } from 'react';
import { AlertTriangle, Bug, Check, Clock, ShieldCheck } from 'lucide-react';
import { formatImageUrl } from '@/lib/api';
import { dayMonth } from '@/lib/treatments';

export type CoverState = 'DONE' | 'SOON' | 'OVERDUE';
export interface Cover { last: string | null; next: string | null; state: CoverState; name?: string | null }
export interface CoverRow {
  herdId: number; tagNumber?: string; animalName?: string; imageUrl?: string | null; animalStatus?: string;
  deworming: Cover; vaccination: Cover;
}
export type CoverKind = 'deworming' | 'vaccination';

export const STATE: Record<CoverState, { hex: string; bg: string; text: string; Icon: React.ElementType }> = {
  DONE: { hex: '#059669', bg: 'bg-emerald-600', text: 'text-emerald-700', Icon: Check },
  SOON: { hex: '#d97706', bg: 'bg-amber-500', text: 'text-amber-700', Icon: Clock },
  OVERDUE: { hex: '#dc2626', bg: 'bg-red-600', text: 'text-red-700', Icon: AlertTriangle },
};
export const KIND: Record<CoverKind, { label: string; Icon: React.ElementType }> = {
  deworming: { label: 'Deworming', Icon: Bug },
  vaccination: { label: 'Vaccination', Icon: ShieldCheck },
};

/** Ring: green done, amber soon, red overdue, out of the whole herd. */
function Ring({ done, soon, over, size = 64 }: { done: number; soon: number; over: number; size?: number }) {
  const total = Math.max(1, done + soon + over);
  const r = size / 2 - 6, c = 2 * Math.PI * r;
  let offset = 0;
  const seg = (n: number, color: string) => {
    const len = (n / total) * c;
    const el = n > 0 ? <circle key={color} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={8}
      strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} /> : null;
    offset += len;
    return el;
  };
  return (
    <svg width={size} height={size} className="-rotate-90 shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e5e7eb" strokeWidth={8} />
      {seg(done, STATE.DONE.hex)}{seg(soon, STATE.SOON.hex)}{seg(over, STATE.OVERDUE.hex)}
    </svg>
  );
}

function Badge({ kind, c }: { kind: CoverKind; c: Cover }) {
  const s = STATE[c.state];
  const K = KIND[kind];
  return (
    <span title={`${K.label}: ${c.state === 'DONE' ? `done ${dayMonth(c.last)}` : c.next ? `due ${dayMonth(c.next)}` : 'never'}`}
      className={`relative w-6 h-6 rounded-full grid place-items-center text-white shadow ring-2 ring-white ${s.bg}`}>
      <K.Icon size={12} />
      <span className="absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full bg-white grid place-items-center">
        <s.Icon size={9} className={s.text} strokeWidth={3} />
      </span>
    </span>
  );
}

/**
 * Sick bay → herd cover: a ring per routine (done / soon / overdue out of the herd) and a photo tile
 * per animal with a deworming and a vaccination badge. Tap a ring or a colour to filter the tiles.
 */
export default function HerdCoverPanel({ rows, onOpen }: { rows: CoverRow[]; onOpen: (r: CoverRow, kind: CoverKind) => void }) {
  const [kind, setKind] = useState<CoverKind | null>(null);
  const [state, setState] = useState<CoverState | null>(null);

  const count = (k: CoverKind, s: CoverState) => rows.filter(r => r[k].state === s).length;
  const tiles = rows.filter(r => !state || (kind ? r[kind].state === state : r.deworming.state === state || r.vaccination.state === state));
  // Most common vaccine on the farm, as a chip on the vaccination ring.
  const names = rows.map(r => r.vaccination.name).filter(Boolean) as string[];
  const topVaccine = names.sort((a, b) => names.filter(x => x === b).length - names.filter(x => x === a).length)[0];

  if (rows.length === 0) return null;

  return (
    <div className="rounded-2xl border border-border-custom bg-white p-3 mb-5 space-y-3">
      <div className="grid grid-cols-2 gap-3">
        {(['deworming', 'vaccination'] as const).map(k => {
          const d = count(k, 'DONE'), s = count(k, 'SOON'), o = count(k, 'OVERDUE');
          const K = KIND[k];
          const on = kind === k;
          return (
            <button key={k} onClick={() => { setKind(on ? null : k); setState(null); }} aria-pressed={on}
              className={`flex items-center gap-3 p-2.5 rounded-xl border text-left ${on ? 'border-brand ring-2 ring-brand/30' : 'border-border-custom'}`}>
              <div className="relative">
                <Ring done={d} soon={s} over={o} />
                <K.Icon size={20} className="absolute inset-0 m-auto text-text2" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-black text-text3 uppercase flex items-center gap-1 truncate">
                  {K.label}{k === 'vaccination' && topVaccine && <span className="px-1 rounded bg-teal-50 text-teal-700 normal-case">{topVaccine}</span>}
                </div>
                <div className="text-[24px] font-black tabular-nums leading-tight">{d}<span className="text-text3 text-[15px]">/{rows.length}</span></div>
                <div className="flex gap-1.5 text-[11px] font-black tabular-nums">
                  {o > 0 && <span className="px-1.5 rounded bg-red-100 text-red-700">{o}</span>}
                  {s > 0 && <span className="px-1.5 rounded bg-amber-100 text-amber-800">{s}</span>}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex gap-1.5">
        {(['OVERDUE', 'SOON', 'DONE'] as const).map(s => {
          const n = kind ? count(kind, s) : rows.filter(r => r.deworming.state === s || r.vaccination.state === s).length;
          const on = state === s;
          const st = STATE[s];
          return (
            <button key={s} onClick={() => setState(on ? null : s)} aria-pressed={on}
              style={on ? { backgroundColor: st.hex, borderColor: st.hex, color: '#fff' } : undefined}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[12px] font-black ${on ? '' : `bg-white border-border-custom ${st.text}`}`}>
              <st.Icon size={13} /> <span className="tabular-nums">{n}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-8 gap-2">
        {tiles.map(r => {
          const worst = (['OVERDUE', 'SOON', 'DONE'] as const).find(s => (kind ? r[kind].state === s : r.deworming.state === s || r.vaccination.state === s))!;
          const img = r.imageUrl ? formatImageUrl(r.imageUrl) : null;
          const name = r.animalName?.trim() || r.tagNumber || '#';
          return (
            <button key={r.herdId} onClick={() => onOpen(r, kind ?? (r.deworming.state !== 'DONE' ? 'deworming' : 'vaccination'))}
              className="flex flex-col items-center gap-1 min-w-0">
              <div className="relative w-full" style={{ paddingTop: "100%" }}>
                <div className="absolute inset-0 rounded-xl overflow-hidden border-[3px] bg-emerald-50 grid place-items-center"
                  style={{ borderColor: STATE[worst].hex }}>
                  {img ? <img src={img} alt="" className="absolute inset-0 w-full h-full object-cover" /> : <span className="font-black text-emerald-700 text-lg">{name[0]?.toUpperCase()}</span>}
                </div>
                <div className="absolute -top-1.5 -left-1 flex gap-0.5">
                  {(!kind || kind === 'deworming') && <Badge kind="deworming" c={r.deworming} />}
                  {(!kind || kind === 'vaccination') && <Badge kind="vaccination" c={r.vaccination} />}
                </div>
              </div>
              <span className="text-[11px] font-black truncate w-full text-center leading-tight">{name}</span>
              {kind && (
                <span className={`text-[10px] font-black tabular-nums ${STATE[r[kind].state].text}`}>
                  {r[kind].state === 'DONE' ? `✓ ${dayMonth(r[kind].last)}` : r[kind].next ? dayMonth(r[kind].next) : '—'}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
