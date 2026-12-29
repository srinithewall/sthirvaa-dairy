'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ListX, Stethoscope, Scale, Footprints, Check, X, Loader2, PenLine, ChevronRight, CircleCheck, Clock, BellRing } from 'lucide-react';
import api, { formatImageUrl } from '@/lib/api';
import { useNotification } from '@/components/NotificationContext';
import { PROBLEMS } from '@/lib/treatments';

interface Cow { herdId: number; name: string; imageUrl?: string | null; weightKg?: number | null; targetKg?: number | null; bcs?: number | null; underweight: boolean; legs: 'OK' | 'WEAK' | null }
interface Sick { herdId: number; name: string; imageUrl?: string | null; problem?: string | null; label?: string | null; symptoms?: string | null; notes?: string | null; openedDate: string }
interface Review {
  month: string;
  /** Reminders Missed: weekly chores' missed dates, and Sundays whose week's weighing wasn't done for every milking cow. */
  weekly: { missed: number; chores: { title: string; dates: string[] }[]; weights: { sunday: string; weighed: number; of: number }[] };
  sick: Sick[];
  cows: Cow[]; milking: number; underweight: number; legsChecked: number; weakLegs: number;
  signatures: { partner: string; signedAt: string | null }[];
  me: string | null; signedByMe: boolean; allSigned: boolean;
}

const monthLabel = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const thisMonth = () => new Date().toISOString().slice(0, 7);
const dayLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const days = (d: string) => Math.max(0, Math.round((Date.now() - new Date(`${d}T00:00:00`).getTime()) / 86400000));

function Photo({ src, name, size = 'w-10 h-10' }: { src?: string | null; name: string; size?: string }) {
  const [bad, setBad] = useState(false);
  return src && !bad
    ? <img src={formatImageUrl(src)} alt={name} onError={() => setBad(true)} className={`${size} rounded-lg object-cover shrink-0 bg-surface2`} />
    : <div className={`${size} rounded-lg grid place-items-center shrink-0 bg-surface2 text-text3 font-black text-[13px]`}>{name.slice(0, 1)}</div>;
}

type Panel = 'weekly' | 'sick' | 'weight' | 'legs';

function Tile({ icon, label, value, total, tone, active, onClick }: {
  icon: React.ReactNode; label: string; value: number; total?: number; tone: string; active: boolean; onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick}
      className={`text-left rounded-2xl p-3.5 border-2 transition ${tone} ${active ? 'border-current' : 'border-transparent'}`}>
      <div className="flex items-center gap-1.5 text-[11px] font-black uppercase opacity-80">{icon}{label}</div>
      <div className="text-[30px] font-black tabular-nums leading-tight mt-1">
        {value}{total != null && <span className="text-[18px] opacity-60">/{total}</span>}
      </div>
    </button>
  );
}

/** Ask any screen to open the monthly review pop-up (AppLayout hosts it). */
export const openReview = (month?: string | null) =>
  window.dispatchEvent(new CustomEvent('open-review', { detail: { month: month ?? null } }));

/**
 * The partners' monthly review as a pop-up: reminders untouched, sick bay, underweight, leg checks and
 * the sign-off. `forced` (a partner who must sign) hides the close button.
 */
