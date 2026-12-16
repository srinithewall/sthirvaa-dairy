// Breeding calendar, week by week: how good each week is for AI, and for a calf to be born.
//
// Weather: GET /farm/climate (the farm.location setting, e.g. Hoskote) gives, for every calendar week
// (days 1-7, 8-14, 15-21, 22-28, 29+ of each month), the heat load: how far each hour's THI went above
// 72, added up over the day, averaged over five years. Each week is smoothed with its neighbours so
// the colours change gradually.
//
// AI week: heat in the AI week and the week after (insemination and early embryo).
// Calving week: heat over the fresh cow's first ~12 weeks, one shade better when 250+ mm of rain fell
// in the 12 weeks before (green fodder), one worse when under 50 mm.
// Shades: 0 best, 1 good, 2 fine, 3 some heat, 4 high heat, 5 peak heat. Nothing is "do not AI":
// a heat in a red week is still worth inseminating, with cooling; red only means lower odds.
// Once a month has 5+ farm AI results its success rate moves that month's AI weeks a shade either way.

import { addDays, daysBetween, isoToday, summariseHeat, ageMonths, type HeatEventLike } from '@/lib/heat';

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const WEEK_DAYS = ['1-7', '8-14', '15-21', '22-28', '29+'];

const AI_TYPES = ['SEMEN_GIVEN', 'AI_DONE'];
const CALVING_TYPES = ['CALF_DELIVERED', 'CALVING'];

/** Animals younger than this are left out of the breeding calendar. */
export const CALENDAR_MIN_AGE_MONTHS = 13;
/** Old enough for the breeding calendar; an animal of unknown age is kept. */
export const calendarAgeOk = (h: { birthDate?: string | null; age?: string | null }) => {
  const m = ageMonths(h);
  return m == null || m >= CALENDAR_MIN_AGE_MONTHS;
};

export const gestationDays = (animalType?: string) =>
  (animalType || '').toUpperCase() === 'BUFFALO' ? 310 : 283;

/** 0 best ... 5 peak heat. */
export type Shade = 0 | 1 | 2 | 3 | 4 | 5;
export const SHADE_LABEL = ['Best', 'Good', 'Fine', 'Some heat', 'High heat', 'Peak heat'];

/** Week slot 0-59 of a date: month * 5 + week of month. */
export const slotOf = (iso: string) => (+iso.slice(5, 7) - 1) * 5 + Math.min(4, Math.floor((+iso.slice(8, 10) - 1) / 7));

const SLOTS = 60;
const ring = (i: number) => ((i % SLOTS) + SLOTS) % SLOTS;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Heat load (THI degree-hours above 72 a day) where each shade starts: 10, 20, 35, 50, 60. */
const AI_BANDS = [10, 20, 35, 50, 60];
const CALVING_BANDS = [12, 22, 32, 45, 58];
const AI_WINDOW = 2, CALVING_WINDOW = 12;
const FODDER_GOOD_MM = 250, FODDER_POOR_MM = 50;
const MIN_FARM_RECORDS = 5, GOOD_RATE = 0.5, POOR_RATE = 0.35;

const band = (load: number, edges: number[]): Shade => {
  let s = 0;
  while (s < edges.length && load >= edges[s]) s++;
  return s as Shade;
};
const clampShade = (n: number): Shade => Math.max(0, Math.min(5, n)) as Shade;

export interface ClimateWeek {
  month: number; week: number; heatLoad: number | null; rainMm: number;
  /** Hours a day at THI 72+. */
  hotHours?: number | null;
  /** Typical afternoon (daily max) temperature, deg C. */
  tMax?: number | null;
}
export interface FarmClimate {
  location: string; place?: string; region?: string; years?: string;
  weeks?: ClimateWeek[]; error?: string;
}

/** Fallback (no weather) by month, Bengaluru region: AI and calving shades. */
const FALLBACK_AI = [0, 1, 3, 5, 4, 3, 2, 2, 2, 2, 1, 0];
const FALLBACK_CALVING = [1, 2, 4, 5, 4, 3, 2, 2, 2, 1, 0, 0];

export interface WeekShades { ai: Shade[]; calving: Shade[]; fromClimate: boolean }

export interface EventLike { herdId: number; eventDate: string; eventType: string; title?: string | null }

/** Plain numbers behind one week's shade, for the explanation panel. */
export interface WeekDetail {
  tMax: number | null;        // afternoon temperature that week
  hotHours: number | null;    // AI: hot hours a day in the AI week and the next; calving: over her first 12 weeks
  rainBefore: number | null;  // calving: rain in the 12 weeks before
  farmTried: number;          // farm AI results in that month
  farmHeld: number;
}

