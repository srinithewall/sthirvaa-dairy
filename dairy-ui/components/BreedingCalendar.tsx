'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, X, MapPin, ChevronLeft, ChevronRight, Info, Thermometer, Flame, CloudRain, CheckCircle2, Baby } from 'lucide-react';
import api from '@/lib/api';
import { isoToday, addDays, type HeatEventLike } from '@/lib/heat';
import { PD_AFTER_AI_DAYS } from '@/lib/breeding';
import {
  MONTHS, WEEK_DAYS, SHADE_LABEL, cowBreeding, gestationDays, weekShades, weekDetail, slotOf, heatPlan,
  type EventLike, type FarmClimate, type Shade, type HeatMark,
} from '@/lib/breedingCalendar';

/** Week of the month a day falls in: 0 = 1st-7th ... 4 = 29th onwards. */
const weekOf = (iso: string) => Math.min(4, Math.floor((+iso.slice(8, 10) - 1) / 7));

/** Greens = fine to good, reds only for real heat, darkest at the peak. */
const SHADE_BG = ['bg-emerald-500', 'bg-emerald-300', 'bg-emerald-100', 'bg-rose-200', 'bg-rose-400', 'bg-rose-600'];
const SHADE_TEXT = ['text-emerald-700', 'text-emerald-600', 'text-emerald-600', 'text-rose-500', 'text-rose-600', 'text-rose-700'];

/** One plain sentence for an AI week: chance of conceiving and where the calf lands. */
const aiVerdict = (conceive: number, calf: number) =>
  conceive <= 2 && calf <= 2 ? 'Good week for AI.'
  : conceive <= 2 ? 'Good week to conceive, but the calf comes in hot months.'
  : calf <= 2 ? 'Heat lowers the chance this week, but the calf comes in a good season.'
  : 'Hot week, and the calf also comes in hot months.';

const AI_TIP = 'If she is in heat, still do AI: waiting costs 21 days. Do it early morning, keep her in shade, wet her or run fans for an hour before and after, plenty of cool water.';
const CALVING_EFFECT = [
  'Cool months ahead with green fodder: she can reach a good milk peak.',
  'Mild months ahead: good start to her lactation.',
  'Warm but manageable months after calving.',
  'Her first 3 months are hot: lower milk peak, more mastitis risk.',
  'Hot first 3 months: lower milk peak, more mastitis and milk-fever risk, slower to come back in heat.',
  'Calving into the hottest months: lowest milk peak and most health risk.',
];
const CALF_RISK_TIP = 'Skipping a heat moves the calf only 3 weeks, so moving it out of Mar-May takes months of lost milk. Usually better to AI and get ready for that calving: fans, shade, green fodder or silage.';
const CALVING_TIP = 'Keep fans and shade ready, plan green fodder or silage, give mineral mixture and plenty of water.';

interface Props {
  open: boolean;
  onClose: () => void;
  herdId: number;
  animalName?: string;
  animalType?: string;
  events: HeatEventLike[];
  /** Previous / next animal in the herd list order. */
  nav?: { index: number; total: number; prev?: string; next?: string; go: (d: -1 | 1) => void };
}

