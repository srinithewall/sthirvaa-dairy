'use client';

import React, { useEffect, useState } from 'react';
import AppLayout from '@/components/AppLayout';
import api from '@/lib/api';
import { CalendarDays, CalendarRange, Clock, IndianRupee, Milk, Plus, Search, Wallet } from 'lucide-react';
import { useNotification } from '@/components/NotificationContext';
import SaleModal from '@/components/SaleModal';
import CustomersPanel from '@/components/CustomersPanel';
import CalfMilkPanel from '@/components/CalfMilkPanel';
import MonthlyOverview from '@/components/sales/MonthlyOverview';
import PendingPayments from '@/components/sales/PendingPayments';
import SalesListModal, { SalesView } from '@/components/sales/SalesListModal';
import { Sale, isCalfMilk, isPaid, isSoldMilk, litresLabel, rupees, ymd } from '@/lib/sales';

type Period = 'today' | 'week' | 'month' | 'last' | 'custom';
const PERIODS: { key: Period; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This Week' },
  { key: 'month', label: 'This Month' },
  { key: 'last', label: 'Last Month' },
  { key: 'custom', label: 'Custom Range' },
];

/** First and last day of a period; weeks start on Monday. */
function rangeOf(period: Exclude<Period, 'custom'>): [string, string] {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  if (period === 'week') {
    const monday = d - ((now.getDay() + 6) % 7);
    return [ymd(new Date(y, m, monday)), ymd(new Date(y, m, monday + 6))];
  }
  if (period === 'month') return [ymd(new Date(y, m, 1)), ymd(new Date(y, m + 1, 0))];
  if (period === 'last') return [ymd(new Date(y, m - 1, 1)), ymd(new Date(y, m, 0))];
  return [ymd(now), ymd(now)];
}

const sum = (rows: Sale[], of: (s: Sale) => number) => rows.reduce((a, s) => a + (of(s) || 0), 0);

