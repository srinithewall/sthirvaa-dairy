"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { nameOf, type Row } from "@/components/HerdWeightOverview";

/** Most animals one comparison shows: one per categorical colour. */
export const MAX_COMPARE = 8;

/**
 * Pick one animal for her full history, or tick several to compare their weight lines
 * (same picker as the Dashboard milk chart). Groups tick in one go.
 */
export default function AnimalPicker({ animals, chosen, onChange, groups }: {
  animals: Row[];
  chosen: number[];
  onChange: (ids: number[]) => void;
  groups: { label: string; ids: number[] }[];
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const one = chosen.length === 1 ? animals.find(a => a.herdId === chosen[0]) : undefined;
  const label = chosen.length === 0 ? "Pick animals"
    : chosen.length === 1 ? (one ? nameOf(one) : animals.length === 0 ? "Loading…" : "1 animal")
    : groups.find(g => g.ids.length === chosen.length && g.ids.every(id => chosen.includes(id)))?.label
      ?? `${chosen.length} animals`;

  const q = query.trim().toLowerCase();
  const shown = animals.filter(a => !q || nameOf(a).toLowerCase().includes(q) || (a.tagNumber ?? "").toLowerCase().includes(q));
  const full = chosen.length >= MAX_COMPARE;

  const toggle = (id: number) => {
    if (chosen.includes(id)) onChange(chosen.filter(x => x !== id));
    else if (!full) onChange([...chosen, id]);
  };

  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen(o => !o)}
        className="flex items-center justify-between gap-2.5 border border-slate-300 rounded-lg px-3 py-2 text-sm bg-slate-50 min-w-[200px] hover:border-slate-400">
        <span className="font-semibold text-slate-800 truncate">{label}</span>
        <ChevronDown size={14} className={`text-slate-500 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-3rem)] bg-white border border-slate-200 rounded-2xl shadow-xl z-50 p-3 space-y-2.5">
          <div className="relative flex items-center">
            <Search size={13} className="absolute left-3 text-slate-400" />
            <input type="text" placeholder="Search by name or tag..." value={query} onChange={e => setQuery(e.target.value)}
              className="w-full border border-slate-200 rounded-xl pl-8 pr-3 py-1.5 text-[12px] focus:outline-none focus:ring-1 focus:ring-blue-500" />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {groups.map(g => (
              <button key={g.label} type="button" onClick={() => onChange(g.ids.slice(0, MAX_COMPARE))}
                className="px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-700 hover:border-slate-400">
                {g.label}
              </button>
            ))}
            <button type="button" onClick={() => onChange(chosen.slice(0, 1))}
              className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-blue-700 hover:underline ml-auto">
              Clear
            </button>
          </div>

          <div className="max-h-56 overflow-y-auto space-y-0.5 pr-1">
            {shown.map(a => {
              const on = chosen.includes(a.herdId);
              const blocked = !on && full;
              return (
                <button key={a.herdId} type="button" onClick={() => toggle(a.herdId)} disabled={blocked}
                  className={`w-full flex items-center gap-2.5 p-2 rounded-lg text-left ${on ? "bg-blue-50" : "hover:bg-slate-50"} ${blocked ? "opacity-40 cursor-not-allowed" : ""}`}>
                  <span className={`w-4 h-4 rounded border flex items-center justify-center ${on ? "bg-blue-600 border-blue-600" : "border-slate-300"}`}>
                    {on && <Check size={11} strokeWidth={3} className="text-white" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[12px] font-bold text-slate-800 leading-tight truncate">{nameOf(a)}</span>
                    <span className="block text-[10px] text-slate-500">{a.currentWeightKg != null ? `${Math.round(a.currentWeightKg)} kg` : "not weighed"}</span>
                  </span>
                </button>
              );
            })}
            {shown.length === 0 && <div className="p-3 text-center text-[11px] text-slate-400 italic">No animals match.</div>}
          </div>
          {full && <div className="text-[11px] text-slate-500 px-1">Up to {MAX_COMPARE} animals at a time.</div>}
        </div>
      )}
    </div>
  );
}
