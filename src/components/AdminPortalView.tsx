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
  PanelsTopLeft,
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
  MaintenanceTask,
} from '../types';
import { businessDate, Business, BusinessContext, loadBusiness } from '../business';
import { WebsiteEditor, RecordEditor, EditorTarget } from './BusinessEditors';
import { computeItemAvailability, formatCurrency, UNIT_LABELS } from '../utils/availability';
import { Logo } from './Logo';
import { StatusBadge } from './StatusBadge';
import { ItemMedia } from './ItemMedia';

interface AdminPortalViewProps {
  bookings: Booking[];
  maintenance: MaintenanceTask[];
  auditLogs: AuditLogEntry[];
  onApprove: (bookingId: string) => void;
  onReject: (bookingId: string, reason: string) => void;
  onExitAdmin: (fresh?: Business) => void;
}


export function AdminPortalView(props: AdminPortalViewProps) {
  const [saved, setSaved] = useState<Business>();
  const [draft, setDraft] = useState<Business>();
  const [published, setPublished] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dirty = saved !== draft;

  React.useEffect(() => {
    let live = true;
    loadBusiness(true).then(data => {
      if (live) { setDraft(data); setSaved(data); }
    }).catch(err => { if (live) setError(err.message); });
    return () => { live = false; };
  }, []);

  React.useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function publish() {
    if (!draft || busy) return;
    if (document.querySelector('.editor input[type=file]:disabled')) {
      setError('Wait for the photo to finish processing.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const next = await loadBusiness(true, draft);
      setPublished(true);
      setSaved(next);
      setDraft(next);
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  async function exit() {
    if (dirty && !confirm('Leave without publishing your changes?')) return;
    setBusy(true);
    try { props.onExitAdmin(await loadBusiness()); }
    catch (err) { setError((err as Error).message); setBusy(false); }
  }

  if (!draft || !saved) return <div className="p-10 text-center">
    {error || 'Opening staff portal...'}
    <button className="block mx-auto underline mt-4" onClick={() => props.onExitAdmin()}>Back to site</button>
  </div>;

  return <BusinessContext.Provider value={draft}>
    <div ref={node => { if (node) node.inert = busy; }}>
      <Portal {...props} onExitAdmin={exit} data={draft} change={value => { setDraft(value); setPublished(false); setError(''); }}
        banner={published && !error ? <div role="status" className="bg-emerald-50 text-emerald-900 text-sm py-3 px-6">
          Published to the website. <button className="underline ml-2" onClick={exit}>View website</button>
        </div> : (dirty || error) && <div className="publish">
          <span className={error ? 'text-red-700 mr-auto' : 'mr-auto'} role="status">{error || 'Unpublished changes'}</span>
          <button onClick={() => {
            if (confirm('Discard all unpublished changes?')) { setDraft(saved); setError(''); }
          }}>Discard</button>
          <button className="primary" onClick={publish}>{busy ? 'Saving...' : 'Publish changes'}</button>
        </div>}/>
    </div>
  </BusinessContext.Provider>;
}

function Portal({ bookings, maintenance, auditLogs, onApprove, onReject, onExitAdmin, data, change, banner }:
  Omit<AdminPortalViewProps, 'onExitAdmin'> & {
    onExitAdmin: () => void; data: Business; change: (draft: Business) => void; banner: React.ReactNode;
  }) {
  const { categories, items, inventory, locations: LOCATIONS } = data;
  const [target, setTarget] = useState<EditorTarget>();
  const [calendarStart, setCalendarStart] = useState(() => businessDate());
  const calendarDays = useMemo(() => Array.from({length: 6}, (_, i) => {
    const day = new Date(calendarStart + 'T00:00:00Z');
    day.setUTCDate(day.getUTCDate() + i);
    return { date: day.toISOString().slice(0,10), label: day.toLocaleDateString('en-IN', { day:'numeric', month:'short', timeZone:'UTC' }) };
  }), [calendarStart]);
  const [tab, setTab] = useState<AdminTab>('catalog');
  const [locationFilter, setLocationFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [rejectModalId, setRejectModalId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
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
    { id: 'website', label: 'Website', icon: PanelsTopLeft },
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

  return (
    <div className="staff min-h-screen flex bg-[#f7f8f5] text-[#202B36]">
      <aside className="hidden lg:flex w-64 shrink-0 bg-[#173E34] text-white flex-col justify-between p-4 sticky top-0 h-screen">
        <div>
          <div className="px-2 py-3 mb-4 border-b border-white/10">
            <Logo compact dark />
            <span className="inline-block mt-2.5 text-[12px] font-semibold uppercase tracking-[0.16em] text-amber-300/90 bg-white/10 px-2 py-0.5 rounded">
              Admin Console
            </span>
          </div>
          <nav className="space-y-1">
            {navItems.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => { setTab(item.id); window.scrollTo(0,0); }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-[14px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#235945] text-white shadow-sm'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <item.icon className="w-4 h-4" />
                    {item.label}
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 text-[12px] font-semibold tabular-nums">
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
        <header className="sticky top-0 z-30 bg-white border-b border-[#DDE3DC] px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={onExitAdmin}
              className="lg:hidden inline-flex items-center gap-1 text-[13px] font-medium text-[#173E34] border border-[#DDE3DC] px-2.5 py-1.5 rounded-lg"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Site
            </button>
            <h1 className="text-[18px] sm:text-[20px] font-semibold text-[#173E34]">
              {navItems.find((n) => n.id === tab)?.label}
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <select
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              className="h-9 rounded-lg border border-[#DDE3DC] bg-[#F7F9F5] px-3 text-[13px] font-semibold text-[#173E34]"
            >
              <option value="ALL">All locations ({LOCATIONS.length})</option>
              {LOCATIONS.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({l.code})
                </option>
              ))}
            </select>
            <div className="hidden sm:flex items-center gap-2 text-[13px] text-[#5B6A62] pl-2 border-l border-[#DDE3DC]">
              <span className="w-7 h-7 rounded-full bg-[#173E34] text-white font-semibold text-[12px] flex items-center justify-center">
                SA
              </span>
              <span className="font-medium text-[#173E34]">Super Admin</span>
            </div>
          </div>
        </header>

        <div className="lg:hidden flex overflow-x-auto gap-1.5 px-4 py-2 bg-white border-b border-[#DDE3DC]">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-[13px] font-medium ${
                tab === item.id ? 'bg-[#173E34] text-white' : 'bg-[#F3F6F1] text-[#5B6A62]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {banner}
        <main className="p-4 sm:p-8 space-y-6 w-full">
          {tab === 'website' && <WebsiteEditor profile={data.profile} change={profile => change({...data,profile})}/>}
          {/* LIVE CATALOG & ITEM MANAGER */}
          {tab === 'catalog' && (
            <div className="space-y-6">
              <div className="bg-white rounded-xl border border-[#DDE3DC] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-[17px] font-semibold text-[#173E34]">
                    Rental catalog
                  </h2>
                  <p className="text-[13px] text-[#5B6A62] mt-0.5">
                    Edit categories, prices and photos. Publish changes to update the website.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5 shrink-0">
                  <button
                    onClick={() => setTarget({kind:'categories'})}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#173E34] text-[#173E34] hover:bg-[#173E34]/5 px-3.5 py-2 text-[13px] font-semibold cursor-pointer"
                  >
                    <FolderPlus className="w-4 h-4" />
                    Add Category
                  </button>
                  <button
                    onClick={() => setTarget({kind:'items'})}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#173E34] hover:bg-[#235945] text-white px-4 py-2 text-[13px] font-semibold cursor-pointer"
                  >
                    <PackagePlus className="w-4 h-4" />
                    Add Rental Item
                  </button>
                </div>
              </div>

              {/* Categories Bar */}
              <div className="bg-white rounded-xl border border-[#DDE3DC] p-5">
                <h3 className="text-[14px] font-semibold text-[#173E34] mb-3">
                  Categories ({categories.length})
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                  {categories.map((cat) => (
                    <div
                      key={cat.id}
                      className={`rounded-xl border p-3.5 flex items-center justify-between gap-3 ${
                        cat.active
                          ? 'bg-[#F7F9F5] border-[#DDE3DC]'
                          : 'bg-slate-50 border-dashed border-slate-300 opacity-70'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-lg overflow-hidden border border-[#DDE3DC] shrink-0">
                          <ItemMedia src={cat.image} alt={cat.name} categoryId={cat.id} iconSize={18} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[14px] font-semibold text-[#173E34] truncate">
                            {cat.name}
                          </div>
                          <div className="text-[12px] text-[#5B6A62] tabular-nums">
                            {cat.code} · {items.filter((i) => i.categoryId === cat.id).length} items
                          </div>
                        </div>
                      </div>
                      <button className="edit-link ml-auto" aria-label={'Edit ' + cat.name} onClick={() => setTarget({kind:'categories',id:cat.id})}>Edit</button>
                      <button onClick={() => change({...data, categories: categories.map(c => c.id === cat.id ? {...c,active:!c.active} : c)})}
                        className="text-[#173E34] cursor-pointer shrink-0"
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
              <div className="bg-white rounded-xl border border-[#DDE3DC] overflow-hidden">
                <div className="px-5 py-4 border-b border-[#DDE3DC] flex items-center justify-between">
                  <h3 className="text-[15px] font-semibold text-[#173E34]">
                    All Rental Items ({items.length})
                  </h3>
                  <span className="text-[12px] text-[#5B6A62]">
                    Hidden categories also hide their items
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-[13px]">
                    <thead className="bg-[#F7F9F5] text-[#5B6A62] text-[12px]">
                      <tr>
                        <th className="text-left px-5 py-3 font-semibold">Item</th>
                        <th className="text-left px-4 py-3 font-semibold">Category</th>
                        <th className="text-left px-4 py-3 font-semibold">Unit</th>
                        <th className="text-right px-4 py-3 font-semibold">Daily Rate</th>
                        <th className="text-right px-4 py-3 font-semibold">Hourly Rate</th>
                        <th className="text-center px-4 py-3 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDF1EB]">
                      {items.map((item) => {
                        const cat = categories.find((c) => c.id === item.categoryId);
                        return (
                          <tr
                            key={item.id}
                            className={`hover:bg-[#F7F9F5] ${!item.active ? 'opacity-60' : ''}`}
                          >
                            <td className="px-5 py-3">
                              <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-lg overflow-hidden border border-[#DDE3DC] shrink-0">
                                  <ItemMedia
                                    src={item.image}
                                    alt={item.name}
                                    categoryId={item.categoryId}
                                    iconSize={16}
                                  />
                                </div>
                                <div>
                                  <div className="font-semibold text-[#173E34]">{item.name}</div>
                                  <div className="text-[12px] text-[#5B6A62]">{item.code}</div>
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
                            <td className="px-4 py-3 text-right tabular-nums text-[#5B6A62]">
                              {formatCurrency(item.hourlyRate)}
                            </td>
                            <td className="px-4 py-3 text-center">
                              <button className="edit-link mr-3" aria-label={'Edit ' + item.name} onClick={() => setTarget({kind:'items',id:item.id})}>Edit</button>
                              <button onClick={() => change({...data, items: items.map(i => i.id === item.id ? {...i,active:!i.active} : i)})}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[12px] font-semibold cursor-pointer ${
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
                    className="bg-white rounded-xl border border-[#DDE3DC] p-5 flex items-start justify-between"
                  >
                    <div>
                      <p className="text-[13px] font-medium text-[#5B6A62]">{kpi.label}</p>
                      <p className="text-[30px] font-semibold text-[#173E34] mt-1 tabular-nums leading-none">
                        {kpi.val}
                      </p>
                      <p className="text-[12px] text-[#5B6A62] mt-2">{kpi.sub}</p>
                    </div>
                    <div className={`p-2.5 rounded-xl border ${kpi.accent}`}>
                      <kpi.icon className="w-5 h-5" />
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-white rounded-xl border border-[#DDE3DC] overflow-hidden">
                <div className="px-5 py-4 border-b border-[#DDE3DC] flex items-center justify-between">
                  <div>
                    <h2 className="text-[16px] font-semibold text-[#173E34]">Approval Work Queue</h2>
                    <p className="text-[13px] text-[#5B6A62]">
                      Review multi-item tent house booking requests.
                    </p>
                  </div>
                  <span className="text-[12px] font-semibold px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 tabular-nums">
                    {pendingApprovals.length} pending
                  </span>
                </div>
                {pendingApprovals.length === 0 ? (
                  <div className="p-8 text-center text-[14px] text-[#5B6A62]">
                    All caught up — no pending approvals.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-[14px]">
                      <thead className="bg-[#F7F9F5] text-[#5B6A62] text-[12px]">
                        <tr>
                          <th className="text-left px-5 py-3 font-semibold">Booking #</th>
                          <th className="text-left px-5 py-3 font-semibold">Customer</th>
                          <th className="text-left px-5 py-3 font-semibold">Branch</th>
                          <th className="text-left px-5 py-3 font-semibold">Window</th>
                          <th className="text-right px-5 py-3 font-semibold">Estimate</th>
                          <th className="text-right px-5 py-3 font-semibold">Decision</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EDF1EB]">
                        {pendingApprovals.map((bk) => (
                          <tr key={bk.id} className="hover:bg-[#F7F9F5]">
                            <td className="px-5 py-3.5 font-semibold text-[#173E34] tabular-nums">
                              {bk.bookingNumber}
                            </td>
                            <td className="px-5 py-3.5">
                              <div className="font-medium text-[#173E34]">{bk.customerName}</div>
                              <div className="text-[12px] text-[#5B6A62]">
                                {bk.items.length} line items · {bk.outboundMethod}
                              </div>
                            </td>
                            <td className="px-5 py-3.5">
                              {LOCATIONS.find((l) => l.id === bk.locationId)?.name}
                            </td>
                            <td className="px-5 py-3.5 tabular-nums text-[13px]">
                              {bk.displayFrom} → {bk.displayTo}
                            </td>
                            <td className="px-5 py-3.5 text-right font-semibold tabular-nums">
                              {formatCurrency(bk.estimatedTotal)}
                            </td>
                            <td className="px-5 py-3.5 text-right space-x-2 whitespace-nowrap">
                              <button
                                onClick={() => onApprove(bk.id)}
                                className="px-3 py-1.5 rounded-lg bg-[#1F7A52] hover:bg-[#176141] text-white text-[13px] font-semibold cursor-pointer"
                              >
                                Approve
                              </button>
                              <button
                                onClick={() => setRejectModalId(bk.id)}
                                className="px-3 py-1.5 rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-50 text-[13px] font-semibold cursor-pointer"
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

              <div className="bg-amber-50/70 rounded-xl border border-amber-200 p-4 flex items-start gap-3 text-[14px] text-amber-900">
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
            <div className="bg-white rounded-xl border border-[#DDE3DC] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#DDE3DC] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="text-[16px] font-semibold text-[#173E34]">
                  All Bookings ({scopedBookings.length})
                </h2>
                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-[#5B6A62] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search customer or #..."
                    className="w-full h-9 rounded-lg border border-[#DDE3DC] pl-9 pr-3 text-[13px]"
                  />
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead className="bg-[#F7F9F5] text-[#5B6A62] text-[12px]">
                    <tr>
                      <th className="text-left px-5 py-3 font-semibold">Booking #</th>
                      <th className="text-left px-5 py-3 font-semibold">Customer</th>
                      <th className="text-left px-5 py-3 font-semibold">Branch</th>
                      <th className="text-left px-5 py-3 font-semibold">Dates</th>
                      <th className="text-left px-5 py-3 font-semibold">Status</th>
                      <th className="text-right px-5 py-3 font-semibold">Estimate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1EB]">
                    {scopedBookings.map((bk) => (
                      <tr key={bk.id} className="hover:bg-[#F7F9F5]">
                        <td className="px-5 py-3 font-semibold text-[#173E34] tabular-nums">
                          {bk.bookingNumber}
                        </td>
                        <td className="px-5 py-3 font-medium">{bk.customerName}</td>
                        <td className="px-5 py-3">
                          {LOCATIONS.find((l) => l.id === bk.locationId)?.name}
                        </td>
                        <td className="px-5 py-3 tabular-nums text-[#5B6A62]">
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
            <div className="bg-white rounded-xl border border-[#DDE3DC] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#DDE3DC]">
                <h2 className="text-[16px] font-semibold text-[#173E34]">
                  Availability Matrix —{' '}
                  {locationFilter === 'ALL'
                    ? LOCATIONS[0].name
                    : LOCATIONS.find((l) => l.id === locationFilter)?.name}
                </h2>
                <label className="text-sm">Starting on <input type="date" className="border p-1 rounded-lg" value={calendarStart}
                  onChange={e => { if (e.target.value && e.target.validity.valid) setCalendarStart(e.target.value); }} /></label>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead className="bg-[#F7F9F5] text-[#5B6A62] text-[12px]">
                    <tr>
                      <th className="text-left px-5 py-3 font-semibold">Item</th>
                      {calendarDays.map((d) => (
                        <th key={d.date} className="text-center px-3 py-3 font-semibold tabular-nums">
                          {d.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1EB]">
                    {items.map((item) => {
                      const targetLoc = locationFilter === 'ALL' ? LOCATIONS[0].id : locationFilter;
                      return (
                        <tr key={item.id}>
                          <td className="px-5 py-3 font-semibold text-[#173E34] whitespace-nowrap">
                            {item.name}
                            <span className="ml-1.5 text-[12px] font-normal text-[#5B6A62]">
                              ({UNIT_LABELS[item.unit].plural})
                            </span>
                          </td>
                          {calendarDays.map((d) => {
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
                                  <div className="font-semibold text-[13px]">{res.available}</div>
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
            <div className="bg-white rounded-xl border border-[#DDE3DC] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#DDE3DC]">
                <h2 className="text-[16px] font-semibold text-[#173E34]">
                  Branch stock
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead className="bg-[#F7F9F5] text-[#5B6A62] text-[12px]">
                    <tr>
                      <th className="text-left px-5 py-3 font-semibold">Branch</th>
                      <th className="text-left px-4 py-3 font-semibold">Item</th>
                      <th className="text-right px-4 py-3 font-semibold">On Hand</th>
                      <th className="text-right px-4 py-3 font-semibold">Maintenance</th>
                      <th className="text-right px-4 py-3 font-semibold">Admin Blocked</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1EB]">
                    {scopedInventory.map((r) => {
                      const item = items.find((i) => i.id === r.itemId);
                      return (
                        <tr key={`${r.locationId}-${r.itemId}`} className="hover:bg-[#F7F9F5]">
                          <td className="px-5 py-2.5 font-medium">
                            {LOCATIONS.find((l) => l.id === r.locationId)?.name}
                          </td>
                          <td className="px-4 py-2.5">
                            {item?.name}{' '}
                            <span className="text-[12px] text-[#5B6A62]">
                              ({item ? UNIT_LABELS[item.unit].plural : ''})
                            </span>
                          </td>
                          {(['onHandQty','maintenanceQty','adminBlockQty'] as const).map(key => {
                            const label = { onHandQty:'Stock', maintenanceQty:'Maintenance', adminBlockQty:'Blocked' }[key];
                            return <td key={key} className="px-4 py-2.5 text-right">
                              <input type="number" min={0} step={1}
                                aria-label={label + ' at ' + LOCATIONS.find(l => l.id === r.locationId)?.name + ' for ' + item?.name}
                                value={r[key]}
                                onChange={e => change({...data, inventory: inventory.map(record => record === r ?
                                  {...record, [key]: Math.max(0, Math.floor(Number(e.target.value)))} : record)})}
                                className="w-24 h-8 rounded-lg border border-[#DDE3DC] px-2 text-right font-semibold text-[#173E34] tabular-nums"
                              />
                            </td>;
                          })}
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
                  <div key={m.id} className="bg-white rounded-xl border border-[#DDE3DC] p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                        {m.status.replace('_', ' ')}
                      </span>
                      <span className="text-[13px] font-semibold text-[#173E34] tabular-nums">
                        {m.quantity} {item ? UNIT_LABELS[item.unit].plural : ''}
                      </span>
                    </div>
                    <h3 className="font-semibold text-[#173E34]">
                      {item?.name || 'Item'} —{' '}
                      {LOCATIONS.find((l) => l.id === m.locationId)?.name}
                    </h3>
                    <p className="text-[13px] text-[#5B6A62]">{m.description}</p>
                    <div className="pt-2 border-t border-[#EDF1EB] text-[12px] text-[#5B6A62] flex justify-between">
                      <span>{m.reportedBy}</span>
                      <span>ETA: {m.expectedCompletion}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* LOCATIONS */}
          {tab === 'locations' && <>
            <button className="primary" onClick={() => setTarget({kind:'locations'})}>Add branch</button>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {LOCATIONS.map((loc) => (
                <div key={loc.id} className="bg-white rounded-xl border border-[#DDE3DC] p-5 space-y-2">
                  <span className="text-[12px] font-semibold text-[#315F91] uppercase">
                    {loc.code} · {loc.badge}
                  </span>
                  <h3 className="text-[18px] font-semibold text-[#173E34]">{loc.name}</h3>
                  <p className="text-[13px] text-[#5B6A62]">{loc.address}</p>
                  <p className="text-[13px] text-[#45544C]">{loc.hours}</p>
                  <p className="text-sm">{loc.phone}</p>
                  <p className="text-sm break-all">{loc.email}</p>
                  <div className="flex justify-between pt-2 text-sm">
                    <span>{loc.active ? 'Visible' : 'Hidden'}</span>
                    <button className="edit-link" aria-label={'Edit ' + loc.name} onClick={() => setTarget({kind:'locations',id:loc.id})}>Edit branch</button>
                  </div>
                </div>
              ))}
            </div>
          </>}

          {/* AUDIT */}
          {tab === 'audit' && (
            <div className="bg-white rounded-xl border border-[#DDE3DC] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#DDE3DC]">
                <h2 className="text-[16px] font-semibold text-[#173E34]">Audit Log</h2>
              </div>
              <div className="divide-y divide-[#EDF1EB]">
                {[...(data.history || []), ...auditLogs].map((log) => (
                  <div
                    key={log.id}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[13px]"
                  >
                    <div>
                      <span className="font-mono text-[12px] font-semibold px-2 py-0.5 rounded bg-[#EFF3ED] text-[#173E34] mr-2">
                        {log.action}
                      </span>
                      <span className="font-semibold text-[#173E34]">{log.entity}</span>
                      <p className="text-[#5B6A62] mt-0.5">{log.details}</p>
                    </div>
                    <div className="text-[12px] text-[#5B6A62] tabular-nums shrink-0 sm:text-right">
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

      {target && <RecordEditor target={target} data={data} close={() => setTarget(undefined)} apply={change}/>}
      {/* Reject Reason Modal */}
      {rejectModalId && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#DDE3DC] shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[18px] font-semibold text-[#173E34] flex items-center gap-2">
                <XCircle className="w-5 h-5 text-rose-600" />
                Reject Booking Request
              </h3>
              <button
                onClick={() => setRejectModalId(null)}
                className="p-1 text-[#5B6A62] hover:text-[#173E34] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-[14px] text-[#5B6A62]">
              A reason is required and releases the temporary inventory hold.
            </p>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g., Insufficient chairs for the requested dates..."
              className="w-full rounded-xl border border-[#DDE3DC] p-3 text-[14px]"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setRejectModalId(null)}
                className="px-4 py-2 rounded-lg border border-[#DDE3DC] text-[13px] font-medium cursor-pointer"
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
