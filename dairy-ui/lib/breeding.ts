// Bull ID is kept inside an AI event's details text as a leading "Bull ID: X." —
// there is no separate column for it.

const BULL_RE = /bull\s*(?:id|tag|no)?\s*[:#-]\s*([A-Za-z0-9][A-Za-z0-9-]*)\.?\s*/i;

export const bullIdOf = (details?: string | null): string | null =>
  details?.match(BULL_RE)?.[1] ?? null;

// Semen type sits next to it the same way: "Bull ID: X. Semen: Sorted. notes".
export type SemenType = 'Conventional' | 'Sorted' | 'Natural';
export const SEMEN_TYPES: SemenType[] = ['Conventional', 'Sorted', 'Natural'];
const SEMEN_RE = /semen\s*(?:type)?\s*:\s*(conventional|sorted|sexed|natural)\.?\s*/i;

/** Semen type of an AI record; a "Natural Service" title counts as natural. */
export const semenOf = (details?: string | null, title?: string | null): SemenType | null => {
  const m = details?.match(SEMEN_RE)?.[1]?.toLowerCase();
  if (m) return m === 'natural' ? 'Natural' : m === 'conventional' ? 'Conventional' : 'Sorted';
  return title && /natural/i.test(title) ? 'Natural' : null;
};

/** Details text with the Bull ID and semen type removed (the free-text notes). */
export const notesOf = (details?: string | null): string =>
  (details ?? '').replace(BULL_RE, '').replace(SEMEN_RE, '').trim();

/** Combine a Bull ID, semen type and notes back into the stored details text. */
export const withBullId = (bullId: string, notes: string, semen?: SemenType | '' | null): string => {
  const b = bullId.trim(), n = notes.trim();
  return [b && `Bull ID: ${b}.`, semen && `Semen: ${semen}.`, n].filter(Boolean).join(' ');
};

/** Days after AI that the pregnancy diagnosis (PD) check falls due. */
export const PD_AFTER_AI_DAYS = 60;
