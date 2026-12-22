import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Boxes,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  FolderPlus,
  LayoutDashboard,
  MapPin,
  PackagePlus,
  Search,
  ToggleLeft,
  ToggleRight,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import {
  AdminTab,
  AuditLogEntry,
  Booking,
  ItemUnit,
  LocationInventoryRecord,
  MaintenanceTask,
  RentalCategory,
  RentalItem,
} from '../types';
import { LOCATIONS } from '../data/mockData';
import { computeItemAvailability, formatCurrency, UNIT_LABELS } from '../utils/availability';
import { Logo } from './Logo';
import { StatusBadge } from './StatusBadge';
import { ItemMedia } from './ItemMedia';

interface AdminPortalViewProps {
  bookings: Booking[];
  categories: RentalCategory[];
  items: RentalItem[];
  inventory: LocationInventoryRecord[];
  maintenance: MaintenanceTask[];
  auditLogs: AuditLogEntry[];
  onApprove: (bookingId: string) => void;
  onReject: (bookingId: string, reason: string) => void;
  onAddCategory: (cat: RentalCategory) => void;
  onToggleCategory: (categoryId: string) => void;
  onAddItem: (item: RentalItem, stockByLocation: Record<string, number>) => void;
  onToggleItem: (itemId: string) => void;
  onUpdateStock: (locationId: string, itemId: string, onHandQty: number) => void;
  onExitAdmin: () => void;
}

const CALENDAR_DAYS = [
  { date: '2026-12-23', label: '23 Dec' },
  { date: '2026-12-24', label: '24 Dec' },
  { date: '2026-12-25', label: '25 Dec' },
  { date: '2026-12-26', label: '26 Dec' },
  { date: '2026-12-27', label: '27 Dec' },
  { date: '2026-12-28', label: '28 Dec' },
];

