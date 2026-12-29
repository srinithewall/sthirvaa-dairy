"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import AppLayout from "@/components/AppLayout";
import api, { formatImageUrl } from "@/lib/api";
import { useNotification } from "@/components/NotificationContext";
import { AdviceCard, TreatmentHistory, type Advice } from "@/components/DewormerAdvice";
import { ArrowLeft, Bug, Check, ChevronRight, ExternalLink, Loader2, Microscope, RefreshCw, ShieldCheck, Stethoscope, Syringe, X } from "lucide-react";

interface ReminderRow {
  eventId: number;
  herdId: number;
  tagNumber?: string;
  animalName?: string;
  animalStatus?: string;
  imageUrl?: string | null;
  eventType: string;
  title?: string;
  dueDate: string;
  daysOverdue: number;
}

// One icon and colour per type; `on` is the selected chip's fill, set inline so it never depends on a generated class.
const TYPE: Record<string, { Icon: React.ElementType; cls: string; on: string; label: string }> = {
  DEWORMING_DUE: { Icon: Bug, cls: "bg-orange-50 text-orange-700 border-orange-200", on: "#ea580c", label: "Deworming" },
  VACCINATION_DUE: { Icon: ShieldCheck, cls: "bg-teal-50 text-teal-700 border-teal-200", on: "#0d9488", label: "Vaccination" },
  PREGNANCY_CHECK_DUE: { Icon: Microscope, cls: "bg-indigo-50 text-indigo-700 border-indigo-200", on: "#4f46e5", label: "PD check" },
  AI_DUE: { Icon: Syringe, cls: "bg-violet-50 text-violet-700 border-violet-200", on: "#7c3aed", label: "AI" },
  TREATMENT_RECHECK: { Icon: Stethoscope, cls: "bg-red-50 text-red-700 border-red-200", on: "#dc2626", label: "Recheck" },
};

