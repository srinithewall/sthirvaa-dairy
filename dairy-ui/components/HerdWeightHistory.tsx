"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Bar, Line } from "react-chartjs-2";
import {
  Chart as ChartJS,
  BarController,
  LineController,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Tooltip,
  Filler,
} from "chart.js";
import api from "@/lib/api";
import { CowFace, MOODS, moodOf, useCowFacePoints } from "@/components/CowMood";

ChartJS.register(BarController, LineController, LinearScale, BarElement, LineElement, PointElement, Tooltip, Filler);

/** GET /reports/herd-weights/{id}/history (HerdWeightHistory). */
type Reading = {
  id: number;
  date: string;
  weightKg: number;
  method: string | null;
  heartGirthCm: number | null;
  bcs: number | null;
  bcsDate: string | null;
  changeKg: number | null;
  days: number | null;
  gainGPerDay: number | null;
  /** minimum healthy weight on that day - age, BCS and pregnancy as they were then */
  targetKg: number | null;
  /** target - weight: positive = kg still missing */
  gapKg: number | null;
  targetBasis: string | null;
  ageMonths: number | null;
  daysPregnant: number | null;
  notes: string | null;
};
type MilkMonth = { month: string; litres: number; daysMilked: number; avgPerDay: number | null };
type History = {
  herdId: number;
  tagNumber: string | null;
  animalName: string | null;
  breed: string | null;
  animalStatus: string | null;
  readings: Reading[];
  milk: MilkMonth[];
};

// Same blue as the herd overview above it; milk sits in its own quiet strip so the weight reads first.
const WEIGHT = "#2a78d6";
const INK = "#0b0b0b";
const INK_2 = "#52514e";
const MUTED = "#898781";
const GRID = "#efeeea";
const MILK = "#c9d7e6";
/** Both charts reserve the same left gutter, so their x axes line up month for month. */
const GUTTER = 56;

const METHOD: Record<string, string> = { SCALE: "Scale", HEART_GIRTH_TAPE: "Tape" };
const DAY_MS = 86_400_000;

