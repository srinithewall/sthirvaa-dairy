import type { Metadata } from 'next';
import VisitDetails from '@/components/VisitDetails';
import { SiteHeader, SiteFooter } from '@/components/SiteChrome';
import { CREAM } from '@/lib/farmFacts';

export const metadata: Metadata = {
  title: 'Visit Sthirvaa Farms | Fresh Farm Milk, Halasahalli, Hoskote',
  description:
    'Fresh farm milk (A2A2, buffalo, cow), country eggs, cattle feed (wheat bran, Cargill) and flowers at Sthirvaa Farms, Halasahalli, Hoskote. Open daily 7 AM–5:30 PM. Free farm visits.',
  alternates: { canonical: '/visit' },
};

// Server-rendered so search engines and AI tools can read it. Same content as the home page's Visit us modal.
export default function VisitPage() {
  return (
    <div className="min-h-[100dvh] flex flex-col text-gray-900" style={{ background: CREAM }}>
      <SiteHeader />
      <main className="flex-1 w-full max-w-3xl mx-auto px-4 md:px-6 py-8 md:py-12">
        <VisitDetails heading="h1" />
        <p className="mt-8 text-xs text-gray-400">A venture of Sthirvaa Group Private Limited.</p>
      </main>
      <SiteFooter />
    </div>
  );
}