export function weekDetail(climate: FarmClimate | null | undefined, slot: number, mode: 'AI' | 'CALVING',
  farmEvents: EventLike[] = [], today = isoToday()): WeekDetail {
  const ws = climate?.weeks?.length === SLOTS ? climate.weeks : null;
  const avgHours = (n: number) => ws && ws.every(w => w.hotHours != null)
    ? Math.round(mean(Array.from({ length: n }, (_, k) => ws[ring(slot + k)].hotHours as number)))
    : null;
  const { tried, conceived } = farmOutcomes(farmEvents, today);
  const m = Math.floor(slot / 5);
  return {
    tMax: ws?.[slot].tMax != null ? Math.round(ws[slot].tMax as number) : null,
    hotHours: avgHours(mode === 'AI' ? AI_WINDOW : CALVING_WINDOW),
    rainBefore: mode === 'CALVING' && ws
      ? Math.round(Array.from({ length: CALVING_WINDOW }, (_, k) => ws[ring(slot - 1 - k)].rainMm || 0).reduce((a, b) => a + b, 0))
      : null,
    farmTried: tried[m], farmHeld: conceived[m],
  };
}

const typeOf = (e: EventLike) => (e.eventType || '').toUpperCase();

/** Outcome of each farm AI with a known result, keyed by AI month. */
function farmOutcomes(events: EventLike[], today: string) {
  const byHerd = new Map<number, EventLike[]>();
  for (const e of events) {
    if (!e.eventDate || e.eventDate > today) continue;
    (byHerd.get(e.herdId) ?? byHerd.set(e.herdId, []).get(e.herdId)!).push(e);
  }
  const tried = Array(12).fill(0), conceived = Array(12).fill(0);
  for (const list of byHerd.values()) {
    list.sort((a, b) => a.eventDate.localeCompare(b.eventDate));
    const ais = list.filter(e => AI_TYPES.includes(typeOf(e)));
    ais.forEach((ai, i) => {
      const d = ai.eventDate.slice(0, 10);
      const next = ais.slice(i + 1).find(n => n.eventDate.slice(0, 10) > d);
      const until = next ? next.eventDate.slice(0, 10) : '9999';
      const after = list.filter(e => e.eventDate.slice(0, 10) > d && e.eventDate.slice(0, 10) < until);
      const calved = after.find(e => CALVING_TYPES.includes(typeOf(e)));
      const pdPos = after.find(e => typeOf(e) === 'PREGNANCY_CONFIRMED');
      const pdNeg = after.find(e => typeOf(e) === 'PREGNANCY_NEGATIVE');
      let ok: boolean | null = null;
      if (calved && daysBetween(d, calved.eventDate.slice(0, 10)) >= 240) ok = true;
      else if (pdPos && !pdNeg) ok = true;
      else if (pdNeg) ok = false;
      else if (next && daysBetween(d, next.eventDate.slice(0, 10)) <= 120) ok = false; // repeat AI: did not hold
      if (ok == null) return;
      const m = +d.slice(5, 7) - 1;
      tried[m]++;
      if (ok) conceived[m]++;
    });
  }
  return { tried, conceived };
}

/** Shade of every week slot for AI and for calving, from the weather and the farm's AI results. */
export function weekShades(climate?: FarmClimate | null, farmEvents: EventLike[] = [], today = isoToday()): WeekShades {
  const ws = climate?.weeks;
  let ai: Shade[], calving: Shade[], fromClimate = false;
  if (ws && ws.length === SLOTS && ws.every(w => w.heatLoad != null)) {
    const load = ws.map(w => w.heatLoad as number), rain = ws.map(w => w.rainMm || 0);
    const smooth = load.map((_, i) => mean([load[ring(i - 1)], load[i], load[ring(i + 1)]]));
    ai = smooth.map((_, i) => band(mean(Array.from({ length: AI_WINDOW }, (_, k) => smooth[ring(i + k)])), AI_BANDS));
    calving = smooth.map((_, i) => {
      const heat = mean(Array.from({ length: CALVING_WINDOW }, (_, k) => smooth[ring(i + k)]));
      const fodder = Array.from({ length: CALVING_WINDOW }, (_, k) => rain[ring(i - 1 - k)]).reduce((a, b) => a + b, 0);
      return clampShade(band(heat, CALVING_BANDS) + (fodder >= FODDER_GOOD_MM ? -1 : fodder < FODDER_POOR_MM ? 1 : 0));
    });
    fromClimate = true;
  } else {
    ai = Array.from({ length: SLOTS }, (_, i) => FALLBACK_AI[Math.floor(i / 5)] as Shade);
    calving = Array.from({ length: SLOTS }, (_, i) => FALLBACK_CALVING[Math.floor(i / 5)] as Shade);
  }
  // The farm's own AI results, once a month has enough, nudge that month's AI weeks.
  const { tried, conceived } = farmOutcomes(farmEvents, today);
  ai = ai.map((s, i) => {
    const m = Math.floor(i / 5);
    if (tried[m] < MIN_FARM_RECORDS) return s;
    const rate = conceived[m] / tried[m];
    return clampShade(s + (rate >= GOOD_RATE ? -1 : rate < POOR_RATE ? 1 : 0));
  });
  return { ai, calving, fromClimate };
}

