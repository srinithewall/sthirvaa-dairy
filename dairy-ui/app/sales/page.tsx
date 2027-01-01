'use client';

import React, { useEffect, useState } from 'react';
import AppLayout from '@/components/AppLayout';
import api from '@/lib/api';
import { Plus, IndianRupee, Printer, Pencil, Trash2, Search, Filter } from 'lucide-react';
import { useNotification } from '@/components/NotificationContext';
import SaleModal from '@/components/SaleModal';
import CustomersPanel from '@/components/CustomersPanel';
import CalfMilkPanel from '@/components/CalfMilkPanel';
import SalesMonthly from '@/components/SalesMonthly';

interface Sale {
  id: number;
  itemName: string;
  quantity: number;
  price: number;
  totalAmount: number;
  date: string;
  paymentStatus: string;
  buyerName?: string | null;
  customer?: {
    id: number;
    name: string;
  };
}

export default function SalesPage() {
  const { showToast, confirm } = useNotification();
  const [sales, setSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [view, setView] = useState<'daily' | 'monthly'>('daily');
  const [tab, setTab] = useState<'sales' | 'customers' | 'calves'>('sales');
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);

  useEffect(() => {
    fetchSales();
  }, []);

  const fetchSales = async () => {
    setLoading(true);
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

  const handleDelete = async (id: number) => {
    confirm('Are you sure you want to delete this sales record?', async () => {
      try {
        await api.delete(`/sales/${id}`);
        showToast('Record deleted successfully', 'success');
        fetchSales();
      } catch (err) {
        showToast('Failed to delete record', 'error');
      }
    }, 'danger');
  };

  const filteredSales = [...sales].sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.id - a.id).filter(s => 
    s.itemName?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    s.customer?.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    s.buyerName?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // Calf milk is billed monthly (on the calf's 90th day), so it shows under Monthly, not Daily
  const dailySales = filteredSales.filter(s => s.itemName !== 'Calf milk');

  // Each day's total, shown on the day's header row
  const dayTotals = new Map<string, { amount: number; litres: number; count: number }>();
  dailySales.forEach(s => {
    const t = dayTotals.get(s.date) || { amount: 0, litres: 0, count: 0 };
    t.amount += s.totalAmount || 0;
    if (s.itemName?.toLowerCase().includes('milk')) t.litres += s.quantity || 0;
    t.count++;
    dayTotals.set(s.date, t);
  });
  const dayLabel = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

  // This month, like the dashboard
  const monthKey = new Date().toISOString().slice(0, 7);
  const monthSales = sales.filter(s => s.date?.startsWith(monthKey));
  // Calf milk is the farm's own use, valued for the books: not revenue, so the card matches the dashboard
  const totalRevenue = monthSales.filter(s => s.itemName !== 'Calf milk').reduce((acc, s) => acc + s.totalAmount, 0);
  const totalLiters = monthSales.filter(s => s.itemName?.toLowerCase().includes('milk') && s.itemName !== 'Calf milk').reduce((acc, s) => acc + s.quantity, 0);
  const pendingAmount = sales.filter(s => s.paymentStatus !== 'PAID').reduce((acc, s) => acc + s.totalAmount, 0);

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-6 gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-text tracking-tight">Sales & Distribution</h1>
          <p className="text-[13px] text-text3 mt-1">Tracking revenue from Milk, Dung, and other products</p>
          <div className="inline-flex bg-white border border-border-custom rounded-lg p-0.5 mt-3 shadow-sm">
            {(['sales', 'calves', 'customers'] as const).map(t => (
              <button key={t} onClick={() => setTab(t)}
                className={`px-4 py-1.5 rounded-md text-[12px] font-bold capitalize transition-colors ${tab === t ? 'bg-brand text-white' : 'text-text3 hover:text-brand'}`}>
                {t === 'customers' ? 'Customers & Prices' : t === 'calves' ? 'Calf Milk' : 'Sales'}
              </button>
            ))}
          </div>
        </div>
        {tab === 'sales' && <div className="flex gap-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text3" size={16} />
            <input
              type="text"
              placeholder="Search records..."
              className="pl-9 pr-4 py-2 bg-white border border-border-custom rounded-lg text-sm focus:outline-none focus:border-brand shadow-sm"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <button 
            onClick={() => {
              setSelectedSale(null);
              setIsModalOpen(true);
            }}
            className="bg-brand text-white flex items-center gap-2 py-2 px-4 rounded-radius-custom font-medium text-[13px] hover:bg-brand-dark transition-all shadow-md"
          >
            <Plus size={16} />
            <span>New Sale</span>
          </button>
        </div>}
      </div>

      {tab === 'customers' ? <CustomersPanel /> : tab === 'calves' ? <CalfMilkPanel /> : <>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <div className="bg-brand-dark text-white p-5 rounded-radius-custom-lg shadow-lg relative overflow-hidden group">
          <IndianRupee size={40} className="absolute -right-2 -bottom-2 text-white/10 group-hover:scale-110 transition-transform" />
          <div className="text-[11px] opacity-70 uppercase font-bold tracking-wider mb-1">This Month Revenue</div>
          <div className="text-2xl font-black">₹{totalRevenue.toLocaleString(undefined, { maximumFractionDigits: 0 })}</div>
        </div>
        <div className="bg-white p-5 rounded-radius-custom-lg border border-border-custom card-shadow relative overflow-hidden group">
          <div className="text-[11px] text-text3 uppercase font-bold tracking-wider mb-1">Litres Sold This Month</div>
          <div className="text-2xl font-black text-brand">
             {Math.round(totalLiters).toLocaleString('en-IN')} L
          </div>
          <div className="absolute top-4 right-4 text-brand/10 group-hover:scale-110 transition-transform">
             <ShoppingBagIcon />
          </div>
        </div>
        <div className="bg-white p-5 rounded-radius-custom-lg border border-border-custom card-shadow">
          <div className="text-[11px] text-text3 uppercase font-bold tracking-wider mb-1">Pending Payments</div>
          <div className="text-2xl font-black text-danger">
            ₹{pendingAmount.toLocaleString(undefined, { maximumFractionDigits: 0 })}
          </div>
        </div>
      </div>

      <div className="inline-flex bg-white border border-border-custom rounded-lg p-0.5 mb-3 shadow-sm">
        {(['daily', 'monthly'] as const).map(v => (
          <button key={v} onClick={() => setView(v)}
            className={`px-4 py-1.5 rounded-md text-[12px] font-bold capitalize transition-colors ${view === v ? 'bg-brand text-white' : 'text-text3 hover:text-brand'}`}>
            {v}
          </button>
        ))}
      </div>

      {view === 'monthly' ? <SalesMonthly sales={filteredSales} onChanged={fetchSales} /> :
      <div className="bg-white rounded-radius-custom-lg border border-border-custom overflow-hidden card-shadow">
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] text-left border-collapse">
            <thead className="bg-[#F5F9F6] text-text2 uppercase text-[11px] font-bold tracking-wider border-b border-border-custom">
              <tr>
                <th className="p-4">Date</th>
                <th className="p-4">Customer</th>
                <th className="p-4">Product</th>
                <th className="p-4 text-center">Qty</th>
                <th className="p-4 text-center">Rate</th>
                <th className="p-4 text-center">Amount</th>
                <th className="p-4 text-center">Status</th>
                <th className="p-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={8} className="p-8 text-center text-text3 italic">Fetching transactions...</td></tr>
              ) : dailySales.length === 0 ? (
                <tr><td colSpan={8} className="p-8 text-center text-text3 italic">No sales records found.</td></tr>
              ) : dailySales.map((sale, i) => (
                <React.Fragment key={sale.id}>
                {(i === 0 || dailySales[i - 1].date !== sale.date) && (() => {
                  const t = dayTotals.get(sale.date)!;
                  return (
                    <tr className="bg-brand/5 border-b border-border-custom">
                      <td colSpan={3} className="px-4 py-2 font-black text-brand-dark text-[12px]">{dayLabel(sale.date)}</td>
                      <td className="px-4 py-2 text-center font-bold text-text2 text-[12px]">{Math.round(t.litres * 10) / 10} L</td>
                      <td />
                      <td className="px-4 py-2 text-center font-black text-brand-dark">₹{Math.round(t.amount).toLocaleString('en-IN')}</td>
                      <td colSpan={2} className="px-4 py-2 text-right text-[11px] text-text3 font-bold">{t.count} {t.count === 1 ? 'sale' : 'sales'}</td>
                    </tr>
                  );
                })()}
                <tr className="border-b border-border-custom hover:bg-surface2 transition-colors last:border-0">
                  <td className="p-4 text-text3">{sale.date}</td>
                  <td className="p-4 font-bold text-text">{sale.customer?.name || 'Walk-in'}{sale.buyerName && <div className="text-[11px] font-semibold text-text3">{sale.buyerName}</div>}</td>
                  <td className="p-4 font-bold text-text">{sale.itemName}</td>
                  <td className="p-4 text-center">{sale.quantity}</td>
                  <td className="p-4 text-center text-text2">₹{Math.round(sale.price)}</td>
                  <td className="p-4 text-center font-black text-brand-dark">₹{sale.totalAmount.toLocaleString(undefined, { maximumFractionDigits: 0 })}</td>
                  <td className="p-4 text-center">
                    <span className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                      sale.paymentStatus === 'PAID' ? 'bg-green-100 text-brand' : 'bg-amber-100 text-[#7a4e08]'
                    }`}>
                      {sale.paymentStatus}
                    </span>
                  </td>
                  <td className="p-4 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <button 
                        onClick={() => {
                          setSelectedSale(sale);
                          setIsModalOpen(true);
                        }}
                        className="p-1.5 text-text3 hover:text-brand transition-colors"
                        title="Edit"
                      >
                        <Pencil size={16} />
                      </button>
                      <button 
                        onClick={() => handleDelete(sale.id)}
                        className="p-1.5 text-text3 hover:text-danger transition-colors"
                        title="Delete"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>}

      </>}

      <SaleModal 
        isOpen={isModalOpen} 
        onClose={() => setIsModalOpen(false)} 
        onSuccess={fetchSales}
        sale={selectedSale}
      />
    </AppLayout>
  );
}

function ShoppingBagIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>
    </svg>
  );
}
