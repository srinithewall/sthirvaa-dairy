'use client';

// Public farm page, shown at the site root (/) to anyone not signed in.
// One screen, tabbed: Cows | Calves & Heifers | Feeds, plus a Shop link out to ekart
// (products live only in ekart - no copy here). Reads open endpoints only:
// /api/public/showcase (name + photo + cow/young group) and /api/feeds.
// No herd counts, breeds, milk volumes or animal status: those stay inside the app.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { formatImageUrl } from '@/lib/api';
import VisitModal from '@/components/VisitModal';
import { GREEN, GOLD, CREAM, SHOP_URL, MILKS } from '@/lib/farmFacts';
import { ShoppingBag, ChevronLeft, ChevronRight, X, ArrowRight } from 'lucide-react';

interface Animal { id: number; name?: string; imageUrl: string; group?: 'cow' | 'young' }
interface Feed { id: number; feedName: string; category?: string; palatabilityRating?: number; status?: string }
interface FeedRow { feed: Feed }

// Colours, shop link and milk list live in lib/farmFacts (shared with the Visit us modal and /visit).

// Free Unsplash photos (hotlinked from Unsplash's CDN, as their licence allows).
const unsplash = (id: string, w = 640) => `https://images.unsplash.com/photo-${id}?w=${w}&q=72&auto=format&fit=crop`;
const HERO = '1788783305171-1e71dd9a4d8a'; // Gir cow grazing, with an egret
const FEED_GROUPS = [
  { key: 'green', title: 'Green fodder', cats: ['Grass'], img: unsplash('1723645013435-c3c8948faf59') },
  { key: 'legume', title: 'Legumes', cats: ['Legume'], img: unsplash('1775232134799-7306422acdf8') },
  { key: 'tree', title: 'Tree leaves', cats: ['Tree', 'Vine'], img: unsplash('1771643033515-0028fd03b708') },
  { key: 'sprout', title: 'Sprouts & azolla', cats: ['Hydroponic', 'Aquatic'], img: unsplash('1757557843856-8f909a9da9cc') },
  { key: 'dry', title: 'Dry fodder', cats: ['Dry', 'Residue'], img: unsplash('1698343093897-5f100687a95c') },
  { key: 'by', title: 'Farm by-products', cats: ['Byproduct'], img: unsplash('1796518463629-d8dedb315259') },
];

type Tab = 'cows' | 'young' | 'feeds';
const TITLES: Record<Tab, [string, string]> = {
  cows: ['Our herd', 'The girls behind every bottle'],
  young: ['The next generation', 'The daughters of our herd'],
  feeds: ['What they eat', 'Grown and gathered for our girls'],
};
const PAGE = 4; // 2×2 on phones, one row of 4 on wide screens

// Lifts dim phone photos a little so the herd cards look even.
const PHOTO_FILTER = 'brightness(1.07) contrast(1.06) saturate(1.1)';

const getJson = async <T,>(url: string): Promise<T | null> => {
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' } });
    return r.ok ? ((await r.json()) as T) : null;
  } catch { return null; }
};

