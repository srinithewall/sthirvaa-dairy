// Breakeven plan: types for GET /reports/breakeven and the milestone arithmetic.
import { RationAnimal, RationGroup, RationPlan, StoreItemLite, parseProducts, productKey, resolveLines } from '@/lib/ration';

export type Group = 'FEED' | 'LABOUR' | 'VET' | 'TRANSPORT';
export interface CashMonth {
  month: string; from: string; to: string; partial: boolean; days: number;
  litresSold: number; litresPerDay: number; revenue: number; price: number;
  paid: Record<Group, number>; running: number; oneOff: number; profit: number;
  /** Calves and heifers' bills that month (the owner's, not in running or profit). */
  young: number;
}
/** A calf or heifer on the farm now and what she has cost to raise so far. */
export interface YoungAnimal { herdId: number; name: string; stage: string; cost: number }
export interface HerdCow { herdId: number; name: string; stage: 'COW' | 'HEIFER' | 'CALF' | 'GONE'; milking: boolean; litresPerDay: number }
export interface Milestone {
  name: string; kind: 'PROFIT' | 'LITRES'; target: number; note?: string | null; legal?: string | null;
  /** YYYY-MM-DD the farm aims to reach it by. */
  targetDate?: string | null;
  /** Ticked by the owner. */
  achieved?: boolean;
}
export interface BreakevenReport {
  today: string;
  months: CashMonth[];
  normal: { salary: number; vet: number; fodder: number; feedBills: number; young: number };
  now: { litresPerDay: number; price: number; trendPerMonth: number | null; directPrice: number | null };
  herd: HerdCow[];
  young: YoungAnimal[];
  money: { cattleBought: number; spent: number; earned: number; putIn: number; cowPrice: number | null };
  milestones: Milestone[];
}

/** A cow is in milk about 300 days of a 365-day calving cycle. */
export const MILKING_SHARE = 0.8;

/**
 * Concentrate and mineral each animal eats a day, in rupees, from the ration plan's batches and bag
 * prices (wastage included). Animals whose feed has no price are left out.
 */
export function feedPerDay(groups: RationGroup[], plan: RationPlan | null, animals: RationAnimal[],
                           storeItems: StoreItemLite[], day: string): Map<number, number> {
  const products = parseProducts(plan);
  const byId = new Map(animals.map(a => [a.id, a]));
  const wastage = 1 + (plan?.wastagePct || 0) / 100;
  const out = new Map<number, number>();
  for (const g of groups) {
    const members = g.herdIds.map(id => byId.get(id)).filter(Boolean) as RationAnimal[];
    if (!members.length) continue;
    for (const line of resolveLines(g, members, day)) {
      const it = line.item;
      if ((it.kind !== 'CONCENTRATE' && it.kind !== 'MINERAL') || it.unit === 'L') continue;
      const p = products[productKey(it)];
      const store = it.storeItemId ? storeItems.find(s => s.id === it.storeItemId) : undefined;
      const bagKg = p?.bagKg || Number(store?.unitSize) || (it.kind === 'MINERAL' ? 25 : 50);
      const bagPrice = p?.bagPrice ?? (store ? Number(store.salePrice) : null);
      if (bagPrice == null) continue;
      members.forEach((a, i) => {
        const kg = (line.morning[i] + line.evening[i]) / (it.unit === 'G' ? 1000 : 1);
        out.set(a.id, (out.get(a.id) ?? 0) + kg * wastage * (bagPrice / bagKg));
      });
    }
  }
  return out;
}

export interface NormalMonth {
  concentrate: number | null; fodder: number; salary: number; vet: number; cost: number;
  litresPerDay: number; price: number; earned: number; profit: number; breakevenPerDay: number | null;
  /** One more milking cow: litres a day over her cycle, feed a month, profit a month. */
  cow: { litres: number; feed: number; profit: number } | null;
}

