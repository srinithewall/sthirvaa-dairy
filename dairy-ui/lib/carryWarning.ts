import api from '@/lib/api';

/** Settings → Settlement: warn when one carry-forward moves more than this percent of the expenses. */
export const CARRY_WARN_KEY = 'settlement.carryWarnPercent';
export const CARRY_WARN_DEFAULT = 70;

/** The saved percent, or the default while none is saved. */
export async function carryWarnPercent(): Promise<number> {
  try {
    const value = (await api.get(`/settings/${CARRY_WARN_KEY}`)).data?.settingValue;
    const n = Number(value);
    return value !== '' && value != null && n >= 0 && n <= 100 ? n : CARRY_WARN_DEFAULT;
  } catch {
    return CARRY_WARN_DEFAULT;
  }
}