export default function MonthReviewModal({ initialMonth, forced, onClose }: { initialMonth: string | null; forced: boolean; onClose: () => void }) {
  const router = useRouter();
  const { showToast } = useNotification();
  const [month, setMonth] = useState<string | null>(initialMonth);
  const [r, setR] = useState<Review | null>(null);
  const [panel, setPanel] = useState<Panel>('weekly');
  const [ticked, setTicked] = useState(false);
  const [busy, setBusy] = useState(false);

  // No month asked for: the one that is due, else this month.
  useEffect(() => {
    if (month) return;
    api.get('/review/due').then(d => setMonth(d.data.month || thisMonth())).catch(() => setMonth(thisMonth()));
  }, [month]);

  const load = useCallback(() => {
    if (month) api.get(`/review/${month}`).then(d => setR(d.data)).catch(() => showToast('Could not load the review', 'error'));
  }, [month, showToast]);
  useEffect(load, [load]);

  const legs = async (cow: Cow, weak: boolean) => {
    const next = cow.legs === (weak ? 'WEAK' : 'OK') ? null : weak;
    try { setR((await api.put(`/review/${month}/legs/${cow.herdId}`, { weak: next })).data); }
    catch { showToast('Could not save', 'error'); }
  };

  const testPush = async () => {
    try { await api.post('/review/reminders/test'); showToast('Test reminder sent to your phone'); }
    catch (e: any) { showToast(e.response?.data?.reason || 'Could not send', 'error'); }
  };

  const sign = async () => {
    setBusy(true);
    try {
      await api.post(`/review/${month}/sign`);
      window.dispatchEvent(new Event('review-signed'));
      showToast('Review acknowledged');
      onClose();
      router.push(`/ledger?settle=${month}`);
    } catch (e: any) {
      showToast(e.response?.data?.message || 'Could not acknowledge', 'error');
    } finally { setBusy(false); }
  };

  const shell = (body: React.ReactNode, title: React.ReactNode, footer?: React.ReactNode) => (
    <div className="fixed inset-0 z-[3200] bg-black/50 flex sm:items-center sm:justify-center sm:p-4" onClick={forced ? undefined : onClose}>
      <div className="bg-surface w-full max-w-4xl h-[100dvh] sm:h-auto sm:max-h-[92vh] sm:rounded-2xl flex flex-col overflow-hidden shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="shrink-0 flex items-center gap-2 px-4 py-3 bg-[#1b4332] text-white">
          <PenLine size={19} />
          <div className="font-black text-[17px] flex-1 min-w-0 truncate">{title}</div>
          <button type="button" onClick={testPush} title="Send me a test reminder" aria-label="Send me a test reminder" className="p-1 opacity-80 hover:opacity-100"><BellRing size={18} /></button>
          {!forced && <button type="button" onClick={onClose} aria-label="Close" className="p-1 opacity-80 hover:opacity-100"><X size={20} /></button>}
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4">{body}</div>
        {footer}
      </div>
    </div>
  );

  if (!r) return shell(<div className="flex items-center gap-2 text-text3 py-16 justify-center"><Loader2 className="animate-spin" size={16} /> Loading…</div>, 'Monthly review');

  const allLegs = r.legsChecked >= r.milking;
  const canSign = !!r.me && !r.signedByMe && allLegs && ticked;

  return shell(
    <div className="space-y-3">

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <Tile icon={<ListX size={13} />} label="Reminders Missed" value={r.weekly.missed}
          tone={r.weekly.missed ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'} active={panel === 'weekly'} onClick={() => setPanel('weekly')} />
        <Tile icon={<Scale size={13} />} label="Underweight" value={r.underweight} total={r.milking}
          tone={r.underweight ? 'bg-orange-50 text-orange-700' : 'bg-emerald-50 text-emerald-700'} active={panel === 'weight'} onClick={() => setPanel('weight')} />
        <Tile icon={<Footprints size={13} />} label={r.weakLegs ? `Legs · ${r.weakLegs} weak` : 'Legs checked'} value={r.legsChecked} total={r.milking}
          tone={!allLegs ? 'bg-amber-50 text-amber-800' : r.weakLegs ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}
          active={panel === 'legs'} onClick={() => setPanel('legs')} />
        <Tile icon={<Stethoscope size={13} />} label="Sick bay" value={r.sick.length}
          tone={r.sick.length ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'} active={panel === 'sick'} onClick={() => setPanel('sick')} />
      </div>

      <div className="bg-white rounded-2xl border border-border-custom card-shadow overflow-hidden">
        {panel === 'weekly' && (r.weekly.missed === 0
          ? <div className="p-6 text-center text-emerald-700 font-black flex items-center justify-center gap-2"><CircleCheck size={18} /> 0</div>
          : <>
            {r.weekly.weights.length > 0 && (
              <div className="px-4 py-3 border-t first:border-t-0 border-border-custom">
                <div className="flex items-center gap-2 font-black text-[13px]"><Scale size={15} className="text-orange-600" /> Sunday weighing
                  <span className="ml-auto text-red-700 tabular-nums">{r.weekly.weights.length}</span></div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {r.weekly.weights.map(w => (
                    <span key={w.sunday} title={`Week to ${dayLabel(w.sunday)}: ${w.weighed} of ${w.of} milking cows weighed`}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-red-50 text-red-700 text-[12px] font-bold">
                      {dayLabel(w.sunday)} <span className="tabular-nums opacity-70">{w.weighed}/{w.of}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
            {r.weekly.chores.map(c => (
              <div key={c.title} className="px-4 py-3 border-t first:border-t-0 border-border-custom">
                <div className="flex items-center gap-2 font-black text-[13px]"><ListX size={15} className="text-red-600" /> {c.title}
                  <span className="ml-auto text-red-700 tabular-nums">{c.dates.length}</span></div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {c.dates.map(d => <span key={d} className="px-2 py-1 rounded-lg bg-red-50 text-red-700 text-[12px] font-bold">{dayLabel(d)}</span>)}
                </div>
              </div>
            ))}
          </>)}

        {panel === 'sick' && (
          <>
            {r.sick.length === 0
              ? <div className="p-6 text-center text-emerald-700 font-black flex items-center justify-center gap-2"><CircleCheck size={18} /> 0</div>
              : r.sick.map((s, i) => (
                <div key={`${s.herdId}-${i}`} className="flex items-start gap-3 px-4 py-3 border-t first:border-t-0 border-border-custom">
                  <Photo src={s.imageUrl} name={s.name} size="w-12 h-12" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2"><span className="font-black text-[14px]">{s.name}</span>
                      {(() => {
                        const p = PROBLEMS.find(x => x.key === s.problem);
                        const Icon = p?.icon;
                        return <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-1.5 py-0.5 rounded ${p?.color ?? 'bg-rose-100 text-rose-700'}`}>
                          {Icon && <Icon size={11} />}{s.label ?? p?.label ?? s.problem ?? 'Sick'}</span>;
                      })()}
                      <span className="text-[11px] text-text3 font-bold tabular-nums">{days(s.openedDate)} d</span></div>
                    {(s.symptoms || s.notes) && <div className="text-[12px] text-text2 mt-0.5">{[s.symptoms, s.notes].filter(Boolean).join(' · ')}</div>}
                  </div>
                </div>
              ))}
            <button type="button" onClick={() => { onClose(); router.push('/shed#sick'); }}
              className="w-full flex items-center justify-center gap-1.5 py-2.5 border-t border-border-custom text-[13px] font-black text-rose-700 hover:bg-rose-50">
              <Stethoscope size={15} /> Sick bay ({r.sick.length}) <ChevronRight size={15} />
            </button>
          </>
        )}

        {panel === 'weight' && r.cows.map(c => (
          <div key={c.herdId} className="flex items-center gap-3 px-4 py-2 border-t first:border-t-0 border-border-custom">
            <Photo src={c.imageUrl} name={c.name} />
            <div className="flex-1 font-black text-[13px]">{c.name}</div>
            {c.weightKg != null && c.targetKg != null
              ? <div className={`text-[12px] font-black tabular-nums ${c.underweight ? 'text-orange-700' : 'text-text2'}`}>{c.weightKg} / {c.targetKg} kg</div>
              : <div className="text-[12px] text-text3">—</div>}
            {c.bcs != null && <div className="text-[11px] font-bold text-text3 w-14 text-right">BCS {c.bcs}</div>}
            <Scale size={16} className={c.underweight ? 'text-orange-600' : 'text-emerald-500'} />
          </div>
        ))}

        {panel === 'legs' && r.cows.map(c => (
          <div key={c.herdId} className="flex items-center gap-3 px-4 py-2 border-t first:border-t-0 border-border-custom">
            <Photo src={c.imageUrl} name={c.name} />
            <div className="flex-1 font-black text-[13px]">{c.name}</div>
            <button type="button" onClick={() => legs(c, false)}
              className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-[12px] font-black border ${c.legs === 'OK' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-text2 border-border-custom'}`}>
              <Check size={14} /> OK
            </button>
            <button type="button" onClick={() => legs(c, true)}
              className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-[12px] font-black border ${c.legs === 'WEAK' ? 'bg-red-600 text-white border-red-600' : 'bg-white text-text2 border-border-custom'}`}>
              <X size={14} /> Weak
            </button>
          </div>
        ))}
        {(panel === 'weight' || panel === 'legs') && r.cows.length === 0 && <div className="p-6 text-center text-text3 font-bold">0</div>}
      </div>

    </div>,
    `Monthly review · ${monthLabel(r.month)}`,
      /* Sign-off: who has signed, who is left; the signed-in partner ticks and signs. */
      <div className="shrink-0 bg-white border-t border-border-custom px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {r.signatures.map(s => (
            <span key={s.partner} title={s.signedAt ? new Date(s.signedAt).toLocaleString('en-GB') : 'Not acknowledged yet'}
              className={`flex items-center gap-1 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-full text-[11px] sm:text-[12px] font-black ${s.signedAt ? 'bg-emerald-100 text-emerald-800' : 'bg-surface2 text-text3'}`}>
              {s.signedAt ? <CircleCheck size={14} /> : <Clock size={14} />} {s.partner}
            </span>
          ))}
          <div className="flex-1" />
          {r.me && !r.signedByMe && (
            <>
              {!allLegs && (
                <button type="button" onClick={() => setPanel('legs')}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-100 text-amber-800 text-[12px] font-black">
                  <Footprints size={14} /> Check legs {r.legsChecked}/{r.milking} first
                </button>
              )}
              <label className={`flex items-center gap-2 text-[13px] font-black ${allLegs ? 'text-text' : 'text-text3'}`} title={allLegs ? '' : 'Check every cow’s legs first'}>
                <input type="checkbox" disabled={!allLegs} checked={ticked} onChange={e => setTicked(e.target.checked)} className="w-4 h-4 accent-[#1b4332]" />
                Reviewed
              </label>
              <button type="button" disabled={!canSign || busy} onClick={sign}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand text-white text-[13px] font-black disabled:opacity-40">
                {busy ? <Loader2 size={14} className="animate-spin" /> : <PenLine size={14} />} Acknowledged
              </button>
            </>
          )}
          {r.signedByMe && (
            <button type="button" onClick={() => { onClose(); router.push(`/ledger?settle=${r.month}`); }}
              className="flex items-center gap-1 px-4 py-2 rounded-lg bg-brand text-white text-[13px] font-black">
              Settlement <ChevronRight size={14} />
            </button>
          )}
        </div>
      </div>
  );
}
