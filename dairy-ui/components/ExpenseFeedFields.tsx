'use client';

import React from 'react';

/** What a bill is: the feed type and how much (feed bills), and which side of the herd it is for. */
export interface FeedInfo {
  feedType: string | null;
  quantity: string;
  unit: string;
  /** HERD (milking and dry cows), YOUNG (calves and heifers) or AUTO (worked out from the bill). */
  herdSide: 'AUTO' | 'HERD' | 'YOUNG';
}

export const EMPTY_FEED_INFO: FeedInfo = { feedType: null, quantity: '', unit: 'BAG', herdSide: 'AUTO' };

export const FEED_TYPES: [string, string][] = [
  ['CONCENTRATE', 'Concentrate'],
  ['DRY_FODDER', 'Dry fodder'],
  ['GREEN_FODDER', 'Green fodder'],
  ['BRAN', 'Bran'],
  ['MINERAL', 'Mineral'],
  ['CALF_FEED', 'Calf feed'],
  ['OTHER', 'Other'],
];
export const feedTypeLabel = (t?: string | null) => FEED_TYPES.find(([k]) => k === t)?.[1] ?? null;

const UNITS = ['BAG', 'KG', 'ROLL', 'LOAD', 'L', 'NOS'];
const UNIT_LABEL: Record<string, string> = { BAG: 'bags', KG: 'kg', ROLL: 'rolls', LOAD: 'loads', L: 'litres', NOS: 'nos' };
export const unitLabel = (u?: string | null) => (u ? UNIT_LABEL[u] ?? u.toLowerCase() : '');

/** Same words the backend groups feed bills by (CostTrackerService). */
export const isFeedCategory = (name?: string | null) =>
  !!name && /feed|fodder|mineral|silage|hay|straw|concentrate|grass|calcium|bran|cake/i.test(name);

/** From a saved bill, for the edit form. */
export function feedInfoOf(e: { feedType?: string | null; quantity?: number | null; unit?: string | null; herdSide?: string | null }): FeedInfo {
  return {
    feedType: e.feedType ?? null,
    quantity: e.quantity != null ? String(e.quantity) : '',
    unit: e.unit ?? 'BAG',
    herdSide: e.herdSide === 'HERD' || e.herdSide === 'YOUNG' ? e.herdSide : 'AUTO',
  };
}

/** For the save payload. */
export function feedPayload(f: FeedInfo, feed: boolean) {
  const qty = parseFloat(f.quantity);
  return {
    feedType: feed ? f.feedType : null,
    quantity: feed && qty > 0 ? qty : null,
    unit: feed && qty > 0 ? f.unit : null,
    herdSide: f.herdSide,
  };
}

const chip = (on: boolean) =>
  `px-2.5 py-1.5 rounded-lg border text-[12px] font-bold ${on ? 'bg-[#1b4332] text-white border-[#1b4332]' : 'bg-white text-text2 border-border-custom'}`;

export default function ExpenseFeedFields({ value, onChange, feed, amount }: {
  value: FeedInfo; onChange: (f: FeedInfo) => void; feed: boolean; amount: string;
}) {
  const set = (p: Partial<FeedInfo>) => onChange({ ...value, ...p });
  const qty = parseFloat(value.quantity);
  const amt = parseFloat(amount);
  return (
    <>
      {feed && (
        <div className="mb-6">
          <label className="block text-[11px] font-bold text-text3 uppercase mb-2">Feed</label>
          <div className="flex flex-wrap gap-1.5">
            {FEED_TYPES.map(([k, label]) => (
              <button key={k} type="button" className={chip(value.feedType === k)}
                onClick={() => set({ feedType: value.feedType === k ? null : k })}>{label}</button>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-2">
            <input type="number" min={0} value={value.quantity} onChange={e => set({ quantity: e.target.value })}
              placeholder="Qty" aria-label="Quantity"
              className="w-20 text-sm font-bold text-text border-b border-border-custom outline-none py-1 tabular-nums" />
            <select value={value.unit} onChange={e => set({ unit: e.target.value })} aria-label="Unit"
              className="text-sm font-bold text-text border-b border-border-custom outline-none py-1 bg-white">
              {UNITS.map(u => <option key={u} value={u}>{unitLabel(u)}</option>)}
            </select>
            {qty > 0 && amt > 0 && (
              <span className="ml-auto text-[12px] font-black text-text2 tabular-nums">
                ₹{Math.round(amt / qty).toLocaleString('en-IN')} / {unitLabel(value.unit).replace(/s$/, '')}
              </span>
            )}
          </div>
        </div>
      )}
      <div className="mb-6">
        <label className="block text-[11px] font-bold text-text3 uppercase mb-2">For</label>
        <div className="grid grid-cols-3 gap-1.5">
          {([['AUTO', 'Auto'], ['HERD', 'Milking herd'], ['YOUNG', 'Calves & heifers']] as const).map(([k, label]) => (
            <button key={k} type="button" className={chip(value.herdSide === k)} onClick={() => set({ herdSide: k })}>{label}</button>
          ))}
        </div>
      </div>
    </>
  );
}
