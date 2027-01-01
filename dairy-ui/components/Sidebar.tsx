'use client';

import React from 'react';
import { LayoutDashboard, Bell, Layout, Droplets, ShoppingCart, DollarSign, Package, Package2, Users, LogOut, Settings, ClipboardList, FileText, X, Info, GitCommit, Camera, Calendar, Leaf, Landmark, Gauge, Cctv } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import api, { formatImageUrl } from '@/lib/api';
import { useNotification } from '@/components/NotificationContext';
import { changelogData } from '@/lib/changelog';
import { CARRY_WARN_KEY, carryWarnPercent } from '@/lib/carryWarning';

interface SidebarItem {
  name: string;
  icon: any;
  path: string;
  badge?: string | number;
  /** Other path prefixes that should highlight this item. */
  also?: string[];
  /** role_permissions module; hidden when the user's role cannot view it. */
  module?: string;
}

interface SidebarSection {
  group: string;
  items: SidebarItem[];
}

const sidebarItems: SidebarSection[] = [
  { group: 'Overview', items: [
    // Reports & Analytics is opened from a button on the Dashboard.
    { name: 'Dashboard', icon: LayoutDashboard, path: '/dashboard', also: ['/reports'], module: 'DASHBOARD' },
    // Reads /api/reports/efficiency and /api/reports/costs, both under the Dashboard permission.
    { name: 'Efficiency', icon: Gauge, path: '/efficiency', module: 'DASHBOARD' }
  ]},
  { group: 'Farm Management', items: [
    { name: 'Herd Management', icon: Layout, path: '/herds', module: 'HERDS' },
    { name: 'Milk Production', icon: Droplets, path: '/production', module: 'PRODUCTION' },
    { name: 'Feed Management', icon: Leaf, path: '/feeds', module: 'FEEDS' },
    { name: 'Monitor', icon: Cctv, path: '/shed', module: 'HERDS' },
    { name: 'Farm Chores', icon: ClipboardList, path: '/activities', also: ['/review'], module: 'ACTIVITIES' }
  ]},
  { group: 'Business', items: [
    // Opens the shop's New Bill (used most); the Shop | Farm toggle switches to farm inventory.
    { name: 'Inventory', icon: Package, path: '/store/billing', also: ['/store', '/inventory'], module: 'INVENTORY' },
    { name: 'Ledger', icon: FileText, path: '/ledger', module: 'LEDGER' },
    // The partners' monthly review (chores missed, sick bay, weights, leg checks, sign-off).
    { name: 'Bank Account', icon: Landmark, path: '/bank', module: 'BANK' },
    { name: 'Sales', icon: ShoppingCart, path: '/sales', module: 'SALES' }
  ]},
  { group: 'Operations', items: [
    { name: 'Staff Management', icon: Users, path: '/staff', module: 'STAFF' }
  ]}
];

/** A customer login sees only its own milk and the shop. */
const customerItems = (hasMilk: boolean): SidebarSection[] => [
  { group: 'My Account', items: [
    ...(hasMilk ? [{ name: 'My Milk', icon: Droplets, path: '/my-milk' }] : []),
    { name: 'Shop', icon: ShoppingCart, path: '/shop' }
  ]}
];

