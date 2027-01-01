'use client';

import React, { useEffect, useState } from 'react';
import api, { formatImageUrl } from '@/lib/api';
import { Milk, RefreshCw } from 'lucide-react';

interface CalfRow {
  herdId: number;
  animalName?: string;
  tagNumber?: string;
  imageUrl?: string | null;
  birthDate?: string;
  totalLitres: number;
  daysFed: number;
  avgPerDay: number;
  firstFed: string;
  lastFed: string;
  value: number;
  daily: { date: string; litres: number }[];
}

const PERIODS = [
  { key: 30, label: '30 days' },
  { key: 120, label: '120 days' },
  { key: 365, label: '1 year' },
];

// Local calendar date (toISOString is UTC, a day behind in IST before 5:30 am)
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ageDays = (s?: string) => (s ? Math.floor((Date.now() - new Date(s + 'T00:00:00').getTime()) / 86400000) : null);
const short = (s: string) => new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** Milk fed to each calf: litres, days, average and value, with a bar for every day. */
export default function CalfMilkPanel() {
  const [period, setPeriod] = useState(120);
  const [rows, setRows] = useState<CalfRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const to = new Date();
    const from = new Date(Date.now() - period * 86400000);
    api.get('/milk-dispatch/calves', { params: { from: iso(from), to: iso(to) } })
      .then(r => setRows(r.data || []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [period]);

  const totalL = rows.reduce((a, r) => a + r.totalLitres, 0);
  const totalV = rows.reduce((a, r) => a + r.value, 0);

  return (
    <div>
      <div className="flex items-center gap-2 mb-4 flex-wrap">
        {PERIODS.map(p => (
          <button key={p.key} onClick={() => setPeriod(p.key)}
            className={`px-3 py-1.5 rounded-full text-[12px] font-bold border ${period === p.key ? 'bg-brand text-white border-brand' : 'bg-white text-text2 border-border-custom'}`}>
            {p.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-3 mb-5">
        <Tile label="Calves" value={String(rows.length)} />
        <Tile label="Milk fed" value={`${Math.round(totalL).toLocaleString('en-IN')} L`} />
        <Tile label="Milk value" value={`₹${Math.round(totalV).toLocaleString('en-IN')}`} />
      </div>

      {loading ? (
        <div className="flex items-center justify-center p-8 text-text3 text-sm"><RefreshCw size={16} className="animate-spin mr-2" /> Loading…</div>
      ) : rows.length === 0 ? (
        <div className="p-8 text-center text-text3 text-sm">No calf feeding in this period</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {rows.map(r => <CalfCard key={r.herdId} r={r} days={period} />)}
        </div>
      )}
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white p-4 rounded-radius-custom-lg border border-border-custom card-shadow">
      <div className="text-[10px] text-text3 uppercase font-bold tracking-wider">{label}</div>
      <div className="text-xl font-black text-brand-dark mt-0.5">{value}</div>
    </div>
  );
}

function CalfCard({ r, days }: { r: CalfRow; days: number }) {
  const img = r.imageUrl ? formatImageUrl(r.imageUrl) : null;
  const age = ageDays(r.birthDate);
  // One bar per day of the period, empty where nothing was fed
  const byDate = new Map(r.daily.map(d => [d.date, d.litres]));
  const span = Math.min(days, 120);
  const bars: { date: string; litres: number }[] = [];
  for (let i = span - 1; i >= 0; i--) {
    const d = iso(new Date(Date.now() - i * 86400000));
    bars.push({ date: d, litres: byDate.get(d) || 0 });
  }
  const max = Math.max(1, ...bars.map(b => b.litres));

  return (
    <div className="bg-white rounded-radius-custom-lg border border-border-custom card-shadow p-4">
      <div className="flex items-center gap-3">
        {img
          ? <img src={img} alt="" className="w-12 h-12 rounded-full object-cover border border-border-custom" />
          : <div className="w-12 h-12 rounded-full bg-sky-50 flex items-center justify-center text-sky-500"><Milk size={20} /></div>}
        <div className="min-w-0 flex-1">
          <div className="font-bold text-text truncate">{r.animalName || r.tagNumber || `#${r.herdId}`}</div>
          <div className="text-[11px] text-text3">{r.tagNumber}{age != null ? ` · ${age} days old` : ''}</div>
        </div>
        <div className="text-right">
          <div className="text-xl font-black text-brand-dark">{r.totalLitres} L</div>
          <div className="text-[11px] text-text3">₹{Math.round(r.value).toLocaleString('en-IN')}</div>
        </div>
      </div>

      <div className="flex items-end gap-px h-14 mt-3" title={`Last ${span} days`}>
        {bars.map(b => (
          <div key={b.date} title={`${short(b.date)}: ${b.litres} L`}
            className={`flex-1 rounded-t-sm ${b.litres > 0 ? 'bg-sky-400' : 'bg-surface2'}`}
            style={{ height: `${b.litres > 0 ? Math.max(8, (b.litres / max) * 100) : 4}%` }} />
        ))}
      </div>

      <div className="flex gap-2 mt-3 flex-wrap text-[11px] font-bold">
        <span className="px-2 py-1 rounded-full bg-sky-50 text-sky-700">{r.avgPerDay} L/day</span>
        <span className="px-2 py-1 rounded-full bg-surface2 text-text2">{r.daysFed} days fed</span>
        <span className="px-2 py-1 rounded-full bg-surface2 text-text2">{short(r.firstFed)} – {short(r.lastFed)}</span>
      </div>
    </div>
  );
}