/** Dates as day numbers so readings sit at their real spacing on the x axis. */
const toDay = (iso: string) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY_MS);
const fromDay = (d: number) => new Date(d * DAY_MS);
const fmtDay = (iso: string | null) =>
  iso ? new Date(iso + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";
const fmtMonth = (d: Date) =>
  `${d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })} '${String(d.getUTCFullYear()).slice(2)}`;
const kg = (n: number) => `${Math.round(n).toLocaleString("en-IN")} kg`;
const signed = (n: number, unit: string) => `${n > 0 ? "+" : n < 0 ? "−" : "±"}${Math.abs(Math.round(n)).toLocaleString("en-IN")} ${unit}`;

/** Writes the BCS under each weighing that has one, so the chart reads without hovering. */
const bcsLabels = {
  id: "bcsLabels",
  afterDatasetsDraw(chart: any) {
    const index = chart.data.datasets.findIndex((d: any) => d.label === "Weight");
    if (index < 0 || !chart.isDatasetVisible(index)) return;
    const points = chart.data.datasets[index].data as any[];
    const { ctx } = chart;
    ctx.save();
    ctx.font = "600 10px system-ui, sans-serif";
    ctx.fillStyle = MUTED;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#ffffff";
    chart.getDatasetMeta(index).data.forEach((el: any, i: number) => {
      const bcs = points[i]?.reading?.bcs;
      if (bcs == null) return;
      const text = `BCS ${bcs}`;
      ctx.strokeText(text, el.x, el.y + 17);
      ctx.fillText(text, el.x, el.y + 17);
    });
    ctx.restore();
  },
};

/** Names the healthy-minimum line at its right end, so it needs no legend entry. */
const minLabel = {
  id: "minLabel",
  afterDatasetsDraw(chart: any) {
    const i = chart.data.datasets.findIndex((d: any) => d.label === "Minimum healthy weight");
    if (i < 0) return;
    const pts = chart.getDatasetMeta(i).data;
    const last = pts[pts.length - 1];
    const value = chart.data.datasets[i].data[pts.length - 1]?.y;
    if (!last || value == null) return;
    const { ctx, chartArea } = chart;
    ctx.save();
    ctx.font = "600 10px system-ui, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillStyle = INK_2;
    ctx.fillText(`Healthy min ${kg(value)}`, chartArea.right, last.y - 4);
    ctx.restore();
  },
};

/** Months on the 15th: the same spot as each month's milk bar. */
const monthTicks = (scale: any) => {
  const start = fromDay(scale.min), end = fromDay(scale.max);
  const months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + end.getUTCMonth() - start.getUTCMonth();
  const step = Math.max(1, Math.ceil(months / 10));
  const ticks = [];
  let y = start.getUTCFullYear(), m = start.getUTCMonth();
  for (; Date.UTC(y, m, 15) / DAY_MS <= scale.max; m += step) {
    const v = Date.UTC(y, m, 15) / DAY_MS;
    if (v >= scale.min) ticks.push({ value: v });
  }
  scale.ticks = ticks;
};

export default function HerdWeightHistory({ herdId }: { herdId: number }) {
  const [data, setData] = useState<History | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  // Cow faces for the weighings; plain dots until the pictures have loaded.
  const faces = useCowFacePoints(26);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError("");
    api.get(`/reports/herd-weights/${herdId}/history`)
      .then(res => { if (live) setData(res.data); })
      .catch(() => { if (live) setError("Could not load this animal's weight history."); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [herdId]);

  const readings = useMemo(() => data?.readings ?? [], [data]);
  const milk = useMemo(() => (data?.milk ?? []).filter(m => m.avgPerDay != null), [data]);

  const summary = useMemo(() => {
    if (readings.length === 0) return null;
    const first = readings[0], last = readings[readings.length - 1];
    const days = toDay(last.date) - toDay(first.date);
    return {
      first,
      last,
      totalKg: last.weightKg - first.weightKg,
      days,
      gain: days > 0 ? Math.round(((last.weightKg - first.weightKg) * 1000) / days) : null,
    };
  }, [readings]);

  // x range: first weighing (or first milk month) to the last, padded a little either side.
  const range = useMemo(() => {
    const xs = [...readings.map(r => toDay(r.date)), ...milk.map(m => toDay(m.month) + 14)];
    if (xs.length === 0) return null;
    const min = Math.min(...xs), max = Math.max(...xs);
    const pad = Math.max(7, Math.round((max - min) * 0.04));
    return { min: min - pad, max: max + pad };
  }, [readings, milk]);

  const tooltip = {
    backgroundColor: "#ffffff",
    titleColor: INK,
    bodyColor: INK_2,
    borderColor: "#e4e2dc",
    borderWidth: 1,
    padding: 10,
    cornerRadius: 10,
    displayColors: false,
    titleFont: { size: 12, weight: 700 },
    bodyFont: { size: 12 },
  };

  const weightData = {
    datasets: [
      {
        label: "Weight",
        data: readings.map(r => ({ x: toDay(r.date), y: r.weightKg, reading: r })),
        borderColor: WEIGHT,
        borderWidth: 2.5,
        tension: 0.35,
        cubicInterpolationMode: "monotone" as const,
        // Soft blue wash under the line, fading to nothing at the bottom.
        fill: "start",
        backgroundColor: (ctx: any) => {
          const area = ctx.chart.chartArea;
          if (!area) return "rgba(42,120,214,0.08)";
          const g = ctx.chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
          g.addColorStop(0, "rgba(42,120,214,0.20)");
          g.addColorStop(1, "rgba(42,120,214,0)");
          return g;
        },
        // Her mood that day as a cow face; a plain point when there is no healthy minimum to judge by.
        pointStyle: readings.map(r => {
          const mood = moodOf(r.weightKg, r.targetKg);
          return mood && faces ? faces[mood.key] : "circle";
        }),
        pointBackgroundColor: WEIGHT,
        pointBorderColor: "#ffffff",
        pointBorderWidth: 2,
        pointRadius: faces ? 15 : 5,
        pointHoverRadius: faces ? 15 : 7,
        order: 1,
      },
      {
        label: "Minimum healthy weight",
        data: readings.filter(r => r.targetKg != null).map(r => ({ x: toDay(r.date), y: r.targetKg, reading: r })),
        borderColor: "rgba(11,11,11,0.55)",
        borderWidth: 1.25,
        borderDash: [5, 5],
        tension: 0,
        pointRadius: 0,
        pointHoverRadius: 0,
        fill: false,
        order: 2,
      },
    ],
  };

  const xScale = (showLabels: boolean) => ({
    type: "linear",
    min: range?.min,
    max: range?.max,
    grid: { display: false },
    border: { display: showLabels, color: "#dcdad3" },
    afterBuildTicks: monthTicks,
    ticks: { display: showLabels, color: MUTED, font: { size: 11, weight: 600 }, padding: 6, callback: (v: number) => fmtMonth(fromDay(v)) },
  });
  const gutter = (scale: any) => { scale.width = GUTTER; };

  const weightOptions: any = {
    responsive: true,
    maintainAspectRatio: false,
    layout: { padding: { top: 18, right: 8 } },
    interaction: { mode: "nearest", axis: "x", intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        ...tooltip,
        filter: (item: any) => item.dataset.label === "Weight",
        callbacks: {
          title: (items: any[]) => fmtDay(items[0]?.raw?.reading?.date ?? null),
          label: (item: any) => {
            const r: Reading = item.raw.reading;
            const lines = [`${kg(r.weightKg)}${r.method ? ` · ${METHOD[r.method] ?? r.method}` : ""}`];
            if (r.changeKg != null && r.days != null) {
              lines.push(`${signed(r.changeKg, "kg")} in ${r.days} day${r.days === 1 ? "" : "s"}`);
            }
            if (r.targetKg != null) {
              lines.push(r.gapKg != null && r.gapKg > 0 ? `${kg(r.gapKg)} short of ${kg(r.targetKg)}` : `Above healthy min ${kg(r.targetKg)}`);
            }
            const mood = moodOf(r.weightKg, r.targetKg);
            if (mood) lines.push(`Mood: ${mood.label}`);
            if (r.bcs != null) lines.push(`BCS ${r.bcs}`);
            if (r.daysPregnant != null) lines.push(`${r.daysPregnant} days pregnant`);
            return lines;
          },
        },
      },
    },
    scales: {
      x: xScale(milk.length === 0),
      y: {
        beginAtZero: false,
        grace: "12%",
        afterFit: gutter,
        grid: { color: GRID, drawTicks: false },
        border: { display: false },
        ticks: { color: MUTED, font: { size: 11 }, padding: 8, maxTicksLimit: 5, callback: (v: number) => `${v} kg` },
      },
    },
  };

  const milkData = {
    datasets: [{
      label: "Milk",
      data: milk.map(m => ({ x: toDay(m.month) + 14, y: m.avgPerDay, month: m })),
      backgroundColor: MILK,
      hoverBackgroundColor: "#9fb8d3",
      borderRadius: 4,
      borderSkipped: "bottom" as const,
      maxBarThickness: 22,
    }],
  };

  /** Milk per day written above each bar. */
  const milkLabels = {
    id: "milkLabels",
    afterDatasetsDraw(chart: any) {
      const { ctx } = chart;
      ctx.save();
      ctx.font = "600 10px system-ui, sans-serif";
      ctx.fillStyle = INK_2;
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      chart.getDatasetMeta(0).data.forEach((el: any, i: number) => {
        const v = chart.data.datasets[0].data[i]?.y;
        if (v != null) ctx.fillText(`${v} L`, el.x, el.y - 3);
      });
      ctx.restore();
    },
  };

  const milkOptions: any = {
    responsive: true,
    maintainAspectRatio: false,
    layout: { padding: { top: 14, right: 8 } },
    plugins: {
      legend: { display: false },
      tooltip: {
        ...tooltip,
        callbacks: {
          title: (items: any[]) => fmtMonth(new Date(items[0].raw.month.month + "T00:00:00Z")),
          label: (item: any) => {
            const m: MilkMonth = item.raw.month;
            return `${m.avgPerDay} L/day · ${Math.round(m.litres).toLocaleString("en-IN")} L over ${m.daysMilked} day${m.daysMilked === 1 ? "" : "s"}`;
          },
        },
      },
    },
    scales: {
      x: xScale(true),
      y: {
        beginAtZero: true,
        afterFit: gutter,
        grid: { display: false },
        border: { display: false },
        ticks: { display: false },
        grace: "25%",
      },
    },
  };

  const rowsNewestFirst = [...readings].reverse();

  if (loading && !data) {
    return <div className="h-64 flex items-center justify-center text-slate-400">Loading weight history...</div>;
  }
  if (error) return <div className="h-40 flex items-center justify-center text-red-600 text-sm">{error}</div>;
  if (!data) return null;

  return (
    <div className={`space-y-4 ${loading ? "opacity-60" : ""}`}>
      {summary ? (
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Latest</div>
            <div className="text-xl font-bold text-slate-800 mt-1">{kg(summary.last.weightKg)}</div>
            <div className="text-[11px] text-slate-500">{fmtDay(summary.last.date)}</div>
          </div>
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Average daily gain</div>
            <div className={`text-xl font-bold mt-1 ${(summary.gain ?? 0) < 0 ? "text-red-700" : "text-slate-800"}`}>
              {summary.gain != null ? signed(summary.gain, "g/day") : "—"}
            </div>
            <div className="text-[11px] text-slate-500">{summary.days > 0 ? `over ${summary.days} days` : "needs two weighings"}</div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-500">
          This animal has not been weighed yet. Weigh it from the Weight Round or its herd card to start a history.
        </div>
      )}

      {range && (
        <div className="rounded-2xl border border-slate-200 bg-gradient-to-b from-white to-slate-50/60 p-4 space-y-3">
          {/* Legend: line, minimum, and the cow-face key in one quiet row. */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-slate-600">
            <span className="flex items-center gap-1.5 font-semibold text-slate-700">
              <span className="w-4 h-[3px] rounded-full" style={{ background: WEIGHT }} /> Weight
            </span>
            <span className="flex items-center gap-1.5 font-semibold text-slate-700">
              <span className="w-4 border-t-[1.5px] border-dashed border-slate-600" /> Healthy minimum
            </span>
            {readings.some(r => moodOf(r.weightKg, r.targetKg)) && (
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:ml-auto">
                {MOODS.map(m => (
                  <span key={m.key} className="flex items-center gap-1" title={m.range}>
                    <CowFace mood={m} size={22} />
                    <span className="text-slate-600">{m.label}</span>
                  </span>
                ))}
              </span>
            )}
          </div>

          <div className="h-64">
            <Line data={weightData as any} options={weightOptions} plugins={[minLabel, bcsLabels]} />
          </div>

          {milk.length > 0 && (
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400" style={{ paddingLeft: GUTTER }}>
                Milk · L/day, monthly average
              </div>
              <div className="h-24">
                <Bar data={milkData as any} options={milkOptions} plugins={[milkLabels]} />
              </div>
            </div>
          )}
        </div>
      )}

      {readings.length > 0 && (
        <div className="overflow-x-auto -mx-2">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                <th className="px-2 py-2 font-bold">Date</th>
                <th className="px-2 py-2 font-bold text-right">Weight</th>
                <th className="px-2 py-2 font-bold text-right">Girth</th>
                <th className="px-2 py-2 font-bold text-right">Change</th>
                <th className="px-2 py-2 font-bold text-right">Daily gain</th>
                <th className="px-2 py-2 font-bold text-right">Healthy minimum</th>
                <th className="px-2 py-2 font-bold">BCS</th>
              </tr>
            </thead>
            <tbody>
              {rowsNewestFirst.map(r => (
                <tr key={r.id} className="border-b border-slate-100 align-top">
                  <td className="px-2 py-2 whitespace-nowrap">
                    <div className="font-semibold text-slate-800">{fmtDay(r.date)}</div>
                  </td>
                  <td className="px-2 py-2 text-right whitespace-nowrap">
                    <div className="font-semibold text-slate-800">{kg(r.weightKg)}</div>
                    {r.method && <div className="text-[11px] text-slate-500">{METHOD[r.method] ?? r.method}</div>}
                  </td>
                  <td className="px-2 py-2 text-right whitespace-nowrap">
                    {r.heartGirthCm ? <span className="font-semibold text-slate-800">{Math.round(r.heartGirthCm)} cm</span> : <span className="text-slate-400">—</span>}
                  </td>
                  <td className={`px-2 py-2 text-right whitespace-nowrap ${(r.changeKg ?? 0) < 0 ? "text-red-700 font-semibold" : "text-slate-700"}`}>
                    {r.changeKg != null ? (
                      <div>{signed(r.changeKg, "kg")}</div>
                    ) : <span className="text-slate-400">—</span>}
                  </td>
                  <td className={`px-2 py-2 text-right whitespace-nowrap ${(r.gainGPerDay ?? 0) < 0 ? "text-red-700 font-semibold" : "text-slate-700"}`}>
                    {r.gainGPerDay != null ? signed(r.gainGPerDay, "g/day") : <span className="text-slate-400">—</span>}
                  </td>
                  <td className="px-2 py-2 text-right whitespace-nowrap" title={r.targetBasis ?? undefined}>
                    {r.targetKg != null ? (
                      <>
                        <div className="text-slate-800">{kg(r.targetKg)}</div>
                        <div className={`text-[11px] ${(r.gapKg ?? 0) > 0 ? "text-red-700 font-semibold" : "text-green-700"}`}>
                          {(r.gapKg ?? 0) > 0 ? `▼ ${kg(r.gapKg!)} short` : "✓ met"}
                        </div>
                      </>
                    ) : <span className="text-slate-400 text-xs">No target</span>}
                  </td>
                  <td className="px-2 py-2 whitespace-nowrap">
                    {r.bcs != null ? (
                      <div className="text-slate-800">{r.bcs}</div>
                    ) : <span className="text-slate-400 text-xs">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