export interface CowBreeding {
  /** Latest AI after her last calving, if any. */
  aiDate: string | null;
  /** Expected calving date from that AI, unless it failed (PD negative / calved since). */
  edd: string | null;
  pdPositive: boolean;
  failed: boolean;
}

/** This animal's open AI and its expected delivery date. */
export function cowBreeding(events: EventLike[], animalType?: string, today = isoToday()): CowBreeding {
  const past = events.filter(e => e.eventDate && e.eventDate.slice(0, 10) <= today)
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate));
  const lastCalving = [...past].reverse().find(e => CALVING_TYPES.includes(typeOf(e)))?.eventDate.slice(0, 10) ?? '';
  const ai = [...past].reverse().find(e => AI_TYPES.includes(typeOf(e)) && e.eventDate.slice(0, 10) > lastCalving);
  if (!ai) return { aiDate: null, edd: null, pdPositive: false, failed: false };
  const aiDate = ai.eventDate.slice(0, 10);
  const after = past.filter(e => e.eventDate.slice(0, 10) > aiDate);
  const pdNeg = after.some(e => typeOf(e) === 'PREGNANCY_NEGATIVE');
  const pdPositive = !pdNeg && after.some(e => typeOf(e) === 'PREGNANCY_CONFIRMED');
  return { aiDate, edd: pdNeg ? null : addDays(aiDate, gestationDays(animalType)), pdPositive, failed: pdNeg };
}

/** No heat is shown this long after the expected calving: her rest before the next AI. */
const CALENDAR_REST_DAYS = 60;

/**
 * Heats to watch on the calendar, counted from the AI date being looked at: one cycle after the AI
 * (her own cycle length, else 21 days), and every cycle after that up to the PD. A heat on one of those
 * days means the AI did not hold; none means she is likely pregnant. After the expected calving no heat
 * is shown for 60 days (rest before the next AI), then every cycle. Heats already recorded are shown too.
 */
export type HeatKind = 'SEEN' | 'RETURN' | 'AFTER_CALVING';
export interface HeatMark { date: string; kind: HeatKind }
export interface HeatPlan { marks: HeatMark[]; cycleDays: number; ownCycle: boolean }

export function heatPlan(events: HeatEventLike[], aiDate: string, pdDate: string, edd: string,
  until: string, today = isoToday()): HeatPlan {
  const sum = summariseHeat(events, today);
  const marks: HeatMark[] = sum.history.map(h => ({ date: h.date, kind: 'SEEN' as HeatKind }));
  for (let d = addDays(aiDate, sum.cycleDays); d <= pdDate; d = addDays(d, sum.cycleDays)) marks.push({ date: d, kind: 'RETURN' });
  for (let d = addDays(edd, CALENDAR_REST_DAYS); d <= until; d = addDays(d, sum.cycleDays)) marks.push({ date: d, kind: 'AFTER_CALVING' });
  return { marks, cycleDays: sum.cycleDays, ownCycle: sum.ownCycle };
}

/** First and last day of a week slot in a given year. */
const slotStart = (slot: number, year = 2026) => `${year}-${String(Math.floor(slot / 5) + 1).padStart(2, '0')}-${String([1, 8, 15, 22, 29][slot % 5]).padStart(2, '0')}`;

/**
 * Date ranges (e.g. "22 Oct - 28 Feb") of the weeks whose shade is at most {@code max}, wrapping
 * over the year end. Week 29+ of a short month (February) is skipped when it has no days.
 */
export function shadeRanges(shades: number[], max: number): string[] {
  const ok = shades.map(s => s <= max);
  if (ok.every(Boolean)) return ['all year'];
  const fmt = (iso: string) => `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]}`;
  const lastDay = (slot: number) => addDays(slotStart(ring(slot + 1), slot === SLOTS - 1 ? 2027 : 2026), -1);
  const out: string[] = [];
  // Start scanning just after a "not ok" week so a range running over New Year stays whole.
  const begin = ok.findIndex(v => !v);
  for (let k = 1; k <= SLOTS; k++) {
    const i = ring(begin + k);
    if (ok[i] && !ok[ring(i - 1)]) {
      let j = i;
      while (ok[ring(j + 1)] && ring(j + 1) !== i) j = ring(j + 1);
      out.push(`${fmt(slotStart(i))} – ${fmt(lastDay(j))}`);
    }
  }
  return out;
}
