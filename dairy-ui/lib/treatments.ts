import type { ElementType } from 'react';
import {
  Droplets, DropletOff, Thermometer, UtensilsCrossed, Wind, Waves, Footprints, Bandage, Baby, CircleDot, Bone, Bug, HelpCircle,
} from 'lucide-react';

/** One medicine course in a case (server: TreatmentDose). */
export interface TreatmentDose {
  id: number; caseId: number; herdId: number; medicineId?: number | null; medicineName: string;
  route?: string; dose?: string; timesPerDay: number; days: number; startDate: string;
  milkDays: number; cost: number; lastDoseDate: string; milkHoldUntil: string | null;
}

/** The case record itself (server: TreatmentCase). */
export interface TreatmentCaseRecord {
  id: number; herdId: number; problem: string; symptoms?: string | null; openedDate: string;
  status: 'OPEN' | 'RECOVERED' | 'SOLD' | 'DIED'; closedDate?: string | null;
  temperature?: number | null; heartRate?: number | null; breathRate?: number | null;
  rumen?: string | null; appetite?: string | null; vetName?: string | null; vetFee?: number | null;
  followUpDate?: string | null; notes?: string | null;
  photoUrl?: string | null; waitingVet?: boolean | null;
}

/** A case as the API returns it: the record plus the animal, medicines, cost and milk hold. */
export interface TreatmentCaseView {
  case: TreatmentCaseRecord; problemLabel: string; dayNumber: number; doses: TreatmentDose[];
  medicineCost: number; totalCost: number; milkHoldUntil: string | null; milkHoldActive: boolean;
  notForMilking: boolean; tagNumber?: string; animalName?: string; imageUrl?: string | null; animalStatus?: string;
}

export interface MilkHold {
  herdId: number; tagNumber: string; animalName: string; imageUrl?: string | null;
  milkHoldUntil: string; daysLeft: number; medicines: string[];
}

export const PROBLEMS: { key: string; label: string; icon: ElementType; color: string }[] = [
  { key: 'MASTITIS', label: 'Mastitis', icon: Droplets, color: 'bg-pink-100 text-pink-800' },
  { key: 'FEVER', label: 'Fever', icon: Thermometer, color: 'bg-orange-100 text-orange-800' },
  { key: 'OFF_FEED', label: 'Off feed', icon: UtensilsCrossed, color: 'bg-amber-100 text-amber-800' },
  { key: 'BLOAT', label: 'Bloat', icon: Wind, color: 'bg-lime-100 text-lime-800' },
  { key: 'DIARRHOEA', label: 'Loose dung', icon: Waves, color: 'bg-yellow-100 text-yellow-800' },
  { key: 'DRY_DUNG', label: 'Dry dung (pellets)', icon: DropletOff, color: 'bg-stone-200 text-stone-800' },
  { key: 'LAMENESS', label: 'Lameness', icon: Footprints, color: 'bg-sky-100 text-sky-800' },
  { key: 'WOUND', label: 'Wound', icon: Bandage, color: 'bg-red-100 text-red-800' },
  { key: 'CALVING', label: 'Calving trouble', icon: Baby, color: 'bg-violet-100 text-violet-800' },
  { key: 'PLACENTA', label: 'Retained placenta', icon: CircleDot, color: 'bg-fuchsia-100 text-fuchsia-800' },
  { key: 'MILK_FEVER', label: 'Milk fever', icon: Bone, color: 'bg-indigo-100 text-indigo-800' },
  { key: 'SKIN', label: 'Ticks / skin', icon: Bug, color: 'bg-emerald-100 text-emerald-800' },
  { key: 'OTHER', label: 'Other', icon: HelpCircle, color: 'bg-slate-200 text-slate-800' },
];

export const problemOf = (key?: string | null) =>
  PROBLEMS.find(p => p.key === key) ?? PROBLEMS[PROBLEMS.length - 1];

/** Normal ranges for an adult cow, for colouring the vitals. */
export const VITAL_RANGES = {
  temperature: { min: 100.4, max: 102.8, unit: '°F', label: 'Temp' },
  heartRate: { min: 48, max: 84, unit: '/min', label: 'Heart' },
  breathRate: { min: 26, max: 50, unit: '/min', label: 'Breath' },
} as const;

export const vitalTone = (v: number | null | undefined, key: keyof typeof VITAL_RANGES) => {
  if (v == null || Number.isNaN(v)) return 'text-text3';
  const r = VITAL_RANGES[key];
  return v < r.min || v > r.max ? 'text-red-600' : 'text-emerald-600';
};

export const OUTCOME: Record<string, { label: string; color: string }> = {
  OPEN: { label: 'Under treatment', color: 'bg-amber-100 text-amber-800' },
  RECOVERED: { label: 'Recovered', color: 'bg-emerald-100 text-emerald-800' },
  SOLD: { label: 'Sold', color: 'bg-slate-200 text-slate-700' },
  DIED: { label: 'Died', color: 'bg-red-100 text-red-800' },
};

/** Whole rupees, Indian grouping. */
export const rs = (n?: number | null) => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;

/** "8 Dec" for an ISO date. */
export const dayMonth = (iso?: string | null) =>
  iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '—';

/** Local yyyy-mm-dd (not UTC, so IST evenings stay on today). */
export const isoDay = (d: Date = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const addDaysIso = (iso: string, n: number) => {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return isoDay(d);
};