export default function PublicFarm() {
  const [animals, setAnimals] = useState<Animal[]>([]);
  const [feeds, setFeeds] = useState<Feed[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('cows');
  const [page, setPage] = useState(0);
  const [zoom, setZoom] = useState<Animal | null>(null);
  const [visitOpen, setVisitOpen] = useState(false);

  useEffect(() => {
    document.title = 'Sthirvaa Farms';
    Promise.all([
      getJson<{ animals: Animal[] }>('/api/public/showcase'),
      getJson<FeedRow[]>('/api/feeds'),
    ]).then(([show, fd]) => {
      if (show) setAnimals(show.animals || []);
      setFeeds(Array.isArray(fd) ? fd.filter(r => r?.feed && (r.feed.status || 'ACTIVE') === 'ACTIVE').map(r => r.feed) : []);
      setLoading(false);
    });
  }, []);

  const herd = useMemo(() => ({
    cows: animals.filter(a => a.group !== 'young'),
    young: animals.filter(a => a.group === 'young'),
  }), [animals]);

  const list = tab === 'feeds' ? [] : herd[tab];
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const cur = Math.min(page, pages - 1);
  const go = (d: number) => setPage(Math.min(pages - 1, Math.max(0, cur + d)));
  const pick = (t: Tab) => { setTab(t); setPage(0); };

  const tabs: { key: Tab; label: string }[] = [
    { key: 'cows', label: 'Cows' },
    ...(herd.young.length || loading ? [{ key: 'young' as Tab, label: 'Calves & Heifers' }] : []),
    { key: 'feeds', label: 'Feeds' },
  ];

  const [kicker, title] = TITLES[tab];
  const showArrows = tab !== 'feeds' && pages > 1;

  return (
    <div className="min-h-[100dvh] flex flex-col text-gray-900" style={{ background: CREAM }}>
      {/* Header */}
      <header className="sticky top-0 z-50 bg-white border-b border-black/[0.06] shrink-0">
        <div className="max-w-6xl mx-auto px-4 md:px-6 h-14 md:h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img src="/logo.png" alt="" className="h-9 w-9 object-contain" />
            <div className="leading-none">
              <p className="font-serif text-[19px] font-bold" style={{ color: GREEN }}>Sthirvaa</p>
              <p className="text-[9px] font-bold tracking-[0.32em] mt-0.5" style={{ color: GOLD }}>FARMS</p>
            </div>
          </div>
          <div className="flex items-center gap-1 md:gap-3">
            <button type="button" onClick={() => setVisitOpen(true)} className="px-3 py-2 text-sm font-semibold text-gray-500 hover:text-gray-900">Visit us</button>
            <Link href="/login" className="px-3 py-2 text-sm font-semibold text-gray-500 hover:text-gray-900">Login</Link>
            <a href={SHOP_URL} className="flex items-center gap-1.5 pl-3.5 pr-4 py-2 rounded-full text-sm font-bold text-white shadow-sm hover:opacity-90" style={{ background: GREEN }}>
              <ShoppingBag size={15} /> Shop
            </a>
          </div>
        </div>
      </header>

      {/* Hero - a card in the same column as the header and the cards below */}
      <div className="shrink-0 max-w-6xl w-full mx-auto px-4 md:px-6 pt-3 md:pt-5">
      <section className="relative h-[168px] md:h-[280px] rounded-3xl overflow-hidden bg-[#2a3a2c] shadow-[0_6px_24px_rgba(27,67,50,0.12)]">
        <img src={unsplash(HERO, 1600)} alt="A Gir cow grazing" className="absolute inset-0 w-full h-full object-cover object-[72%_78%]" />
        <div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/35 to-transparent" />
        <div className="relative h-full px-5 md:px-12 flex flex-col justify-center">
          <p className="hidden md:block text-xs font-bold uppercase tracking-[0.3em]" style={{ color: GOLD }}>Hosakota · Karnataka</p>
          <h1 className="md:mt-2 text-[32px] md:text-[52px] font-bold text-white leading-[1.05]">
            Happy cows.<br />Honest milk.
          </h1>
          <div className="mt-3 md:mt-4 flex flex-wrap gap-1.5 md:gap-2">
            {MILKS.map(m => (
              <span key={m} className="px-3 py-1 md:py-1.5 rounded-full text-[11px] md:text-[13px] font-semibold text-white bg-white/15 border border-white/25">{m}</span>
            ))}
          </div>
          <a href={SHOP_URL} className="hidden md:inline-flex mt-5 self-start items-center gap-2 px-6 py-3 rounded-full font-bold text-sm shadow-lg hover:gap-3 transition-all" style={{ background: GOLD, color: GREEN }}>
            Order fresh milk <ArrowRight size={16} />
          </a>
        </div>
      </section>
      </div>

      <main className="flex-1">
        <div className="max-w-6xl mx-auto px-4 md:px-6 pt-4 md:pt-5 pb-5 md:pb-10">
          {/* Segmented tabs */}
          <div className="flex justify-center">
            <div className="inline-flex p-1 rounded-full bg-[#ECE7DC]">
              {tabs.map(t => {
                const on = tab === t.key;
                return (
                  <button key={t.key} onClick={() => pick(t.key)}
                    className={`px-4 md:px-6 py-2 rounded-full text-[13px] md:text-sm font-bold whitespace-nowrap transition-all ${on ? 'bg-white shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}
                    style={on ? { color: GREEN } : undefined}>
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section title + desktop arrows */}
          <div className="mt-4 md:mt-6 mb-3 md:mb-4 flex items-end justify-between gap-4">
            <div>
              <p className="hidden md:block text-[11px] font-bold uppercase tracking-[0.28em]" style={{ color: GOLD }}>{kicker}</p>
              <h2 className="md:mt-1 text-[21px] md:text-[32px] font-bold leading-tight" style={{ color: GREEN }}>{title}</h2>
            </div>
            {showArrows && (
              <div className="hidden md:flex items-center gap-2">
                <span className="mr-2 text-sm font-semibold tabular-nums text-gray-400">{cur + 1} / {pages}</span>
                <Arrow dir="prev" disabled={cur === 0} onClick={() => go(-1)} />
                <Arrow dir="next" disabled={cur === pages - 1} onClick={() => go(1)} />
              </div>
            )}
          </div>

          {tab === 'feeds'
            ? <FeedGrid feeds={feeds} loading={loading} />
            : <HerdPage items={list} page={cur} loading={loading} onOpen={setZoom} onSwipe={go} />}

          {/* Phone arrows */}
          {showArrows && (
            <div className="md:hidden mt-3 flex items-center justify-center gap-5">
              <Arrow dir="prev" disabled={cur === 0} onClick={() => go(-1)} />
              <div className="flex items-center">
                {Array.from({ length: pages }).map((_, i) => (
                  <button key={i} aria-label={`Page ${i + 1}`} onClick={() => setPage(i)} className="px-1 py-3">
                    <span className="block h-1.5 rounded-full transition-all" style={{ width: i === cur ? 18 : 6, background: i === cur ? GREEN : '#CFC9BC' }} />
                  </button>
                ))}
              </div>
              <Arrow dir="next" disabled={cur === pages - 1} onClick={() => go(1)} />
            </div>
          )}
        </div>
      </main>

      {/* Footer */}
      <footer className="shrink-0" style={{ background: GREEN }}>
        <div className="max-w-6xl mx-auto px-4 md:px-6 py-5 md:py-7 flex flex-col md:flex-row md:items-center justify-between gap-2">
          <p className="font-serif text-lg md:text-2xl font-bold text-white">From the heart of Hosakota farmers.</p>
          <div className="flex items-center gap-5 text-xs font-semibold text-white/50">
            <button type="button" onClick={() => setVisitOpen(true)} className="hover:text-white">Visit us</button>
            <a href={SHOP_URL} className="hover:text-white">Shop</a>
            <Link href="/login" className="hover:text-white">Staff login</Link>
            <span>© {new Date().getFullYear()} Sthirvaa Farms</span>
          </div>
        </div>
      </footer>

      {visitOpen && <VisitModal onClose={() => setVisitOpen(false)} />}

      {/* Animal zoom */}
      {zoom && (
        <div className="fixed inset-0 z-[100] bg-black/85 flex items-center justify-center p-4" onClick={() => setZoom(null)}>
          <div className="relative bg-white rounded-3xl overflow-hidden max-w-md w-full shadow-2xl" onClick={e => e.stopPropagation()}>
            <button onClick={() => setZoom(null)} aria-label="Close" className="absolute top-3 right-3 z-10 p-2 rounded-full bg-black/40 text-white"><X size={16} /></button>
            <img src={formatImageUrl(zoom.imageUrl)} alt={zoom.name || ''} className="w-full max-h-[70vh] object-cover bg-[#E9E4D8]" style={{ filter: PHOTO_FILTER }} />
            {zoom.name && <p className="px-5 py-4 font-serif text-2xl font-bold" style={{ color: GREEN }}>{zoom.name}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

function Arrow({ dir, disabled, onClick }: { dir: 'prev' | 'next'; disabled: boolean; onClick: () => void }) {
  const Icon = dir === 'prev' ? ChevronLeft : ChevronRight;
  return (
    <button onClick={onClick} disabled={disabled} aria-label={dir === 'prev' ? 'Previous' : 'Next'}
      className="h-10 w-10 rounded-full flex items-center justify-center border transition-colors disabled:opacity-30 enabled:hover:text-white enabled:hover:bg-[#1B4332]"
      style={{ borderColor: GREEN, color: GREEN }}>
      <Icon size={18} />
    </button>
  );
}

/** One page of herd cards. Fixed height so the page doesn't jump on a part-filled last page. */
function HerdPage({ items, page, loading, onOpen, onSwipe }: {
  items: Animal[]; page: number; loading: boolean; onOpen: (a: Animal) => void; onSwipe: (d: number) => void;
}) {
  const shown = items.slice(page * PAGE, page * PAGE + PAGE);
  const touchX = useRef<number | null>(null);

  // Warm the next page's photos so the arrow feels instant.
  useEffect(() => {
    items.slice((page + 1) * PAGE, (page + 2) * PAGE).forEach(a => { const i = new Image(); i.src = formatImageUrl(a.imageUrl); });
  }, [items, page]);

  const slot = 'aspect-square';
  if (loading) {
    return <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 md:gap-5">{Array.from({ length: PAGE }).map((_, i) => <div key={i} className={`${slot} rounded-2xl bg-[#EEE9DE] animate-pulse`} />)}</div>;
  }
  if (!items.length) return <p className="py-16 text-center text-sm font-semibold text-gray-400">Photos coming soon</p>;

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 md:gap-5 touch-pan-y"
      onTouchStart={e => { touchX.current = e.touches[0].clientX; }}
      onTouchEnd={e => {
        if (touchX.current == null) return;
        const dx = e.changedTouches[0].clientX - touchX.current;
        if (Math.abs(dx) > 40) onSwipe(dx < 0 ? 1 : -1);
        touchX.current = null;
      }}>
      {shown.map(a => (
        <button key={a.id} onClick={() => onOpen(a)}
          className={`group relative ${slot} rounded-2xl overflow-hidden bg-[#EEE9DE] text-left shadow-[0_2px_10px_rgba(27,67,50,0.08)] hover:shadow-[0_8px_24px_rgba(27,67,50,0.18)] transition-shadow`}>
          <img src={formatImageUrl(a.imageUrl)} alt={a.name || 'Our cow'} decoding="async"
            onError={e => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }}
            className="absolute inset-0 w-full h-full object-cover md:group-hover:scale-[1.04] transition-transform duration-500"
            style={{ filter: PHOTO_FILTER }} />
          {a.name && (
            <span className="absolute inset-x-0 bottom-0 px-3 md:px-4 pb-2.5 md:pb-3 pt-10 bg-gradient-to-t from-black/75 via-black/30 to-transparent font-serif text-base md:text-xl font-bold text-white truncate">{a.name}</span>
          )}
        </button>
      ))}
      {Array.from({ length: PAGE - shown.length }).map((_, i) => <div key={`pad${i}`} aria-hidden className={slot} />)}
    </div>
  );
}

/** Feed groups as photo cards, each with a few varied feeds from the farm's feed library. */
function FeedGrid({ feeds, loading }: { feeds: Feed[]; loading: boolean }) {
  const groups = useMemo(() => FEED_GROUPS.map(g => {
    const list = feeds.filter(f => g.cats.includes(f.category || ''))
      .sort((a, b) => (b.palatabilityRating ?? 0) - (a.palatabilityRating ?? 0));
    const names: string[] = [];
    const seen = new Set<string>();
    for (const f of list) {
      const key = f.feedName.trim().split(/\s+/).pop()!.toLowerCase();
      if (!seen.has(key)) { seen.add(key); names.push(f.feedName); }
      if (names.length === 3) break;
    }
    return { ...g, names };
  }).filter(g => loading || g.names.length), [feeds, loading]);

  return (
    <div className="grid grid-cols-2 md:grid-cols-3 gap-3 md:gap-5">
      {groups.map(g => (
        <div key={g.key} className="rounded-2xl bg-white p-1.5 shadow-[0_2px_10px_rgba(27,67,50,0.07)]">
          <div className="aspect-[4/3] md:aspect-[16/9] rounded-xl overflow-hidden bg-[#EEF3E8]">
            <img src={g.img} alt={g.title} loading="lazy" decoding="async" className="w-full h-full object-cover" />
          </div>
          <div className="px-1.5 pt-2 pb-1">
            <p className="font-serif text-[15px] md:text-lg font-bold leading-tight" style={{ color: GREEN }}>{g.title}</p>
            <p className="mt-0.5 text-[11px] md:text-xs text-gray-500 truncate">{g.names.join(' · ')}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
