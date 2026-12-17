'use client';

import { SEMEN_TYPES, type SemenType } from '@/lib/breeding';

/** Conventional / Sorted / Natural toggle for an AI record. Tap the selected one again to clear it. */
export default function SemenPicker({ value, onChange }: { value: SemenType | '' | null; onChange: (v: SemenType | '') => void }) {
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {SEMEN_TYPES.map(o => (
        <button key={o} type="button" onClick={() => onChange(value === o ? '' : o)}
          className={`py-2 rounded-xl text-[11px] font-bold border-2 transition-colors ${value === o ? 'border-brand bg-brand text-white' : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-brand/50'}`}>
          {o}
        </button>
      ))}
    </div>
  );
}
