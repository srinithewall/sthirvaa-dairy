"use client";

import React, { useEffect, useState } from "react";
import api from "@/lib/api";
import { Ban, Baby, Bug, ChevronDown, ChevronUp, History, Loader2, MilkOff, RefreshCw, Scale, Syringe } from "lucide-react";

/** Matches DewormerAdvisor.Advice on the backend. */
export interface Advice {
  drug: string; label: string; drugClass: string; amount: number; unit: string; doseText: string;
  weightKg: number; weightEstimated: boolean; milkDays: number; cost: number; stage: string;
  lastDrug?: string | null; reasons: string[];
  avoided: { drug: string; label: string; reason: string }[];
}

export interface HistoryEntry { date: string; drug?: string | null; dose?: string | null; note?: string | null; source: string }

const CLASS: Record<string, string> = {
  BENZIMIDAZOLE: "BZ", MACROCYCLIC_LACTONE: "ML", IMIDAZOTHIAZOLE: "LV", PIPERAZINE: "PIP",
};
const DRUG_CLASS: Record<string, string> = {
  FENBENDAZOLE: "BENZIMIDAZOLE", ALBENDAZOLE: "BENZIMIDAZOLE", IVERMECTIN: "MACROCYCLIC_LACTONE",
  OXYCLOZANIDE_LEVAMISOLE: "IMIDAZOTHIAZOLE", PIPERAZINE: "PIPERAZINE",
};
const SHORT: Record<string, string> = {
  FENBENDAZOLE: "Fenbendazole", ALBENDAZOLE: "Albendazole", IVERMECTIN: "Ivermectin",
  OXYCLOZANIDE_LEVAMISOLE: "Oxyclozanide + Levamisole", PIPERAZINE: "Piperazine",
};

/** What decided the pick, as chips. */
const REASON: Record<string, { text: string; cls: string }> = {
  YOUNG_CALF: { text: "Calf < 90 d", cls: "bg-amber-100 text-amber-800" },
  CALF: { text: "Calf", cls: "bg-amber-100 text-amber-800" },
  HEIFER: { text: "Heifer", cls: "bg-lime-100 text-lime-800" },
  MILKING: { text: "Milking", cls: "bg-sky-100 text-sky-800" },
  PREG_EARLY: { text: "Pregnant ≤ 45 d", cls: "bg-pink-100 text-pink-800" },
  PREGNANT: { text: "Pregnant", cls: "bg-pink-100 text-pink-800" },
  PREG_LATE: { text: "Near calving", cls: "bg-pink-100 text-pink-800" },
  ROTATED: { text: "Rotated", cls: "bg-violet-100 text-violet-800" },
  NO_ROTATION: { text: "Same class", cls: "bg-slate-200 text-slate-700" },
  WEIGHT_ESTIMATED: { text: "~ weight", cls: "bg-slate-200 text-slate-700" },
};
const AVOID: Record<string, string> = {
  MILKING: "milk", PREG_EARLY: "early pregnancy", PREG_LATE: "near calving", SAME_CLASS: "used last",
  YOUNG_CALF: "calf", CALF: "calf", CALF_ONLY: "calves only",
};

