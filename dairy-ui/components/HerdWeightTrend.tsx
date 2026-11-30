"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Line } from "react-chartjs-2";
import { Chart as ChartJS, LineController, LinearScale, LineElement, PointElement, Tooltip } from "chart.js";
import api from "@/lib/api";
import { nameOf, type Row } from "@/components/HerdWeightOverview";

ChartJS.register(LineController, LinearScale, LineElement, PointElement, Tooltip);

/** GET /reports/herd-weights/trend: every reading per animal, oldest first. */
type Trend = Record<string, { date: string; weightKg: number }[]>;

/** Categorical slots in fixed order: an animal keeps her colour whatever the range shows. */
export const SERIES = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"];
const OTHER = "#c3c2b7";
const INK = "#0b0b0b";
const INK_2 = "#52514e";
const GRID = "#ececea";
const DAY_MS = 86_400_000;

const RANGES = [
  { key: "1m", label: "1 month", months: 1 },
  { key: "3m", label: "3 months", months: 3 },
  { key: "6m", label: "6 months", months: 6 },
  { key: "1y", label: "1 year", months: 12 },
  { key: "all", label: "All", months: null },
] as const;
type RangeKey = typeof RANGES[number]["key"];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const toDay = (s: string) => Math.round(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / DAY_MS);
const fmtDay = (d: number) => new Date(d * DAY_MS).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const kg = (n: number) => `${Math.round(n).toLocaleString("en-IN")} kg`;

/** Under a year old (or marked calf/heifer when her age isn't known). */
export const isYoung = (a: Row) =>
  a.ageMonths != null ? a.ageMonths < 12 : ["CALF", "HEIFER"].includes((a.animalStatus ?? "").toUpperCase());

/** With four lines or fewer, each line's name is written at its end. */
const endLabels = {
  id: "endLabels",
  afterDatasetsDraw(chart: any) {
    const sets = chart.data.datasets;
    if (sets.length > 4) return;
    const { ctx } = chart;
    ctx.save();
    ctx.font = "700 11px sans-serif";
    ctx.fillStyle = INK;
    ctx.textBaseline = "middle";
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#ffffff";
    sets.forEach((d: any, i: number) => {
      const pts = chart.getDatasetMeta(i).data;
      const last = pts[pts.length - 1];
      if (!last) return;
      ctx.strokeText(d.label, last.x + 8, last.y);
      ctx.fillText(d.label, last.x + 8, last.y);
    });
    ctx.restore();
  },
};

/** Each animal as one line, over a chosen range (last 3 months to start). */
export default function HerdWeightTrend({ animals, colours, onPick }: {
  animals: Row[];
  /** herdId -> colour, kept by the caller so an animal keeps hers while the selection changes. */
  colours?: Record<number, string>;
  /** A tap on a line or name opens that animal's own history. */
  onPick: (herdId: number) => void;
}) {
  const [trend, setTrend] = useState<Trend | null>(null);
  const [range, setRange] = useState<RangeKey>("3m");
  const ids = useMemo(() => animals.map(a => a.herdId).join(","), [animals]);

  useEffect(() => {
    if (!ids) return;
    setTrend(null);
    api.get("/reports/herd-weights/trend", { params: { ids } })
      .then(r => setTrend(r.data))
      .catch(() => setTrend({}));
  }, [ids]);

  const today = new Date();
  const months = RANGES.find(r => r.key === range)!.months;
  const from = months == null ? null : toDay(iso(new Date(today.getFullYear(), today.getMonth() - months, today.getDate())));
  const to = toDay(iso(today));

  // Colour by the animal's place in the whole group, so a range change never repaints her.
  const colourOf = new Map(animals.map((a, i) => [a.herdId, colours?.[a.herdId] ?? SERIES[i] ?? OTHER]));
  const lines = animals
    .map(a => ({ a, pts: (trend?.[a.herdId] ?? []).map(p => ({ x: toDay(p.date), y: p.weightKg })).filter(p => from == null || p.x >= from) }))
    .filter(l => l.pts.length > 0);

  const data = {
    datasets: lines.map(({ a, pts }) => ({
      label: nameOf(a),
      herdId: a.herdId,
      data: pts,
      borderColor: colourOf.get(a.herdId),
      backgroundColor: colourOf.get(a.herdId),
      borderWidth: 2,
      pointRadius: 4,
      pointHoverRadius: 6,
      pointBorderColor: "#ffffff",
      pointBorderWidth: 2,
      tension: 0,
    })),
  };

  return (
    <div className="space-y-3">
      <div className="flex gap-1 flex-wrap" role="tablist" aria-label="Date range">
        {RANGES.map(r => (
          <button key={r.key} type="button" role="tab" aria-selected={range === r.key} onClick={() => setRange(r.key)}
            className={`px-2.5 py-1 rounded-lg text-[12px] font-bold border ${range === r.key ? "bg-slate-800 text-white border-slate-800" : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"}`}>
            {r.label}
          </button>
        ))}
      </div>

      {!trend ? (
        <div className="h-64 flex items-center justify-center text-slate-400 text-sm">Loading…</div>
      ) : lines.length === 0 ? (
        <div className="h-40 flex items-center justify-center text-slate-400 text-sm">No weighings in this range.</div>
      ) : (
        <>
          <div className="h-80">
            <Line
              data={data as any}
              plugins={[endLabels]}
              options={{
                maintainAspectRatio: false,
                animation: false,
                layout: { padding: { right: lines.length <= 4 ? 70 : 12 } },
                interaction: { mode: "nearest", intersect: false },
                onClick: (_e, els, chart) => {
                  const ds: any = els[0] && chart.data.datasets[els[0].datasetIndex];
                  if (ds) onPick(ds.herdId);
                },
                onHover: (e, els) => {
                  const t = e.native?.target as HTMLElement | undefined;
                  if (t) t.style.cursor = els.length ? "pointer" : "default";
                },
                scales: {
                  x: {
                    type: "linear",
                    min: from ?? undefined,
                    max: to,
                    grid: { display: false },
                    border: { color: "#c3c2b7" },
                    ticks: { color: INK_2, font: { size: 11 }, maxTicksLimit: 7, callback: v => fmtDay(Number(v)) },
                  },
                  y: {
                    title: { display: true, text: "Weight (kg)", color: INK_2, font: { size: 11 } },
                    grid: { color: GRID },
                    border: { display: false },
                    ticks: { color: INK_2, font: { size: 11 } },
                  },
                },
                plugins: {
                  legend: { display: false },
                  tooltip: {
                    callbacks: {
                      title: items => (items[0]?.dataset as any)?.label ?? "",
                      label: item => `${fmtDay((item.raw as any).x)} · ${kg((item.raw as any).y)}`,
                    },
                  },
                },
              }}
            />
          </div>
          {/* Legend: each animal's colour and name; a tap opens her own history. */}
          <div className="flex flex-wrap gap-1.5">
            {lines.map(({ a }) => (
              <button key={a.herdId} type="button" onClick={() => onPick(a.herdId)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-slate-200 text-[12px] font-semibold text-slate-700 hover:border-slate-400">
                <span className="w-3.5 h-[3px] rounded-full" style={{ background: colourOf.get(a.herdId) }} />
                {nameOf(a)}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
