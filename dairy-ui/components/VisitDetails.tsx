// The Visit us content. No hooks, so it renders on the server for the /visit page
// and inside the client-side modal on the home page.
import { Clock, MapPin, Milk, Egg, Flower2, Wheat, Footprints, MessageCircle, Navigation } from 'lucide-react';
import { FARM, MILKS, GREEN, GOLD } from '@/lib/farmFacts';

const ITEMS = [
  { icon: Milk, title: 'Fresh milk', text: `${MILKS.join(' · ')}. Every morning before 8 AM and every evening at 6 PM.` },
  { icon: Egg, title: 'Country eggs', text: 'From our own country chickens. Ask at the farm for today’s price.' },
  { icon: Wheat, title: 'Cattle feed', text: 'For dairy farmers: wheat bran and Cargill feeds. Ask at the farm for today’s price.' },
  { icon: Flower2, title: 'Flowers', text: 'Roses, samanthi and chocolate flowers from our fields, sold at the day’s price.' },
  { icon: Footprints, title: 'Free farm visits', text: 'Meet the cows, chickens, ducks and goats, and walk through the flower fields.' },
];

export default function VisitDetails({ heading: Heading = 'h2', headingId }: { heading?: 'h1' | 'h2'; headingId?: string }) {
  return (
    <div className="text-gray-800">
      <p className="text-xs font-bold uppercase tracking-[0.3em]" style={{ color: GOLD }}>Visit us</p>
      <Heading id={headingId} className="mt-1 font-serif text-2xl md:text-3xl font-bold leading-tight" style={{ color: GREEN }}>
        Sthirvaa Farms — fresh farm milk in Halasahalli, Hoskote
      </Heading>
      <p className="mt-3 text-sm md:text-[15px] leading-relaxed text-gray-600">{FARM.intro}</p>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="flex gap-3 rounded-2xl bg-white p-4 shadow-[0_2px_10px_rgba(27,67,50,0.07)]">
          <Clock size={20} className="shrink-0 mt-0.5" style={{ color: GOLD }} />
          <div>
            <p className="font-bold" style={{ color: GREEN }}>Hours</p>
            <p className="text-sm text-gray-600">{FARM.hours}</p>
          </div>
        </div>
        <address className="not-italic flex gap-3 rounded-2xl bg-white p-4 shadow-[0_2px_10px_rgba(27,67,50,0.07)]">
          <MapPin size={20} className="shrink-0 mt-0.5" style={{ color: GOLD }} />
          <div>
            <p className="font-bold" style={{ color: GREEN }}>Address</p>
            {FARM.addressLines.map(l => <p key={l} className="text-sm text-gray-600">{l}</p>)}
          </div>
        </address>
      </div>

      <ul className="mt-5 divide-y divide-black/[0.06]">
        {ITEMS.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex gap-3 py-3">
            <Icon size={18} className="shrink-0 mt-0.5" style={{ color: GREEN }} />
            <p className="text-sm leading-relaxed text-gray-600">
              <span className="font-bold" style={{ color: GREEN }}>{title}. </span>{text}
            </p>
          </li>
        ))}
      </ul>

      <div className="mt-5 flex flex-wrap gap-3">
        <a href={FARM.whatsapp} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-bold text-white shadow-sm hover:opacity-90"
          style={{ background: GREEN }}>
          <MessageCircle size={16} /> Chat on WhatsApp
        </a>
        <a href={FARM.directions} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-bold shadow-sm hover:opacity-90"
          style={{ background: GOLD, color: GREEN }}>
          <Navigation size={16} /> Get directions
        </a>
      </div>
    </div>
  );
}
