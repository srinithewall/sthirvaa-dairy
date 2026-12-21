'use client';

import React, { useEffect, useState, Suspense } from 'react';
import AppLayout from '@/components/AppLayout';
import api from '@/lib/api';
import { useSearchParams } from 'next/navigation';
import { Plus, History, X, FolderPlus, Edit2, Trash2, ChevronDown, Layers, Bell, BarChart3, StickyNote, Paperclip, Lock, Handshake } from 'lucide-react';
import { useNotification } from '@/components/NotificationContext';
import Link from 'next/link';
import ExpenseAttachmentsModal, { ATTACHMENT_ACCEPT, checkFiles, uploadExpenseAttachment } from '@/components/ExpenseAttachments';
import SettlementWindow, { shiftMonth, useMeetingDue, usePartnerSheet } from '@/components/ledger/PartnerAccounts';
import ExpenseFeedFields, { EMPTY_FEED_INFO, FeedInfo, feedInfoOf, feedPayload, feedTypeLabel, isFeedCategory, unitLabel } from '@/components/ExpenseFeedFields';

interface Category {
  id: number;
  name: string;
  type: 'EXPENSE' | 'INCOME';
  icon?: string;
  iconCode?: string;
}

interface Transaction {
  id: number;
  category: string;
  amount: number;
  date: string;
  description: string;
  type: 'EXPENSE' | 'INCOME';
  herdId?: number;
  paidBy?: string;
  settled?: boolean;
  // Paid outside the shared books (e.g. calf feed the MD pays himself): not taken off the profit staff salaries share in.
  unaccounted?: boolean;
  settledAt?: string | null;
  settledBy?: string | null;
  segment?: string | null;
  feedType?: string | null;
  quantity?: number | null;
  unit?: string | null;
  herdSide?: string | null;
  /** Bills and receipts kept with an expense. */
  attachmentCount?: number;
  // Set on the one row a month's daily MILK_SALES entries are folded into.
  milkMonth?: { month: string; estimated: number; days: number; received: number; pending: number };
}

interface MilkReceived { month: string; received: number; pending: number; payments: number; }
/** Money in on the bank statement for a month: booked, and not reviewed yet. */
interface BankReceived { month: string; received: number; unreviewed: number; credits: number }
/** A note on a month's money in from the bank, e.g. which month a payment was for. */
interface BankNote { month: string; note: string; updatedBy?: string | null; updatedAt?: string | null }

/**
 * Poultry and fish are left out of the ledger for now: only cattle entries are shown and counted,
 * new entries are cattle, and the Cattle / All / Poultry switch is hidden. Set true to bring it back.
 */
const SHOW_POULTRY = false;

const MILK = 'MILK_SALES';
/** Bills that can be for one animal: medicine and feed. */
const animalPick = (category?: string | null) => !!category && (category.toUpperCase().includes('MEDICAL') || isFeedCategory(category));
const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

type Segment = 'CATTLE' | 'POULTRY';
const POULTRY_TYPES = ['CHICKEN', 'DUCK', 'FISH', 'QUAIL'];