export default function SalesPage() {
  const { showToast, confirm } = useNotification();
  const [sales, setSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'sales' | 'customers' | 'calves'>('sales');
  const [period, setPeriod] = useState<Period>('today');
  const [custom, setCustom] = useState<[string, string]>(() => rangeOf('month'));
  // In a month's first week there is little to split yet, so the overview opens on the month before
  const [month, setMonth] = useState(() => rangeOf(new Date().getDate() <= 7 ? 'last' : 'month')[0].slice(0, 7));
  const [searchQuery, setSearchQuery] = useState('');
  const [list, setList] = useState<{ view: SalesView; query?: string } | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);

  const fetchSales = async () => {
    try {
      const res = await api.get('/sales');
      setSales(res.data);
    } catch (err) {
      console.error(err);
      showToast('Failed to fetch sales records', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSales();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDelete = (id: number) => {
    confirm('Are you sure you want to delete this sales record?', async () => {
      try {
        await api.delete(`/sales/${id}`);
        showToast('Record deleted successfully', 'success');
        fetchSales();
      } catch {
        showToast('Failed to delete record', 'error');
      }
    }, 'danger');
  };

  const openSale = (sale: Sale | null) => {
    setSelectedSale(sale);
    setIsModalOpen(true);
  };

  const pickPeriod = (p: Period) => {
    setPeriod(p);
    if (p === 'month' || p === 'last') setMonth(rangeOf(p)[0].slice(0, 7));
  };

  const [from, to] = period === 'custom' ? custom : rangeOf(period);
  const within = (d?: string | null) => !!d && d >= from && d <= to;
  // Calf milk is the farm's own use, valued for the books: not in sales, so the card matches the dashboard
  const sold = sales.filter(s => !isCalfMilk(s) && within(s.date));
  const calfAmount = sum(sales.filter(s => isCalfMilk(s) && within(s.date)), s => s.totalAmount);
  const collected = sum(sales.filter(s => isPaid(s) && within(s.paidOn || s.date)), s => s.totalAmount);
  const outstanding = sum(sales.filter(s => !isPaid(s)), s => s.totalAmount);

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-4 gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-text tracking-tight">Sales & Distribution</h1>
          <p className="text-[13px] text-text2 mt-1">Tracking revenue from Milk, Dung, and other products</p>
        </div>
        {tab === 'sales' && (
          <div className="flex gap-2 w-full sm:w-auto flex-wrap sm:flex-nowrap">
            <form className="relative w-full sm:w-52" onSubmit={e => { e.preventDefault(); setList({ view: 'daily', query: searchQuery }); }}>
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text3" size={16} />
              <input type="search" enterKeyHint="search" placeholder="Search records..." aria-label="Search records"
                className="w-full pl-9 pr-4 py-2 bg-white border border-border-custom rounded-lg text-sm focus:outline-none focus:border-brand shadow-sm"
                value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
            </form>
            {([['daily', 'Daily', CalendarDays], ['monthly', 'Monthly', CalendarRange]] as const).map(([view, label, Icon]) => (
              <button key={view} onClick={() => setList({ view })}
                className="flex-1 sm:flex-none bg-white text-brand-dark border border-border-custom flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg font-bold text-[13px] hover:border-brand transition-colors shadow-sm whitespace-nowrap">
                <Icon size={16} /> {label}
              </button>
            ))}
            <button onClick={() => openSale(null)}
              className="flex-1 sm:flex-none justify-center bg-brand-dark text-white flex items-center gap-1.5 py-2 px-3 rounded-lg font-bold text-[13px] hover:bg-brand transition-all shadow-md whitespace-nowrap">
              <Plus size={16} /> New Sale
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div className="inline-flex bg-white border border-border-custom rounded-lg p-0.5 shadow-sm">
          {(['sales', 'calves', 'customers'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)}
              className={`px-4 py-1.5 rounded-md text-[12px] font-bold transition-colors ${tab === t ? 'bg-brand-dark text-white' : 'text-text2 hover:text-brand'}`}>
              {t === 'customers' ? 'Customers & Prices' : t === 'calves' ? 'Calf Milk' : 'Sales'}
            </button>
          ))}
        </div>
        {tab === 'sales' && (
          <div className="flex items-center gap-1.5 flex-wrap">
            {PERIODS.map(p => (
              <button key={p.key} onClick={() => pickPeriod(p.key)} aria-pressed={period === p.key}
                className={`px-3 py-1.5 rounded-full text-[12px] font-bold border transition-colors ${period === p.key ? 'bg-brand-dark text-white border-brand-dark' : 'bg-white text-text2 border-border-custom hover:border-brand'}`}>
                {p.label}
              </button>
            ))}
            {period === 'custom' && (
              <div className="flex items-center gap-1.5 text-[12px] text-text2">
                <input type="date" aria-label="From" value={custom[0]} max={custom[1]} onChange={e => e.target.value && setCustom([e.target.value, custom[1]])}
                  className="px-2 py-1.5 bg-white border border-border-custom rounded-lg focus:outline-none focus:border-brand" />
                –
                <input type="date" aria-label="To" value={custom[1]} min={custom[0]} onChange={e => e.target.value && setCustom([custom[0], e.target.value])}
                  className="px-2 py-1.5 bg-white border border-border-custom rounded-lg focus:outline-none focus:border-brand" />
              </div>
            )}
          </div>
        )}
      </div>

      {tab === 'customers' ? <CustomersPanel /> : tab === 'calves' ? <CalfMilkPanel /> : loading ? (
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4" aria-label="Loading">
          {[0, 1, 2, 3].map(i => <div key={i} className="h-24 rounded-2xl bg-white border border-border-custom animate-pulse" />)}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
            <Kpi icon={<IndianRupee size={22} />} label="Total Sales" value={rupees(sum(sold, s => s.totalAmount))} note={calfAmount > 0 ? `+ ${rupees(calfAmount)} calf milk` : undefined} />
            <Kpi icon={<Wallet size={22} />} label="Amount Collected" value={rupees(collected)} />
            <Kpi icon={<Clock size={22} />} label="Outstanding" value={rupees(outstanding)} note="All dates" amber />
            <Kpi icon={<Milk size={22} />} label="Milk Sold" value={litresLabel(sum(sold.filter(isSoldMilk), s => s.quantity))} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <MonthlyOverview sales={sales} month={month} onMonth={setMonth} onChanged={fetchSales} />
            <PendingPayments sales={sales} onOpen={customer => setList({ view: 'pending', query: customer })} />
          </div>
        </div>
      )}

      {list && (
        <SalesListModal view={list.view} initialQuery={list.query} sales={sales} onClose={() => setList(null)}
          onNew={() => openSale(null)} onEdit={openSale} onDelete={handleDelete} onChanged={fetchSales} />
      )}

      <SaleModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} onSuccess={fetchSales} sale={selectedSale} />
    </AppLayout>
  );
}

function Kpi({ icon, label, value, note, amber }: { icon: React.ReactNode; label: string; value: string; note?: string; amber?: boolean }) {
  return (
    <div className={`flex items-center gap-3 p-3 sm:p-4 rounded-2xl border card-shadow ${amber ? 'bg-amber-50 border-amber-200' : 'bg-white border-border-custom'}`}>
      <div className={`hidden sm:flex w-12 h-12 rounded-full items-center justify-center text-white shrink-0 ${amber ? 'bg-amber-500' : 'bg-brand'}`}>{icon}</div>
      <div className="min-w-0">
        <div className="text-[13px] font-semibold text-text">{label}</div>
        <div className="text-xl sm:text-2xl font-black text-text leading-tight">{value}</div>
        {note && <div className="text-[11px] text-text2">{note}</div>}
      </div>
    </div>
  );
}
