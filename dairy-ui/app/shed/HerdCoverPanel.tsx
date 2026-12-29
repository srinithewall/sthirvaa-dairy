'use client';

import React from 'react';
import { AlertTriangle, Bug, Check, Clock, ShieldCheck } from 'lucide-react';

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

/** Illustration for the sick bay: a cow with a stethoscope, a heartbeat line and a medical cross. */
function HealthArt() {
  return (
    <svg viewBox="0 0 260 150" className="w-full h-full" aria-hidden>
      <defs>
        <linearGradient id="hb-sky" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ecfdf5" /><stop offset="1" stopColor="#e0f2fe" />
        </linearGradient>
      </defs>
      <rect width="260" height="150" rx="18" fill="url(#hb-sky)" />
      <circle cx="214" cy="34" r="46" fill="#d1fae5" opacity=".6" />
      <circle cx="40" cy="128" r="38" fill="#bae6fd" opacity=".45" />
      {/* heartbeat */}
      <polyline points="8,104 70,104 82,104 92,80 104,126 116,62 128,112 136,104 252,104"
        fill="none" stroke="#ef4444" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" opacity=".85" />
      {/* cow head */}
      <g transform="translate(96 18)">
        <ellipse cx="-6" cy="30" rx="14" ry="8" fill="#f5f5f4" stroke="#44403c" strokeWidth="2.5" transform="rotate(-25 -6 30)" />
        <ellipse cx="74" cy="30" rx="14" ry="8" fill="#f5f5f4" stroke="#44403c" strokeWidth="2.5" transform="rotate(25 74 30)" />
        <path d="M10 14 Q4 2 12 0 M58 14 Q64 2 56 0" stroke="#a8a29e" strokeWidth="5" strokeLinecap="round" fill="none" />
        <rect x="6" y="10" width="56" height="64" rx="26" fill="#fafaf9" stroke="#44403c" strokeWidth="2.5" />
        <path d="M14 22 Q24 14 30 26 Q22 34 14 28 Z" fill="#44403c" />
        <path d="M48 46 Q58 40 58 54 Q50 58 46 52 Z" fill="#44403c" />
        <circle cx="24" cy="38" r="4" fill="#1c1917" /><circle cx="44" cy="38" r="4" fill="#1c1917" />
        <circle cx="25.5" cy="36.5" r="1.3" fill="#fff" /><circle cx="45.5" cy="36.5" r="1.3" fill="#fff" />
        <ellipse cx="34" cy="62" rx="22" ry="14" fill="#fecdd3" stroke="#44403c" strokeWidth="2.5" />
        <ellipse cx="26" cy="62" rx="3" ry="4" fill="#9f1239" /><ellipse cx="42" cy="62" rx="3" ry="4" fill="#9f1239" />
        {/* stethoscope */}
        <path d="M14 76 Q10 100 34 104 Q58 100 54 76" fill="none" stroke="#0f766e" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M34 104 L34 116 Q34 126 48 126 L62 126" fill="none" stroke="#0f766e" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="68" cy="126" r="8" fill="#14b8a6" stroke="#0f766e" strokeWidth="3" />
      </g>
      {/* medical cross */}
      <g transform="translate(206 20)">
        <rect width="34" height="34" rx="9" fill="#fff" stroke="#fecaca" strokeWidth="2" />
        <path d="M17 8 V26 M8 17 H26" stroke="#ef4444" strokeWidth="6" strokeLinecap="round" />
      </g>
      {/* shield + bug */}
      <g transform="translate(20 22)">
        <path d="M18 2 L32 8 V18 Q32 30 18 36 Q4 30 4 18 V8 Z" fill="#ccfbf1" stroke="#0d9488" strokeWidth="2.5" />
        <path d="M12 19 L17 24 L25 14" fill="none" stroke="#0d9488" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

/**
 * Sick bay → herd health: an illustration with a ring per routine (done out of the herd, amber
 * soon, red overdue). Tap a ring to see who is due or missed.
 */
export default function HerdCoverPanel({ rows, onOpen }: { rows: CoverRow[]; onOpen: (kind: CoverKind) => void }) {
  const count = (k: CoverKind, s: CoverState) => rows.filter(r => r[k].state === s).length;
  // Most common vaccine on the farm, as a chip on the vaccination ring.
  const names = rows.map(r => r.vaccination.name).filter(Boolean) as string[];
  const topVaccine = [...names].sort((a, b) => names.filter(x => x === b).length - names.filter(x => x === a).length)[0];

  if (rows.length === 0) return null;

  return (
    <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-3 mb-5 items-stretch">
      <div className="rounded-2xl overflow-hidden border border-border-custom min-h-[130px]"><HealthArt /></div>
      <div className="grid grid-cols-2 gap-3">
        {(['deworming', 'vaccination'] as const).map(k => {
          const d = count(k, 'DONE'), s = count(k, 'SOON'), o = count(k, 'OVERDUE');
          const K = KIND[k];
          return (
            <button key={k} onClick={() => onOpen(k)}
              className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-2xl border border-border-custom bg-white hover:border-brand/50">
              <div className="relative">
                <Ring done={d} soon={s} over={o} size={84} />
                <K.Icon size={24} className="absolute inset-0 m-auto text-text2" />
              </div>
              <div className="text-[11px] font-black text-text3 uppercase flex items-center gap-1">
                {K.label}{k === 'vaccination' && topVaccine && <span className="px-1 rounded bg-teal-50 text-teal-700 normal-case">{topVaccine}</span>}
              </div>
              <div className="text-[26px] font-black tabular-nums leading-none">{d}<span className="text-text3 text-[15px]">/{rows.length}</span></div>
              <div className="flex gap-1.5 text-[11px] font-black tabular-nums">
                <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 inline-flex items-center gap-0.5"><Check size={11} strokeWidth={3} />{d}</span>
                {s > 0 && <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 inline-flex items-center gap-0.5"><Clock size={11} />{s}</span>}
                {o > 0 && <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-700 inline-flex items-center gap-0.5"><AlertTriangle size={11} />{o}</span>}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