export const AdminPortalView: React.FC<AdminPortalViewProps> = ({
  bookings,
  categories,
  items,
  inventory,
  maintenance,
  auditLogs,
  onApprove,
  onReject,
  onAddCategory,
  onToggleCategory,
  onAddItem,
  onToggleItem,
  onUpdateStock,
  onExitAdmin,
}) => {
  const [tab, setTab] = useState<AdminTab>('catalog');
  const [locationFilter, setLocationFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [rejectModalId, setRejectModalId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  // Add Category Modal state
  const [showAddCat, setShowAddCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatCode, setNewCatCode] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');

  // Add Item Modal state
  const [showAddItem, setShowAddItem] = useState(false);
  const [newItemName, setNewItemName] = useState('');
  const [newItemCode, setNewItemCode] = useState('');
  const [newItemCatId, setNewItemCatId] = useState(categories[0]?.id || '');
  const [newItemUnit, setNewItemUnit] = useState<ItemUnit>('units');
  const [newItemDaily, setNewItemDaily] = useState(500);
  const [newItemHourly, setNewItemHourly] = useState(120);
  const [newItemMaterial, setNewItemMaterial] = useState('');
  const [newItemDesc, setNewItemDesc] = useState('');
  const [newItemStockVja, setNewItemStockVja] = useState(20);
  const [newItemStockGnt, setNewItemStockGnt] = useState(15);
  const [newItemStockHyd, setNewItemStockHyd] = useState(25);

  const showNotice = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  const scopedBookings = useMemo(
    () =>
      bookings.filter((b) => {
        if (locationFilter !== 'ALL' && b.locationId !== locationFilter) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          return (
            b.bookingNumber.toLowerCase().includes(q) ||
            b.customerName.toLowerCase().includes(q)
          );
        }
        return true;
      }),
    [bookings, locationFilter, searchQuery]
  );

  const scopedInventory = useMemo(
    () =>
      inventory.filter((r) => locationFilter === 'ALL' || r.locationId === locationFilter),
    [inventory, locationFilter]
  );

  const scopedMaintenance = useMemo(
    () =>
      maintenance.filter((m) => locationFilter === 'ALL' || m.locationId === locationFilter),
    [maintenance, locationFilter]
  );

  const pendingApprovals = scopedBookings.filter((b) => b.status === 'PENDING_APPROVAL');
  const activeConfirmed = scopedBookings.filter((b) =>
    ['APPROVED', 'CONFIRMED', 'IN_PROGRESS'].includes(b.status)
  ).length;

  const navItems: Array<{ id: AdminTab; label: string; icon: React.ElementType; badge?: number }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'catalog', label: 'Catalog & Items', icon: PackagePlus, badge: items.filter((i) => i.active).length },
    { id: 'bookings', label: 'Bookings', icon: ClipboardList, badge: pendingApprovals.length },
    { id: 'calendar', label: 'Availability Calendar', icon: CalendarDays },
    { id: 'inventory', label: 'Branch Stock', icon: Boxes },
    { id: 'maintenance', label: 'Maintenance', icon: Wrench, badge: scopedMaintenance.length },
    { id: 'locations', label: 'Locations', icon: MapPin },
    { id: 'audit', label: 'Audit Log', icon: FileText },
  ];

  const handleConfirmReject = () => {
    if (!rejectModalId) return;
    onReject(rejectModalId, rejectReason.trim() || 'Requested quantities unavailable.');
    setRejectModalId(null);
    setRejectReason('');
  };

  const handleCreateCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    const cat: RentalCategory = {
      id: `cat-custom-${Date.now()}`,
      code: (newCatCode.trim() || newCatName.slice(0, 3)).toUpperCase(),
      name: newCatName.trim(),
      shortDesc: newCatDesc.trim() || 'Custom event rental category added by admin.',
      image: '',
      active: true,
    };
    onAddCategory(cat);
    setNewCatName('');
    setNewCatCode('');
    setNewCatDesc('');
    setShowAddCat(false);
    showNotice(`Category "${cat.name}" is now live on the customer site!`);
  };

  const handleCreateItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItemName.trim()) return;
    const item: RentalItem = {
      id: `item-custom-${Date.now()}`,
      code: (newItemCode.trim() || `ITM-${Math.floor(10 + Math.random() * 89)}`).toUpperCase(),
      categoryId: newItemCatId || categories[0]?.id || 'cat-tents',
      name: newItemName.trim(),
      shortDesc: newItemDesc.trim() || 'Event-ready rental item managed by admin.',
      description:
        newItemDesc.trim() ||
        'Added directly via Admin Catalog Manager and immediately available for customer bookings.',
      image: '',
      unit: newItemUnit,
      dailyRate: Math.max(0, Number(newItemDaily) || 0),
      hourlyRate: Math.max(0, Number(newItemHourly) || 0),
      material: newItemMaterial.trim() || 'Commercial Event Grade',
      popular: true,
      active: true,
    };
    onAddItem(item, {
      'loc-vja': Math.max(0, Number(newItemStockVja) || 0),
      'loc-gnt': Math.max(0, Number(newItemStockGnt) || 0),
      'loc-hyd': Math.max(0, Number(newItemStockHyd) || 0),
    });
    setNewItemName('');
    setNewItemCode('');
    setNewItemMaterial('');
    setNewItemDesc('');
    setShowAddItem(false);
    showNotice(`Item "${item.name}" added and live across all 3 branches!`);
  };

  return (
    <div className="min-h-screen flex bg-[#F5F7FA] text-[#202B36]">
      {/* Fixed Navy Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 bg-[#14243A] text-white flex-col justify-between p-4 sticky top-0 h-screen">
        <div>
          <div className="px-2 py-3 mb-4 border-b border-white/10">
            <Logo compact dark />
            <span className="inline-block mt-2.5 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-amber-300/90 bg-white/10 px-2 py-0.5 rounded">
              Admin Console
            </span>
          </div>
          <nav className="space-y-1">
            {navItems.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-[13.5px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#1D3553] text-white shadow-sm'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <item.icon className="w-4 h-4" />
                    {item.label}
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 text-[11px] font-bold tabular-nums">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <button
          onClick={onExitAdmin}
          className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-[13px] font-medium text-slate-300 hover:bg-white/10 hover:text-white transition-colors cursor-pointer border border-white/10"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Customer Site
        </button>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-white border-b border-[#D7E0E8] px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={onExitAdmin}
              className="lg:hidden inline-flex items-center gap-1 text-[13px] font-medium text-[#14243A] border border-[#D7E0E8] px-2.5 py-1.5 rounded-lg"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Site
            </button>
            <h1 className="text-[18px] sm:text-[20px] font-bold text-[#14243A]">
              {navItems.find((n) => n.id === tab)?.label}
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <select
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              className="h-9 rounded-lg border border-[#D7E0E8] bg-[#F8FAFC] px-3 text-[13px] font-semibold text-[#14243A]"
            >
              <option value="ALL">All Locations (3)</option>
              {LOCATIONS.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({l.code})
                </option>
              ))}
            </select>
            <div className="hidden sm:flex items-center gap-2 text-[12.5px] text-[#5B6877] pl-2 border-l border-[#D7E0E8]">
              <span className="w-7 h-7 rounded-full bg-[#14243A] text-white font-bold text-[11px] flex items-center justify-center">
                SA
              </span>
              <span className="font-medium text-[#14243A]">Super Admin</span>
            </div>
          </div>
        </header>

        <div className="lg:hidden flex overflow-x-auto gap-1.5 px-4 py-2 bg-white border-b border-[#D7E0E8]">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-[12.5px] font-medium ${
                tab === item.id ? 'bg-[#14243A] text-white' : 'bg-[#F5F7FA] text-[#5B6877]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <main className="p-5 sm:p-8 space-y-6 w-full">
          {toast && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-[13.5px] font-medium text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {toast}
            </div>
          )}

          {/* LIVE CATALOG & ITEM MANAGER */}
          {tab === 'catalog' && (
            <div className="space-y-6">
              <div className="bg-white rounded-xl border border-[#D7E0E8] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-[17px] font-bold text-[#14243A]">
                    Dynamic Tent House Catalog
                  </h2>
                  <p className="text-[13px] text-[#5B6877] mt-0.5">
                    Add any category or rental item (chairs, tents, generators, utensils, decor)
                    and it immediately updates the customer storefront.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5 shrink-0">
                  <button
                    onClick={() => setShowAddCat(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#14243A] text-[#14243A] hover:bg-[#14243A]/5 px-3.5 py-2 text-[13px] font-semibold cursor-pointer"
                  >
                    <FolderPlus className="w-4 h-4" />
                    Add Category
                  </button>
                  <button
                    onClick={() => {
                      setNewItemCatId(categories[0]?.id || '');
                      setShowAddItem(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#14243A] hover:bg-[#1D3553] text-white px-4 py-2 text-[13px] font-semibold cursor-pointer"
                  >
                    <PackagePlus className="w-4 h-4" />
                    Add Rental Item
                  </button>
                </div>
              </div>

              {/* Categories Bar */}
              <div className="bg-white rounded-xl border border-[#D7E0E8] p-5">
                <h3 className="text-[14px] font-bold text-[#14243A] mb-3">
                  Categories ({categories.length})
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {categories.map((cat) => (
                    <div
                      key={cat.id}
                      className={`rounded-xl border p-3.5 flex items-center justify-between gap-3 ${
                        cat.active
                          ? 'bg-[#F8FAFC] border-[#D7E0E8]'
                          : 'bg-slate-50 border-dashed border-slate-300 opacity-70'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-lg overflow-hidden border border-[#D7E0E8] shrink-0">
                          <ItemMedia src={cat.image} alt={cat.name} categoryId={cat.id} iconSize={18} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[13.5px] font-bold text-[#14243A] truncate">
                            {cat.name}
                          </div>
                          <div className="text-[11.5px] text-[#5B6877] tabular-nums">
                            {cat.code} · {items.filter((i) => i.categoryId === cat.id).length} items
                          </div>
                        </div>
                      </div>
                      <button
                        onClick={() => onToggleCategory(cat.id)}
                        className="text-[#14243A] cursor-pointer shrink-0"
                        title={cat.active ? 'Hide from storefront' : 'Show on storefront'}
                      >
                        {cat.active ? (
                          <ToggleRight className="w-7 h-7 text-[#1F7A52]" />
                        ) : (
                          <ToggleLeft className="w-7 h-7 text-slate-400" />
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Items Table */}
              <div className="bg-white rounded-xl border border-[#D7E0E8] overflow-hidden">
                <div className="px-5 py-4 border-b border-[#D7E0E8] flex items-center justify-between">
                  <h3 className="text-[15px] font-bold text-[#14243A]">
                    All Rental Items ({items.length})
                  </h3>
                  <span className="text-[12px] text-[#5B6877]">
                    Active items appear live in customer booking flow
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-[13px]">
                    <thead className="bg-[#F8FAFC] text-[#5B6877] text-[12px]">
                      <tr>
                        <th className="text-left px-5 py-3 font-semibold">Item</th>
                        <th className="text-left px-4 py-3 font-semibold">Category</th>
                        <th className="text-left px-4 py-3 font-semibold">Unit</th>
                        <th className="text-right px-4 py-3 font-semibold">Daily Rate</th>
                        <th className="text-right px-4 py-3 font-semibold">Hourly Rate</th>
                        <th className="text-center px-4 py-3 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF2F6]">
                      {items.map((item) => {
                        const cat = categories.find((c) => c.id === item.categoryId);
                        return (
                          <tr
                            key={item.id}
                            className={`hover:bg-[#F8FAFC] ${!item.active ? 'opacity-60' : ''}`}
                          >
                            <td className="px-5 py-3">
                              <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-lg overflow-hidden border border-[#D7E0E8] shrink-0">
                                  <ItemMedia
                                    src={item.image}
                                    alt={item.name}
                                    categoryId={item.categoryId}
                                    iconSize={16}
                                  />
                                </div>
                                <div>
                                  <div className="font-bold text-[#14243A]">{item.name}</div>
                                  <div className="text-[11.5px] text-[#5B6877]">{item.code}</div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3">{cat?.name || 'Uncategorized'}</td>
                            <td className="px-4 py-3 font-medium">
                              {UNIT_LABELS[item.unit].plural}
                            </td>
                            <td className="px-4 py-3 text-right font-semibold tabular-nums">
                              {formatCurrency(item.dailyRate)}
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums text-[#5B6877]">
                              {formatCurrency(item.hourlyRate)}
                            </td>
                            <td className="px-4 py-3 text-center">
                              <button
                                onClick={() => onToggleItem(item.id)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-semibold cursor-pointer ${
                                  item.active
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-slate-100 text-slate-600 border border-slate-200'
                                }`}
                              >
                                {item.active ? 'Active' : 'Hidden'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* DASHBOARD */}
          {tab === 'dashboard' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {[
                  {
                    label: 'Active Rental Items',
                    val: items.filter((i) => i.active).length,
                    sub: `${categories.filter((c) => c.active).length} active categories`,
                    icon: PackagePlus,
                    accent: 'text-[#315F91] bg-blue-50 border-blue-200',
                  },
                  {
                    label: 'Pending Approvals',
                    val: pendingApprovals.length,
                    sub: 'Require branch decision',
                    icon: Clock,
                    accent: 'text-amber-700 bg-amber-50 border-amber-200',
                  },
                  {
                    label: 'Active / Confirmed',
                    val: activeConfirmed,
                    sub: 'Reserved across dates',
                    icon: CheckCircle2,
                    accent: 'text-emerald-700 bg-emerald-50 border-emerald-200',
                  },
                  {
                    label: 'Maintenance Blocks',
                    val: scopedMaintenance.length,
                    sub: 'Blocked from rental',
                    icon: Wrench,
                    accent: 'text-rose-700 bg-rose-50 border-rose-200',
                  },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="bg-white rounded-xl border border-[#D7E0E8] p-5 flex items-start justify-between"
                  >
                    <div>
                      <p className="text-[12.5px] font-medium text-[#5B6877]">{kpi.label}</p>
                      <p className="text-[30px] font-bold text-[#14243A] mt-1 tabular-nums leading-none">
                        {kpi.val}
                      </p>
                      <p className="text-[12px] text-[#5B6877] mt-2">{kpi.sub}</p>
                    </div>
                    <div className={`p-2.5 rounded-xl border ${kpi.accent}`}>
                      <kpi.icon className="w-5 h-5" />
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-white rounded-xl border border-[#D7E0E8] overflow-hidden">
                <div className="px-5 py-4 border-b border-[#D7E0E8] flex items-center justify-between">
                  <div>
                    <h2 className="text-[16px] font-bold text-[#14243A]">Approval Work Queue</h2>
                    <p className="text-[12.5px] text-[#5B6877]">
                      Review multi-item tent house booking requests.
                    </p>
                  </div>
                  <span className="text-[12px] font-semibold px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 tabular-nums">
                    {pendingApprovals.length} pending
                  </span>
                </div>
                {pendingApprovals.length === 0 ? (
                  <div className="p-8 text-center text-[13.5px] text-[#5B6877]">
                    All caught up — no pending approvals.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-[13.5px]">
                      <thead className="bg-[#F8FAFC] text-[#5B6877] text-[12px]">
                        <tr>
                          <th className="text-left px-5 py-3 font-semibold">Booking #</th>
                          <th className="text-left px-5 py-3 font-semibold">Customer</th>
                          <th className="text-left px-5 py-3 font-semibold">Branch</th>
                          <th className="text-left px-5 py-3 font-semibold">Window</th>
                          <th className="text-right px-5 py-3 font-semibold">Estimate</th>
                          <th className="text-right px-5 py-3 font-semibold">Decision</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EEF2F6]">
                        {pendingApprovals.map((bk) => (
                          <tr key={bk.id} className="hover:bg-[#F8FAFC]">
                            <td className="px-5 py-3.5 font-bold text-[#14243A] tabular-nums">
                              {bk.bookingNumber}
                            </td>
                            <td className="px-5 py-3.5">
                              <div className="font-medium text-[#14243A]">{bk.customerName}</div>
                              <div className="text-[12px] text-[#5B6877]">
                                {bk.items.length} line items · {bk.outboundMethod}
                              </div>
                            </td>
                            <td className="px-5 py-3.5">
                              {LOCATIONS.find((l) => l.id === bk.locationId)?.name}
                            </td>
                            <td className="px-5 py-3.5 tabular-nums text-[12.5px]">
                              {bk.displayFrom} → {bk.displayTo}
                            </td>
                            <td className="px-5 py-3.5 text-right font-semibold tabular-nums">
                              {formatCurrency(bk.estimatedTotal)}
                            </td>
                            <td className="px-5 py-3.5 text-right space-x-2 whitespace-nowrap">
                              <button
                                onClick={() => onApprove(bk.id)}
                                className="px-3 py-1.5 rounded-lg bg-[#1F7A52] hover:bg-[#176141] text-white text-[12.5px] font-semibold cursor-pointer"
                              >
                                Approve
                              </button>
                              <button
                                onClick={() => setRejectModalId(bk.id)}
                                className="px-3 py-1.5 rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-50 text-[12.5px] font-semibold cursor-pointer"
                              >
                                Reject
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="bg-amber-50/70 rounded-xl border border-amber-200 p-4 flex items-start gap-3 text-[13.5px] text-amber-900">
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" />
                <div>
                  <strong>Live Demo Tip:</strong> Try adding a new item (like &quot;Diesel
                  Generator&quot; or &quot;Red Carpet Roll&quot;) in the{' '}
                  <strong>Catalog &amp; Items</strong> tab, then click{' '}
                  <strong>Back to Customer Site</strong> to see it live in the storefront!
                </div>
              </div>
            </>
          )}

          {/* BOOKINGS TABLE */}
          {tab === 'bookings' && (
            <div className="bg-white rounded-xl border border-[#D7E0E8] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#D7E0E8] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="text-[16px] font-bold text-[#14243A]">
                  All Bookings ({scopedBookings.length})
                </h2>
                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-[#5B6877] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search customer or #..."
                    className="w-full h-9 rounded-lg border border-[#D7E0E8] pl-9 pr-3 text-[13px]"
                  />
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead className="bg-[#F8FAFC] text-[#5B6877] text-[12px]">
                    <tr>
                      <th className="text-left px-5 py-3 font-semibold">Booking #</th>
                      <th className="text-left px-5 py-3 font-semibold">Customer</th>
                      <th className="text-left px-5 py-3 font-semibold">Branch</th>
                      <th className="text-left px-5 py-3 font-semibold">Dates</th>
                      <th className="text-left px-5 py-3 font-semibold">Status</th>
                      <th className="text-right px-5 py-3 font-semibold">Estimate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF2F6]">
                    {scopedBookings.map((bk) => (
                      <tr key={bk.id} className="hover:bg-[#F8FAFC]">
                        <td className="px-5 py-3 font-bold text-[#14243A] tabular-nums">
                          {bk.bookingNumber}
                        </td>
                        <td className="px-5 py-3 font-medium">{bk.customerName}</td>
                        <td className="px-5 py-3">
                          {LOCATIONS.find((l) => l.id === bk.locationId)?.name}
                        </td>
                        <td className="px-5 py-3 tabular-nums text-[#5B6877]">
                          {bk.displayFrom} → {bk.displayTo}
                        </td>
                        <td className="px-5 py-3">
                          <StatusBadge status={bk.status} />
                        </td>
                        <td className="px-5 py-3 text-right font-semibold tabular-nums">
                          {formatCurrency(bk.estimatedTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* CALENDAR */}
          {tab === 'calendar' && (
            <div className="bg-white rounded-xl border border-[#D7E0E8] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#D7E0E8]">
                <h2 className="text-[16px] font-bold text-[#14243A]">
                  Availability Matrix —{' '}
                  {locationFilter === 'ALL'
                    ? 'Vijayawada'
                    : LOCATIONS.find((l) => l.id === locationFilter)?.name}
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead className="bg-[#F8FAFC] text-[#5B6877] text-[12px]">
                    <tr>
                      <th className="text-left px-5 py-3 font-semibold">Item</th>
                      {CALENDAR_DAYS.map((d) => (
                        <th key={d.date} className="text-center px-3 py-3 font-semibold tabular-nums">
                          {d.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF2F6]">
                    {items.slice(0, 8).map((item) => {
                      const targetLoc = locationFilter === 'ALL' ? 'loc-vja' : locationFilter;
                      return (
                        <tr key={item.id}>
                          <td className="px-5 py-3 font-semibold text-[#14243A] whitespace-nowrap">
                            {item.name}
                            <span className="ml-1.5 text-[11px] font-normal text-[#5B6877]">
                              ({UNIT_LABELS[item.unit].plural})
                            </span>
                          </td>
                          {CALENDAR_DAYS.map((d) => {
                            const startMs = new Date(`${d.date}T00:00:00`).getTime();
                            const endMs = startMs + 24 * 60 * 60 * 1000;
                            const res = computeItemAvailability(
                              targetLoc,
                              item.id,
                              inventory,
                              bookings,
                              startMs,
                              endMs
                            );
                            const low = res.available <= (item.unit === 'sqft' ? 400 : 5);
                            return (
                              <td key={d.date} className="px-2 py-2.5 text-center">
                                <div
                                  className={`rounded-lg px-2 py-1 border tabular-nums ${
                                    low
                                      ? 'bg-amber-50 border-amber-200 text-amber-800'
                                      : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                  }`}
                                >
                                  <div className="font-bold text-[12.5px]">{res.available}</div>
                                  <div className="text-[10px] opacity-80">of {res.onHand}</div>
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* BRANCH STOCK (editable inline!) */}
          {tab === 'inventory' && (
            <div className="bg-white rounded-xl border border-[#D7E0E8] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#D7E0E8]">
                <h2 className="text-[16px] font-bold text-[#14243A]">
                  Branch Stock Ledger (Editable)
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead className="bg-[#F8FAFC] text-[#5B6877] text-[12px]">
                    <tr>
                      <th className="text-left px-5 py-3 font-semibold">Branch</th>
                      <th className="text-left px-4 py-3 font-semibold">Item</th>
                      <th className="text-right px-4 py-3 font-semibold">On Hand</th>
                      <th className="text-right px-4 py-3 font-semibold">Maintenance</th>
                      <th className="text-right px-4 py-3 font-semibold">Admin Blocked</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF2F6]">
                    {scopedInventory.map((r) => {
                      const item = items.find((i) => i.id === r.itemId);
                      return (
                        <tr key={`${r.locationId}-${r.itemId}`} className="hover:bg-[#F8FAFC]">
                          <td className="px-5 py-2.5 font-medium">
                            {LOCATIONS.find((l) => l.id === r.locationId)?.name}
                          </td>
                          <td className="px-4 py-2.5">
                            {item?.name}{' '}
                            <span className="text-[11px] text-[#5B6877]">
                              ({item ? UNIT_LABELS[item.unit].plural : ''})
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <input
                              type="number"
                              min={0}
                              value={r.onHandQty}
                              onChange={(e) =>
                                onUpdateStock(
                                  r.locationId,
                                  r.itemId,
                                  Math.max(0, Number(e.target.value) || 0)
                                )
                              }
                              className="w-24 h-8 rounded-lg border border-[#D7E0E8] px-2 text-right font-bold text-[#14243A] tabular-nums"
                            />
                          </td>
                          <td className="px-4 py-2.5 text-right text-amber-700 font-semibold tabular-nums">
                            {r.maintenanceQty}
                          </td>
                          <td className="px-4 py-2.5 text-right text-[#5B6877] tabular-nums">
                            {r.adminBlockQty}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* MAINTENANCE */}
          {tab === 'maintenance' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {scopedMaintenance.map((m) => {
                const item = items.find((i) => i.id === m.itemId);
                return (
                  <div key={m.id} className="bg-white rounded-xl border border-[#D7E0E8] p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11.5px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                        {m.status.replace('_', ' ')}
                      </span>
                      <span className="text-[13px] font-bold text-[#14243A] tabular-nums">
                        {m.quantity} {item ? UNIT_LABELS[item.unit].plural : ''}
                      </span>
                    </div>
                    <h3 className="font-bold text-[#14243A]">
                      {item?.name || 'Item'} —{' '}
                      {LOCATIONS.find((l) => l.id === m.locationId)?.name}
                    </h3>
                    <p className="text-[13px] text-[#5B6877]">{m.description}</p>
                    <div className="pt-2 border-t border-[#EEF2F6] text-[12px] text-[#5B6877] flex justify-between">
                      <span>{m.reportedBy}</span>
                      <span>ETA: {m.expectedCompletion}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* LOCATIONS */}
          {tab === 'locations' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {LOCATIONS.map((loc) => (
                <div key={loc.id} className="bg-white rounded-xl border border-[#D7E0E8] p-5 space-y-2">
                  <span className="text-[11.5px] font-bold text-[#315F91] uppercase">
                    {loc.code} · {loc.badge}
                  </span>
                  <h3 className="text-[18px] font-bold text-[#14243A]">{loc.name}</h3>
                  <p className="text-[13px] text-[#5B6877]">{loc.address}</p>
                  <p className="text-[12.5px] text-[#4A5568]">{loc.hours}</p>
                </div>
              ))}
            </div>
          )}

          {/* AUDIT */}
          {tab === 'audit' && (
            <div className="bg-white rounded-xl border border-[#D7E0E8] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#D7E0E8]">
                <h2 className="text-[16px] font-bold text-[#14243A]">Audit Log</h2>
              </div>
              <div className="divide-y divide-[#EEF2F6]">
                {auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[13px]"
                  >
                    <div>
                      <span className="font-mono text-[11.5px] font-semibold px-2 py-0.5 rounded bg-[#F1F5F9] text-[#14243A] mr-2">
                        {log.action}
                      </span>
                      <span className="font-semibold text-[#14243A]">{log.entity}</span>
                      <p className="text-[#5B6877] mt-0.5">{log.details}</p>
                    </div>
                    <div className="text-[12px] text-[#5B6877] tabular-nums shrink-0 sm:text-right">
                      <div>{log.timestamp}</div>
                      <div>{log.actor}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Add Category Modal */}
      {showAddCat && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateCategory}
            className="bg-white rounded-2xl border border-[#D7E0E8] shadow-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[18px] font-bold text-[#14243A]">Add Rental Category</h3>
              <button
                type="button"
                onClick={() => setShowAddCat(false)}
                className="p-1 text-[#5B6877] hover:text-[#14243A] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-[12.5px] font-medium text-[#5B6877] mb-1">
                Category Name *
              </label>
              <input
                required
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="e.g., Generators & Power"
                className="w-full h-10 rounded-lg border border-[#D7E0E8] px-3 text-[13.5px]"
              />
            </div>
            <div>
              <label className="block text-[12.5px] font-medium text-[#5B6877] mb-1">
                Short Code
              </label>
              <input
                value={newCatCode}
                onChange={(e) => setNewCatCode(e.target.value)}
                placeholder="e.g., GEN"
                className="w-full h-10 rounded-lg border border-[#D7E0E8] px-3 text-[13.5px] uppercase"
              />
            </div>
            <div>
              <label className="block text-[12.5px] font-medium text-[#5B6877] mb-1">
                Description
              </label>
              <textarea
                rows={2}
                value={newCatDesc}
                onChange={(e) => setNewCatDesc(e.target.value)}
                placeholder="Brief summary shown to customers..."
                className="w-full rounded-lg border border-[#D7E0E8] p-2.5 text-[13.5px]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddCat(false)}
                className="px-4 py-2 rounded-lg border border-[#D7E0E8] text-[13px] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#14243A] hover:bg-[#1D3553] text-white text-[13px] font-semibold cursor-pointer"
              >
                Save Category
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Rental Item Modal */}
      {showAddItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateItem}
            className="bg-white rounded-2xl border border-[#D7E0E8] shadow-xl max-w-lg w-full p-6 space-y-4 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[18px] font-bold text-[#14243A]">Add New Rental Item</h3>
              <button
                type="button"
                onClick={() => setShowAddItem(false)}
                className="p-1 text-[#5B6877] hover:text-[#14243A] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[12px] font-medium text-[#5B6877] mb-1">
                  Item Name *
                </label>
                <input
                  required
                  value={newItemName}
                  onChange={(e) => setNewItemName(e.target.value)}
                  placeholder="e.g., Red Carpet Roll"
                  className="w-full h-10 rounded-lg border border-[#D7E0E8] px-3 text-[13.5px]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[#5B6877] mb-1">
                  Item Code
                </label>
                <input
                  value={newItemCode}
                  onChange={(e) => setNewItemCode(e.target.value)}
                  placeholder="e.g., DEC-05"
                  className="w-full h-10 rounded-lg border border-[#D7E0E8] px-3 text-[13.5px] uppercase"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[12px] font-medium text-[#5B6877] mb-1">
                  Category
                </label>
                <select
                  value={newItemCatId}
                  onChange={(e) => setNewItemCatId(e.target.value)}
                  className="w-full h-10 rounded-lg border border-[#D7E0E8] px-3 text-[13.5px]"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[#5B6877] mb-1">
                  Rental Unit
                </label>
                <select
                  value={newItemUnit}
                  onChange={(e) => setNewItemUnit(e.target.value as ItemUnit)}
                  className="w-full h-10 rounded-lg border border-[#D7E0E8] px-3 text-[13.5px]"
                >
                  <option value="pcs">Pieces (pcs)</option>
                  <option value="sets">Sets (sets)</option>
                  <option value="units">Units (units)</option>
                  <option value="sqft">Square Feet (sq.ft.)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[12px] font-medium text-[#5B6877] mb-1">
                  Daily Rate (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={newItemDaily}
                  onChange={(e) => setNewItemDaily(Number(e.target.value))}
                  className="w-full h-10 rounded-lg border border-[#D7E0E8] px-3 text-[13.5px] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[#5B6877] mb-1">
                  Hourly Rate (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={newItemHourly}
                  onChange={(e) => setNewItemHourly(Number(e.target.value))}
                  className="w-full h-10 rounded-lg border border-[#D7E0E8] px-3 text-[13.5px] tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[#5B6877] mb-1">
                Opening Stock per Branch ({UNIT_LABELS[newItemUnit].plural})
              </label>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <span className="text-[11px] text-[#5B6877]">Vijayawada</span>
                  <input
                    type="number"
                    min={0}
                    value={newItemStockVja}
                    onChange={(e) => setNewItemStockVja(Number(e.target.value))}
                    className="w-full h-9 rounded-lg border border-[#D7E0E8] px-2.5 text-[13px] tabular-nums"
                  />
                </div>
                <div>
                  <span className="text-[11px] text-[#5B6877]">Guntur</span>
                  <input
                    type="number"
                    min={0}
                    value={newItemStockGnt}
                    onChange={(e) => setNewItemStockGnt(Number(e.target.value))}
                    className="w-full h-9 rounded-lg border border-[#D7E0E8] px-2.5 text-[13px] tabular-nums"
                  />
                </div>
                <div>
                  <span className="text-[11px] text-[#5B6877]">Hyderabad</span>
                  <input
                    type="number"
                    min={0}
                    value={newItemStockHyd}
                    onChange={(e) => setNewItemStockHyd(Number(e.target.value))}
                    className="w-full h-9 rounded-lg border border-[#D7E0E8] px-2.5 text-[13px] tabular-nums"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[#5B6877] mb-1">
                Description
              </label>
              <textarea
                rows={2}
                value={newItemDesc}
                onChange={(e) => setNewItemDesc(e.target.value)}
                placeholder="Material, dimensions, or setup details..."
                className="w-full rounded-lg border border-[#D7E0E8] p-2.5 text-[13.5px]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddItem(false)}
                className="px-4 py-2 rounded-lg border border-[#D7E0E8] text-[13px] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#14243A] hover:bg-[#1D3553] text-white text-[13px] font-semibold cursor-pointer"
              >
                Publish Item Live
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectModalId && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#D7E0E8] shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[18px] font-bold text-[#14243A] flex items-center gap-2">
                <XCircle className="w-5 h-5 text-rose-600" />
                Reject Booking Request
              </h3>
              <button
                onClick={() => setRejectModalId(null)}
                className="p-1 text-[#5B6877] hover:text-[#14243A] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-[13.5px] text-[#5B6877]">
              A reason is required and releases the temporary inventory hold.
            </p>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g., Conflicting wedding setup during requested hours..."
              className="w-full rounded-xl border border-[#D7E0E8] p-3 text-[13.5px]"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setRejectModalId(null)}
                className="px-4 py-2 rounded-lg border border-[#D7E0E8] text-[13px] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmReject}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[13px] font-semibold cursor-pointer"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