export default function Sidebar({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const pathname = usePathname();
  const { showToast } = useNotification();
  const [user, setUser] = React.useState({ username: 'Loading...', email: '', role: 'STAFF', staffId: null, customerId: null });
  const [showModal, setShowModal] = React.useState(false);
  const [staffInfo, setStaffInfo] = React.useState<any>(null);
  const [showChangelogModal, setShowChangelogModal] = React.useState(false);
  const [showSettingsModal, setShowSettingsModal] = React.useState(false);
  const [reminderTime, setReminderTime] = React.useState('18:00');
  const [reminderStaffs, setReminderStaffs] = React.useState('');
  const [isSavingSettings, setIsSavingSettings] = React.useState(false);
  // Settlement features (Settings → Settlement), stored by the backend.
  const [settleFeatures, setSettleFeatures] = React.useState<Record<string, boolean> | null>(null);
  const [carryWarn, setCarryWarn] = React.useState('');
  // Module -> can view, from role_permissions. Until it loads, only the bank stays hidden.
  const [canView, setCanView] = React.useState<Record<string, boolean> | null>(null);

  React.useEffect(() => {
    api.get('/permissions/me')
      .then(res => setCanView(Object.fromEntries(
        Object.entries(res.data as Record<string, { view: boolean }>).map(([m, p]) => [m, p.view]))))
      .catch(() => setCanView(null));
  }, []);

  const isVisible = (item: SidebarItem) => {
    if (!item.module) return true;
    if (!canView) return item.module !== 'BANK';
    return canView[item.module] ?? item.module !== 'BANK';
  };

  const fetchNotificationSettings = async () => {
    try {
      const timeRes = await api.get('/settings/milk_production_reminder_time').catch(() => null);
      if (timeRes) setReminderTime(timeRes.data.settingValue);
      
      const staffsRes = await api.get('/settings/milk_production_reminder_staffs').catch(() => null);
      if (staffsRes) setReminderStaffs(staffsRes.data.settingValue);

      const featRes = await api.get('/settlement/features').catch(() => null);
      setSettleFeatures(featRes ? featRes.data : null);
      setCarryWarn(String(await carryWarnPercent()));
    } catch (err) {
      console.error('Failed to fetch settings:', err);
    }
  };

  const handleSaveSettings = async () => {
    setIsSavingSettings(true);
    try {
      await api.post('/settings', {
        settingKey: 'milk_production_reminder_time',
        settingValue: reminderTime,
        description: 'Time of day to check and send daily milk production entry reminders (HH:mm)'
      });
      await api.post('/settings', {
        settingKey: 'milk_production_reminder_staffs',
        settingValue: reminderStaffs,
        description: 'Comma-separated usernames/employee IDs of staff members who should receive notifications'
      });
      if (settleFeatures) {
        await api.put('/settlement/features', settleFeatures);
        const percent = Math.round(Number(carryWarn));
        if (carryWarn !== '' && percent >= 0 && percent <= 100) {
          await api.post('/settings', {
            settingKey: CARRY_WARN_KEY,
            settingValue: String(percent),
            description: 'Warn when a carry-forward moves more than this percent of the expenses'
          });
        }
      }
      showToast('Settings saved');
      setShowSettingsModal(false);
    } catch (err) {
      console.error('Failed to save settings:', err);
      showToast('Failed to save settings. Please try again.', 'error');
    } finally {
      setIsSavingSettings(false);
    }
  };

  // Close sidebar when pathname changes (on mobile)
  React.useEffect(() => {
    onClose();
  }, [pathname]);

  React.useEffect(() => {
    const savedUser = localStorage.getItem('user');
    if (savedUser) {
      setUser(JSON.parse(savedUser));
    }
  }, []);

  React.useEffect(() => {
    if (user.staffId) {
      fetchStaffDetails();
    }
  }, [user.staffId]);

  const fetchStaffDetails = async () => {
    try {
      const res = await api.get(`/staff/${user.staffId}`);
      setStaffInfo(res.data);
    } catch (err) {
      console.error('Error fetching staff info:', err);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.location.href = '/login';
  };

  const handleProfilePicUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user.staffId || !staffInfo) return;

    const fd = new FormData();
    fd.append('file', file);

    try {
      const uploadRes = await api.post('/files/upload?type=staff', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      const imageUrl = uploadRes.data.url;

      const updatedStaff = {
        ...staffInfo,
        profilePic: imageUrl
      };

      await api.post('/staff', updatedStaff);
      setStaffInfo(updatedStaff);
    } catch (err) {
      console.error('Failed to upload profile picture:', err);
    }
  };

  const displayName = user.username.split('@')[0];

  return (
    <React.Fragment>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div 
          className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[1000] md:hidden animate-in fade-in duration-300"
          onClick={onClose}
        />
      )}

      <div className={`
        fixed md:static inset-y-0 left-0 z-[1001] w-[230px] bg-white border-r border-gray-100 
        flex flex-col h-screen overflow-y-auto flex-shrink-0 transition-transform duration-300 ease-in-out
        ${isOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'} 
        md:translate-x-0 md:flex md:shadow-none
      `}>
        <div className="p-5 flex items-center justify-between">
          <div className="flex items-center gap-3 overflow-hidden">
            {staffInfo?.profilePic ? (
              <img 
                src={formatImageUrl(staffInfo.profilePic)} 
                alt={displayName} 
                className="w-10 h-10 rounded-full object-cover border border-border-custom shadow-sm flex-shrink-0"
              />
            ) : (
              <div className="w-10 h-10 bg-surface rounded-full flex-shrink-0 flex items-center justify-center text-text3 border border-border-custom shadow-sm">
                <Users size={20} />
              </div>
            )}
            <div className="flex flex-col min-w-0">
              <div className="text-[15px] font-bold text-[#2D3E50] truncate">
                Hi, <span className="capitalize">{displayName}</span>
              </div>
              <button 
                onClick={() => setShowModal(true)}
                className="text-[12px] text-[#4A90E2] font-semibold hover:underline text-left"
              >
                View My Info
              </button>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button 
              onClick={() => setShowModal(true)}
              className="p-1.5 text-[#4A90E2] hover:bg-surface rounded-md transition-all flex-shrink-0"
              title="Profile Settings"
            >
              <Settings size={18} />
            </button>
            <button 
              onClick={onClose}
              className="md:hidden p-1.5 text-text3 hover:bg-surface rounded-md transition-all flex-shrink-0"
            >
              <X size={20} />
            </button>
          </div>
        </div>
      
      <div className="h-[1px] bg-[#E8EDF2] mx-4 mb-3" />

      {/* User Info Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[2000] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm overflow-hidden animate-in fade-in zoom-in duration-200 border border-brand/20">
            <div className="bg-brand-dark p-6 text-white text-center relative">
              <button 
                onClick={() => setShowModal(false)}
                className="absolute top-4 right-4 text-white/50 hover:text-white transition-colors"
              >
                <LogOut size={16} className="rotate-180" />
              </button>
              <div className="relative w-16 h-16 mx-auto mb-3 group">
                {staffInfo?.profilePic ? (
                  <img 
                    src={formatImageUrl(staffInfo.profilePic)} 
                    alt={displayName} 
                    className="w-16 h-16 rounded-full object-cover shadow-lg border border-white/20"
                  />
                ) : (
                  <div className="w-16 h-16 bg-accent rounded-full flex items-center justify-center text-brand-dark text-2xl font-bold shadow-lg">
                    {displayName.substring(0,2).toUpperCase()}
                  </div>
                )}
                {user.staffId && (
                  <label className="absolute inset-0 bg-black/60 rounded-full flex flex-col items-center justify-center text-[9px] text-white opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer font-bold uppercase tracking-wider gap-0.5">
                    <Camera size={12} />
                    <span>Upload</span>
                    <input 
                      type="file" 
                      accept="image/*" 
                      className="hidden" 
                      onChange={handleProfilePicUpload} 
                    />
                  </label>
                )}
              </div>
              <h2 className="text-xl font-bold capitalize">{displayName}</h2>
              <p className="text-accent text-xs font-bold uppercase tracking-widest mt-1">
                {staffInfo?.role || user.role}
              </p>
            </div>
            
            <div className="p-6 pt-4 space-y-4">
              <div className="space-y-3">
                <div className="flex flex-col gap-1">
                  <span className="text-[11px] text-text3 font-bold uppercase tracking-wider">Description</span>
                  <p className="text-[12px] text-text2 leading-relaxed italic">
                    {staffInfo?.description || 'No description provided.'}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-4 pt-2">
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] text-text3 font-bold uppercase tracking-wider">Phone</span>
                    <span className="text-[13px] text-text font-medium">{staffInfo?.phone || 'N/A'}</span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] text-text3 font-bold uppercase tracking-wider">Location</span>
                    <span className="text-[13px] text-text font-medium">{staffInfo?.location || 'Bengaluru'}</span>
                  </div>
                </div>

                <div className="flex flex-col gap-1 pt-2 border-t border-border-custom mt-2">
                  <span className="text-[11px] text-text3 font-bold uppercase tracking-wider">Linked Email</span>
                  <span className="text-[13px] text-text2 truncate">
                    {user.email || (user.username === 'lokesh' ? 'lokesh.hg@farm.com' : user.username)}
                  </span>
                </div>
              </div>

              <button 
                onClick={() => setShowModal(false)}
                className="w-full bg-brand text-white py-2.5 rounded-lg font-bold hover:bg-brand-dark transition-colors mt-4 text-sm shadow-md"
              >
                Close Profile
              </button>
            </div>
          </div>
        </div>
      )}

      {(user.role === 'CUSTOMER' ? customerItems(!!user.customerId) : sidebarItems).map((section, idx) => (
        <React.Fragment key={idx}>
          <div className="px-4 pt-4 pb-1 text-[10px] font-bold text-text3 uppercase tracking-widest">
            {section.group}
          </div>
          {section.items.filter(isVisible).map((item) => {
            const isActive = pathname === item.path
              || !!item.also?.some((p) => pathname.startsWith(p));
            const Icon = item.icon;
            return (
              <Link
                key={item.path}
                href={item.path}
                className={`flex items-center gap-2.5 py-2.5 px-3 rounded-lg cursor-pointer mx-2 my-0.5 transition-colors text-[13px] ${
                  isActive 
                    ? 'bg-[#E8F5EE] text-brand font-semibold shadow-sm' 
                    : 'text-text2 hover:bg-surface2 hover:text-text'
                }`}
              >
                <Icon size={16} strokeWidth={isActive ? 2.5 : 2} />
                <span className="flex-1">{item.name}</span>
                {item.badge && (
                  <span className="bg-danger text-white text-[10px] font-bold rounded-full px-1.5 py-0.5 min-w-[18px] text-center">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </React.Fragment>
      ))}

      <div className="mt-auto p-4 flex flex-col gap-2">
        {user.role === 'ADMIN' && (
          <button 
            onClick={() => {
              fetchNotificationSettings();
              setShowSettingsModal(true);
            }}
            className="flex items-center gap-2 text-text3 hover:text-brand transition-colors text-xs font-semibold w-full border border-gray-100 rounded-lg p-2 bg-surface hover:bg-[#E8F5EE]/40"
          >
            <Settings size={14} className="text-brand" />
            <span>Notification Settings</span>
          </button>
        )}

        <button 
          onClick={() => setShowChangelogModal(true)}
          className="flex items-center gap-2 text-text3 hover:text-brand transition-colors text-xs font-semibold w-full border border-gray-100 rounded-lg p-2 bg-surface hover:bg-[#E8F5EE]/40"
        >
          <Info size={14} className="text-brand" />
          <span>Version {changelogData[0]?.version || 'v1.2.2'}</span>
        </button>

        <button 
          onClick={handleLogout}
          className="flex items-center gap-2 text-text3 hover:text-danger transition-colors text-sm font-medium w-full px-2 mt-1"
        >
          <LogOut size={16} />
          <span>Logout</span>
        </button>
      </div>
    </div>

    {/* Changelog & Release Notes Modal */}
    {showChangelogModal && (
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2000] flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-200">
        <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-200 border border-brand/20 flex flex-col max-h-[90vh] sm:max-h-[80vh]">
          {/* Header */}
          <div className="bg-brand-dark p-4 sm:p-5 text-white flex items-center justify-between flex-shrink-0">
            <div className="flex items-center gap-3">
              <div className="p-1.5 bg-white/10 rounded-lg">
                <Info size={20} className="text-accent" />
              </div>
              <div className="text-left">
                <h2 className="text-base sm:text-lg font-bold">System Changelog</h2>
                <p className="text-[9px] sm:text-[10px] text-accent font-semibold tracking-wider uppercase">Sthirvaa Farms • Release History</p>
              </div>
            </div>
            <button 
              onClick={() => setShowChangelogModal(false)}
              className="text-white/50 hover:text-white transition-colors p-1"
            >
              <X size={20} />
            </button>
          </div>
          
          {/* Body (Scrollable) */}
          <div className="p-4 sm:p-6 overflow-y-auto space-y-5 bg-surface/30 flex-1 text-left">
            {changelogData.map((entry, index) => (
              <div key={index} className="relative pl-5 sm:pl-6 border-l border-gray-200 last:border-transparent pb-3">
                {/* Dot on Timeline */}
                <div className="absolute -left-[5px] top-1.5 w-2.5 h-2.5 bg-brand rounded-full ring-4 ring-white" />
                
                {/* Release Meta */}
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2">
                    <span className="bg-brand-dark text-accent text-[11px] font-bold px-2 py-0.5 rounded-full shadow-sm">
                      {entry.version}
                    </span>
                    {entry.status && (
                      <span className="text-[10px] text-brand bg-brand/10 font-bold px-1.5 py-0.5 rounded">
                        {entry.status}
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] text-text3 font-bold">{entry.date}</span>
                </div>
                
                <div className="text-[9px] text-text2 font-bold mb-2 flex items-center gap-1">
                  <GitCommit size={10} className="text-text3" />
                  <span>Commit:</span>
                  <span className="bg-surface2 px-1 py-0.2 rounded font-mono text-[9px] border border-border-custom">{entry.commit}</span>
                </div>

                {/* Bullet points */}
                <ul className="space-y-1.5">
                  {entry.changes.map((change, cIdx) => (
                    <li key={cIdx} className="text-[11px] text-text2 leading-relaxed pl-3 relative before:content-['•'] before:absolute before:left-0 before:text-brand before:font-bold">
                      {change}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          
          {/* Footer */}
          <div className="p-3 sm:p-4 border-t border-border-custom bg-white flex justify-end flex-shrink-0">
            <button 
              onClick={() => setShowChangelogModal(false)}
              className="bg-brand text-white px-5 py-2 rounded-lg font-bold hover:bg-brand-dark transition-colors text-xs shadow-md"
            >
              Close Version Info
            </button>
          </div>
        </div>
      </div>
    )}

    {/* Notification Settings Modal */}
    {showSettingsModal && (
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2000] flex items-center justify-center p-4 animate-in fade-in duration-200">
        <div className="bg-white rounded-xl shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200 border border-brand/20 flex flex-col">
          {/* Header */}
          <div className="bg-brand-dark p-4 sm:p-5 text-white flex items-center justify-between flex-shrink-0">
            <div className="flex items-center gap-3">
              <div className="p-1.5 bg-white/10 rounded-lg">
                <Settings size={20} className="text-accent" />
              </div>
              <div className="text-left">
                <h2 className="text-base sm:text-lg font-bold">Settings</h2>
                <p className="text-[9px] sm:text-[10px] text-accent font-semibold tracking-wider uppercase">Sthirvaa Farms • Configurations</p>
              </div>
            </div>
            <button 
              onClick={() => setShowSettingsModal(false)}
              className="text-white/50 hover:text-white transition-colors p-1"
            >
              <X size={20} />
            </button>
          </div>
          
          {/* Body */}
          <div className="p-5 space-y-4 text-left max-h-[70vh] overflow-y-auto">
            <div className="text-[11px] font-black text-brand uppercase tracking-widest">Notifications</div>
            <div>
              <label className="block text-xs font-bold text-text2 uppercase tracking-wide mb-1">
                Reminder Time (HH:mm)
              </label>
              <input
                type="time"
                value={reminderTime}
                onChange={(e) => setReminderTime(e.target.value)}
                className="w-full px-3 py-2 border border-border-custom rounded-lg text-sm focus:outline-none focus:border-brand"
              />
              <p className="text-[10px] text-text3 mt-1 leading-relaxed">
                The time of day when the system checks if the milk production record is missing, and triggers reminders.
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-text2 uppercase tracking-wide mb-1">
                Target Staff Usernames (Comma separated)
              </label>
              <input
                type="text"
                placeholder="srinivas, bhavya"
                value={reminderStaffs}
                onChange={(e) => setReminderStaffs(e.target.value)}
                className="w-full px-3 py-2 border border-border-custom rounded-lg text-sm focus:outline-none focus:border-brand"
              />
              <p className="text-[10px] text-text3 mt-1 leading-relaxed">
                Enter usernames or emails of staff members who should receive this push notification.
              </p>
            </div>

            {settleFeatures && (
              <div className="pt-4 border-t border-border-custom">
                <div className="text-[11px] font-black text-brand uppercase tracking-widest mb-2">Settlement</div>
                <div className="space-y-1">
                  {([
                    ['partnerShareLactation', 'Partner share – Lactation'],
                    ['partnerShareHeifers', 'Partner share – Heifers'],
                    ['carryForward', 'Expenses carry forward'],
                    ['paySalary', 'Pay salary'],
                    ['monthlyMeeting', 'Monthly meeting lock'],
                    ['monthlyReview', 'Monthly review sign-off'],
                  ] as const).map(([key, label]) => (
                    <label key={key} className="flex items-center gap-3 py-1.5 text-sm font-bold text-text cursor-pointer">
                      <input type="checkbox" checked={!!settleFeatures[key]}
                        onChange={e => setSettleFeatures(f => f ? { ...f, [key]: e.target.checked } : f)}
                        className="w-4 h-4 accent-[#1b4332]" />
                      {label}
                    </label>
                  ))}
                </div>
                {settleFeatures.carryForward && (
                  <label className="flex items-center justify-between gap-3 pt-2 text-sm font-bold text-text">
                    Carry forward warning above
                    <span className="flex items-center gap-1">
                      <input type="number" min={0} max={100} step={1} value={carryWarn} onChange={e => setCarryWarn(e.target.value)}
                        className="w-20 px-2 py-1.5 border border-border-custom rounded-lg text-sm text-right focus:outline-none focus:border-brand" />
                      %
                    </span>
                  </label>
                )}
              </div>
            )}
          </div>
          
          {/* Footer */}
          <div className="p-3 sm:p-4 border-t border-border-custom bg-white flex justify-end gap-2 flex-shrink-0">
            <button 
              onClick={() => setShowSettingsModal(false)}
              className="px-4 py-2 border border-border-custom rounded-lg font-bold text-text2 hover:bg-surface transition-colors text-xs"
            >
              Cancel
            </button>
            <button 
              onClick={handleSaveSettings}
              disabled={isSavingSettings}
              className="bg-brand text-white px-5 py-2 rounded-lg font-bold hover:bg-brand-dark transition-colors text-xs shadow-md disabled:opacity-50"
            >
              {isSavingSettings ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </div>
      </div>
    )}
  </React.Fragment>
);
}
