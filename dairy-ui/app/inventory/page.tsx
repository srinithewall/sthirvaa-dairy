'use client';

import React, { useEffect, useState } from 'react';
import AppLayout from '@/components/AppLayout';
import api from '@/lib/api';
import { Package, Plus, AlertTriangle, CheckCircle2, Pencil, Trash2, Search, Box, Construction, Calendar, ArrowUp, ArrowDown } from 'lucide-react';
import { useNotification } from '@/components/NotificationContext';
import InventoryModal from '@/components/InventoryModal';
import AssetModal from '@/components/AssetModal';
import InventoryScopeToggle from '@/components/InventoryScopeToggle';
import BreedPricesModal from '@/components/BreedPricesModal';

interface InventoryItem {
  id: number;
  itemName: string;
  quantity: number;
  unit: string;
  reorderLevel: number;
}

interface Asset {
  id: number;
  name: string;
  category: string;
  purchaseDate: string;
  value: number;
  status: string;
  serialNumber: string;
  location: string;
  marketValue?: number;
  marketValueManual?: boolean | null;
  marketValueNote?: string | null;
  suggestedValue?: number | null;
  suggestedLow?: number | null;
  suggestedHigh?: number | null;
  valuationBasis?: string | null;
  valuationFactors?: string[] | null;
  valuationInputs?: Record<string, string> | null;
  valuationWarning?: string | null;
  effectiveMarketValue?: number | null;
}

/** Value shown and totalled: manual override, else the suggestion, else what was entered. */
const marketOf = (a: Asset) => (a.effectiveMarketValue ?? a.marketValue ?? a.value) || 0;

/** Hover text explaining where a market value came from. */
const valueTitle = (a: Asset) => {
  const inr = (n?: number | null) => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;
  const lines: string[] = [];
  if (a.marketValueManual) {
    lines.push(`Set manually${a.marketValueNote ? `: ${a.marketValueNote}` : ''}`);
    if (a.suggestedValue != null) lines.push(`Suggested ${inr(a.suggestedValue)}`);
  } else if (a.suggestedValue != null) {
    lines.push(a.suggestedLow != null && a.suggestedHigh != null && a.suggestedLow !== a.suggestedHigh
      ? `Suggested range ${inr(a.suggestedLow)} – ${inr(a.suggestedHigh)}` : 'Suggested value');
  }
  if (a.valuationWarning) lines.push(a.valuationWarning);
  (a.valuationFactors || []).forEach(f => lines.push(`• ${f}`));
  return lines.join('\n') || undefined;
};

/** Small tag next to the value: Manual (owner set it), Auto (from the rules) or Not linked (animal with no herd record). */
const ValueTag = ({ a }: { a: Asset }) =>
  a.marketValueManual ? <span className="ml-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-black uppercase align-middle">Manual</span>
  : a.suggestedValue != null ? <span className="ml-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[9px] font-black uppercase align-middle">Auto</span>
  : a.valuationBasis === 'UNLINKED' ? <span className="ml-1 px-1.5 py-0.5 rounded bg-red-50 text-red-700 text-[9px] font-black uppercase align-middle">Not linked</span>
  : null;

