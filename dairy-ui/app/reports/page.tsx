
"use client";

import React, { useState, useEffect, useRef, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AppLayout from "@/components/AppLayout";
import HerdWeightOverview, { type Row } from "@/components/HerdWeightOverview";
import HerdWeightHistory from "@/components/HerdWeightHistory";
import HerdWeightTrend, { isYoung, SERIES } from "@/components/HerdWeightTrend";
import AnimalPicker, { MAX_COMPARE } from "@/components/AnimalPicker";

/** ?herds=1,2 (compare), ?herd=1 (one animal); older ?group=cows|young links still work. */
const idsFrom = (s: string | null) => (s ?? "").split(",").map(Number).filter(n => Number.isFinite(n) && n > 0);

/** Each chosen animal keeps her colour slot while she stays chosen; a new one takes the lowest free slot. */
const assignSlots = (ids: number[], prev: Record<number, number>) => {
  const next: Record<number, number> = {};
  for (const id of ids) if (prev[id] != null) next[id] = prev[id];
  for (const id of ids) {
    if (next[id] != null) continue;
    const used = new Set(Object.values(next));
    let s = 0;
    while (used.has(s)) s++;
    next[id] = s;
  }
  return next;
};

function ReportsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // The EMP milk forecast moved to Efficiency; old links still land on it.
  useEffect(() => {
    if (searchParams.get("type") === "emp") router.replace("/efficiency?tab=emp");
  }, [searchParams, router]);

  // Animals come from the weight overview (same order as its chart).
  const [animals, setAnimals] = useState<Row[]>([]);
  // One animal: her full history. Several: their weight lines compared.
  const [chosen, setChosen] = useState<number[]>(() => {
    const many = idsFrom(searchParams.get("herds"));
    return many.length ? many.slice(0, MAX_COMPARE) : idsFrom(searchParams.get("herd")).slice(0, 1);
  });
  const [slots, setSlots] = useState<Record<number, number>>(() => assignSlots(chosen, {}));
  const historyRef = useRef<HTMLDivElement>(null);

  const choose = (ids: number[], scroll = false) => {
    if (ids.length === 0) return;
    setChosen(ids);
    setSlots(prev => assignSlots(ids, prev));
    const params = new URLSearchParams(searchParams.toString());
    params.delete("group");
    if (ids.length === 1) { params.set("herd", String(ids[0])); params.delete("herds"); }
    else { params.set("herds", ids.join(",")); params.delete("herd"); }
    router.replace(`/reports?${params.toString()}`, { scroll: false });
    if (scroll) historyRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const groupIds = (rows: Row[], young: boolean) => rows.filter(a => isYoung(a) === young).map(a => a.herdId);

  const onRows = (rows: Row[]) => {
    setAnimals(rows);
    if (chosen.length === 0) {
      const g = searchParams.get("group");
      const ids = g === "cows" || g === "young" ? groupIds(rows, g === "young").slice(0, MAX_COMPARE)
        : [((rows.find(r => r.currentWeightKg != null) ?? rows[0])?.herdId)].filter((x): x is number => x != null);
      setChosen(ids);
      setSlots(assignSlots(ids, {}));
    }
    // Opened from an animal (e.g. the weight round): go straight to her history.
    if (searchParams.get("focus") === "history") {
      setTimeout(() => historyRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 300);
    }
  };

  const groups = [
    { label: "All cows", ids: groupIds(animals, false) },
    { label: "All heifers & calves", ids: groupIds(animals, true) },
  ].filter(g => g.ids.length > 0);
  const chosenRows = chosen.map(id => animals.find(a => a.herdId === id)).filter((a): a is Row => a != null);
  const colours = Object.fromEntries(chosen.map(id => [id, SERIES[slots[id] ?? 0]]));

  return (
    <AppLayout>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl font-bold text-slate-800">Analytics & Reports</h1>
            <p className="text-sm text-slate-500">Correlate animal health metrics with farm productivity.</p>
          </div>
        </div>

        <HerdWeightOverview selectedId={chosen.length === 1 ? chosen[0] : null} onSelect={id => choose([id], true)} onRows={onRows} />

        <div ref={historyRef} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4 scroll-mt-4">
          <div className="flex justify-between items-start gap-3 flex-wrap">
            <h2 className="font-bold text-slate-700">Weight History &amp; Milk</h2>
            <AnimalPicker animals={animals} chosen={chosen} onChange={ids => choose(ids)} groups={groups} />
          </div>

          {chosen.length > 1 ? (
            <HerdWeightTrend animals={chosenRows} colours={colours} onPick={id => choose([id])} />
          ) : chosen.length === 1 ? (
            <HerdWeightHistory herdId={chosen[0]} />
          ) : (
            <div className="h-40 flex items-center justify-center text-slate-400">No animals to show.</div>
          )}
        </div>
      </div>
    </AppLayout>
  );
}

export default function ReportsPageWithSuspense() {
  return (
    <Suspense fallback={<div>Loading Reports...</div>}>
      <ReportsPage />
    </Suspense>
  );
}
