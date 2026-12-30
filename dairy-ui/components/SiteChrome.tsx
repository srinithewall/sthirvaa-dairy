// Header and footer for public pages other than the home page (which has its own, with the modal).
import Link from 'next/link';
import { ShoppingBag } from 'lucide-react';
import { GREEN, GOLD, SHOP_URL } from '@/lib/farmFacts';

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-50 bg-white border-b border-black/[0.06] shrink-0">
      <div className="max-w-6xl mx-auto px-4 md:px-6 h-14 md:h-16 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5">
          <img src="/logo.png" alt="" className="h-9 w-9 object-contain" />
          <div className="leading-none">
            <p className="font-serif text-[19px] font-bold" style={{ color: GREEN }}>Sthirvaa</p>
            <p className="text-[9px] font-bold tracking-[0.32em] mt-0.5" style={{ color: GOLD }}>FARMS</p>
          </div>
        </Link>
        <div className="flex items-center gap-1 md:gap-3">
          <Link href="/login" className="px-3 py-2 text-sm font-semibold text-gray-500 hover:text-gray-900">Login</Link>
          <a href={SHOP_URL} className="flex items-center gap-1.5 pl-3.5 pr-4 py-2 rounded-full text-sm font-bold text-white shadow-sm hover:opacity-90" style={{ background: GREEN }}>
            <ShoppingBag size={15} /> Shop
          </a>
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="shrink-0" style={{ background: GREEN }}>
      <div className="max-w-6xl mx-auto px-4 md:px-6 py-5 md:py-7 flex flex-col md:flex-row md:items-center justify-between gap-2">
        <p className="font-serif text-lg md:text-2xl font-bold text-white">From the heart of Hosakota farmers.</p>
        <div className="flex items-center gap-5 text-xs font-semibold text-white/50">
          <Link href="/" className="hover:text-white">Our farm</Link>
          <a href={SHOP_URL} className="hover:text-white">Shop</a>
          <Link href="/login" className="hover:text-white">Staff login</Link>
          <span>© {new Date().getFullYear()} Sthirvaa Farms</span>
        </div>
      </div>
    </footer>
  );
}