/** Pop-up breeding calendar: each week shaded for AI or calving from the farm's weather, tap a week for why. */
export default function BreedingCalendar({ open, onClose, herdId, animalName, animalType, events, nav }: Props) {
  const [farmEvents, setFarmEvents] = useState<EventLike[] | null>(null);
  useEffect(() => {
    if (!open || farmEvents) return;
    api.get('/herds/events/all').then(r => setFarmEvents(r.data || [])).catch(() => setFarmEvents([]));
  }, [open, herdId, farmEvents]);

  // The farm location's week-by-week weather decides the shades.
  const [climate, setClimate] = useState<FarmClimate | null>(null);
  useEffect(() => {
    if (!open || (climate && !climate.error)) return;
    api.get('/farm/climate').then(r => setClimate(r.data))
      .catch(e => setClimate(e?.response?.data?.location ? e.response.data : { location: 'Hoskote', error: 'offline' }));
    // Fetched once per opening; a failed load is retried next time.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const today = isoToday();
  const shades = useMemo(() => weekShades(climate, farmEvents ?? [], today), [climate, farmEvents, today]);
  const fromClimate = shades.fromClimate;
  const cow = useMemo(() => cowBreeding(events, animalType, today), [events, animalType, today]);

  // AI date to check: her open AI if she has one, else today. The user can pick any date.
  const defaultAi = cow.aiDate && cow.edd ? cow.aiDate : today;
  const [aiInput, setAiInput] = useState('');
  // Which verdict colours the calendar: best / avoid months for AI, or for calving.
  const [mode, setMode] = useState<'AI' | 'CALVING'>('AI');
  // The week whose explanation is shown (year-month and week); null = the AI or calf week.
  const [picked, setPicked] = useState<{ ym: string; w: number } | null>(null);
  // Show her heats (recorded and expected) on the calendar.
  const [showHeats, setShowHeats] = useState(false);
  useEffect(() => { if (open) { setAiInput(defaultAi); setPicked(null); } }, [open, defaultAi]);
  if (!open) return null;

  const aiDate = /^\d{4}-\d{2}-\d{2}$/.test(aiInput) ? aiInput : defaultAi;
  const isHerAi = aiDate === cow.aiDate;
  const edd = addDays(aiDate, gestationDays(animalType));
  const pdDate = addDays(aiDate, PD_AFTER_AI_DAYS);

  // Twelve months from the AI month, so the calving week is in view.
  const view = Array.from({ length: 12 }, (_, i) => {
    const y = +aiDate.slice(0, 4), m0 = +aiDate.slice(5, 7) - 1 + i;
    return { y: y + Math.floor(m0 / 12), m: m0 % 12 };
  });
  const ym = (iso: string) => iso.slice(0, 7);
  const last = view[view.length - 1];
  const viewEnd = `${last.y}-${String(last.m + 1).padStart(2, '0')}-31`;
  const heats = heatPlan(events, aiDate, pdDate, edd, viewEnd, today);
  const heatIn = (key: string, w: number): HeatMark | undefined =>
    showHeats ? heats.marks.find(h => ym(h.date) === key && weekOf(h.date) === w) : undefined;

  // Explained week: the tapped one, else the AI week (AI view) or the calf week (calving view).
  const focusIso = mode === 'AI' ? aiDate : edd;
  const sel = picked ?? { ym: ym(focusIso), w: weekOf(focusIso) };
  const selSlot = (+sel.ym.slice(5, 7) - 1) * 5 + sel.w;
  const detail = weekDetail(climate, selSlot, mode, farmEvents ?? [], today);
  const selMonth = MONTHS[+sel.ym.slice(5, 7) - 1];

  // Where the calf of an AI in a given week would land, and how hot that is for calving.
  const gest = gestationDays(animalType);
  const midWeek = (key: string, w: number) => `${key}-${String(Math.min(28, w * 7 + 4)).padStart(2, '0')}`;
  const calfOf = (key: string, w: number) => {
    const isAiWeek = ym(aiDate) === key && weekOf(aiDate) === w;
    const date = isAiWeek ? edd : addDays(midWeek(key, w), gest);
    return { date, shade: shades.calving[slotOf(date)], exact: isAiWeek };
  };
  const selCalf = calfOf(sel.ym, sel.w);
  // AI view: a week is only as good as the worse of conceiving then and where its calf lands.
  const cellShade = (key: string, w: number, slot: number): Shade =>
    mode === 'AI' ? Math.max(shades.ai[slot], calfOf(key, w).shade) as Shade : shades.calving[slot];

  const selConceive = shades.ai[selSlot];
  const selShown = cellShade(sel.ym, sel.w, selSlot);
  const selHeat = heatIn(sel.ym, sel.w);
  const calfDetail = weekDetail(climate, slotOf(selCalf.date), 'CALVING', farmEvents ?? [], today);
  const fmtDay = (iso: string) => `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`;

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2500] flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="bg-white w-full max-w-5xl max-h-[96vh] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200"
        onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3 bg-[#064e3b] flex-shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <CalendarDays size={17} className="text-white flex-shrink-0"/>
            {nav && (
              <button type="button" onClick={() => nav.go(-1)} title={nav.prev ? `Previous: ${nav.prev}` : 'Previous'}
                className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center flex-shrink-0"><ChevronLeft size={18}/></button>
            )}
            <h3 className="text-[15px] font-bold text-white truncate">{animalName || 'Breeding calendar'}</h3>
            {nav && (<>
              <button type="button" onClick={() => nav.go(1)} title={nav.next ? `Next: ${nav.next}` : 'Next'}
                className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center flex-shrink-0"><ChevronRight size={18}/></button>
              <span className="text-[11px] font-semibold text-white/60">{nav.index + 1} / {nav.total}</span>
            </>)}
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline-flex items-center gap-1 text-[12px] text-white/80">
              <MapPin size={13}/> {climate?.place || climate?.location || '…'}{climate && !fromClimate ? ' · typical months' : ''}
            </span>
            <button onClick={onClose} title="Close"
              className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"><X size={18}/></button>
          </div>
        </div>

        <div className="overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-[1fr_300px] gap-4">
          {/* LEFT: controls + calendar */}
          <div className="min-w-0 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <input type="date" value={aiInput} onChange={e => { setAiInput(e.target.value); setPicked(null); }}
                title="AI date"
                className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-[14px] font-bold text-slate-900 outline-none focus:border-emerald-500"/>
              {cow.aiDate && cow.edd && !isHerAi && (
                <button type="button" onClick={() => { setAiInput(cow.aiDate!); setPicked(null); }}
                  className="text-[11px] font-semibold text-emerald-700 hover:underline">Her AI</button>
              )}
              <div className="inline-flex p-1 rounded-xl bg-slate-100">
                {(['AI', 'CALVING'] as const).map(k => (
                  <button key={k} type="button" onClick={() => setMode(k)}
                    className={`px-3.5 py-1 rounded-lg text-[12px] font-bold transition-all ${mode === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                    {k === 'AI' ? 'AI' : 'Calving'}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setShowHeats(v => !v)} title="Show her heats: recorded and expected"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-bold border transition-all ${showHeats ? 'bg-orange-500 border-orange-500 text-white' : 'bg-white border-slate-200 text-slate-600 hover:border-orange-300'}`}>
                <Flame size={14}/> Heats
              </button>
            </div>
            <div className="overflow-x-auto">
              <div className="min-w-[400px] space-y-1">
                <div className="grid grid-cols-[52px_repeat(5,1fr)] gap-1 text-[10px] font-semibold text-slate-400 text-center">
                  <div/>
                  {WEEK_DAYS.map(w => <div key={w}>{w}</div>)}
                </div>
                {view.map(({ y, m }) => {
                  const key = `${y}-${String(m + 1).padStart(2, '0')}`;
                  return (
                    <div key={key} className="grid grid-cols-[52px_repeat(5,1fr)] gap-1 items-center">
                      <div className="text-[11px] font-bold text-slate-600">{MONTHS[m]} {String(y).slice(2)}</div>
                      {WEEK_DAYS.map((_, w) => {
                        const isAi = ym(aiDate) === key && weekOf(aiDate) === w;
                        const isEdd = ym(edd) === key && weekOf(edd) === w;
                        const isPd = ym(pdDate) === key && weekOf(pdDate) === w;
                        const isNow = ym(today) === key && weekOf(today) === w;
                        const day = (iso: string) => `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]}`;
                        const slot = m * 5 + w;
                        const shade = cellShade(key, w, slot);
                        const isSel = sel.ym === key && sel.w === w;
                        const marked = isAi || isEdd || isPd;
                        const heat = heatIn(key, w);
                        const calfReason = mode === 'AI' && calfOf(key, w).shade >= 3 && calfOf(key, w).shade > shades.ai[slot];
                        const dark = shade >= 4;
                        return (
                          <button key={w} type="button" onClick={() => setPicked({ ym: key, w })}
                            title={`${WEEK_DAYS[w]} ${MONTHS[m]}: ${SHADE_LABEL[shade]}`}
                            className={`relative h-7 rounded-md flex items-center justify-center gap-1 leading-none transition-all
                              ${isAi ? 'bg-blue-600 text-white' : isEdd ? 'bg-violet-600 text-white' : isPd ? 'bg-slate-700 text-white' : SHADE_BG[shade]}
                              ${isSel ? 'ring-2 ring-offset-1 ring-slate-900' : isNow ? 'outline outline-2 outline-offset-1 outline-slate-400' : ''}`}>
                            {marked ? (
                              <span className="text-[10px] font-bold">{isAi ? 'AI' : isEdd ? 'Calf' : 'PD'} <span className="font-semibold opacity-80">{day(isAi ? aiDate : isEdd ? edd : pdDate)}</span></span>
                            ) : heat ? (
                              <span className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold
                                ${heat.kind === 'SEEN' ? 'bg-orange-500 text-white' : 'bg-white text-orange-600 border border-orange-400'}`}>
                                <Flame size={10}/>{day(heat.date)}
                              </span>
                            ) : isNow ? <span className={`text-[9px] font-bold ${dark ? 'text-white' : 'text-slate-600'}`}>Today</span> : null}
                            {marked && heat && <Flame size={10} className="absolute top-0.5 left-0.5 text-orange-300"/>}
                            {!marked && !heat && calfReason && <Baby size={11} className={`absolute top-0.5 left-0.5 ${dark ? 'text-white/80' : 'text-rose-500'}`}/>}
                            {!marked && !heat && shade >= 3 && <Info size={10} className={`absolute top-0.5 right-0.5 ${dark ? 'text-white/80' : 'text-rose-500'}`}/>}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* RIGHT: why the tapped week looks the way it does - one verdict, then the numbers behind it */}
          <div className="lg:sticky lg:top-0 self-start rounded-2xl border border-slate-200 p-3.5 space-y-3">
            <div className="flex items-center gap-2">
              <span className={`w-3.5 h-3.5 rounded ${SHADE_BG[selShown]}`}/>
              <span className="text-[14px] font-bold text-slate-800">{mode === 'AI' ? 'AI' : 'Calving'} · {WEEK_DAYS[sel.w]} {selMonth}</span>
            </div>
            <p className={`text-[13px] font-semibold ${selShown >= 3 ? 'text-rose-700' : 'text-emerald-700'}`}>
              {mode === 'AI' ? aiVerdict(selConceive, selCalf.shade) : CALVING_EFFECT[selShown]}
            </p>
            {selHeat && (
              <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-orange-50 text-[12px] font-semibold text-orange-700">
                <Flame size={13}/>
                {selHeat.kind === 'SEEN' ? `Heat recorded ${fmtDay(selHeat.date)}`
                  : selHeat.kind === 'RETURN' ? `Watch for heat ~${fmtDay(selHeat.date)}: heat = AI failed, none = likely pregnant`
                  : `Heat expected ~${fmtDay(selHeat.date)} (after calving)`}
              </div>
            )}

            {mode === 'AI' ? (<>
              <Fact color={SHADE_BG[selConceive]} title="AI week" tag={SHADE_LABEL[selConceive]} tagCls={SHADE_TEXT[selConceive]}>
                {detail.tMax != null && <span><Thermometer size={12} className="inline text-orange-500"/> {detail.tMax}° afternoons</span>}
                {detail.hotHours != null && <span><Flame size={12} className="inline text-rose-500"/> {detail.hotHours} h/day too hot</span>}
                {detail.farmTried > 0 && (
                  <span><CheckCircle2 size={12} className="inline text-emerald-600"/> Farm: {detail.farmHeld} of {detail.farmTried} {selMonth} AIs held</span>
                )}
              </Fact>
              <Fact color={SHADE_BG[selCalf.shade]} title={`Calf ${selCalf.exact ? '' : '~'}${fmtDay(selCalf.date)}`} tag={SHADE_LABEL[selCalf.shade]} tagCls={SHADE_TEXT[selCalf.shade]}>
                {calfDetail.tMax != null && <span><Thermometer size={12} className="inline text-orange-500"/> {calfDetail.tMax}° afternoons</span>}
                {calfDetail.hotHours != null && <span><Flame size={12} className="inline text-rose-500"/> {calfDetail.hotHours} h/day too hot, first 3 months</span>}
                {calfDetail.rainBefore != null && <span><CloudRain size={12} className="inline text-sky-500"/> {calfDetail.rainBefore} mm rain before</span>}
              </Fact>
              {selShown >= 3 && (
                <p className="text-[12px] text-slate-500 bg-slate-50 rounded-lg p-2">
                  {selCalf.shade >= 3 && selCalf.shade >= selConceive ? CALF_RISK_TIP : AI_TIP}
                </p>
              )}
            </>) : (<>
              <Fact color={SHADE_BG[selShown]} title="Her first 3 months" tag={SHADE_LABEL[selShown]} tagCls={SHADE_TEXT[selShown]}>
                {detail.tMax != null && <span><Thermometer size={12} className="inline text-orange-500"/> {detail.tMax}° afternoons</span>}
                {detail.hotHours != null && <span><Flame size={12} className="inline text-rose-500"/> {detail.hotHours} h/day too hot</span>}
                {detail.rainBefore != null && <span><CloudRain size={12} className="inline text-sky-500"/> {detail.rainBefore} mm rain before</span>}
              </Fact>
              {selShown >= 3 && <p className="text-[12px] text-slate-500 bg-slate-50 rounded-lg p-2">{CALVING_TIP}</p>}
            </>)}
            <p className="text-[10px] text-slate-400">Tap any week to see why.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** One labelled row of numbers in the explanation panel. */
function Fact({ color, title, tag, tagCls, children }: {
  color: string; title: string; tag: string; tagCls: string; children: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center gap-1.5 text-[12px] font-bold text-slate-700">
        <span className={`w-2.5 h-2.5 rounded-sm ${color}`}/> {title} · <span className={tagCls}>{tag}</span>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1 text-[12px] text-slate-600">{children}</div>
    </div>
  );
}
