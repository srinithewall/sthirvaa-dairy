import { useCallback, useEffect, useState } from 'react';
import api from '@/lib/api';

/**
 * The treatment-plan table (Monitor → Vet → Plans), kept in the database: per sick-bay problem, home
 * remedies, vet-shelf medicines (by shelf name; the dose shows from the shelf) and when to call the vet.
 */
export type PlanKind = 'HOME' | 'MEDICINE' | 'VET_IF';

export interface PlanItem {
  id?: number;
  problem: string;
  kind: PlanKind;
  name: string;
  how?: string | null;
  timesPerDay?: number | null;
  days?: number | null;
  sortOrder?: number;
}

export interface Plan { home: PlanItem[]; medicines: PlanItem[]; vetIf: PlanItem[] }

export const groupPlan = (items: PlanItem[], problem?: string | null): Plan | null => {
  if (!problem) return null;
  const mine = items.filter(i => i.problem === problem);
  if (mine.length === 0) return null;
  return {
    home: mine.filter(i => i.kind === 'HOME'),
    medicines: mine.filter(i => i.kind === 'MEDICINE'),
    vetIf: mine.filter(i => i.kind === 'VET_IF'),
  };
};

/** Home remedies are saved on the case as a dose with this route, so they need no shelf medicine. */
export const HOME_ROUTE = 'Home remedy';

export function usePlans() {
  const [items, setItems] = useState<PlanItem[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const load = useCallback(() => {
    api.get('/herds/treatment-plans')
      .then(r => { setItems(r.data.items ?? []); setCanEdit(!!r.data.canEdit); })
      .catch(() => setItems([]));
  }, []);
  useEffect(load, [load]);
  return { items, canEdit, reload: load };
}

/** "2×/day · 3 days" */
export const schedule = (i: { timesPerDay?: number | null; days?: number | null }) =>
  `${i.timesPerDay ?? 1}×/day · ${i.days ?? 1} day${(i.days ?? 1) > 1 ? 's' : ''}`;
