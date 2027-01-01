/** Shared by the Sales screen's cards, donut and pop-ups. */
export interface Sale {
  id: number;
  itemName: string;
  quantity: number;
  price: number;
  totalAmount: number;
  date: string;
  paymentStatus: string;
  /** The day it was marked paid (only calf milk carries one). */
  paidOn?: string | null;
  buyerName?: string | null;
  herdId?: number | null;
  customer?: { id: number; name: string };
}

export type Bucket = { key: string; label: string; order: number; amount: number; litres: number; pending: number };

export const rupees = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
export const litresLabel = (v: number) => `${(Math.round(v * 10) / 10).toLocaleString('en-IN')} L`;
export const monthLabel = (m: string) => new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
export const dayLabel = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
export const shortDate = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

/** Local calendar date: toISOString is UTC, a day behind in IST before 5:30 am. */
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const isCalfMilk = (s: Sale) => s.itemName === 'Calf milk';
export const isPaid = (s: Sale) => s.paymentStatus === 'PAID';
/** Milk that left the farm; calf milk is the farm's own use. */
export const isSoldMilk = (s: Sale) => !isCalfMilk(s) && !!s.itemName?.toLowerCase().startsWith('milk');

/** Which group a sale falls in: each milk customer on its own, Direct Selling, Calf Milk, then anything else. */
export function bucketOf(s: Sale): { key: string; label: string; order: number } {
  const name = s.customer?.name || 'Walk-in';
  if (isCalfMilk(s)) return { key: 'calf', label: 'Calf Milk', order: 2 };
  if (!isSoldMilk(s)) return { key: 'other', label: 'Other', order: 3 };
  if (/direct/i.test(name)) return { key: 'direct', label: 'Direct Selling', order: 1 };
  return { key: 'c:' + name, label: name, order: 0 };
}

/** Month ('YYYY-MM') -> its groups, in display order. */
export function bucketsByMonth(sales: Sale[]): Map<string, Bucket[]> {
  const months = new Map<string, Map<string, Bucket>>();
  for (const s of sales) {
    if (!s.date) continue;
    const m = s.date.slice(0, 7);
    const b = bucketOf(s);
    const map = months.get(m) || new Map<string, Bucket>();
    const cur = map.get(b.key) || { ...b, amount: 0, litres: 0, pending: 0 };
    cur.amount += s.totalAmount || 0;
    if (b.key !== 'other') cur.litres += s.quantity || 0;
    if (!isPaid(s)) cur.pending += s.totalAmount || 0;
    map.set(b.key, cur);
    months.set(m, map);
  }
  return new Map([...months].map(([m, map]) => [m, [...map.values()].sort((a, b) => a.order - b.order || b.amount - a.amount)]));
}

const CUSTOMER_COLOURS = ['#2D7A4F', '#8B5CF6', '#E0527A'];
const FIXED_COLOURS: Record<string, string> = { direct: '#E0A100', calf: '#2E9BE6' };
const OTHER_COLOUR = '#9CA3AF';

/** One colour per group, the same in every month: pass all the sales, not one month's. */
export function bucketColours(sales: Sale[]): (key: string) => string {
  const totals = new Map<string, number>();
  for (const s of sales) {
    const b = bucketOf(s);
    if (b.order === 0) totals.set(b.key, (totals.get(b.key) || 0) + (s.totalAmount || 0));
  }
  const ranked = [...totals].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  return key => FIXED_COLOURS[key] || CUSTOMER_COLOURS[ranked.indexOf(key)] || OTHER_COLOUR;
}