export function normalMonth(r: BreakevenReport, feed: Map<number, number> | null): NormalMonth {
  const fed = r.herd.filter(c => c.stage !== 'GONE');
  const concentrate = feed && feed.size ? [...feed.values()].reduce((t, v) => t + v, 0) * 30 : null;
  // Without a priced ration, all feed bills stand in for concentrate + fodder.
  const fodder = concentrate == null ? r.normal.feedBills : r.normal.fodder;
  const cost = (concentrate ?? 0) + fodder + r.normal.salary + r.normal.vet;
  const { litresPerDay, price } = r.now;
  const earned = litresPerDay * price * 30;

  const milking = r.herd.filter(c => c.milking && c.litresPerDay > 0);
  let cow: NormalMonth['cow'] = null;
  if (milking.length && price > 0) {
    const avg = milking.reduce((t, c) => t + c.litresPerDay, 0) / milking.length;
    const concPerCow = feed ? milking.reduce((t, c) => t + (feed.get(c.herdId) ?? 0), 0) / milking.length * 30 : 0;
    const fodderPerHead = fed.length ? fodder / fed.length : 0;
    const litres = avg * MILKING_SHARE;
    const feedCost = concPerCow + fodderPerHead;
    cow = { litres, feed: feedCost, profit: litres * price * 30 - feedCost };
  }
  return {
    concentrate, fodder, salary: r.normal.salary, vet: r.normal.vet, cost,
    litresPerDay, price, earned, profit: earned - cost,
    breakevenPerDay: price > 0 ? cost / price / 30 : null, cow,
  };
}

/** Ways to earn `extra` rupees a month more: more milk, selling some direct, or more cows. */
export interface Ways { litres: number; direct: number | null; directPrice: number | null; cows: number | null; capital: number | null }

export function waysToEarn(extra: number, n: NormalMonth, directPrice: number | null, cowPrice: number | null): Ways {
  const e = Math.max(0, extra);
  const litres = n.price > 0 ? e / n.price / 30 : Infinity;
  const direct = directPrice && directPrice > n.price ? e / (directPrice - n.price) / 30 : null;
  const cows = n.cow && n.cow.profit > 0 ? Math.ceil(e / n.cow.profit - 1e-9) : null;
  return { litres, direct, directPrice: direct != null ? directPrice : null, cows, capital: cows != null && cowPrice != null ? cows * cowPrice : null };
}

export interface MilestonePlan {
  reached: boolean;
  /** Milk a day to sell for it, and how far the farm is now. */
  needPerDay: number;
  ways: Ways;
  /** Months to get there at the current pace; null when milk is not growing. */
  months: number | null;
}

export function planFor(m: Milestone, n: NormalMonth, r: BreakevenReport): MilestonePlan {
  const now = n.litresPerDay;
  let need: number, ways: Ways;
  if (m.kind === 'LITRES') {
    need = m.target;
    const gap = Math.max(0, need - now);
    const cows = n.cow && n.cow.litres > 0 ? Math.ceil(gap / n.cow.litres - 1e-9) : null;
    ways = { litres: gap, direct: null, directPrice: null, cows, capital: cows != null && r.money.cowPrice != null ? cows * r.money.cowPrice : null };
  } else {
    need = n.price > 0 ? (n.cost + m.target) / n.price / 30 : Infinity;
    ways = waysToEarn(m.target - n.profit, n, r.now.directPrice, r.money.cowPrice);
  }
  const gap = Math.max(0, need - now);
  const trend = r.now.trendPerMonth;
  return { reached: gap <= 0, needPerDay: need, ways, months: gap <= 0 ? 0 : trend != null && trend > 0.1 ? gap / trend : null };
}

/** "Mar 2027", counting months from today. */
export function monthsAhead(today: string, months: number): string {
  const d = new Date(`${today}T00:00:00`);
  d.setDate(1);
  d.setMonth(d.getMonth() + Math.ceil(months));
  return d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
}

/** Direct-sale price used when no customer pays more than the society yet. */
export const DIRECT_PRICE = 65;

/** Months from today to a YYYY-MM-DD date (0 when past). */
export function monthsUntil(today: string, date: string): number {
  const a = new Date(`${today}T00:00:00`), b = new Date(`${date}T00:00:00`);
  return Math.max(0, (b.getTime() - a.getTime()) / (30.44 * 86400000));
}