export const fmtDay = (iso: string) =>
  new Date(iso + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit" });

/** The drug, dose and milk hold for one animal - big numbers, reasons as chips, the rest behind a button. */
export function AdviceCard({ a, compact = false }: { a: Advice; compact?: boolean }) {
  const [why, setWhy] = useState(false);
  return (
    <div className="rounded-xl border border-lime-200 bg-lime-50/60 p-3">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-lime-100 text-lime-800 grid place-items-center shrink-0">
          {a.unit === "ml" && a.drug === "IVERMECTIN" ? <Syringe size={20} /> : <Bug size={20} />}
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-black text-sm text-text truncate">{SHORT[a.drug] || a.label}</div>
          <div className="text-[11px] text-text3 truncate">{a.label} · {CLASS[a.drugClass] || a.drugClass}</div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-xl font-black text-lime-800 tabular-nums leading-none">{a.doseText}</div>
          <div className="text-[11px] text-text3 tabular-nums mt-0.5 flex items-center justify-end gap-1">
            <Scale size={11} /> {a.weightEstimated ? "~" : ""}{a.weightKg} kg · ₹{Math.round(a.cost)}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 mt-2">
        {a.milkDays > 0 && (
          <span title="Throw milk away for these days" className="px-1.5 py-0.5 rounded text-[11px] font-bold bg-amber-100 text-amber-800 inline-flex items-center gap-1">
            <MilkOff size={11} /> {a.milkDays} d
          </span>
        )}
        {a.reasons.map(r => {
          const c = REASON[r];
          if (!c) return null;
          const text = r === "ROTATED" && a.lastDrug ? `${CLASS[DRUG_CLASS[a.lastDrug]] || ""} → ${CLASS[a.drugClass]}` : c.text;
          return <span key={r} className={`px-1.5 py-0.5 rounded text-[11px] font-bold inline-flex items-center gap-1 ${c.cls}`}>
            {r === "ROTATED" && <RefreshCw size={10} />}{(r === "CALF" || r === "YOUNG_CALF") && <Baby size={10} />}{text}
          </span>;
        })}
        {!compact && a.avoided.length > 0 && (
          <button onClick={() => setWhy(w => !w)} className="ml-auto text-[11px] font-bold text-text3 hover:text-text inline-flex items-center gap-0.5">
            <Ban size={11} /> {a.avoided.length} {why ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
        )}
      </div>

      {why && (
        <div className="flex flex-wrap gap-1.5 mt-2">
          {a.avoided.map(x => (
            <span key={x.drug} className="px-1.5 py-0.5 rounded text-[11px] font-bold bg-white border border-border text-text3 line-through decoration-red-400">
              {SHORT[x.drug] || x.label} <span className="no-underline">· {AVOID[x.reason] || x.reason}</span>
            </span>
          ))}
          {a.lastDrug && (
            <span className="px-1.5 py-0.5 rounded text-[11px] font-bold bg-white border border-border text-text2 inline-flex items-center gap-1">
              <History size={11} /> {SHORT[a.lastDrug] || a.lastDrug}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** Every past treatment of one type for one animal: date, drug, dose. */
export function TreatmentHistory({ herdId, type }: { herdId: number; type: string }) {
  const [rows, setRows] = useState<HistoryEntry[] | null>(null);
  useEffect(() => {
    setRows(null);
    api.get("/herds/reminders/history", { params: { herdId, type } })
      .then(r => setRows(r.data || []))
      .catch(() => setRows([]));
  }, [herdId, type]);

  if (rows === null) return <div className="flex items-center gap-2 text-text3 text-xs p-2"><Loader2 size={14} className="animate-spin" /></div>;
  if (rows.length === 0) return <div className="text-xs text-text3 p-2 flex items-center gap-1"><History size={13} /> 0</div>;
  return (
    <div className="rounded-xl border border-border overflow-hidden">
      <div className="px-3 py-1.5 bg-surface2/60 text-[10px] font-bold text-text3 uppercase tracking-wide flex items-center gap-1">
        <History size={12} /> {rows.length}
      </div>
      <table className="w-full text-left text-[12px]">
        <tbody>
          {rows.map((h, i) => (
            <tr key={i} className="border-t border-border/60" title={h.note || undefined}>
              <td className="px-3 py-1.5 whitespace-nowrap tabular-nums text-text2">{h.date ? fmtDay(h.date) : "—"}</td>
              <td className="py-1.5 pr-2 font-bold text-text truncate max-w-[12rem]">{h.drug || "—"}</td>
              <td className="py-1.5 pr-3 text-right tabular-nums text-text2 whitespace-nowrap">{h.dose || ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