const fmt = (iso: string) =>
  new Date(iso + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function Avatar({ r, size = "w-10 h-10" }: { r: ReminderRow; size?: string }) {
  const img = r.imageUrl ? formatImageUrl(r.imageUrl) : null;
  return img ? (
    <img src={img} alt="" className={`${size} flex-none rounded-lg object-cover border border-slate-200`} />
  ) : (
    <div className={`${size} flex-none bg-emerald-100 text-emerald-700 rounded-lg flex items-center justify-center text-base font-black`}>
      {(r.animalName || r.tagNumber || "#").trim()[0]?.toUpperCase()}
    </div>
  );
}

/** Health Due (was "Animal health reminders"): what each animal is due, filtered by type. */
export default function HealthDuePage() {
  const router = useRouter();
  const [rows, setRows] = useState<ReminderRow[] | null>(null);
  const [error, setError] = useState("");
  const [type, setType] = useState<string | null>(null);
  const [open, setOpen] = useState<ReminderRow | null>(null);

  const load = () => api.get("/herds/reminders/due")
    .then(res => setRows(res.data || []))
    .catch(() => { setRows([]); setError("Could not load."); });
  useEffect(() => { load(); }, []);

  const all = rows ?? [];
  const counts = Object.keys(TYPE).map(k => ({ k, n: all.filter(r => r.eventType === k).length })).filter(c => c.n > 0);
  const list = useMemo(() => (type ? all.filter(r => r.eventType === type) : all), [all, type]);
  const overdue = list.filter(r => r.daysOverdue > 0).length;

  return (
    <AppLayout>
      <div className="flex flex-col max-w-2xl mx-auto">
        <button onClick={() => router.push("/activities")} className="flex items-center gap-1 text-text3 hover:text-text text-sm mb-3">
          <ArrowLeft size={16} /> Back to chores
        </button>

        <div className="flex items-end gap-3">
          <h1 className="text-2xl font-bold text-text">Health Due</h1>
          {rows && rows.length > 0 && (
            <div className="flex items-center gap-2 pb-1 text-xs font-bold tabular-nums">
              <span className="text-text2">{list.length}</span>
              {overdue > 0 && <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-700">{overdue} late</span>}
            </div>
          )}
        </div>

        {counts.length > 0 && (
          <div className="flex gap-2 mt-3 overflow-x-auto pb-1 -mx-1 px-1">
            <button onClick={() => setType(null)} aria-pressed={!type}
              style={!type ? { backgroundColor: "#2D6A4F", borderColor: "#2D6A4F", color: "#ffffff" } : undefined}
              className={`shrink-0 px-3 py-1.5 rounded-full border text-xs font-black ${!type ? "" : "bg-white border-border text-text2"}`}>
              All {all.length}
            </button>
            {counts.map(({ k, n }) => {
              const t = TYPE[k];
              const on = type === k;
              return (
                <button key={k} onClick={() => setType(on ? null : k)} aria-pressed={on}
                  style={on ? { backgroundColor: t.on, borderColor: t.on, color: "#ffffff" } : undefined}
                  className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-black ${on ? "" : t.cls}`}>
                  <t.Icon size={14} /> {t.label} <span className="tabular-nums opacity-80">{n}</span>
                </button>
              );
            })}
          </div>
        )}

        {error && <div className="mt-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md p-3">{error}</div>}

        {rows === null ? (
          <div className="flex items-center justify-center p-8 text-text3"><RefreshCw className="animate-spin w-5 h-5 mr-2" /> Loading...</div>
        ) : list.length === 0 ? (
          <div className="mt-6 text-center p-8 bg-surface border border-border rounded-radius-custom text-text3 text-sm">✓ Nothing due</div>
        ) : (
          <div className="mt-3 space-y-2">
            {list.map(r => {
              const t = TYPE[r.eventType] ?? TYPE.VACCINATION_DUE;
              const pill = r.daysOverdue > 0
                ? { text: `${r.daysOverdue}d late`, cls: "bg-red-100 text-red-700" }
                : { text: "Today", cls: "bg-amber-100 text-amber-700" };
              return (
                <button key={r.eventId} onClick={() => setOpen(r)}
                  className="w-full flex items-center gap-3 bg-white p-3 rounded-xl border border-border shadow-sm hover:border-brand/40 text-left">
                  <Avatar r={r} />
                  <span title={t.label} aria-label={t.label} className={`w-9 h-9 flex-none rounded-lg border flex items-center justify-center ${t.cls}`}>
                    <t.Icon size={17} />
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="font-bold text-sm text-text truncate">{r.animalName?.trim() || r.tagNumber}</div>
                    <div className="text-[11px] text-text3 truncate">{r.title || t.label} · {fmt(r.dueDate)}</div>
                  </div>
                  <span className={`px-2 py-0.5 text-[10px] font-bold rounded-md whitespace-nowrap ${pill.cls}`}>{pill.text}</span>
                  <ChevronRight size={16} className="text-text3 flex-none" />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {open && <AnimalSheet r={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); load(); }}
        onOpenAnimal={() => router.push(`/herds?herdId=${open.herdId}&tab=health`)} />}
    </AppLayout>
  );
}

/** One animal: its history of this treatment and, for deworming, the drug to give. */
function AnimalSheet({ r, onClose, onDone, onOpenAnimal }: { r: ReminderRow; onClose: () => void; onDone: () => void; onOpenAnimal: () => void }) {
  const { showToast } = useNotification();
  const t = TYPE[r.eventType] ?? TYPE.VACCINATION_DUE;
  const deworm = r.eventType === "DEWORMING_DUE";
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!deworm) return;
    api.get("/herds/reminders/dewormer", { params: { herdId: r.herdId } }).then(res => setAdvice(res.data)).catch(() => {});
  }, [deworm, r.herdId]);

  // Escape closes it too.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const give = async () => {
    if (!advice) return;
    setSaving(true);
    try {
      await api.post("/herds/reminders/deworming/dose", { herdId: r.herdId, drug: advice.drug, amount: advice.amount });
      showToast(`${advice.doseText} saved`);
      onDone();
    } catch (e: any) {
      showToast(e.response?.data?.message || "Could not save", "error");
    } finally { setSaving(false); }
  };

  // On document.body, above the header and sidebar, so a tap anywhere outside the card closes it.
  return createPortal(
    <div className="fixed inset-0 z-[3000] bg-black/40 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl p-4 space-y-3 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-3">
          <Avatar r={r} size="w-12 h-12" />
          <div className="flex-1 min-w-0">
            <div className="font-black text-text truncate">{r.animalName?.trim() || r.tagNumber}</div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold ${t.cls}`}><t.Icon size={12} /> {t.label}</span>
              <span className="text-[11px] text-text3 tabular-nums">{fmt(r.dueDate)}</span>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 text-text3 hover:text-text"><X size={18} /></button>
        </div>

        {deworm && (advice ? <AdviceCard a={advice} /> : <div className="flex justify-center p-3 text-text3"><Loader2 size={16} className="animate-spin" /></div>)}

        <TreatmentHistory herdId={r.herdId} type={r.eventType} />

        <div className="flex gap-2">
          <button onClick={onOpenAnimal} className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-border text-sm font-bold text-text2">
            <ExternalLink size={15} /> Animal
          </button>
          {deworm && advice && (
            <button onClick={give} disabled={saving} className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-brand text-white text-sm font-black disabled:opacity-50">
              {saving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Given {advice.doseText}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