const formatDate = (dateStr: string) => {
  if (!dateStr) return '';
  try {
    const parts = dateStr.split('T')[0].split('-');
    if (parts.length !== 3) return dateStr;
    const [year, month, day] = parts;
    const dateObj = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
    return dateObj.toLocaleDateString('en-IN', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch (e) {
    return dateStr;
  }
};

export default function InventoryPage() {
  const { showToast, confirm } = useNotification();
  const [activeTab, setActiveTab] = useState<'inventory' | 'assets'>('inventory');
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [herds, setHerds] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [assetSort, setAssetSort] = useState<{ key: 'purchaseDate' | 'value' | 'marketValue', direction: 'asc' | 'desc' } | null>(null);

  const handleAssetSort = (key: 'purchaseDate' | 'value' | 'marketValue') => {
    setAssetSort(prev => {
      if (prev?.key === key) {
        return prev.direction === 'asc' ? { key, direction: 'desc' } : null;
      }
      return { key, direction: 'desc' };
    });
  };


  const [isInventoryModalOpen, setIsInventoryModalOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null);

  const [isAssetModalOpen, setIsAssetModalOpen] = useState(false);
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
  const [showBreedPrices, setShowBreedPrices] = useState(false);
  // Ticked asset rows: totals follow the ticks, and "Show only ticked" narrows the list to them.
  const [checkedIds, setCheckedIds] = useState<Set<number>>(new Set());
  const [onlyChecked, setOnlyChecked] = useState(false);
  const toggleChecked = (id: number) => setCheckedIds(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    if (next.size === 0) setOnlyChecked(false);
    return next;
  });
  const clearChecked = () => { setCheckedIds(new Set()); setOnlyChecked(false); };

  useEffect(() => {
    setSearchQuery('');
    setCategoryFilter('ALL');
    clearChecked();
    fetchData();
  }, [activeTab]);

  const fetchData = async () => {
    setLoading(true);
    try {
      if (activeTab === 'inventory') {
        const res = await api.get('/inventory');
        setItems(res.data);
      } else {
        const [assetsRes, herdsRes] = await Promise.all([
          api.get('/assets'),
          api.get('/herds')
        ]);
        setAssets(assetsRes.data || []);
        const allHerds = herdsRes.data.herds || herdsRes.data || [];
        setHerds(allHerds);
      }
    } catch (err) {
      console.error('Failed to fetch data', err);
      showToast('Failed to load data', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteInventory = async (id: number) => {
    confirm('Are you sure you want to delete this inventory item?', async () => {
      try {
        await api.delete(`/inventory/${id}`);
        showToast('Item deleted successfully', 'success');
        fetchData();
      } catch (err) {
        showToast('Failed to delete item', 'error');
      }
    }, 'danger');
  };

  const handleDeleteAsset = async (id: number) => {
    confirm('Are you sure you want to delete this asset?', async () => {
      try {
        await api.delete(`/assets/${id}`);
        showToast('Asset deleted successfully', 'success');
        fetchData();
      } catch (err) {
        showToast('Failed to delete asset', 'error');
      }
    }, 'danger');
  };

  const filteredItems = items.filter(item => 
    item.itemName?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredAssets = assets.filter(asset => {
    // Exclude if asset status is DISPOSED
    if (asset.status === 'DISPOSED') return false;

    // Check linked herd: if category is 'Cow' and matches a disposed herd, exclude it
    if (['Cow', 'Calf', 'Buffalo', 'Goat'].includes(asset.category) && asset.serialNumber) {
      const linkedHerd = herds.find(h => h.tagNumber === asset.serialNumber);
      if (linkedHerd && linkedHerd.status === 'DISPOSED') {
        return false;
      }
    }

    const matchesSearch = asset.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          asset.category?.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = categoryFilter === 'ALL' || asset.category === categoryFilter;
    return matchesSearch && matchesCategory;
  }).sort((a, b) => {
    if (assetSort) {
      const { key, direction } = assetSort;
      if (key === 'purchaseDate') {
        const dateA = a.purchaseDate || '';
        const dateB = b.purchaseDate || '';
        return direction === 'asc' ? dateA.localeCompare(dateB) : dateB.localeCompare(dateA);
      }
      if (key === 'value') {
        const valA = a.value || 0;
        const valB = b.value || 0;
        return direction === 'asc' ? valA - valB : valB - valA;
      }
      if (key === 'marketValue') {
        // use marketValue if present, else fallback to purchase cost (value)
        const valA = marketOf(a);
        const valB = marketOf(b);
        return direction === 'asc' ? valA - valB : valB - valA;
      }
    }
    const dateA = a.purchaseDate || '';
    const dateB = b.purchaseDate || '';
    return dateB.localeCompare(dateA);
  });

  const checkedAssets = filteredAssets.filter(a => checkedIds.has(a.id));
  const summaryAssets = checkedAssets.length > 0 ? checkedAssets : filteredAssets;
  const shownAssets = onlyChecked && checkedAssets.length > 0 ? checkedAssets : filteredAssets;
  const allShownChecked = shownAssets.length > 0 && shownAssets.every(a => checkedIds.has(a.id));
  const toggleAllShown = () => setCheckedIds(prev => {
    const next = new Set(prev);
    if (allShownChecked) shownAssets.forEach(a => next.delete(a.id));
    else shownAssets.forEach(a => next.add(a.id));
    if (next.size === 0) setOnlyChecked(false);
    return next;
  });

  return (
    <AppLayout>
      <InventoryScopeToggle />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-6 gap-4">
        <div>
          <h1 className="text-2xl font-bold text-text tracking-tight">Inventory Management</h1>
          <p className="text-[13px] text-text3 mt-1">Real-time stock and asset tracking</p>
        </div>
        {/* Phones: search gets its own full-width row, category and Add share the next. */}
        <div className="flex flex-wrap sm:flex-nowrap gap-2 w-full sm:w-auto">
          {activeTab === 'assets' && (
            <select
              className="flex-1 sm:flex-none min-w-0 bg-white border border-border-custom rounded-lg text-sm px-3 py-2 focus:outline-none focus:border-brand"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="ALL">All Categories</option>
              <option value="Cow">Cow</option>
              <option value="Calf">Calf</option>
              <option value="Buffalo">Buffalo</option>
              <option value="Goat">Goat</option>
              <option value="Equipment">Equipment</option>
              <option value="Vehicle">Vehicle</option>
              <option value="Land">Land</option>
              <option value="Building">Building</option>
              <option value="Other">Other</option>
            </select>
          )}
          <div className="relative basis-full sm:basis-auto order-first sm:order-none sm:flex-initial">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text3" size={16} />
            <input
              type="text"
              placeholder={`Search ${activeTab}...`}
              className="w-full pl-9 pr-4 py-2 bg-white border border-border-custom rounded-lg text-sm focus:outline-none focus:border-brand"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <button 
            onClick={() => {
              if (activeTab === 'inventory') {
                setSelectedItem(null);
                setIsInventoryModalOpen(true);
              } else {
                setSelectedAsset(null);
                setIsAssetModalOpen(true);
              }
            }}
            className="ml-auto sm:ml-0 bg-brand text-white flex items-center gap-2 py-2 px-4 rounded-lg font-medium text-[13px] hover:bg-brand-dark transition-all shadow-sm active:scale-95 whitespace-nowrap"
          >
            <Plus size={16} />
            <span>Add {activeTab === 'inventory' ? 'Item' : 'Asset'}</span>
          </button>
        </div>
      </div>

      <div className="flex gap-4 mb-6 border-b border-border-custom">
        <button
          onClick={() => setActiveTab('inventory')}
          className={`pb-3 px-4 text-sm font-bold transition-all flex items-center gap-2 ${
            activeTab === 'inventory' ? 'text-brand border-b-2 border-brand' : 'text-text3 hover:text-text'
          }`}
        >
          <Box size={16} />
          Stock Items
        </button>
        <button
          onClick={() => setActiveTab('assets')}
          className={`pb-3 px-4 text-sm font-bold transition-all flex items-center gap-2 ${
            activeTab === 'assets' ? 'text-brand border-b-2 border-brand' : 'text-text3 hover:text-text'
          }`}
        >
          <Construction size={16} />
          Assets
        </button>
      </div>

      {activeTab === 'assets' && (
        // Phones: the two totals sit side by side and the count drops to its own row, so nothing runs off-screen.
        <div className="bg-[#E8F5EE] border border-brand/20 p-4 rounded-xl mb-5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 shadow-sm animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="hidden sm:block p-2 bg-brand/10 text-brand rounded-lg">
              <Construction size={20} />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-bold text-brand-dark/70 uppercase tracking-widest block">Total Purchase Cost</span>
              <span className="text-lg sm:text-xl font-black text-brand-dark">
                ₹{summaryAssets.reduce((sum, a) => sum + (a.value || 0), 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}
              </span>
            </div>
            <div className="min-w-0 pl-3 sm:pl-4 sm:ml-1 border-l border-brand/20">
              <span className="text-[10px] font-bold text-brand-dark/70 uppercase tracking-widest block">Total Market Value</span>
              <span className="text-lg sm:text-xl font-black text-brand-dark">
                ₹{summaryAssets.reduce((sum, a) => sum + marketOf(a), 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}
              </span>
            </div>
          </div>
          <div className="w-full sm:w-auto flex sm:block items-center justify-between gap-2 pt-2 sm:pt-0 border-t sm:border-0 border-brand/20 sm:text-right">
            <span className="text-[10px] font-bold text-text3 uppercase tracking-widest sm:block">{checkedAssets.length > 0 ? 'Ticked' : 'Assets Registered'}</span>
            <span className="text-sm font-extrabold text-text sm:mt-0.5 sm:block">{checkedAssets.length > 0 ? `${checkedAssets.length} of ${filteredAssets.length}` : filteredAssets.length} Items</span>
            <button onClick={() => setShowBreedPrices(true)} className="sm:mt-1 text-[11px] font-bold text-brand hover:underline">Breed prices</button>
          </div>
        </div>
      )}

      {activeTab === 'assets' && checkedAssets.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-4 text-[12px]">
          <span className="px-2.5 py-1 rounded-full bg-brand text-white font-bold">{checkedAssets.length} ticked</span>
          <button
            onClick={() => setOnlyChecked(v => !v)}
            className={`px-3 py-1 rounded-full border font-bold transition-colors ${onlyChecked ? 'bg-brand/10 border-brand text-brand' : 'bg-white border-border-custom text-text2 hover:border-brand'}`}
          >
            {onlyChecked ? 'Showing ticked only' : 'Show only ticked'}
          </button>
          <button onClick={clearChecked} className="px-3 py-1 rounded-full border border-border-custom bg-white text-text3 font-bold hover:text-danger">Clear</button>
        </div>
      )}

      {activeTab === 'inventory' && items.some(i => i.quantity < i.reorderLevel) && (
        <div className="bg-[#FEF6E0] border border-orange-200 p-3.5 rounded-lg mb-5 flex gap-3 text-[13px] text-[#7a4e08] animate-in fade-in slide-in-from-top-2">
          <AlertTriangle size={20} className="text-warn flex-shrink-0" />
          <div>
            <strong>Low Stock Alert:</strong> Some items are below critical levels. Please check the list below.
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-border-custom overflow-hidden shadow-sm">
        <div>
          {activeTab === 'inventory' ? (
            <>
              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="bg-surface2 border-b border-border-custom">
                      <th className="p-4 font-bold text-text3 uppercase text-[11px] tracking-wider">Item</th>
                      <th className="p-4 font-bold text-text3 uppercase text-[11px] tracking-wider text-center">Current Stock</th>
                      <th className="p-4 font-bold text-text3 uppercase text-[11px] tracking-wider text-center">Unit</th>
                      <th className="p-4 font-bold text-text3 uppercase text-[11px] tracking-wider text-center">Min Level</th>
                      <th className="p-4 font-bold text-text3 uppercase text-[11px] tracking-wider text-center">Status</th>
                      <th className="p-4 font-bold text-text3 uppercase text-[11px] tracking-wider text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                       <tr><td colSpan={6} className="p-8 text-center text-text3">Loading inventory...</td></tr>
                    ) : filteredItems.length === 0 ? (
                      <tr><td colSpan={6} className="p-8 text-center text-text3 italic">No inventory items found.</td></tr>
                    ) : filteredItems.map((item) => {
                      const isLow = item.quantity < item.reorderLevel;
                      return (
                        <tr key={item.id} className="hover:bg-surface2 transition-colors border-b border-border-custom last:border-0">
                          <td className="p-4 font-bold text-text">{item.itemName}</td>
                          <td className={`p-4 text-center font-bold ${isLow ? 'text-danger' : 'text-text'}`}>
                            {item.quantity}
                          </td>
                          <td className="p-4 text-center text-text2">{item.unit}</td>
                          <td className="p-4 text-center text-text2">{item.reorderLevel} {item.unit}</td>
                          <td className="p-4 text-center">
                            <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold ${isLow ? 'bg-red-50 text-danger' : 'bg-green-50 text-brand'}`}>
                              {isLow ? <><AlertTriangle size={12}/> Low</> : <><CheckCircle2 size={12}/> OK</>}
                            </span>
                          </td>
                          <td className="p-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button 
                                onClick={() => {
                                  setSelectedItem(item);
                                  setIsInventoryModalOpen(true);
                                }}
                                className="p-1.5 text-text3 hover:text-brand transition-colors"
                                title="Edit"
                              >
                                <Pencil size={16} />
                              </button>
                              <button 
                                onClick={() => handleDeleteInventory(item.id)}
                                className="p-1.5 text-text3 hover:text-danger transition-colors"
                                title="Delete"
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card View */}
              <div className="md:hidden divide-y divide-border-custom">
                {loading ? (
                  <div className="p-8 text-center text-text3">Loading inventory...</div>
                ) : filteredItems.length === 0 ? (
                  <div className="p-8 text-center text-text3 italic">No inventory items found.</div>
                ) : (
                  filteredItems.map((item) => {
                    const isLow = item.quantity < item.reorderLevel;
                    return (
                      <div key={item.id} className="p-4 flex flex-col gap-3 hover:bg-surface2/30 transition-colors">
                        <div className="flex justify-between items-start">
                          <div>
                            <div className="font-bold text-text text-[14px]">{item.itemName}</div>
                            <div className="text-[11px] text-text3 mt-0.5">Min level: {item.reorderLevel} {item.unit}</div>
                          </div>
                          <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${isLow ? 'bg-red-50 text-danger border border-danger/10' : 'bg-green-50 text-brand border border-brand/10'}`}>
                            {isLow ? <><AlertTriangle size={10}/> Low</> : <><CheckCircle2 size={10}/> OK</>}
                          </span>
                        </div>
                        
                        <div className="flex justify-between items-center bg-surface p-2.5 rounded-lg border border-border-custom text-[12px]">
                          <div>
                            <span className="text-text3 block text-[9px] uppercase font-bold tracking-wider">Current Stock</span>
                            <span className={`font-black text-sm ${isLow ? 'text-danger' : 'text-text'}`}>
                              {item.quantity} {item.unit}
                            </span>
                          </div>
                          
                          <div className="flex items-center gap-1">
                            <button 
                              onClick={() => {
                                setSelectedItem(item);
                                setIsInventoryModalOpen(true);
                              }}
                              className="p-2 text-text3 hover:text-brand bg-white border border-border-custom rounded-lg transition-colors shadow-sm"
                              title="Edit"
                            >
                              <Pencil size={15} />
                            </button>
                            <button 
                              onClick={() => handleDeleteInventory(item.id)}
                              className="p-2 text-text3 hover:text-danger bg-white border border-border-custom rounded-lg transition-colors shadow-sm"
                              title="Delete"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          ) : (
            <>
              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="bg-surface2 border-b border-border-custom">
                      <th className="pl-4 pr-0 py-4 w-8">
                        <input type="checkbox" className="w-4 h-4 accent-brand cursor-pointer align-middle" checked={allShownChecked} onChange={toggleAllShown} title="Tick all shown" />
                      </th>
                      <th className="p-4 font-bold text-text3 uppercase text-[11px] tracking-wider">Asset Name</th>
                      <th className="p-4 font-bold text-text3 uppercase text-[11px] tracking-wider">Category</th>
                      <th className="p-4 font-bold text-text3 uppercase text-[11px] tracking-wider text-center">Status</th>
                      <th 
                        className="p-4 font-bold text-text3 uppercase text-[11px] tracking-wider text-center cursor-pointer hover:text-brand transition-colors select-none group"
                        onClick={() => handleAssetSort('purchaseDate')}
                      >
                        <div className="flex items-center justify-center gap-1">
                          Purchase Date
                          {assetSort?.key === 'purchaseDate' ? (
                            assetSort.direction === 'asc' ? <ArrowUp size={12} className="text-brand" /> : <ArrowDown size={12} className="text-brand" />
                          ) : <ArrowDown size={12} className="opacity-0 group-hover:opacity-30" />}
                        </div>
                      </th>
                      <th 
                        className="p-4 font-bold text-text3 uppercase text-[11px] tracking-wider text-center cursor-pointer hover:text-brand transition-colors select-none group"
                        onClick={() => handleAssetSort('value')}
                      >
                        <div className="flex items-center justify-center gap-1">
                          Purchase Cost
                          {assetSort?.key === 'value' ? (
                            assetSort.direction === 'asc' ? <ArrowUp size={12} className="text-brand" /> : <ArrowDown size={12} className="text-brand" />
                          ) : <ArrowDown size={12} className="opacity-0 group-hover:opacity-30" />}
                        </div>
                      </th>
                      <th 
                        className="p-4 font-bold text-text3 uppercase text-[11px] tracking-wider text-center cursor-pointer hover:text-brand transition-colors select-none group"
                        onClick={() => handleAssetSort('marketValue')}
                      >
                        <div className="flex items-center justify-center gap-1">
                          Market Value
                          {assetSort?.key === 'marketValue' ? (
                            assetSort.direction === 'asc' ? <ArrowUp size={12} className="text-brand" /> : <ArrowDown size={12} className="text-brand" />
                          ) : <ArrowDown size={12} className="opacity-0 group-hover:opacity-30" />}
                        </div>
                      </th>
                      <th className="p-4 font-bold text-text3 uppercase text-[11px] tracking-wider text-center">Location</th>
                      <th className="p-4 font-bold text-text3 uppercase text-[11px] tracking-wider text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                       <tr><td colSpan={9} className="p-8 text-center text-text3">Loading assets...</td></tr>
                    ) : shownAssets.length === 0 ? (
                       <tr><td colSpan={9} className="p-8 text-center text-text3 italic">No assets found.</td></tr>
                    ) : shownAssets.map((asset) => (
                      <tr key={asset.id} className={`hover:bg-surface2 transition-colors border-b border-border-custom last:border-0 ${checkedIds.has(asset.id) ? 'bg-brand/5' : ''}`}>
                        <td className="pl-4 pr-0 py-4 w-8">
                          <input type="checkbox" className="w-4 h-4 accent-brand cursor-pointer align-middle" checked={checkedIds.has(asset.id)} onChange={() => toggleChecked(asset.id)} />
                        </td>
                        <td className="p-4">
                          <div className="font-bold text-text">{asset.name}</div>
                          <div className="text-[11px] text-text3 font-mono">{asset.serialNumber || 'No Serial'}</div>
                        </td>
                        <td className="p-4">
                          <span className="bg-surface2 px-2 py-1 rounded text-text2 border border-border-custom font-semibold">
                            {asset.category}
                          </span>
                        </td>
                        <td className="p-4 text-center">
                          <span className={`inline-flex items-center px-3 py-1 rounded-full text-[11px] font-bold ${
                            asset.status === 'ACTIVE' ? 'bg-green-50 text-brand' : 
                            asset.status === 'MAINTENANCE' ? 'bg-yellow-50 text-warn' : 'bg-red-50 text-danger'
                          }`}>
                            {asset.status}
                          </span>
                        </td>
                        <td className="p-4 text-center text-text2 font-medium">
                          {formatDate(asset.purchaseDate) || 'N/A'}
                        </td>
                        <td className="p-4 text-center font-bold text-text2">₹{asset.value.toLocaleString(undefined, { maximumFractionDigits: 0 })}</td>
                        <td className="p-4 text-center font-bold text-brand whitespace-nowrap cursor-help" title={valueTitle(asset)}>₹{marketOf(asset).toLocaleString(undefined, { maximumFractionDigits: 0 })}<ValueTag a={asset} /></td>
                        <td className="p-4 text-center text-text2">{asset.location || 'N/A'}</td>
                        <td className="p-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button 
                              onClick={() => {
                                setSelectedAsset(asset);
                                setIsAssetModalOpen(true);
                              }}
                              className="p-1.5 text-text3 hover:text-brand transition-colors"
                              title="Edit"
                            >
                              <Pencil size={16} />
                            </button>
                            <button 
                              onClick={() => handleDeleteAsset(asset.id)}
                              className="p-1.5 text-text3 hover:text-danger transition-colors"
                              title="Delete"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Category Filter */}
              <div className="md:hidden px-4 py-3 bg-surface border-b border-border-custom flex items-center justify-between gap-4">
                <span className="text-[12px] font-bold text-text3 uppercase">Filter Category</span>
                <select
                  className="bg-white border border-border-custom rounded-lg text-sm px-3 py-1.5 focus:outline-none focus:border-brand"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                >
                  <option value="ALL">All Categories</option>
                  <option value="Cow">Cow</option>
                  <option value="Calf">Calf</option>
                  <option value="Buffalo">Buffalo</option>
                  <option value="Goat">Goat</option>
                  <option value="Equipment">Equipment</option>
                  <option value="Vehicle">Vehicle</option>
                  <option value="Land">Land</option>
                  <option value="Building">Building</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              {/* Mobile Card View */}
              <div className="md:hidden divide-y divide-border-custom">
                {loading ? (
                  <div className="p-8 text-center text-text3">Loading assets...</div>
                ) : shownAssets.length === 0 ? (
                  <div className="p-8 text-center text-text3 italic">No assets found.</div>
                ) : (
                  shownAssets.map((asset) => (
                    <div key={asset.id} className={`p-4 flex flex-col gap-3 hover:bg-surface2/30 transition-colors ${checkedIds.has(asset.id) ? 'bg-brand/5' : ''}`}>
                      <div className="flex justify-between items-start">
                        <label className="flex items-start gap-3 cursor-pointer">
                          <input type="checkbox" className="w-4 h-4 mt-0.5 accent-brand" checked={checkedIds.has(asset.id)} onChange={() => toggleChecked(asset.id)} />
                          <div>
                          <div className="font-bold text-text text-[14px]">{asset.name}</div>
                          <div className="text-[11px] text-text3 font-mono mt-0.5">{asset.serialNumber || 'No Serial'}</div>
                          </div>
                        </label>
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                          asset.status === 'ACTIVE' ? 'bg-green-50 text-brand border border-brand/10' : 
                          asset.status === 'MAINTENANCE' ? 'bg-yellow-50 text-warn border border-warn/10' : 'bg-red-50 text-danger border border-danger/10'
                        }`}>
                          {asset.status}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-[12px]">
                        <span className="bg-surface2 px-2 py-0.5 rounded text-text2 border border-border-custom font-semibold">
                          {asset.category}
                        </span>
                        <div className="flex items-center gap-3 text-text3 text-[11px]">
                          {asset.purchaseDate && (
                            <span className="flex items-center gap-1">
                              <Calendar size={12} />
                              {formatDate(asset.purchaseDate)}
                            </span>
                          )}
                          {asset.location && (
                            <span>📍 {asset.location}</span>
                          )}
                        </div>
                      </div>
                      
                      <div className="flex justify-between items-center bg-surface p-2.5 rounded-lg border border-border-custom text-[12px] mt-1">
                        <div className="flex gap-4">
                          <div>
                            <span className="text-text3 block text-[9px] uppercase font-bold tracking-wider">Purchase Cost</span>
                            <span className="font-bold text-text2 text-xs">
                              ₹{asset.value.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                            </span>
                          </div>
                          <div>
                            <span className="text-text3 block text-[9px] uppercase font-bold tracking-wider">Market Value</span>
                            <span className="font-black text-brand text-xs" title={valueTitle(asset)}>
                              ₹{marketOf(asset).toLocaleString(undefined, { maximumFractionDigits: 0 })}<ValueTag a={asset} />
                            </span>
                          </div>
                        </div>
                        
                        <div className="flex items-center gap-1">
                          <button 
                            onClick={() => {
                              setSelectedAsset(asset);
                              setIsAssetModalOpen(true);
                            }}
                            className="p-2 text-text3 hover:text-brand bg-white border border-border-custom rounded-lg transition-colors shadow-sm"
                            title="Edit"
                          >
                            <Pencil size={15} />
                          </button>
                          <button 
                            onClick={() => handleDeleteAsset(asset.id)}
                            className="p-2 text-text3 hover:text-danger bg-white border border-border-custom rounded-lg transition-colors shadow-sm"
                            title="Delete"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <InventoryModal 
        isOpen={isInventoryModalOpen} 
        onClose={() => setIsInventoryModalOpen(false)} 
        onSuccess={fetchData}
        item={selectedItem}
      />

      <AssetModal 
        isOpen={isAssetModalOpen} 
        onClose={() => setIsAssetModalOpen(false)} 
        onSuccess={fetchData}
        asset={selectedAsset}
      />
      {showBreedPrices && <BreedPricesModal onClose={() => setShowBreedPrices(false)} onSaved={fetchData} />}
    </AppLayout>
  );
}