function LedgerPage() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [activeTab, setActiveTab] = useState<'EXPENSE' | 'INCOME'>('EXPENSE');
  const [collapsedTabs, setCollapsedTabs] = useState<Record<string, boolean>>({});
  const categoriesCollapsed = collapsedTabs[activeTab] ?? true;
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    try { setIsAdmin(JSON.parse(localStorage.getItem('user') || '{}').role === 'ADMIN'); } catch {}
  }, []);
  const [history, setHistory] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [herds, setHerds] = useState<any[]>([]);
  const [staffList, setStaffList] = useState<any[]>([]);
  const [milkReceived, setMilkReceived] = useState<MilkReceived[]>([]);
  const [bankReceived, setBankReceived] = useState<BankReceived[]>([]);
  const [bankNotes, setBankNotes] = useState<BankNote[]>([]);
  /** The month whose bank note is open, and the text being written. */
  const [noteOpen, setNoteOpen] = useState<string | null>(null);
  const [noteText, setNoteText] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);
  // Order of the transactions list, on both the Expense and Income tabs.
  const [sortBy, setSortBy] = useState<'DATE' | 'AMOUNT_DESC' | 'AMOUNT_ASC'>('DATE');

  // Selection & Form State
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [selectedHerdId, setSelectedHerdId] = useState<string>('');
  const [paidBy, setPaidBy] = useState<string>('');
  const [unaccounted, setUnaccounted] = useState(false);
  const [feedInfo, setFeedInfo] = useState<FeedInfo>(EMPTY_FEED_INFO);
  const [moreOpen, setMoreOpen] = useState(false);
  const [showSettle, setShowSettle] = useState(false);
  const [sideFilter, setSideFilter] = useState<'ALL' | 'HERD' | 'YOUNG'>('ALL');
  // Off: the regular entries. On: only the unaccounted expenses (they never count in totals).
  const [showUnaccounted, setShowUnaccounted] = useState(false);
  const [saving, setSaving] = useState(false);
  // Bills picked while adding a new expense, uploaded once it is saved.
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  // The expense whose attachments pop-up is open.
  const [attachmentsFor, setAttachmentsFor] = useState<Transaction | null>(null);

  // New Category State
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatIcon, setNewCatIcon] = useState('📂');
  const [creatingCategory, setCreatingCategory] = useState(false);

  // Edit / Delete State
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const { showToast, confirm } = useNotification();

  // Filters State
  // Month filter opens on the current month for both expenses and income.
  const currentMonth = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })();
  const [filterMonth, setFilterMonth] = useState<string>(currentMonth);
  const [filterCategory, setFilterCategory] = useState<string>('ALL');
  const [filterPaidBy, setFilterPaidBy] = useState<string>('ALL');
  const [settling, setSettling] = useState(false);
  // Which side of the farm to show: cattle (default), poultry and fish, or everything.
  const [segmentFilter, setSegmentFilter] = useState<Segment | 'ALL'>('CATTLE');
  // Side an entry being added or edited belongs to.
  const [entrySegment, setEntrySegment] = useState<Segment>('CATTLE');
  // A new entry starts on the side being viewed (All starts on cattle).
  useEffect(() => {
    if (selectedCategory) setEntrySegment(segmentFilter === 'POULTRY' ? 'POULTRY' : 'CATTLE');
  }, [selectedCategory]); // eslint-disable-line react-hooks/exhaustive-deps

  const searchParams = useSearchParams();
  const typeParam = searchParams.get('type');

  useEffect(() => {
    if (typeParam === 'EXPENSE' || typeParam === 'INCOME') {
      setActiveTab(typeParam as 'EXPENSE' | 'INCOME');
    }
  }, [typeParam]);

  useEffect(() => {
    setFilterCategory('ALL');
  }, [activeTab]);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    try {
      const responses = await Promise.allSettled([
        api.get('/categories'),
        api.get('/expenses'),
        api.get('/income'),
        api.get('/herds'),
        api.get('/staff'),
        api.get('/income/milk-received'),
        api.get('/income/bank-received'),
        api.get('/income/bank-received/notes')
      ]);
      
      const catRes = responses[0].status === 'fulfilled' ? responses[0].value.data : [];
      const expRes = responses[1].status === 'fulfilled' ? responses[1].value.data : [];
      const incRes = responses[2].status === 'fulfilled' ? responses[2].value.data : [];
      const herdRes = responses[3].status === 'fulfilled' ? (responses[3].value.data.herds || responses[3].value.data) : [];
      const staffRes = responses[4].status === 'fulfilled' ? responses[4].value.data : [];

      setCategories(catRes);
      setHerds(Array.isArray(herdRes) ? herdRes : []);
      setStaffList(Array.isArray(staffRes) ? staffRes : []);
      setMilkReceived(responses[5].status === 'fulfilled' && Array.isArray(responses[5].value.data) ? responses[5].value.data : []);
      setBankReceived(responses[6].status === 'fulfilled' && Array.isArray(responses[6].value.data) ? responses[6].value.data : []);
      setBankNotes(responses[7].status === 'fulfilled' && Array.isArray(responses[7].value.data) ? responses[7].value.data : []);
      
      const combined: Transaction[] = [
        ...expRes.map((e: any) => ({ ...e, type: 'EXPENSE' })),
        ...incRes.map((i: any) => ({ ...i, type: 'INCOME' }))
      ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      
      setHistory(combined);
    } catch (err) {
      console.error("Ledger fetch error:", err);
    } finally {
      setLoading(false);
    }
  };

  const poultryHerdIds = new Set(herds.filter(h => POULTRY_TYPES.includes(h.animalType)).map(h => h.id));
  const segmentOf = (h: Transaction): Segment =>
    h.segment === 'POULTRY' || h.segment === 'CATTLE' ? h.segment
      : (h.category === 'Poultry' || (h.herdId != null && poultryHerdIds.has(h.herdId)) ? 'POULTRY' : 'CATTLE');
  const inSegment = (h: Transaction) => segmentFilter === 'ALL' || segmentOf(h) === segmentFilter;

  // Unaccounted expenses never count in any total here. The toggle switches the list between
  // the regular entries (off) and only the unaccounted expenses (on).
  const visible = (h: Transaction) => showUnaccounted ? !!h.unaccounted : !h.unaccounted;
  const unaccountedCount = history.filter(h => h.unaccounted && inSegment(h)
    && (filterMonth === 'ALL' || h.date.substring(0, 7) === filterMonth)).length;

  // Month, category and cattle/poultry: what the summary cards follow.
  const inMonthAndCategory = (h: Transaction) => inSegment(h)
    && (filterCategory === 'ALL' || h.category === filterCategory)
    && (filterMonth === 'ALL' || h.date.substring(0, 7) === filterMonth);

  // The list also follows Paid By, and shows unaccounted expenses when switched on.
  const filteredHistory = history.filter(h => {
    let matches = inMonthAndCategory(h) && visible(h);
    if (filterPaidBy === 'UNSETTLED') {
      if (h.type !== 'EXPENSE' || !h.paidBy || h.settled) matches = false;
    } else if (filterPaidBy === 'SETTLED') {
      if (h.type !== 'EXPENSE' || !h.paidBy || !h.settled) matches = false;
    } else if (filterPaidBy !== 'ALL' && h.paidBy !== filterPaidBy) {
      matches = false;
    }
    return matches;
  });

  // Daily MILK_SALES rows are only the estimate at the AMCS rate. What counts is what the society
  // actually paid (incentives and deductions included): its credits in the bank, by the month they came in.
  const isMilk = (h: Transaction) => h.type === 'INCOME' && h.category === MILK;
  const milkInView = segmentFilter !== 'POULTRY' && (filterCategory === 'ALL' || filterCategory === MILK);
  const receivedInView = milkInView ? milkReceived.filter(r => filterMonth === 'ALL' || r.month === filterMonth) : [];
  const milkEstimated = filteredHistory.filter(isMilk).reduce((a, b) => a + b.amount, 0);

  // The tiles: income as entered in the app (daily milk sales at the AMCS rate and other income),
  // expenses, and their difference. Beside them, what the bank statement shows came in.
  // Paid By does not change them (it has its own panel), and unaccounted expenses never count.
  const cardHistory = history.filter(h => inMonthAndCategory(h) && !h.unaccounted);
  const totalExpense = cardHistory.filter(h => h.type === 'EXPENSE').reduce((a, b) => a + b.amount, 0);
  const estIncome = cardHistory.filter(h => h.type === 'INCOME').reduce((a, b) => a + b.amount, 0);
  const balance = estIncome - totalExpense;
  const bankInView = bankReceived.filter(r => filterMonth === 'ALL' || r.month === filterMonth);
  const bankReceivedTotal = bankInView.reduce((a, r) => a + r.received, 0);
  const bankUnreviewed = bankInView.reduce((a, r) => a + r.unreviewed, 0);
  const bankNote = filterMonth === 'ALL' ? undefined : bankNotes.find(n => n.month === filterMonth);

  const openNote = () => {
    if (filterMonth === 'ALL') return;
    setNoteText(bankNote?.note ?? '');
    setNoteOpen(filterMonth);
  };
  const saveNote = async () => {
    if (!noteOpen) return;
    setNoteSaving(true);
    try {
      const res = await api.put(`/income/bank-received/${noteOpen}/note`, { note: noteText });
      const saved: BankNote = res.data;
      setBankNotes(list => [...list.filter(n => n.month !== noteOpen), ...(saved.note ? [saved] : [])]);
      showToast(saved.note ? 'Note saved' : 'Note removed', 'success');
      setNoteOpen(null);
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'Could not save the note', 'error');
    } finally {
      setNoteSaving(false);
    }
  };

  // The list shows one milk row per month in place of a row for every day.
  const listedByDate: Transaction[] = (() => {
    const rows = filteredHistory.filter(h => h.type === activeTab && !isMilk(h));
    if (activeTab !== 'INCOME' || !milkInView || showUnaccounted) return rows;
    const months: Record<string, NonNullable<Transaction['milkMonth']> & { last: string }> = {};
    const monthOf = (m: string) => (months[m] = months[m] || { month: m, estimated: 0, days: 0, received: 0, pending: 0, last: `${m}-01` });
    filteredHistory.filter(isMilk).forEach(h => {
      const m = monthOf(h.date.substring(0, 7));
      m.estimated += h.amount;
      m.days++;
      if (h.date > m.last) m.last = h.date;
    });
    receivedInView.forEach(r => { const m = monthOf(r.month); m.received += r.received; m.pending += r.pending; });
    const milkRows = Object.values(months).map(({ last, ...m }, i): Transaction => ({
      id: -(i + 1), category: MILK, amount: m.received, date: last, type: 'INCOME',
      description: '', milkMonth: m,
    }));
    return [...rows, ...milkRows].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  })();
  // Amount sorts keep the date order for equal amounts (Array.sort is stable). A milk month sorts by
  // the amount it shows, the money received.
  const listedAll: Transaction[] = sortBy === 'DATE' ? listedByDate
    : [...listedByDate].sort((a, b) => sortBy === 'AMOUNT_DESC' ? b.amount - a.amount : a.amount - b.amount);

  // Partner accounts for the month in view (cattle only): each bill's side, carry-forwards, the meeting lock.
  const meetingDue = useMeetingDue();
  const partnerMonth = segmentFilter === 'POULTRY' ? null
    : filterMonth !== 'ALL' ? filterMonth : meetingDue ?? new Date().toISOString().slice(0, 7);
  const ps = usePartnerSheet(partnerMonth, history);
  // The settlement window has its own month (‹ › in its header), so stepping through months leaves the list alone.
  const [settleMonth, setSettleMonth] = useState<string | null>(null);
  const wps = usePartnerSheet(showSettle ? settleMonth : null, history);
  const sides = ps.sheet?.sides ?? {};
  const monthLocked = !!ps.sheet?.settled;
  const sideOf = (h: Transaction) => (h.type === 'EXPENSE' ? sides[String(h.id)] : undefined);
  // Under Total Expense, for one cattle month: how the cash spent splits (tap a part to list it).
  const expenseSplit = (() => {
    if (filterMonth === 'ALL' || segmentFilter === 'POULTRY' || filterCategory !== 'ALL' || ps.sheet?.month !== filterMonth) return null;
    const carriedIds = new Set(ps.sheet.carries.filter(c => c.inLedger && !c.cancelled && c.toMonth === filterMonth && c.expenseId != null).map(c => c.expenseId));
    let lactation = 0, carried = 0, heifers = 0, other = 0;
    for (const h of cardHistory) {
      if (h.type !== 'EXPENSE') continue;
      const side = sideOf(h);
      if (carriedIds.has(h.id)) carried += h.amount;
      else if (side === 'HERD') lactation += h.amount;
      else if (side === 'YOUNG') heifers += h.amount;
      else other += h.amount;
    }
    const total = lactation + carried + heifers + other;
    return total > 0 ? { lactation, carried, heifers, other, total } : null;
  })();
  // Lactation / Heifers: that side's bills of the month (unaccounted young-stock bills too).
  const listed: Transaction[] = sideFilter === 'ALL' || !ps.sheet ? listedAll
    : history.filter(h => h.type === 'EXPENSE' && inMonthAndCategory(h)
        && (sideFilter === 'YOUNG' ? sideOf(h) === 'YOUNG' : sideOf(h) === 'HERD' || sideOf(h) === 'PARTNER'))
      .sort((a, b) => sortBy === 'AMOUNT_DESC' ? b.amount - a.amount : sortBy === 'AMOUNT_ASC' ? a.amount - b.amount
        : new Date(b.date).getTime() - new Date(a.date).getTime());

  // Paid-by summary (respects the month filter, independent of the category filter)
  const paidByEntries = history.filter(h =>
    h.type === 'EXPENSE' && !h.unaccounted && inSegment(h) &&
    h.paidBy === filterPaidBy &&
    (filterMonth === 'ALL' || h.date.substring(0, 7) === filterMonth)
  );
  const paidByTotal = paidByEntries.reduce((a, b) => a + b.amount, 0);
  const paidByUnsettled = paidByEntries.filter(h => !h.settled);
  const paidByUnsettledTotal = paidByUnsettled.reduce((a, b) => a + b.amount, 0);

  // Everyone still owed money (respects the month and cattle/poultry filters), most owed first.
  const unsettledByPerson = Object.entries(
    history.filter(h => h.type === 'EXPENSE' && !h.unaccounted && h.paidBy && !h.settled && inSegment(h)
      && (filterMonth === 'ALL' || h.date.substring(0, 7) === filterMonth))
      .reduce((m: Record<string, number>, h) => { m[h.paidBy!] = (m[h.paidBy!] || 0) + h.amount; return m; }, {})
  ).sort((a, b) => b[1] - a[1]);

  const settledByPerson = Object.entries(
    history.filter(h => h.type === 'EXPENSE' && !h.unaccounted && h.paidBy && h.settled && inSegment(h)
      && (filterMonth === 'ALL' || h.date.substring(0, 7) === filterMonth))
      .reduce((m: Record<string, number>, h) => { m[h.paidBy!] = (m[h.paidBy!] || 0) + h.amount; return m; }, {})
  ).sort((a, b) => b[1] - a[1]);

  // Staff-paid expenses must be settled by the 15th of the following month.
  const [showReminders, setShowReminders] = useState(false);
  const overdueReminders = (() => {
    const today = new Date();
    const groups: Record<string, { person: string; month: string; total: number }> = {};
    history.forEach(h => {
      if (h.type !== 'EXPENSE' || h.unaccounted || !h.paidBy || h.settled) return;
      const month = h.date.substring(0, 7);
      const key = `${h.paidBy}|${month}`;
      groups[key] = groups[key] || { person: h.paidBy, month, total: 0 };
      groups[key].total += h.amount;
    });
    return Object.values(groups).map(g => {
      const [y, m] = g.month.split('-').map(Number);
      const due = new Date(y, m, 15); // month index m = following month
      const daysOverdue = Math.floor((today.getTime() - due.getTime()) / 86400000);
      return { ...g, due, daysOverdue };
    }).filter(g => g.daysOverdue > 0).sort((a, b) => b.daysOverdue - a.daysOverdue);
  })();
  const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
  const shortMonth = (ym: string) => `${SHORT_MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
  const monthName = (ym: string) => new Date(ym + '-01').toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const handleSettle = async (person: string = filterPaidBy) => {
    if (person === 'ALL' || person === 'UNSETTLED') return;
    const owed = person === filterPaidBy ? paidByUnsettledTotal
      : (unsettledByPerson.find(([name]) => name === person)?.[1] || 0);
    if (owed <= 0) return;
    setSettling(true);
    try {
      await api.patch('/expenses/settle', null, { params: { paidBy: person, month: filterMonth } });
      showToast(`₹${Math.round(owed).toLocaleString('en-IN')} settled to ${person}!`);
      fetchData();
    } catch (err: any) {
      showToast(err.response?.data?.message || "Failed to settle amount.", 'error');
    } finally {
      setSettling(false);
    }
  };

  const handleSaveEntry = async () => {
    if (!selectedCategory || !amount) return;
    setSaving(true);
    try {
      const type = selectedCategory.type;
      const endpoint = type === 'EXPENSE' ? '/expenses' : '/income';
      const payload: any = {
        category: selectedCategory.name,
        amount: parseFloat(amount),
        description: description || `Payment for ${selectedCategory.name}`,
        date: date,
        segment: entrySegment,
      };
      if (selectedHerdId && selectedHerdId !== 'ALL' && animalPick(selectedCategory.name)) {
        payload.herdId = parseInt(selectedHerdId);
      }
      if (type === 'EXPENSE' && paidBy) {
        payload.paidBy = paidBy;
      }
      if (type === 'EXPENSE') {
        payload.unaccounted = unaccounted;
        Object.assign(payload, feedPayload(feedInfo, isFeedCategory(selectedCategory.name)));
      }
      const res = await api.post(endpoint, payload);

      let uploadFailed = 0;
      if (type === 'EXPENSE' && pendingFiles.length > 0 && res.data?.id) {
        for (const f of pendingFiles) {
          try { await uploadExpenseAttachment(res.data.id, f); } catch { uploadFailed++; }
        }
      }
      if (uploadFailed > 0) {
        showToast(`Expense saved, but ${uploadFailed} attachment${uploadFailed === 1 ? '' : 's'} failed to upload. Use the paperclip to try again.`, 'error');
      } else {
        showToast(`${type.charAt(0) + type.slice(1).toLowerCase()} added successfully!`);
      }
      setPendingFiles([]);
      setSelectedCategory(null);
      setAmount('');
      setDescription('');
      setSelectedHerdId('');
      setPaidBy('');
      setUnaccounted(false);
      setFeedInfo(EMPTY_FEED_INFO); setMoreOpen(false);
      setDate(new Date().toISOString().split('T')[0]);
      fetchData();
    } catch (err: any) {
      showToast(err.response?.data?.message || "Failed to save entry.", 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateEntry = async () => {
    if (!editingTransaction || !amount) return;
    setSaving(true);
    try {
      const type = editingTransaction.type;
      const endpoint = type === 'EXPENSE' ? `/expenses/${editingTransaction.id}` : `/income/${editingTransaction.id}`;
      const payload: any = {
        category: editingTransaction.category,
        amount: parseFloat(amount),
        description: description,
        date: date,
        segment: entrySegment,
        paidBy: (editingTransaction as any).paidBy,
        settled: (editingTransaction as any).settled,
      };
      if (selectedHerdId && selectedHerdId !== 'ALL' && animalPick(editingTransaction.category)) {
        payload.herdId = parseInt(selectedHerdId);
      }
      if (type === 'EXPENSE' && paidBy) {
        payload.paidBy = paidBy;
      }
      if (type === 'EXPENSE') {
        payload.unaccounted = unaccounted;
        Object.assign(payload, feedPayload(feedInfo, isFeedCategory(editingTransaction.category)));
      }
      await api.put(endpoint, payload);
      
      showToast(`${type.charAt(0) + type.slice(1).toLowerCase()} updated successfully!`);
      setEditingTransaction(null);
      setAmount('');
      setDescription('');
      setSelectedHerdId('');
      setPaidBy('');
      setUnaccounted(false);
      setFeedInfo(EMPTY_FEED_INFO); setMoreOpen(false);
      setDate(new Date().toISOString().split('T')[0]);
      fetchData();
    } catch (err: any) {
      showToast(err.response?.data?.message || "Failed to update entry.", 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCategory = (cat: Category) => {
    confirm(`Delete category "${cat.name}"? Existing records keep their category name.`, async () => {
      try {
        await api.delete(`/categories/${cat.id}`);
        showToast(`Category "${cat.name}" deleted.`);
        fetchData();
      } catch (err: any) {
        showToast(err.response?.data?.message || "Failed to delete category.", 'error');
      }
    }, 'danger');
  };

  const handleDeleteTransaction = async (id: number, type: 'EXPENSE' | 'INCOME') => {
    confirm("Are you sure you want to delete this record?", async () => {
      try {
        const endpoint = type === 'EXPENSE' ? `/expenses/${id}` : `/income/${id}`;
        await api.delete(endpoint);
        showToast(`${type.charAt(0) + type.slice(1).toLowerCase()} deleted successfully!`);
        fetchData();
      } catch (err: any) {
        showToast(err.response?.data?.message || "Failed to delete.", 'error');
      }
    }, 'danger');
  };

  const handleCreateCategory = async () => {
    if (!newCatName) return;
    setCreatingCategory(true);
    try {
      await api.post('/categories', {
        name: newCatName,
        type: activeTab,
        iconCode: newCatIcon
      });
      showToast(`Category "${newCatName}" created successfully!`);
      setShowCategoryModal(false);
      setNewCatName('');
      setNewCatIcon('📂');
      fetchData();
    } catch (err: any) {
      showToast(err.response?.data?.message || "Failed to create category.", 'error');
    } finally {
      setCreatingCategory(false);
    }
  };

  const filteredCategories = categories
    .filter(c => c.type === activeTab)
    .sort((a, b) => a.name.localeCompare(b.name));

  const uniqueMonths = Array.from(new Set([currentMonth, ...history.map(h => h.date.substring(0, 7))])).sort().reverse();
  const currentTabCategories = categories.filter(c => c.type === activeTab).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <AppLayout>
      <div className="max-w-4xl mx-auto pb-10 px-1">
        {/* Header Section */}
        <div className="relative flex flex-col sm:flex-row items-start sm:items-center justify-between mb-8 gap-4">
          <div className="relative">
            <h1 className="text-2xl font-black text-text tracking-tight uppercase flex items-center gap-3">
              Ledger
              {overdueReminders.length > 0 && (
                <button type="button" onClick={() => setShowReminders(v => !v)}
                  aria-label={`${overdueReminders.length} overdue staff payments`} title="Overdue staff payments"
                  className="relative p-1.5 rounded-full bg-red-50 text-red-600 hover:bg-red-100">
                  <Bell size={18} />
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-black leading-4 text-center">
                    {overdueReminders.length}
                  </span>
                </button>
              )}
            </h1>
            {showReminders && overdueReminders.length > 0 && (
              <>
                <div className="fixed inset-0 z-[40]" onClick={() => setShowReminders(false)} />
                <div className="absolute left-0 top-full mt-2 z-[50] w-[min(92vw,380px)] bg-white border border-border-custom rounded-xl shadow-2xl">
                  <div className="px-4 py-2.5 border-b border-border-custom text-[11px] font-black text-text3 uppercase tracking-wider">
                    Overdue staff payments
                  </div>
                  <ul className="max-h-80 overflow-auto divide-y divide-border-custom">
                    {overdueReminders.map(r => (
                      <li key={`${r.person}-${r.month}`}>
                        <button type="button" className="w-full text-left px-4 py-3 hover:bg-surface2"
                          onClick={() => { setActiveTab('EXPENSE'); setSegmentFilter(SHOW_POULTRY ? 'ALL' : 'CATTLE'); setFilterPaidBy(r.person); setFilterMonth(r.month); setShowReminders(false);
                            setTimeout(() => document.getElementById('settle-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100); }}>
                          <p className="text-sm font-bold text-text normal-case tracking-normal">
                            ₹{Math.round(r.total).toLocaleString('en-IN')} unsettled for {r.person} for {shortMonth(r.month)}
                          </p>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            )}
            <p className="text-[13px] text-text3 mt-1 font-medium">Sthirvaa Farms · Financial Entries</p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          {SHOW_POULTRY && <div className="bg-white p-1 rounded-xl border border-border-custom flex shadow-sm" role="group" aria-label="Cattle, all or poultry">
            {([['CATTLE', 'C', 'Cattle'], ['ALL', 'All', 'Cattle and poultry'], ['POULTRY', 'P', 'Poultry and fish']] as const).map(([v, label, title]) => (
              <button key={v} type="button" title={title} aria-label={title} onClick={() => setSegmentFilter(v)}
                className={`flex-1 sm:flex-none min-w-[44px] px-3 py-2.5 inline-flex items-center justify-center rounded-lg transition-all text-[12px] font-black tracking-widest ${segmentFilter === v ? 'bg-[#1b4332] text-white' : 'text-text3'}`}>
                {v === 'ALL' ? <Layers size={16} /> : label}
              </button>
            ))}
          </div>}
          <div className="bg-white p-1 rounded-xl border border-border-custom flex shadow-sm w-full sm:w-auto">
            <button 
              onClick={() => setActiveTab('EXPENSE')}
              className={`flex-1 sm:flex-none px-6 py-2.5 rounded-lg transition-all text-[12px] font-black tracking-widest ${activeTab === 'EXPENSE' ? 'bg-danger text-white' : 'text-text3'}`}
            >
              EXPENSE
            </button>
            <button 
              onClick={() => setActiveTab('INCOME')}
              className={`flex-1 sm:flex-none px-6 py-2.5 rounded-lg transition-all text-[12px] font-black tracking-widest ${activeTab === 'INCOME' ? 'bg-brand text-white' : 'text-text3'}`}
            >
              INCOME
            </button>
          </div>
          {segmentFilter !== 'POULTRY' && (
            <button type="button" onClick={() => { setSettleMonth(partnerMonth); setShowSettle(true); }} aria-label="Settlement" title={meetingDue ? `Monthly meeting · ${meetingDue}` : 'Settlement'}
              className="absolute top-0 right-12 sm:relative sm:top-auto sm:right-auto w-11 h-11 bg-white rounded-xl border border-border-custom shadow-sm inline-flex items-center justify-center text-brand hover:bg-surface2">
              {monthLocked ? <Lock size={18} /> : <Handshake size={18} />}
              {meetingDue && <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-danger" />}
            </button>
          )}
          {/* Cost tracker report: top right of the header (pinned to the corner on phones) */}
          <Link href="/efficiency?tab=cost" title="Cost (Efficiency)" aria-label="Cost, under Efficiency"
            className="absolute top-0 right-0 sm:static w-11 h-11 bg-white rounded-xl border border-border-custom shadow-sm inline-flex items-center justify-center text-brand hover:bg-surface2">
            <BarChart3 size={18} />
          </Link>
          </div>
        </div>

        {/* Stats Cards: income as entered in the app, expenses, the difference, and money in on the bank statement */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
          <div className="bg-white px-3 py-2 rounded-radius-custom-lg border border-border-custom shadow-sm flex flex-col items-center justify-center gap-0.5 text-center"
            title="Est. income − total expense">
             <span className="text-[10px] font-black text-text3 uppercase tracking-[0.2em]">Net Balance</span>
             <span className={`text-xl font-black ${balance >= 0 ? 'text-brand' : 'text-danger'}`}>
               {balance < 0 ? "−" : ""}{rupees(Math.abs(balance))}
             </span>
          </div>
          <div className="bg-danger/5 border border-danger/10 px-3 py-2 rounded-radius-custom-lg shadow-sm flex flex-col items-center justify-center gap-0.5 text-center">
             <span className="text-[10px] font-black text-danger uppercase tracking-[0.2em]">Total Expense</span>
             <span className="text-xl font-black text-danger">{rupees(totalExpense)}</span>
             {expenseSplit && (() => {
               const parts = [
                 { key: 'lactation', label: 'Lactation', value: expenseSplit.lactation, cls: 'bg-brand', side: 'HERD' as const },
                 { key: 'carried', label: 'Carried in', value: expenseSplit.carried, cls: 'bg-brand/40', side: 'HERD' as const },
                 { key: 'heifers', label: 'Heifers', value: expenseSplit.heifers, cls: 'bg-amber-500', side: 'YOUNG' as const },
                 { key: 'other', label: 'Other', value: expenseSplit.other, cls: 'bg-text3/40', side: null },
               ].filter(p => p.value > 0);
               return (
                 <div className="w-full mt-1">
                   <div className="flex h-2 w-full rounded-full overflow-hidden bg-surface2">
                     {parts.map(p => (
                       <button key={p.key} type="button" title={`${p.label} ${rupees(p.value)}`} aria-label={`${p.label} ${rupees(p.value)}`}
                         disabled={!p.side} onClick={() => p.side && (setSideFilter(p.side), setActiveTab('EXPENSE'))}
                         className={`${p.cls} h-full`} style={{ width: `${(p.value / expenseSplit.total) * 100}%` }} />
                     ))}
                   </div>
                   <div className="flex flex-wrap justify-center gap-x-2 mt-1 text-[10px] font-bold text-text2 tabular-nums">
                     {parts.map(p => (
                       <span key={p.key} className="inline-flex items-center gap-1"><span className={`w-1.5 h-1.5 rounded-full ${p.cls}`} />{p.label} {rupees(p.value)}</span>
                     ))}
                   </div>
                 </div>
               );
             })()}
          </div>
          <div className="bg-white border border-border-custom px-3 py-2 rounded-radius-custom-lg shadow-sm flex flex-col items-center justify-center gap-0.5 text-center"
            title="Income entered in the app: daily milk sales at the AMCS rate, plus other income">
             <span className="text-[10px] font-black text-text3 uppercase tracking-[0.2em]">Est. Income</span>
             <span className="text-xl font-black text-text2">{rupees(estIncome)}</span>
          </div>
          <div className="bg-brand/5 border border-brand/10 px-3 py-2 rounded-radius-custom-lg shadow-sm flex flex-col items-center justify-center gap-0.5 text-center"
            title="Money in on the bank statement uploaded for the month (own transfers left out)">
             <span className="text-[10px] font-black text-brand uppercase tracking-[0.2em]">Received in Bank</span>
             <span className="inline-flex items-center gap-1.5">
               <span className="text-xl font-black text-brand">{rupees(bankReceivedTotal + bankUnreviewed)}</span>
               {filterMonth !== 'ALL' && (
                 <button type="button" onClick={openNote} aria-label={bankNote ? 'View or edit the note' : 'Add a note'}
                   title={bankNote ? bankNote.note : 'Add a note'}
                   className={`p-1 rounded-md transition-colors ${bankNote ? 'text-amber-600 bg-amber-100 hover:bg-amber-200' : 'text-brand/50 hover:text-brand hover:bg-brand/10'}`}>
                   <StickyNote size={14} />
                 </button>
               )}
             </span>
             {bankUnreviewed > 0 && <span className="text-[10px] text-text3 leading-none">{rupees(bankUnreviewed)} not reviewed yet</span>}
             {bankNote && (
               <button type="button" onClick={openNote} className="text-[10px] text-amber-800 leading-tight line-clamp-2 max-w-full hover:underline">
                 {bankNote.note}
               </button>
             )}
          </div>
        </div>

        {/* Filters Section */}
        <div className="bg-white p-4 rounded-radius-custom-lg border border-border-custom shadow-sm mb-4 flex flex-col sm:flex-row items-center gap-4">
          <div className={`w-full ${activeTab === 'EXPENSE' ? 'sm:w-1/3' : 'sm:w-1/2'}`}>
            <label className="block text-[11px] font-black text-text3 uppercase tracking-widest mb-1.5">Month</label>
            <select
              value={filterMonth}
              onChange={(e) => setFilterMonth(e.target.value)}
              className="w-full bg-surface2 border border-border-custom text-text text-sm rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-brand/30"
            >
              <option value="ALL">All Time</option>
              {uniqueMonths.map(month => (
                <option key={month} value={month}>
                  {new Date(month + '-01').toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                </option>
              ))}
            </select>
          </div>
          <div className={`w-full ${activeTab === 'EXPENSE' ? 'sm:w-1/3' : 'sm:w-1/2'}`}>
            <label className="block text-[11px] font-black text-text3 uppercase tracking-widest mb-1.5">Category</label>
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="w-full bg-surface2 border border-border-custom text-text text-sm rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-brand/30"
            >
              <option value="ALL">All Categories</option>
              {currentTabCategories.map(cat => (
                <option key={cat.id} value={cat.name}>{cat.name}</option>
              ))}
            </select>
          </div>
          {activeTab === 'EXPENSE' && (
            <div className="w-full sm:w-1/3">
              <label className="block text-[11px] font-black text-text3 uppercase tracking-widest mb-1.5">Paid By</label>
              <select
                value={filterPaidBy}
                onChange={(e) => setFilterPaidBy(e.target.value)}
                className="w-full bg-surface2 border border-border-custom text-text text-sm rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-brand/30"
              >
                <option value="ALL">Select</option>
                <option value="UNSETTLED">All (unsettled)</option>
                <option value="SETTLED">All (settled)</option>
                {[...staffList].sort((a: any, b: any) => a.name.localeCompare(b.name)).map((staff: any) => (
                  <option key={staff.id} value={staff.name}>{staff.name}</option>
                ))}
              </select>
            </div>
          )}
        </div>

        {showSettle && wps.sheet && (
          <SettlementWindow ps={wps} isAdmin={isAdmin} onClose={() => { setShowSettle(false); ps.reload(); }}
            onMonth={d => setSettleMonth(mm => shiftMonth(mm ?? wps.sheet!.month, d))}
            onFilter={side => { setFilterMonth(wps.sheet!.month); setSideFilter(side); setActiveTab('EXPENSE'); setShowSettle(false); ps.reload(); }} />
        )}

        {/* Paid By Settlement Summary */}
        {/* Everyone still owed money */}
        {activeTab === 'EXPENSE' && filterPaidBy === 'UNSETTLED' && (
          <div className="bg-amber-400/10 border border-amber-400/30 p-4 sm:p-5 rounded-radius-custom-lg shadow-sm mb-8">
            <div className="text-[10px] font-black text-amber-700 uppercase tracking-[0.2em] mb-2">
              Unsettled staff payments {filterMonth !== 'ALL' && `· ${monthName(filterMonth)}`}
            </div>
            {unsettledByPerson.length === 0 ? (
              <p className="text-sm font-bold text-amber-700">Everyone is settled.</p>
            ) : (
              <ul className="divide-y divide-amber-400/20">
                {unsettledByPerson.map(([person, total]) => (
                  <li key={person} className="flex items-center justify-between gap-3 py-2">
                    <span className="font-bold text-text">{person}</span>
                    <span className="ml-auto text-lg font-black text-amber-700">₹{Math.round(total).toLocaleString('en-IN')}</span>
                    <button disabled={settling} onClick={() => handleSettle(person)}
                      className="px-3 py-1.5 rounded-lg font-black text-[11px] text-white bg-amber-600 disabled:opacity-40">
                      MARK SETTLED
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Settled staff payments */}
        {activeTab === 'EXPENSE' && filterPaidBy === 'SETTLED' && (
          <div className="bg-brand/5 border border-brand/15 p-4 sm:p-5 rounded-radius-custom-lg shadow-sm mb-8">
            <div className="text-[10px] font-black text-brand uppercase tracking-[0.2em] mb-2">
              Settled staff payments {filterMonth !== 'ALL' && `· ${monthName(filterMonth)}`}
            </div>
            {settledByPerson.length === 0 ? (
              <p className="text-sm font-bold text-text3">Nothing settled in this period.</p>
            ) : (
              <ul className="divide-y divide-brand/10">
                {settledByPerson.map(([person, total]) => (
                  <li key={person} className="flex items-center justify-between gap-3 py-2">
                    <span className="font-bold text-text">{person}</span>
                    <span className="text-lg font-black text-brand">₹{Math.round(total).toLocaleString('en-IN')}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {activeTab === 'EXPENSE' && filterPaidBy !== 'ALL' && filterPaidBy !== 'UNSETTLED' && filterPaidBy !== 'SETTLED' && (
          <div id="settle-panel" className="scroll-mt-4 bg-amber-400/10 border border-amber-400/30 p-4 sm:p-5 rounded-radius-custom-lg shadow-sm mb-8 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div>
              <div className="text-[10px] font-black text-amber-700 uppercase tracking-[0.2em]">
                Paid by {filterPaidBy} {filterMonth !== 'ALL' && `· ${new Date(filterMonth + '-01').toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}`}
              </div>
              <div className="text-2xl font-black text-amber-700 mt-1">
                ₹{paidByTotal.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                {paidByUnsettledTotal !== paidByTotal && (
                  <span className="text-sm font-bold text-amber-600 ml-2">
                    (₹{paidByUnsettledTotal.toLocaleString(undefined, { maximumFractionDigits: 0 })} unsettled)
                  </span>
                )}
              </div>
            </div>
            <button
              disabled={settling || paidByUnsettled.length === 0}
              onClick={() => handleSettle()}
              className="w-full sm:w-auto px-4 py-2 sm:px-5 sm:py-2.5 rounded-radius-custom-lg font-black text-[11px] sm:text-xs tracking-wide text-white bg-amber-600 shadow-lg disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {settling ? 'SETTLING...' : paidByUnsettled.length === 0 ? 'ALL SETTLED' : (
                <>MARK SETTLED <span className="hidden sm:inline">TO {filterPaidBy.toUpperCase()}</span></>
              )}
            </button>
          </div>
        )}

        {/* Category Selection Section */}
        <div className="mb-4 flex items-center justify-between px-1">
          <button
            onClick={() => setCollapsedTabs(p => ({ ...p, [activeTab]: !(p[activeTab] ?? true) }))}
            className="flex items-center gap-1.5 text-[12px] font-black text-text2 uppercase tracking-widest hover:text-text"
          >
            Select Category
            <ChevronDown size={16} className={`transition-transform ${categoriesCollapsed ? '-rotate-90' : ''}`} />
          </button>
        </div>
        
        {!categoriesCollapsed && <div className="bg-white p-4 sm:p-8 rounded-radius-custom-lg border border-border-custom card-shadow mb-8 relative overflow-hidden">
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-7 gap-y-8 sm:gap-y-10 gap-x-2 sm:gap-x-4 relative z-10">
            {filteredCategories.map((cat) => (
              <div 
                key={cat.id} 
                onClick={() => setSelectedCategory(cat)}
                className="relative flex flex-col items-center gap-2 sm:gap-3 group cursor-pointer"
              >
                {isAdmin && (
                  <button
                    onClick={(e) => { e.stopPropagation(); handleDeleteCategory(cat); }}
                    title="Delete category"
                    className="absolute -top-2 right-0 sm:right-2 z-20 w-6 h-6 rounded-full bg-white border border-border-custom text-danger flex items-center justify-center shadow opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity hover:bg-danger hover:text-white"
                  >
                    <Trash2 size={12} />
                  </button>
                )}
                <div className={`w-14 h-14 sm:w-16 sm:h-16 rounded-[18px] sm:rounded-[20px] flex items-center justify-center text-xl sm:text-2xl shadow-md sm:shadow-lg transition-all duration-300 group-hover:-translate-y-1 group-hover:shadow-xl ${activeTab === 'EXPENSE' ? 'bg-danger/10 text-danger border border-danger/20 group-hover:bg-danger group-hover:text-white' : 'bg-brand/10 text-brand border border-brand/20 group-hover:bg-brand group-hover:text-white'}`}>
                  {cat.iconCode || cat.icon || cat.name.charAt(0)}
                </div>
                <span className="text-[11px] sm:text-[12px] font-black text-text2 text-center leading-tight">{cat.name}</span>
              </div>
            ))}
            <div 
              onClick={() => setShowCategoryModal(true)}
              className="flex flex-col items-center gap-2 sm:gap-3 cursor-pointer group"
            >
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-[18px] sm:rounded-[20px] bg-slate-100 flex items-center justify-center text-slate-400 border border-slate-200 group-hover:bg-slate-800 group-hover:text-white transition-all shadow-sm group-hover:-translate-y-1">
                <Plus size={24} />
              </div>
              <span className="text-[11px] sm:text-[12px] font-black text-slate-500 uppercase tracking-tighter text-center">Add New<br/>Category</span>
            </div>
          </div>
        </div>}

        {/* Recent Transactions List */}
        <div className="bg-white rounded-radius-custom-lg border border-border-custom overflow-hidden card-shadow">
          <div className="p-4 sm:p-5 border-b border-border-custom bg-surface2/50 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-[13px] font-black flex items-center gap-2 text-text uppercase tracking-widest">
              <History size={16} className="text-brand" /> Recent Transactions
            </h3>
            <div className="flex items-center gap-3 sm:gap-4 flex-wrap">
            {sideFilter !== 'ALL' && (
              <button type="button" onClick={() => setSideFilter('ALL')}
                className="px-2.5 py-1.5 rounded-lg bg-[#1b4332] text-white text-[11px] font-black inline-flex items-center gap-1">
                {sideFilter === 'YOUNG' ? 'Heifers' : 'Lactation'} <X size={12} />
              </button>
            )}
            <select value={sortBy} onChange={e => setSortBy(e.target.value as typeof sortBy)} aria-label="Sort transactions"
              className="bg-white border border-border-custom text-text2 text-[12px] font-bold rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-brand/30">
              <option value="DATE">Newest first</option>
              <option value="AMOUNT_DESC">Amount: high to low</option>
              <option value="AMOUNT_ASC">Amount: low to high</option>
            </select>
            <button type="button" role="switch" aria-checked={showUnaccounted} onClick={() => setShowUnaccounted(v => !v)}
              title={showUnaccounted ? 'Back to the regular entries' : 'Show only unaccounted expenses'}
              className="flex items-center gap-2 text-[11px] font-black text-text2 uppercase tracking-widest">
              Unaccounted{unaccountedCount > 0 && ` (${unaccountedCount})`}
              <span className={`relative w-9 h-5 rounded-full transition-colors ${showUnaccounted ? 'bg-amber-500' : 'bg-slate-300'}`}>
                <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${showUnaccounted ? 'translate-x-4' : ''}`} />
              </span>
            </button>
            </div>
          </div>

          <div className="divide-y divide-border-custom bg-white">
            {loading ? (
              <div className="p-10 sm:p-20 text-center">
                 <div className="inline-block w-8 h-8 border-4 border-brand/30 border-t-brand rounded-full animate-spin"></div>
              </div>
            ) : listed.length === 0 ? (
              <div className="p-10 sm:p-20 text-center text-text3 font-bold">NO TRANSACTIONS YET</div>
            ) : listed.map((item) => {
              const mm = item.milkMonth;
              if (mm) return (
              <div key={`MILK-${mm.month}`} className="p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between hover:bg-surface transition-all border-l-4 border-transparent hover:border-brand gap-4 sm:gap-0">
                <div className="flex items-center gap-4 sm:gap-5 w-full sm:w-auto">
                  <div className="w-10 h-10 sm:w-12 sm:h-12 flex-shrink-0 rounded-xl flex items-center justify-center text-lg sm:text-xl font-bold shadow-sm bg-brand/10 text-brand">
                    {categories.find(c => c.name === MILK)?.iconCode || 'M'}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-black text-text text-[14px] sm:text-[15px]">{MILK}</div>
                    <div className="flex flex-wrap items-center gap-2 mt-0.5">
                      <span className="text-[10px] font-black bg-surface2 px-1.5 py-0.5 rounded text-text2 flex-shrink-0">{shortMonth(mm.month)}</span>
                      <span className="text-[11px] sm:text-[12px] text-text3 font-medium">
                        Estimated {rupees(mm.estimated)}{mm.days > 0 && ` from ${mm.days} day${mm.days === 1 ? '' : 's'} of milk`}
                        {mm.pending > 0 && ` · ${rupees(mm.pending)} awaiting approval`}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="text-left sm:text-right w-full sm:w-auto mt-1 sm:mt-0">
                  <div className="font-black text-[16px] sm:text-[18px] text-brand">+ {rupees(mm.received)}</div>
                  <div className="text-[10px] font-black text-text3 uppercase tracking-widest">Received</div>
                </div>
              </div>
              );
              const isHighlighted = filterPaidBy !== 'ALL' && filterPaidBy !== 'SETTLED' && !item.settled && (filterPaidBy === 'UNSETTLED' ? !!item.paidBy : item.paidBy === filterPaidBy);
              return (
              <div key={`${item.type}-${item.id}`} className={`p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between hover:bg-surface transition-all group border-l-4 gap-3 sm:gap-4 ${isHighlighted ? 'bg-amber-400/10 border-amber-400' : 'border-transparent hover:border-brand'}`}>
                {/* Text side takes the room that is left; the amount column never shrinks. */}
                <div className="flex items-start sm:items-center gap-4 sm:gap-5 w-full sm:w-auto sm:flex-1 min-w-0">
                  <div className={`w-10 h-10 sm:w-12 sm:h-12 flex-shrink-0 rounded-xl flex items-center justify-center text-lg sm:text-xl font-bold shadow-sm ${item.type === 'EXPENSE' ? 'bg-danger/10 text-danger' : 'bg-brand/10 text-brand'}`}>
                    {categories.find(c => c.name === item.category)?.iconCode || item.category.charAt(0)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-black text-text text-[14px] sm:text-[15px] break-words">{item.category}</div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span className="text-[10px] font-black bg-surface2 px-1.5 py-0.5 rounded text-text2">{item.date}</span>
                      {item.paidBy && (
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${item.settled ? 'bg-brand/10 text-brand' : 'bg-surface2 text-text2'}`}
                          title={item.settled && item.settledBy ? `Settled by ${item.settledBy}` : undefined}>
                          {item.settled ? '✓ Settled · ' : 'Paid by: '}{item.paidBy}
                          {item.settled && item.settledAt && ` · ${new Date(item.settledAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}`}
                        </span>
                      )}
                      {item.feedType && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-surface2 text-text2">
                          {feedTypeLabel(item.feedType)}{item.quantity ? ` · ${item.quantity} ${unitLabel(item.unit)}` : ''}
                        </span>
                      )}

                      {item.unaccounted && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-400/15 text-amber-700"
                          title="Not taken off the profit when salaries are worked out">
                          Unaccounted
                        </span>
                      )}
                    </div>
                    {item.description && (
                      <div className="text-[11px] sm:text-[12px] text-text3 font-medium mt-1 line-clamp-2 break-words" title={item.description}>
                        {item.description}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4 w-full sm:w-auto flex-shrink-0 pl-14 sm:pl-0">
                  <div className="text-left sm:text-right sm:w-36">
                    <div className={`font-black text-[16px] sm:text-[18px] whitespace-nowrap tabular-nums ${item.unaccounted ? 'text-text3' : item.type === 'EXPENSE' ? 'text-danger' : 'text-brand'}`}
                      title={item.unaccounted ? 'Unaccounted: not counted in any total' : undefined}>
                      {item.type === 'EXPENSE' ? '-' : '+'} ₹{item.amount.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                    <button 
                      onClick={() => {
                        setEditingTransaction(item);
                        setAmount(item.amount.toString());
                        setDescription(item.description);
                        setDate(item.date);
                        setSelectedHerdId(item.herdId ? item.herdId.toString() : 'ALL');
                        setPaidBy((item as any).paidBy || '');
                        setUnaccounted(!!item.unaccounted);
                        setFeedInfo(feedInfoOf(item, sideOf(item) === 'YOUNG' ? 'YOUNG' : 'HERD'));
                        setMoreOpen(false);
                        setEntrySegment(segmentOf(item));
                      }}
                      className="p-2 bg-surface2 sm:bg-transparent hover:bg-white rounded-lg text-text3 hover:text-brand transition-colors"
                    >
                      <Edit2 size={16} />
                    </button>
                    <button 
                      onClick={() => handleDeleteTransaction(item.id, item.type)}
                      className="p-2 bg-surface2 sm:bg-transparent hover:bg-white rounded-lg text-text3 hover:text-danger transition-colors"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Entry Modal */}
      {(selectedCategory || editingTransaction) && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white w-full max-w-sm rounded-[24px] overflow-hidden shadow-2xl max-h-[92vh] flex flex-col">
            <div className={`p-6 text-center text-white flex flex-col items-center gap-2 shrink-0 ${ (selectedCategory?.type || editingTransaction?.type) === 'EXPENSE' ? 'bg-danger' : 'bg-brand'}`}>
              <div className="w-full flex justify-end mb-[-24px]">
                <button onClick={() => { setSelectedCategory(null); setEditingTransaction(null); setUnaccounted(false); setFeedInfo(EMPTY_FEED_INFO); setMoreOpen(false); setPendingFiles([]); }} className="text-white/80 hover:text-white"><X size={24}/></button>
              </div>
              <div className="text-xl font-extrabold uppercase tracking-widest">
                {editingTransaction ? 'Edit Record' : selectedCategory?.name}
              </div>
            </div>
            
            <div className="p-6 sm:p-8 overflow-y-auto min-h-0">
              {SHOW_POULTRY && <div className="mb-6">
                <label className="block text-[11px] font-bold text-text3 uppercase mb-2">For</label>
                <div className="grid grid-cols-2 gap-2">
                  {([['CATTLE', 'Cattle'], ['POULTRY', 'Poultry / fish']] as const).map(([v, label]) => (
                    <button key={v} type="button" onClick={() => setEntrySegment(v)}
                      className={`py-2.5 rounded-xl border text-[12px] font-bold ${entrySegment === v ? 'bg-[#1b4332] text-white border-[#1b4332]' : 'bg-white text-text2 border-border-custom'}`}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>}
              <div className="mb-6">
                <label className="block text-[11px] font-bold text-text3 uppercase mb-2">Transaction Date</label>
                <input 
                  type="date" 
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full text-sm font-bold text-text border-b border-border-custom outline-none py-1"
                />
              </div>

              <div className="mb-6">
                <label className="block text-[11px] font-bold text-text3 uppercase mb-2">Amount (₹)</label>
                <input 
                  autoFocus
                  type="number" 
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full text-3xl font-black text-text border-b border-border-custom outline-none"
                />
              </div>

              {((selectedCategory?.type || editingTransaction?.type) === 'EXPENSE') && (
                <ExpenseFeedFields value={feedInfo} onChange={setFeedInfo} amount={amount}
                  feed={isFeedCategory(selectedCategory?.name || editingTransaction?.category)} />
              )}

              {animalPick(selectedCategory?.name || editingTransaction?.category) && (
                <div className="mb-6">
                  <label className="block text-[11px] font-bold text-text3 uppercase mb-2">Select Animal (Optional)</label>
                  <select
                    value={selectedHerdId}
                    onChange={(e) => setSelectedHerdId(e.target.value)}
                    className="w-full text-sm text-text border-b border-border-custom outline-none py-1 bg-white"
                  >
                    <option value="ALL">All (Farm Level)</option>
                    {herds.map((herd: any) => (
                      <option key={herd.id} value={herd.id.toString()}>
                        {herd.animalName ? `${herd.animalName} (${herd.tagNumber})` : herd.tagNumber}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {((selectedCategory?.type || editingTransaction?.type) === 'EXPENSE') && (
                <div className="mb-6">
                  <label className="block text-[11px] font-bold text-text3 uppercase mb-2">Paid By (Optional)</label>
                  <select
                    value={paidBy}
                    onChange={(e) => setPaidBy(e.target.value)}
                    className="w-full text-sm text-text border-b border-border-custom outline-none py-1 bg-white"
                  >
                    <option value="">Select Staff...</option>
                    {staffList.map((staff: any) => (
                      <option key={staff.id} value={staff.name}>
                        {staff.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {((selectedCategory?.type || editingTransaction?.type) === 'EXPENSE') && (
                <div className="mb-6">
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={unaccounted} onChange={e => setUnaccounted(e.target.checked)}
                        className="w-4 h-4 accent-[#1b4332]" />
                      <span className="text-[11px] font-bold text-text2 uppercase">Unaccounted</span>
                    </label>
                    {editingTransaction ? (
                      <button type="button" onClick={() => setAttachmentsFor(editingTransaction)} aria-label="Bills and receipts"
                        className="relative p-2 rounded-lg border border-border-custom text-text2 hover:text-brand">
                        <Paperclip size={15} />
                        {(editingTransaction.attachmentCount ?? 0) > 0 && (
                          <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-brand text-white text-[10px] font-black leading-4 text-center">
                            {editingTransaction.attachmentCount}
                          </span>
                        )}
                      </button>
                    ) : (
                      <label aria-label="Attach bills and receipts"
                        className="relative p-2 rounded-lg border border-border-custom text-text2 hover:text-brand cursor-pointer">
                        <Paperclip size={15} />
                        {pendingFiles.length > 0 && (
                          <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-brand text-white text-[10px] font-black leading-4 text-center">
                            {pendingFiles.length}
                          </span>
                        )}
                        <input type="file" multiple accept={ATTACHMENT_ACCEPT} className="hidden"
                          onChange={e => {
                            const picked = checkFiles(Array.from(e.target.files ?? []), showToast);
                            setPendingFiles(prev => [...prev, ...picked]);
                            e.target.value = '';
                          }} />
                      </label>
                    )}
                    <div className="flex-1" />
                    <button type="button" onClick={() => setMoreOpen(o => !o)} aria-label="Lactation or heifers" aria-expanded={moreOpen}
                      title={feedInfo.herdSide === 'YOUNG' ? 'Heifers' : 'Lactation'}
                      className={`p-2 rounded-lg border ${moreOpen ? 'border-brand text-brand' : 'border-border-custom text-text2'} hover:text-brand`}>
                      <ChevronDown size={16} className={`transition-transform ${moreOpen ? 'rotate-180' : ''}`} />
                    </button>
                  </div>
                  {moreOpen && (
                    <select value={feedInfo.herdSide === 'YOUNG' ? 'YOUNG' : 'HERD'} aria-label="Lactation or heifers"
                      onChange={e => setFeedInfo({ ...feedInfo, herdSide: e.target.value as 'HERD' | 'YOUNG' })}
                      className="mt-3 w-full text-sm font-bold text-text border-b border-border-custom outline-none py-1 bg-white">
                      <option value="HERD">Lactation</option>
                      <option value="YOUNG">Heifers</option>
                    </select>
                  )}
                  {!editingTransaction && pendingFiles.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {pendingFiles.map((f, i) => (
                        <li key={`${f.name}-${i}`} className="flex items-center gap-2 text-[12px] text-text2">
                          <span className="flex-1 truncate">{f.name}</span>
                          <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setPendingFiles(prev => prev.filter((_, j) => j !== i))}
                            className="text-text3 hover:text-danger"><X size={14} /></button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="mb-8">
                <label className="block text-[11px] font-bold text-text3 uppercase mb-2">Note (Optional)</label>
                <input 
                  type="text" 
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full text-sm text-text2 border-b border-border-custom outline-none"
                />
              </div>

              <button 
                disabled={saving || !amount}
                onClick={editingTransaction ? handleUpdateEntry : handleSaveEntry}
                className={`w-full py-4 rounded-radius-custom-lg font-black text-lg text-white shadow-lg ${(selectedCategory?.type || editingTransaction?.type) === 'EXPENSE' ? 'bg-danger' : 'bg-brand'}`}
              >
                {saving ? 'SAVING...' : 'SAVE RECORD'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cost Tracker Modal: has its own month (opens on last month) and follows the cattle/poultry filter */}
      {noteOpen && (
        <div className="fixed inset-0 z-[3000] flex items-end sm:items-center justify-center sm:p-4 bg-black/50 backdrop-blur-sm"
          onClick={() => setNoteOpen(null)} role="dialog" aria-modal="true" aria-label="Received in Bank note">
          <div className="bg-white w-full sm:max-w-md rounded-t-[20px] sm:rounded-[20px] overflow-hidden shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="px-4 py-3 border-b border-border-custom flex items-center gap-2">
              <StickyNote size={16} className="text-amber-600" />
              <div className="flex-1 min-w-0">
                <div className="text-[12px] font-black uppercase tracking-widest text-text2">Received in Bank · note</div>
                <div className="text-[11px] text-text3">{monthName(noteOpen)} · {rupees(bankReceivedTotal + bankUnreviewed)}</div>
              </div>
              <button onClick={() => setNoteOpen(null)} aria-label="Close" className="p-1.5 rounded-lg text-text3 hover:text-text hover:bg-surface2"><X size={20} /></button>
            </div>
            <div className="p-4 space-y-2">
              <textarea value={noteText} onChange={e => setNoteText(e.target.value)} rows={4} maxLength={1000} autoFocus
                placeholder="e.g. ₹22,900 on 5 Oct is the society's payment for September."
                className="w-full text-[14px] border border-border-custom rounded-lg p-3 bg-surface2 focus:outline-none focus:ring-2 focus:ring-brand/30" />
              {bankNote?.updatedBy && (
                <div className="text-[11px] text-text3">
                  Last saved by {bankNote.updatedBy}{bankNote.updatedAt ? `, ${new Date(bankNote.updatedAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}
                </div>
              )}
              <div className="flex gap-2 pt-1">
                {bankNote && (
                  <button onClick={() => setNoteText('')} className="h-11 px-3 rounded-lg border border-border-custom text-text3 text-[12px] font-black hover:text-danger" title="Clear, then save to remove the note">
                    CLEAR
                  </button>
                )}
                <button onClick={() => setNoteOpen(null)} className="h-11 px-4 rounded-lg border border-border-custom text-text2 text-[12px] font-black">CANCEL</button>
                <button onClick={saveNote} disabled={noteSaving || (noteText.trim() === (bankNote?.note ?? ''))}
                  className="flex-1 h-11 rounded-lg bg-brand text-white text-[13px] font-black disabled:opacity-40">
                  {noteSaving ? 'SAVING…' : 'SAVE'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}


      {attachmentsFor && (
        <ExpenseAttachmentsModal
          expenseId={attachmentsFor.id}
          title={`${attachmentsFor.category} · ${attachmentsFor.date} · ${rupees(attachmentsFor.amount)}`}
          onClose={() => setAttachmentsFor(null)}
          onChanged={count => {
            setHistory(prev => prev.map(h => (h.type === 'EXPENSE' && h.id === attachmentsFor.id ? { ...h, attachmentCount: count } : h)));
            setEditingTransaction(prev => (prev && prev.type === 'EXPENSE' && prev.id === attachmentsFor.id ? { ...prev, attachmentCount: count } : prev));
          }}
        />
      )}

      {/* New Category Modal */}
      {showCategoryModal && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white w-full max-w-sm rounded-[24px] overflow-hidden shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className={`p-6 text-center text-white bg-brand`}>
               <div className="w-full flex justify-end mb-[-24px]">
                <button onClick={() => setShowCategoryModal(false)} className="text-white/80 hover:text-white"><X size={24}/></button>
              </div>
              <FolderPlus size={32} className="mx-auto mb-2" />
              <div className="text-xl font-extrabold uppercase">New Category</div>
            </div>
            <div className="p-8">
              <input 
                type="text" 
                placeholder="Category Name"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                className="w-full text-lg border-b border-border-custom outline-none mb-6"
              />
              <button 
                onClick={handleCreateCategory}
                disabled={creatingCategory || !newCatName}
                className="w-full py-4 bg-brand text-white rounded-lg font-black"
              >
                {creatingCategory ? 'CREATING...' : 'CREATE CATEGORY'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}

export default function LedgerPageWithSuspense() {
  return (
    <Suspense fallback={<div>Loading Ledger...</div>}>
      <LedgerPage />
    </Suspense>
  );
}
