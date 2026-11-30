"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Line } from "react-chartjs-2";
import { Chart as ChartJS, LineController, LinearScale, LineElement, PointElement, Tooltip } from "chart.js";
import api from "@/lib/api";
import { nameOf, type Row } from "@/components/HerdWeightOverview";

ChartJS.register(LineController, LinearScale, LineElement, PointElement, Tooltip);

/** GET /reports/herd-weights/trend: every reading per animal, oldest first. */
type Trend = Record<string, { date: string; weightKg: number }[]>;

// Too many animals for a colour each: the herd is quiet grey, the selected animal is blue.
const SELECTED = "#2a78d6";
const OTHERS = "#c3c2b7";
const INK = "#0b0b0b";
const INK_2 = "#52514e";
const GRID = "#ececea";
const DAY_MS = 86_400_000;

const toDay = (iso: string) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY_MS);
const fmtDay = (d: number) => new Date(d * DAY_MS).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const kg = (n: number) => `${Math.round(n).toLocaleString("en-IN")} kg`;

/** Writes the selected animal's name at the end of her line. */
const endLabel = {
  id: "endLabel",
  afterDatasetsDraw(chart: any) {
    const i = chart.data.datasets.findIndex((d: any) => d.selected);
    if (i < 0) return;
    const pts = chart.getDatasetMeta(i).data;
    const last = pts[pts.length - 1];
    if (!last) return;
    const { ctx } = chart;
    ctx.save();
    ctx.font = "700 11px sans-serif";
    ctx.fillStyle = INK;
    ctx.textBaseline = "middle";
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#ffffff";
    ctx.strokeText(chart.data.datasets[i].label, last.x + 8, last.y);
    ctx.fillText(chart.data.datasets[i].label, last.x + 8, last.y);
    ctx.restore();
  },
};

export default function HerdWeightTrend({ animals, selectedId, onSelect }: {
  animals: Row[];
  selectedId: number | null;
  onSelect: (herdId: number) => void;
}) {
  const [trend, setTrend] = useState<Trend | null>(null);
  const ids = useMemo(() => animals.map(a => a.herdId).join(","), [animals]);

  useEffect(() => {
    if (!ids) return;
    api.get("/reports/herd-weights/trend", { params: { ids } })
      .then(r => setTrend(r.data))
      .catch(() => setTrend({}));
  }, [ids]);

  const weighed = animals.filter(a => (trend?.[a.herdId]?.length ?? 0) > 0);

  const data = useMemo(() => ({
    // Selected animal last, so her line draws on top of the herd.
    datasets: [...weighed]
      .sort((a, b) => Number(a.herdId === selectedId) - Number(b.herdId === selectedId))
      .map(a => {
        const on = a.herdId === selectedId;
        return {
          label: nameOf(a),
          herdId: a.herdId,
          selected: on,
          data: trend![a.herdId].map(p => ({ x: toDay(p.date), y: p.weightKg })),
          borderColor: on ? SELECTED : OTHERS,
          backgroundColor: on ? SELECTED : OTHERS,
          borderWidth: on ? 2.5 : 1.5,
          pointRadius: on ? 4 : 2,
          pointHoverRadius: 6,
          pointBorderColor: "#ffffff",
          pointBorderWidth: on ? 2 : 0,
          tension: 0,
        };
      }),
  }), [weighed, trend, selectedId]);

  if (!trend) return <div className="h-40 flex items-center justify-center text-slate-400 text-sm">Loading…</div>;
  if (weighed.length === 0) return null;

  return (
    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-3">
      <h2 className="font-bold text-slate-700">Weight over time · all animals</h2>
      <div className="h-72">
        <Line
          data={data as any}
          plugins={[endLabel]}
          options={{
            maintainAspectRatio: false,
            animation: false,
            layout: { padding: { right: 70 } },
            interaction: { mode: "nearest", intersect: false },
            onClick: (_e, els, chart) => {
              const ds: any = els[0] && chart.data.datasets[els[0].datasetIndex];
              if (ds) onSelect(ds.herdId);
            },
            onHover: (e, els) => {
              const t = e.native?.target as HTMLElement | undefined;
              if (t) t.style.cursor = els.length ? "pointer" : "default";
            },
            scales: {
              x: {
                type: "linear",
                grid: { display: false },
                border: { color: "#c3c2b7" },
                ticks: { color: INK_2, font: { size: 11 }, maxTicksLimit: 7, callback: v => fmtDay(Number(v)) },
              },
              y: {
                beginAtZero: true,
                grid: { color: GRID },
                border: { display: false },
                ticks: { color: INK_2, font: { size: 11 }, callback: v => `${v} kg` },
              },
            },
            plugins: {
              legend: { display: false },
              tooltip: {
                displayColors: false,
                callbacks: {
                  title: items => (items[0]?.dataset as any)?.label ?? "",
                  label: item => `${fmtDay((item.raw as any).x)} · ${kg((item.raw as any).y)}`,
                },
              },
            },
          }}
        />
      </div>
      {/* Every animal by name: the legend, and a tap selects her line. */}
      <div className="flex flex-wrap gap-1.5">
        {weighed.map(a => {
          const on = a.herdId === selectedId;
          return (
            <button key={a.herdId} type="button" onClick={() => onSelect(a.herdId)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[12px] font-semibold ${on ? "border-[#2a78d6] text-slate-900 bg-blue-50" : "border-slate-200 text-slate-600 hover:border-slate-400"}`}>
              <span className="w-3 h-0.5 rounded-full" style={{ background: on ? SELECTED : OTHERS }} />
              {nameOf(a)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
