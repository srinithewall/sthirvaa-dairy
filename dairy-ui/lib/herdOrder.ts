/**
 * The Herds page's default animal order, shared so other animal pickers list
 * animals the same way: milking cows by DIM (freshest first), then other cows,
 * then calves/heifers oldest first, then buffalo, then everything else.
 */

interface OrderHerd {
  id: number | string;
  animalType?: string;
  animalStatus?: string;
  birthDate?: string;
}

interface OrderEvent {
  herdId: number | string;
  eventType: string;
  eventDate: string;
}

/** Oldest first (no birth date last). */
export const byAgeDesc = (a: OrderHerd, b: OrderHerd) =>
  (a.birthDate || '9999').localeCompare(b.birthDate || '9999');

/** Ms since the latest calving; Infinity when the animal has never calved. */
export const dimOf = (h: OrderHerd, events: OrderEvent[]) => {
  const last = events
    .filter(e => String(e.herdId) === String(h.id) && e.eventType === 'CALF_DELIVERED')
    .reduce((m, e) => (e.eventDate > m ? e.eventDate : m), '');
  return last ? Date.now() - new Date(last).getTime() : Infinity;
};

/** Young stock until first AI or 15 months of age; after that they count as cows. */
export const isYoungStock = (h: OrderHerd, events: OrderEvent[]) => {
  if (h.animalStatus !== 'CALF' && h.animalStatus !== 'HEIFER') return false;
  if (events.some(e => String(e.herdId) === String(h.id) && e.eventType === 'SEMEN_GIVEN')) return false;
  if (h.birthDate) {
    const b = new Date(h.birthDate), t = new Date();
    if ((t.getFullYear() - b.getFullYear()) * 12 + (t.getMonth() - b.getMonth()) >= 15) return false;
  }
  return true;
};

const cardGroup = (h: OrderHerd, events: OrderEvent[]) =>
  h.animalType !== 'COW' ? (h.animalType === 'BUFFALO' ? 3 : 4)
    : h.animalStatus === 'LACTATING' ? 0 : isYoungStock(h, events) ? 2 : 1;

/** Comparator for the Herds page default order. */
export const herdCardOrder = (events: OrderEvent[]) => {
  // DIM is computed once per animal rather than once per comparison.
  const dimCache = new Map<string, number>();
  const dim = (h: OrderHerd) => {
    const k = String(h.id);
    if (!dimCache.has(k)) dimCache.set(k, dimOf(h, events));
    return dimCache.get(k)!;
  };
  return (a: OrderHerd, b: OrderHerd) => {
    const ga = cardGroup(a, events), g = ga - cardGroup(b, events);
    if (g !== 0) return g;
    if (ga === 0) return dim(a) - dim(b);
    if (ga === 2) return byAgeDesc(a, b);
    return 0;
  };
};
