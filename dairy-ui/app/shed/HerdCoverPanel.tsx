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
  const r = size / 2 - (size < 50 ? 4 : 6), c = 2 * Math.PI * r;
  let offset = 0;
  const seg = (n: number, color: string) => {
    const len = (n / total) * c;
    const el = n > 0 ? <circle key={color} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={size < 50 ? 6 : 8}
      strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} /> : null;
    offset += len;
    return el;
  };
  return (
    <svg width={size} height={size} className="-rotate-90 shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e5e7eb" strokeWidth={size < 50 ? 6 : 8} />
      {seg(done, STATE.DONE.hex)}{seg(soon, '#cbd5e1')}{seg(over, STATE.OVERDUE.hex)}
    </svg>
  );
}

/** Small sick-bay mascot: a cow face with a stethoscope and a red cross. */
export function SickBayMascot({ size = 44 }: { size?: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden className="shrink-0">
      <circle cx="32" cy="32" r="31" fill="#ecfdf5" />
      <ellipse cx="13" cy="22" rx="7" ry="4" fill="#f5f5f4" stroke="#44403c" strokeWidth="1.8" transform="rotate(-25 13 22)" />
      <ellipse cx="51" cy="22" rx="7" ry="4" fill="#f5f5f4" stroke="#44403c" strokeWidth="1.8" transform="rotate(25 51 22)" />
      <rect x="18" y="12" width="28" height="34" rx="13" fill="#fafaf9" stroke="#44403c" strokeWidth="1.8" />
      <path d="M22 18 Q27 14 30 20 Q26 24 22 21 Z" fill="#44403c" />
      <circle cx="27" cy="27" r="2.2" fill="#1c1917" /><circle cx="37" cy="27" r="2.2" fill="#1c1917" />
      <ellipse cx="32" cy="39" rx="11" ry="7" fill="#fecdd3" stroke="#44403c" strokeWidth="1.8" />
      <ellipse cx="28" cy="39" rx="1.6" ry="2" fill="#9f1239" /><ellipse cx="36" cy="39" rx="1.6" ry="2" fill="#9f1239" />
      <path d="M20 46 Q20 56 32 56 Q44 56 44 46" fill="none" stroke="#0f766e" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="32" cy="57" r="3.2" fill="#14b8a6" stroke="#0f766e" strokeWidth="1.6" />
      <rect x="44" y="4" width="16" height="16" rx="4.5" fill="#fff" stroke="#fecaca" strokeWidth="1.2" />
      <path d="M52 8 V16 M48 12 H56" stroke="#ef4444" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Sick bay → herd health: two cards (rendered inside the stat grid), a ring per routine (done out of the herd, amber
 * soon, red overdue). Tap a ring to see who is due or missed.
 */
export default function HerdCoverPanel({ rows, onOpen }: { rows: CoverRow[]; onOpen: (kind: CoverKind) => void }) {
  const count = (k: CoverKind, s: CoverState) => rows.filter(r => r[k].state === s).length;
  // Most common vaccine on the farm, as a chip on the vaccination ring.
  const names = rows.map(r => r.vaccination.name).filter(Boolean) as string[];
  const topVaccine = [...names].sort((a, b) => names.filter(x => x === b).length - names.filter(x => x === a).length)[0];

  if (rows.length === 0) return null;

  return (
    <>
      {(['deworming', 'vaccination'] as const).map(k => {
        const d = count(k, 'DONE'), s = count(k, 'SOON'), o = count(k, 'OVERDUE');
        const K = KIND[k];
        return (
          <button key={k} onClick={() => onOpen(k)}
            className="rounded-2xl p-3.5 bg-white border border-border-custom text-left hover:border-brand/50 min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-black uppercase text-text3 min-w-0">
              <K.Icon size={13} className="shrink-0" /><span className="truncate">{K.label}</span>
            </div>
            <div className="flex items-center justify-between gap-2 mt-1">
              <div className="min-w-0">
                <div className="text-[26px] font-black tabular-nums leading-tight text-text">
                  {d}<span className="text-text3 text-[15px]">/{rows.length}</span>
                </div>
                <div className="flex items-center gap-2 text-[11px] font-black tabular-nums min-h-[16px]">
                  {o > 0 && <span className="text-red-600 inline-flex items-center gap-0.5"><AlertTriangle size={11} />{o}</span>}
                  {s > 0 && <span className="text-text3 inline-flex items-center gap-0.5"><Clock size={11} />{s}</span>}
                  {k === 'vaccination' && topVaccine && <span className="text-text3 font-bold truncate">{topVaccine}</span>}
                </div>
              </div>
              <Ring done={d} soon={s} over={o} size={44} />
            </div>
          </button>
        );
      })}
    </>
  );
}
