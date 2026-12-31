import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  BellRing,
  Boxes,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  Database,
  Eye,
  EyeOff,
  FileText,
  FolderPlus,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  MapPin,
  PackagePlus,
  PanelsTopLeft,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  ToggleLeft,
  ToggleRight,
  UserPlus,
  Users,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import {
  AdminTab,
  AuditLogEntry,
  Booking,
  BookingStatus,
  LocationInventoryRecord,
  MaintenanceTask,
  StaffRole,
  StaffUser,
} from '../types';
import {
  ApiError,
  BookingTransitionAction,
  businessDate,
  Business,
  BusinessContext,
  changeStaffPassword,
  CreateMaintenancePayload,
  createStaffUser,
  CreateStaffUserPayload,
  InventoryAdjustPayload,
  InventoryTransferPayload,
  listStaffUsers,
  loadBusiness,
  loginStaff,
  logoutStaff,
} from '../business';
import { WebsiteEditor, RecordEditor, EditorTarget } from './BusinessEditors';
import { computeItemAvailability, formatCurrency, UNIT_LABELS } from '../utils/availability';
import { getBookingReturnAlert, ReturnAlertInfo } from '../utils/returnAlerts';
import { AdminNav, AdminNavItem } from './AdminNav';
import { Sheet } from './Sheet';
import { Logo } from './Logo';
import { StatusBadge } from './StatusBadge';
import { ItemMedia } from './ItemMedia';
import {
  BookingProgress,
  CopyRefButton,
  formatBookingDuration,
  FULFILMENT_STATUS_META,
  PAYMENT_STATUS_META,
} from './BookingProgress';
import { STATUS_META } from '../data/mockData';

const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  LOCATION_MANAGER: 'Branch Manager',
  OPERATIONS_STAFF: 'Operations Staff',
  MAINTENANCE_STAFF: 'Maintenance Staff',
};

const ADMIN_TABS: AdminTab[] = [
  'dashboard', 'bookings', 'inventory', 'catalog', 'calendar', 'maintenance', 'website', 'locations', 'staff', 'audit',
];
const SUPER_ADMIN_TABS: AdminTab[] = ['website', 'locations', 'staff'];
const isCompact = () => window.matchMedia('(max-width: 1023px)').matches;

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts.length >= 2 ? parts[0][0] + parts[1][0] : (parts[0] || 'SA').slice(0, 2)).toUpperCase();
}

interface AdminPortalViewProps {
  bookings: Booking[];
  maintenance: MaintenanceTask[];
  auditLogs: AuditLogEntry[];
  authRequired?: boolean;
  currentUser?: StaffUser | null;
  onAuthChange?: (user: StaffUser | null) => void;
  onApprove: (bookingId: string) => Promise<void> | void;
  onReject: (bookingId: string, reason: string) => Promise<void> | void;
  onCancel?: (bookingId: string, reason?: string) => Promise<void> | void;
  onTransitionBooking?: (
    bookingId: string,
    action: BookingTransitionAction,
    reason?: string
  ) => Promise<void> | void;
  onAdjustInventory?: (
    payload: InventoryAdjustPayload
  ) => Promise<{ updatedRows?: LocationInventoryRecord[]; revision?: number } | void>;
  onTransferInventory?: (
    payload: InventoryTransferPayload
  ) => Promise<{ updatedRows?: LocationInventoryRecord[]; revision?: number } | void>;
  onCreateMaintenance?: (
    payload: CreateMaintenancePayload
  ) => Promise<{ updatedRows?: LocationInventoryRecord[]; revision?: number } | void>;
  onUpdateMaintenance?: (
    id: string,
    status: MaintenanceTask['status']
  ) => Promise<{ updatedRows?: LocationInventoryRecord[]; revision?: number } | void>;
  onRefreshOps?: () => Promise<void> | void;
  onExitAdmin: (fresh?: Business) => void;
}

const ISSUE_TYPE_LABELS: Record<MaintenanceTask['issueType'], string> = {
  FRAME_DAMAGE: 'Frame Damage',
  FABRIC_STAIN: 'Fabric Stain',
  CLEANING: 'Cleaning',
  MISSING_PART: 'Missing Part',
};

function mergeInventoryRows(
  list: LocationInventoryRecord[],
  updates?: LocationInventoryRecord[]
): LocationInventoryRecord[] {
  if (!updates || updates.length === 0) return list;
  const next = [...list];
  for (const row of updates) {
    const idx = next.findIndex((r) => r.locationId === row.locationId && r.itemId === row.itemId);
    if (idx >= 0) next[idx] = row;
    else next.push(row);
  }
  return next;
}

export function AdminPortalView(props: AdminPortalViewProps) {
  const { authRequired = false, currentUser = null, onAuthChange, onRefreshOps } = props;
  const [saved, setSaved] = useState<Business>();
  const [draft, setDraft] = useState<Business>();
  const [dirty, setDirty] = useState(false);
  const [published, setPublished] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [needsLogin, setNeedsLogin] = useState(authRequired && !currentUser);

  React.useEffect(() => {
    if (authRequired && !currentUser) {
      setNeedsLogin(true);
      setSaved(undefined);
      setDraft(undefined);
      setDirty(false);
      setError('');
      return;
    }
    let live = true;
    setNeedsLogin(false);
    setError('');
    loadBusiness(true)
      .then((data) => {
        if (live) {
          setDraft(data);
          setSaved(data);
          setDirty(false);
          if (data.user && !currentUser) onAuthChange?.(data.user);
        }
      })
      .catch((err) => {
        if (!live) return;
        if (err instanceof ApiError && err.status === 401) {
          setNeedsLogin(true);
          onAuthChange?.(null);
          return;
        }
        setError(err instanceof Error ? err.message : 'Could not open staff portal.');
      });
    return () => {
      live = false;
    };
  }, [authRequired, currentUser, onAuthChange]);

  const handleLoginSuccess = async (user: StaffUser) => {
    setError('');
    setNeedsLogin(false);
    onAuthChange?.(user);
  };

  const handleLogout = async () => {
    if (dirty && !confirm('Sign out and discard unpublished changes?')) return;
    setBusy(true);
    try {
      await logoutStaff();
    } catch {
      // Clear client state even if cookie already expired
    } finally {
      setSaved(undefined);
      setDraft(undefined);
      setDirty(false);
      setPublished(false);
      setError('');
      setBusy(false);
      setNeedsLogin(true);
      onAuthChange?.(null);
    }
  };

  React.useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // On phones the confirmation floats over the page, so it clears itself.
  React.useEffect(() => {
    if (!published || !isCompact()) return;
    const timer = setTimeout(() => setPublished(false), 6000);
    return () => clearTimeout(timer);
  }, [published]);

  // Let the page shrink above the on-screen keyboard, so a form's buttons are never hidden behind it.
  React.useEffect(() => {
    const viewport = document.querySelector<HTMLMetaElement>('meta[name=viewport]');
    if (!viewport) return;
    const original = viewport.content;
    viewport.content = original + ', interactive-widget=resizes-content';
    return () => {
      viewport.content = original;
    };
  }, []);

  const applyServerInventoryUpdate = (
    updatedRows?: LocationInventoryRecord[],
    revision?: number
  ) => {
    if (!updatedRows?.length && revision === undefined) return;
    setSaved((prev) =>
      prev
        ? {
            ...prev,
            revision: revision ?? prev.revision,
            inventory: mergeInventoryRows(prev.inventory, updatedRows),
          }
        : prev
    );
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        revision: revision ?? prev.revision,
        inventory: mergeInventoryRows(prev.inventory, updatedRows),
      };
    });
  };

  const refreshFromServer = async () => {
    const fresh = await loadBusiness(true);
    setSaved(fresh);
    setDraft(fresh);
    setDirty(false);
    setError('');
  };

  async function publish() {
    if (!draft || busy) return;
    if (document.querySelector('.editor input[type=file]:disabled')) {
      setError('Wait for the photo to finish processing.');
      return;
    }
    const invalidRow = draft.inventory.find(
      (r) =>
        !Number.isInteger(r.onHandQty) ||
        r.onHandQty < 0 ||
        !Number.isInteger(r.maintenanceQty) ||
        r.maintenanceQty < 0 ||
        !Number.isInteger(r.adminBlockQty) ||
        r.adminBlockQty < 0 ||
        r.maintenanceQty + r.adminBlockQty > r.onHandQty
    );
    if (invalidRow) {
      const branch = draft.locations.find((l) => l.id === invalidRow.locationId)?.name || 'Branch';
      const item = draft.items.find((i) => i.id === invalidRow.itemId)?.name || 'Item';
      setError(
        `Fix stock for ${item} at ${branch}: quantities must be non-negative whole numbers and Maintenance + Blocked cannot exceed On Hand.`
      );
      return;
    }

    setBusy(true);
    setError('');
    try {
      const nextRaw = await loadBusiness(true, draft);
      const next = { ...nextRaw, storage: nextRaw.storage ?? saved?.storage };
      setPublished(true);
      setSaved(next);
      setDraft(next);
      setDirty(false);
      await props.onRefreshOps?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function exit() {
    if (dirty && !confirm('Leave without publishing your changes?')) return;
    setBusy(true);
    try {
      props.onExitAdmin(await loadBusiness());
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  if (needsLogin || (authRequired && !currentUser)) {
    return (
      <StaffLoginScreen
        onSuccess={handleLoginSuccess}
        onBack={() => props.onExitAdmin()}
      />
    );
  }

  if (!draft || !saved) {
    return (
      <div className="min-h-screen bg-[#FBF9F4] flex flex-col items-center justify-center p-10 text-center text-[#173E34]">
        <p className="text-[15px] font-medium">{error || 'Opening staff portal...'}</p>
        <button className="mt-4 underline text-[14px] cursor-pointer" onClick={() => props.onExitAdmin()}>
          Back to site
        </button>
      </div>
    );
  }

  const draftSummary = (() => {
    if (!dirty) return '';
    const parts: string[] = [];
    const addedCats = draft.categories.length - saved.categories.length;
    const addedItems = draft.items.length - saved.items.length;
    const addedLocs = draft.locations.length - saved.locations.length;
    if (addedCats > 0) parts.push(`${addedCats} new ${addedCats === 1 ? 'category' : 'categories'}`);
    if (addedItems > 0) parts.push(`${addedItems} new ${addedItems === 1 ? 'item' : 'items'}`);
    if (addedLocs > 0) parts.push(`${addedLocs} new ${addedLocs === 1 ? 'branch' : 'branches'}`);
    return parts.length ? `Unpublished changes (${parts.join(', ')})` : 'Unpublished changes';
  })();

  return (
    <BusinessContext.Provider value={draft}>
      <div ref={(node) => { if (node) node.inert = busy; }}>
        <Portal
          {...props}
          authRequired={authRequired}
          currentUser={currentUser}
          onLogout={handleLogout}
          onExitAdmin={exit}
          data={draft}
          saved={saved}
          dirty={dirty}
          change={(value) => {
            setDraft(value);
            setDirty(true);
            setPublished(false);
            setError('');
          }}
          applyServerInventoryUpdate={applyServerInventoryUpdate}
          refreshFromServer={refreshFromServer}
          banner={
            published && !error ? (
              <div
                role="status"
                data-testid="published-banner"
                className="staff-toast bg-emerald-50 text-emerald-900 border-b border-emerald-200 text-sm py-3 px-4 lg:px-6 flex items-center justify-between gap-3"
              >
                <span className="flex items-center gap-2 font-medium">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                  Published to {saved.storage === 'postgres' ? 'Supabase' : 'the website'}.
                </span>
                <button className="underline font-semibold cursor-pointer" onClick={exit}>
                  View website
                </button>
              </div>
            ) : (
              (dirty || error) && (
                <div className="publish" data-testid="publish-banner">
                  <span className={error ? 'text-red-700 font-medium mr-auto' : 'font-medium text-[#173E34] mr-auto'} role="status">
                    {error || draftSummary}
                  </span>
                  <button
                    className="secondary"
                    onClick={() => {
                      if (confirm('Discard all unpublished changes?')) {
                        setDraft(saved);
                        setDirty(false);
                        setError('');
                      }
                    }}
                  >
                    Discard
                  </button>
                  <button className="primary" data-testid="publish-changes-btn" onClick={publish}>
                    {busy ? 'Saving...' : 'Publish changes'}
                  </button>
                </div>
              )
            )
          }
        />
      </div>
    </BusinessContext.Provider>
  );
}

function Portal({
  bookings,
  maintenance,
  auditLogs,
  authRequired = false,
  currentUser = null,
  onLogout,
  onApprove,
  onReject,
  onCancel,
  onTransitionBooking,
  onAdjustInventory,
  onTransferInventory,
  onCreateMaintenance,
  onUpdateMaintenance,
  onRefreshOps,
  onExitAdmin,
  data,
  saved,
  dirty,
  change,
  applyServerInventoryUpdate,
  refreshFromServer,
  banner,
}: Omit<AdminPortalViewProps, 'onExitAdmin'> & {
  onLogout: () => Promise<void>;
  onExitAdmin: () => void;
  data: Business;
  saved: Business;
  dirty: boolean;
  change: (draft: Business) => void;
  applyServerInventoryUpdate: (rows?: LocationInventoryRecord[], revision?: number) => void;
  refreshFromServer: () => Promise<void>;
  banner: React.ReactNode;
}) {
  const { categories, items, inventory, locations: LOCATIONS } = data;
  const isPostgres = saved.storage === 'postgres';
  const isSuperAdmin = !authRequired || currentUser?.role === 'SUPER_ADMIN';
  const assignedLocationId = !isSuperAdmin ? currentUser?.locationId || null : null;

  const [target, setTarget] = useState<EditorTarget>();
  const [calendarStart, setCalendarStart] = useState(() => businessDate());
  const calendarDays = useMemo(
    () =>
      Array.from({ length: 6 }, (_, i) => {
        const day = new Date(calendarStart + 'T00:00:00Z');
        day.setUTCDate(day.getUTCDate() + i);
        return {
          date: day.toISOString().slice(0, 10),
          label: day.toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
            timeZone: 'UTC',
          }),
        };
      }),
    [calendarStart]
  );

  // The section lives in the address (/admin#bookings), so a reload or the phone's back button keeps your place.
  const tabFromUrl = () =>
    ADMIN_TABS.find(
      (id) =>
        window.location.hash === `#${id}` &&
        (isSuperAdmin || !SUPER_ADMIN_TABS.includes(id)) &&
        (id !== 'staff' || isPostgres)
    );
  const homeTab: AdminTab = isSuperAdmin && !isCompact() ? 'catalog' : 'dashboard';
  const [tab, setTab] = useState<AdminTab>(() => tabFromUrl() || homeTab);
  const [catalogPane, setCatalogPane] = useState<'items' | 'categories'>('items');
  const openTab = (next: AdminTab) => {
    if (next !== tab) window.history.pushState(null, '', `/admin#${next}`);
    setTab(next);
    setActionError('');
    setActionNotice('');
    window.scrollTo({ top: 0, behavior: 'instant' });
  };
  React.useEffect(() => {
    const onHistory = () => {
      if (window.location.pathname === '/admin') setTab(tabFromUrl() || homeTab);
    };
    window.addEventListener('popstate', onHistory);
    return () => window.removeEventListener('popstate', onHistory);
  });
  const [locationFilter, setLocationFilterState] = useState<string>(assignedLocationId || 'ALL');
  const setLocationFilter = (next: string) => {
    setLocationFilterState(assignedLocationId || next);
  };
  React.useEffect(() => {
    if (assignedLocationId && locationFilter !== assignedLocationId) {
      setLocationFilterState(assignedLocationId);
    }
  }, [assignedLocationId, locationFilter]);

  const [searchQuery, setSearchQuery] = useState('');
  const [catalogCategoryFilter, setCatalogCategoryFilter] = useState<string>('ALL');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [inventoryCategoryFilter, setInventoryCategoryFilter] = useState<string>('ALL');
  const [inventorySearch, setInventorySearch] = useState('');
  const [bookingStatusFilter, setBookingStatusFilter] = useState<'ALL' | 'PENDING_APPROVAL' | 'RETURNS_DUE' | 'ACTIVE' | 'AWAITING_CUSTOMER_ACCEPTANCE' | 'COMPLETED' | 'CLOSED'>('ALL');
  const [detailBookingId, setDetailBookingId] = useState<string | null>(null);
  const [maintStatusFilter, setMaintStatusFilter] = useState<'ALL' | 'ACTIVE' | 'COMPLETED'>('ALL');
  const [auditActionFilter, setAuditActionFilter] = useState<string>('ALL');
  const [auditSearch, setAuditSearch] = useState('');

  const [actionError, setActionError] = useState<string>('');
  const [actionNotice, setActionNotice] = useState<string>('');
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);

  // Staff accounts state (Super Admin only)
  const [staffList, setStaffList] = useState<StaffUser[]>([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffError, setStaffError] = useState('');
  const [addStaffOpen, setAddStaffOpen] = useState(false);
  const [changePwdOpen, setChangePwdOpen] = useState(false);

  const loadStaff = React.useCallback(async () => {
    if (!isSuperAdmin || !isPostgres) return;
    setStaffLoading(true);
    setStaffError('');
    try {
      setStaffList(await listStaffUsers());
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'Unable to load staff accounts.');
    } finally {
      setStaffLoading(false);
    }
  }, [isSuperAdmin, isPostgres]);

  React.useEffect(() => {
    if (tab === 'staff') {
      void loadStaff();
    }
  }, [tab, loadStaff]);

  // Modals
  const [rejectModalId, setRejectModalId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState('');
  const [cancelModalBooking, setCancelModalBooking] = useState<Booking | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelModalError, setCancelModalError] = useState('');
  const [adjustTarget, setAdjustTarget] = useState<LocationInventoryRecord | null>(null);
  const [transferModal, setTransferModal] = useState<{ fromLocationId?: string; itemId?: string } | null>(null);
  const [maintModalOpen, setMaintModalOpen] = useState(false);

  const flashNotice = (msg: string) => {
    setActionError('');
    setActionNotice(msg);
  };
  React.useEffect(() => {
    if (!actionNotice || !isCompact()) return;
    const timer = setTimeout(() => setActionNotice(''), 5000);
    return () => clearTimeout(timer);
  }, [actionNotice]);

  const [syncing, setSyncing] = useState(false);
  const syncNow = async () => {
    setSyncing(true);
    try {
      await Promise.all([onRefreshOps?.(), dirty ? undefined : refreshFromServer()]);
      flashNotice('Synced latest data from Supabase.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to sync. Check your connection and try again.');
    } finally {
      setSyncing(false);
    }
  };

  // Per-branch rollups
  const branchStats = useMemo(() => {
    return LOCATIONS.map((loc) => {
      const rows = inventory.filter((r) => r.locationId === loc.id);
      const onHand = rows.reduce((s, r) => s + (Number.isFinite(r.onHandQty) ? r.onHandQty : 0), 0);
      const maint = rows.reduce((s, r) => s + (Number.isFinite(r.maintenanceQty) ? r.maintenanceQty : 0), 0);
      const blocked = rows.reduce((s, r) => s + (Number.isFinite(r.adminBlockQty) ? r.adminBlockQty : 0), 0);
      const available = Math.max(0, onHand - maint - blocked);
      const stockedItems = rows.filter((r) => r.onHandQty > 0).length;
      const pending = bookings.filter((b) => b.locationId === loc.id && b.status === 'PENDING_APPROVAL').length;
      const openMaint = maintenance.filter((m) => m.locationId === loc.id && m.status !== 'COMPLETED').length;
      return { loc, onHand, maint, blocked, available, stockedItems, pending, openMaint };
    });
  }, [LOCATIONS, inventory, bookings, maintenance]);

  const totalStats = useMemo(() => {
    return branchStats.reduce(
      (acc, b) => ({
        onHand: acc.onHand + b.onHand,
        maint: acc.maint + b.maint,
        blocked: acc.blocked + b.blocked,
        available: acc.available + b.available,
        pending: acc.pending + b.pending,
        openMaint: acc.openMaint + b.openMaint,
      }),
      { onHand: 0, maint: 0, blocked: 0, available: 0, pending: 0, openMaint: 0 }
    );
  }, [branchStats]);

  const scopedBookings = useMemo(
    () =>
      bookings.filter((b) => {
        if (locationFilter !== 'ALL' && b.locationId !== locationFilter) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          if (
            !b.bookingNumber.toLowerCase().includes(q) &&
            !b.customerName.toLowerCase().includes(q) &&
            !b.customerPhone.toLowerCase().includes(q)
          ) {
            return false;
          }
        }
        return true;
      }),
    [bookings, locationFilter, searchQuery]
  );

  const returnAlertByBookingId = useMemo(() => {
    const map = new Map<string, ReturnAlertInfo>();
    const nowMs = Date.now();
    for (const b of scopedBookings) {
      const alert = getBookingReturnAlert(b, nowMs, 2);
      if (alert) map.set(b.id, alert);
    }
    return map;
  }, [scopedBookings]);

  const returnAlertsList = useMemo(() => {
    return scopedBookings
      .map((booking) => {
        const alert = returnAlertByBookingId.get(booking.id);
        return alert ? { booking, alert } : null;
      })
      .filter((entry): entry is { booking: Booking; alert: ReturnAlertInfo } => entry !== null)
      .sort((a, b) => a.alert.sortRank - b.alert.sortRank || a.alert.diffDays - b.alert.diffDays);
  }, [scopedBookings, returnAlertByBookingId]);

  const overdueReturnsCount = useMemo(
    () => returnAlertsList.filter((e) => e.alert.severity === 'OVERDUE').length,
    [returnAlertsList]
  );

  const detailBooking = useMemo(
    () => bookings.find((b) => b.id === detailBookingId) || null,
    [bookings, detailBookingId]
  );

  const filteredBookings = useMemo(() => {
    return scopedBookings.filter((b) => {
      if (bookingStatusFilter === 'ALL') return true;
      if (bookingStatusFilter === 'RETURNS_DUE') return returnAlertByBookingId.has(b.id);
      if (bookingStatusFilter === 'ACTIVE') return ['APPROVED', 'CONFIRMED', 'IN_PROGRESS', 'RETURN_PENDING'].includes(b.status);
      if (bookingStatusFilter === 'CLOSED') return ['REJECTED', 'CANCELLED', 'EXPIRED'].includes(b.status);
      return b.status === (bookingStatusFilter as BookingStatus);
    });
  }, [scopedBookings, bookingStatusFilter, returnAlertByBookingId]);

  const scopedInventory = useMemo(() => {
    const q = inventorySearch.trim().toLowerCase();
    return inventory.filter((r) => {
      if (locationFilter !== 'ALL' && r.locationId !== locationFilter) return false;
      const item = items.find((i) => i.id === r.itemId);
      if (!item) return false;
      if (inventoryCategoryFilter !== 'ALL' && item.categoryId !== inventoryCategoryFilter) return false;
      if (q) {
        return item.name.toLowerCase().includes(q) || item.code.toLowerCase().includes(q);
      }
      return true;
    });
  }, [inventory, items, locationFilter, inventoryCategoryFilter, inventorySearch]);

  const filteredCatalogItems = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return items.filter((item) => {
      if (catalogCategoryFilter !== 'ALL' && item.categoryId !== catalogCategoryFilter) return false;
      if (q) {
        return item.name.toLowerCase().includes(q) || item.code.toLowerCase().includes(q);
      }
      return true;
    });
  }, [items, catalogCategoryFilter, catalogSearch]);

  const scopedMaintenance = useMemo(
    () =>
      maintenance.filter((m) => {
        if (locationFilter !== 'ALL' && m.locationId !== locationFilter) return false;
        if (maintStatusFilter === 'ACTIVE' && m.status === 'COMPLETED') return false;
        if (maintStatusFilter === 'COMPLETED' && m.status !== 'COMPLETED') return false;
        return true;
      }),
    [maintenance, locationFilter, maintStatusFilter]
  );

  const openMaintCount = useMemo(
    () =>
      maintenance.filter(
        (m) => (locationFilter === 'ALL' || m.locationId === locationFilter) && m.status !== 'COMPLETED'
      ).length,
    [maintenance, locationFilter]
  );

  const pendingApprovals = scopedBookings.filter((b) => b.status === 'PENDING_APPROVAL');
  const activeConfirmed = scopedBookings.filter((b) =>
    ['APPROVED', 'CONFIRMED', 'IN_PROGRESS'].includes(b.status)
  ).length;

  // Audit logs: in Postgres mode, audit_logs already includes WEBSITE_PUBLISHED (avoid duplicates with data.history)
  const combinedAuditLogs = useMemo(() => {
    const base = isPostgres ? auditLogs : [...(data.history || []), ...auditLogs];
    const seen = new Set<string>();
    return base.filter((log) => {
      if (seen.has(log.id)) return false;
      seen.add(log.id);
      return true;
    });
  }, [isPostgres, auditLogs, data.history]);

  const auditActions = useMemo(() => {
    return Array.from(new Set(combinedAuditLogs.map((l) => l.action))).sort();
  }, [combinedAuditLogs]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return combinedAuditLogs.filter((log) => {
      if (locationFilter !== 'ALL' && log.locationId !== locationFilter && log.locationId !== 'ALL') {
        return false;
      }
      if (auditActionFilter !== 'ALL' && log.action !== auditActionFilter) return false;
      if (q) {
        return (
          log.action.toLowerCase().includes(q) ||
          log.entity.toLowerCase().includes(q) ||
          log.details.toLowerCase().includes(q) ||
          log.actor.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [combinedAuditLogs, locationFilter, auditActionFilter, auditSearch]);

  const navItems: AdminNavItem[] = [
    ...(isSuperAdmin ? [{ id: 'website' as AdminTab, label: 'Website', icon: PanelsTopLeft }] : []),
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'catalog', label: 'Catalog & Items', short: 'Catalog', icon: PackagePlus, badge: items.filter((i) => i.active).length },
    { id: 'bookings', label: 'Bookings', icon: ClipboardList, badge: pendingApprovals.length + returnAlertsList.length },
    { id: 'calendar', label: 'Availability Calendar', short: 'Calendar', icon: CalendarDays },
    { id: 'inventory', label: 'Branch Stock', short: 'Stock', icon: Boxes },
    { id: 'maintenance', label: 'Maintenance', icon: Wrench, badge: openMaintCount },
    ...(isSuperAdmin ? [{ id: 'locations' as AdminTab, label: 'Locations', icon: MapPin }] : []),
    ...(isSuperAdmin && isPostgres ? [{ id: 'staff' as AdminTab, label: 'Staff Accounts', short: 'Staff', icon: Users }] : []),
    { id: 'audit', label: 'Audit Log', icon: FileText },
  ];

  const runBookingAction = async (key: string, fn: () => Promise<void> | void, successMsg: string) => {
    setBusyActionKey(key);
    setActionError('');
    try {
      await fn();
      flashNotice(successMsg);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update booking.');
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectModalId) return;
    const trimmed = rejectReason.trim();
    if (!trimmed) {
      setRejectError('Enter a rejection reason before confirming.');
      return;
    }
    const id = rejectModalId;
    await runBookingAction(
      `reject-${id}`,
      () => onReject(id, trimmed),
      'Booking request rejected and inventory hold released.'
    );
    setRejectModalId(null);
    setRejectReason('');
    setRejectError('');
  };

  const handleConfirmCancel = async () => {
    if (!cancelModalBooking || !onCancel) return;
    const trimmed = cancelReason.trim();
    if (!trimmed) {
      setCancelModalError('Enter a cancellation reason for the audit log.');
      return;
    }
    const target = cancelModalBooking;
    setCancelModalError('');
    await runBookingAction(
      `cancel-${target.id}`,
      () => onCancel(target.id, trimmed),
      `Cancelled ${target.bookingNumber} and released reserved stock.`
    );
    setCancelModalBooking(null);
    setCancelReason('');
  };

  const handleUpdateMaintStatus = async (task: MaintenanceTask, status: MaintenanceTask['status']) => {
    if (!onUpdateMaintenance) return;
    setBusyActionKey(`maint-${task.id}`);
    setActionError('');
    try {
      const res = await onUpdateMaintenance(task.id, status);
      if (res?.updatedRows || res?.revision !== undefined) {
        applyServerInventoryUpdate(res.updatedRows, res.revision);
      } else {
        await refreshFromServer();
      }
      flashNotice(
        status === 'COMPLETED'
          ? 'Marked repaired and released maintenance stock back to available.'
          : 'Maintenance status updated.'
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update maintenance task.');
    } finally {
      setBusyActionKey(null);
    }
  };

  const activeNav = navItems.find((n) => n.id === tab);
  const showBranchBar = tab !== 'website';
  const branchFilterApplies = !['website', 'locations', 'staff'].includes(tab);
  const showBranchCards = tab === 'dashboard' || tab === 'inventory';
  const activeLocName =
    locationFilter === 'ALL'
      ? `All Branches (${LOCATIONS.length})`
      : LOCATIONS.find((l) => l.id === locationFilter)?.name || 'Branch';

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
                  data-testid={`admin-nav-${item.id}`}
                  onClick={() => openTab(item.id)}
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

        <div className="space-y-2 pt-3 border-t border-white/10">
          {currentUser && (
            <div className="px-2 pb-1 text-[12px] text-slate-300 space-y-0.5">
              <div className="font-semibold text-white truncate" data-testid="staff-user-name">
                {currentUser.name}
              </div>
              <div className="text-[11px] text-amber-200/90" data-testid="staff-user-role">
                {STAFF_ROLE_LABELS[currentUser.role]}
                {currentUser.locationId
                  ? ` · ${LOCATIONS.find((l) => l.id === currentUser.locationId)?.name || currentUser.locationId}`
                  : ' · All branches'}
              </div>
            </div>
          )}
          {authRequired && currentUser && (
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-testid="open-change-password-btn"
                onClick={() => setChangePwdOpen(true)}
                className="flex items-center justify-center gap-1 px-2 py-2 rounded-lg text-[12px] font-medium text-slate-200 hover:bg-white/10 hover:text-white border border-white/10 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                Password
              </button>
              <button
                type="button"
                data-testid="staff-logout-btn"
                onClick={() => void onLogout()}
                className="flex items-center justify-center gap-1 px-2 py-2 rounded-lg text-[12px] font-medium text-rose-200 hover:bg-rose-500/20 hover:text-white border border-white/10 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </div>
          )}
          <button
            onClick={onExitAdmin}
            className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-[13px] font-medium text-slate-300 hover:bg-white/10 hover:text-white transition-colors cursor-pointer border border-white/10"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Customer Site
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-white border-b border-[#DDE3DC] px-4 sm:px-8 h-14 lg:h-16 flex items-center justify-between gap-3 lg:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="text-[18px] sm:text-[20px] font-semibold text-[#173E34] truncate">
              <span className="lg:hidden">{activeNav?.short || activeNav?.label}</span>
              <span className="hidden lg:inline">{activeNav?.label}</span>
            </h1>
            <span
              data-testid="storage-status-badge"
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-semibold border shrink-0 ${
                isPostgres
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${isPostgres ? 'bg-emerald-500' : 'bg-slate-400'}`}
              />
              <Database className="w-3 h-3" />
              {isPostgres ? 'Connected to Supabase' : 'Local Demo Store'}
            </span>
          </div>
          <div className="flex items-center gap-2 lg:gap-3 shrink-0">
            {onRefreshOps && isPostgres && (
              <button
                type="button"
                aria-label="Sync live data"
                disabled={syncing}
                onClick={syncNow}
                className="lg:hidden w-10 h-10 inline-flex items-center justify-center rounded-lg text-[#173E34]"
              >
                <RefreshCw className={`w-[18px] h-[18px] ${syncing ? 'animate-spin' : ''}`} />
              </button>
            )}
            {assignedLocationId ? (
              <span className="inline-flex items-center gap-1.5 h-9 rounded-lg border border-[#DDE3DC] bg-[#F7F9F5] px-3 text-[13px] font-semibold text-[#173E34]">
                <MapPin className="w-3.5 h-3.5" />
                {LOCATIONS.find((l) => l.id === assignedLocationId)?.name || assignedLocationId}
              </span>
            ) : (
              <select
                aria-label="Filter by branch"
                data-testid="admin-location-select"
                value={locationFilter}
                onChange={(e) => setLocationFilter(e.target.value)}
                className={`${
                  branchFilterApplies ? '' : 'hidden lg:block'
                } h-10 lg:h-9 max-w-[10.5rem] lg:max-w-none rounded-lg border border-[#DDE3DC] bg-[#F7F9F5] px-2.5 lg:px-3 text-[13px] font-semibold text-[#173E34]`}
              >
                <option value="ALL">All branches</option>
                {LOCATIONS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.code})
                  </option>
                ))}
              </select>
            )}
            <div className="hidden sm:flex items-center gap-2 text-[13px] text-[#5B6A62] pl-2 border-l border-[#DDE3DC]">
              <span className="w-7 h-7 rounded-full bg-[#173E34] text-white font-semibold text-[12px] flex items-center justify-center">
                {getInitials(currentUser?.name || 'Super Admin')}
              </span>
              <div className="leading-tight">
                <div className="font-semibold text-[#173E34]">{currentUser?.name || 'Super Admin'}</div>
                <div className="text-[11px] text-[#5B6A62]">
                  {currentUser ? STAFF_ROLE_LABELS[currentUser.role] : 'Local Admin'}
                </div>
              </div>
            </div>
          </div>
        </header>

        {banner}

        <main className="p-4 sm:p-8 flex flex-col gap-4 sm:gap-6 w-full">
          {(actionError || actionNotice) && (
            <div
              role={actionError ? 'alert' : 'status'}
              data-testid={actionError ? 'admin-action-error' : 'admin-action-notice'}
              className={`staff-toast rounded-xl border px-4 py-3 text-[13px] flex items-center justify-between gap-3 ${
                actionError
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <span className="flex items-center gap-2 font-medium">
                {actionError ? (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
                )}
                {actionError || actionNotice}
              </span>
              <button
                aria-label="Dismiss message"
                onClick={() => {
                  setActionError('');
                  setActionNotice('');
                }}
                className="p-1 opacity-70 hover:opacity-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* BRANCH SELECTOR BAR */}
          {showBranchBar && tab !== 'staff' && (
            <div className={tab === 'dashboard' ? 'space-y-4 order-last lg:order-none' : 'space-y-4 hidden lg:block'}>
              <div className="hidden lg:flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Branch filter">
                  {!assignedLocationId && (
                    <button
                      role="tab"
                      aria-selected={locationFilter === 'ALL'}
                      data-testid="branch-tab-ALL"
                      onClick={() => setLocationFilter('ALL')}
                      className={`px-3.5 py-1.5 rounded-full text-[13px] font-semibold border transition-colors ${
                        locationFilter === 'ALL'
                          ? 'bg-[#173E34] text-white border-[#173E34]'
                          : 'bg-white text-[#45544C] border-[#DDE3DC] hover:border-[#173E34]/40'
                      }`}
                    >
                      All Branches ({LOCATIONS.length})
                    </button>
                  )}
                  {LOCATIONS.filter((l) => !assignedLocationId || l.id === assignedLocationId).map((loc) => {
                    const active = locationFilter === loc.id;
                    const stat = branchStats.find((b) => b.loc.id === loc.id);
                    return (
                      <button
                        key={loc.id}
                        role="tab"
                        aria-selected={active}
                        data-testid={`branch-tab-${loc.id}`}
                        onClick={() => setLocationFilter(loc.id)}
                        className={`px-3.5 py-1.5 rounded-full text-[13px] font-semibold border transition-colors inline-flex items-center gap-1.5 ${
                          active
                            ? 'bg-[#173E34] text-white border-[#173E34]'
                            : 'bg-white text-[#45544C] border-[#DDE3DC] hover:border-[#173E34]/40'
                        }`}
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        {loc.name}
                        {stat && stat.pending > 0 && (
                          <span
                            className={`px-1.5 py-0.5 rounded-full text-[11px] tabular-nums ${
                              active ? 'bg-amber-300 text-[#173E34]' : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {stat.pending}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {onRefreshOps && isPostgres && (
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={syncNow}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DDE3DC] bg-white text-[12px] font-semibold text-[#173E34] hover:bg-[#F7F9F5]"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                    Sync Live Data
                  </button>
                )}
              </div>

              {/* BRANCH OVERVIEW CARDS */}
              {showBranchCards && (
                <div className="branch-cards swipe grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
                  {!assignedLocationId && (
                    <button
                      type="button"
                      data-testid="branch-card-ALL"
                      onClick={() => setLocationFilter('ALL')}
                      className={`text-left rounded-xl border p-4 transition-all ${
                        locationFilter === 'ALL'
                          ? 'bg-[#173E34] text-white border-[#173E34] shadow-sm'
                          : 'bg-white text-[#173E34] border-[#DDE3DC] hover:border-[#173E34]/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-[11px] font-semibold uppercase tracking-wider ${locationFilter === 'ALL' ? 'text-amber-300' : 'text-[#5B6A62]'}`}>
                          Network Total
                        </span>
                        <span className={`text-[12px] font-semibold px-2 py-0.5 rounded-full tabular-nums ${locationFilter === 'ALL' ? 'bg-white/15 text-white' : 'bg-[#F3F6F1] text-[#173E34]'}`}>
                          {LOCATIONS.length} branches
                        </span>
                      </div>
                      <div className="mt-1 text-[17px] font-semibold">All Branches</div>
                      <div className={`mt-3 grid grid-cols-2 gap-2 text-[12px] tabular-nums ${locationFilter === 'ALL' ? 'text-slate-200' : 'text-[#5B6A62]'}`}>
                        <div>
                          <span className="block opacity-80">On Hand</span>
                          <strong className={`text-[15px] ${locationFilter === 'ALL' ? 'text-white' : 'text-[#173E34]'}`}>
                            {totalStats.onHand.toLocaleString('en-IN')}
                          </strong>
                        </div>
                        <div>
                          <span className="block opacity-80">Available</span>
                          <strong className={`text-[15px] ${locationFilter === 'ALL' ? 'text-emerald-300' : 'text-emerald-700'}`}>
                            {totalStats.available.toLocaleString('en-IN')}
                          </strong>
                        </div>
                        <div>
                          <span className="block opacity-80">Maint. / Blk</span>
                          <strong className={locationFilter === 'ALL' ? 'text-white' : 'text-[#173E34]'}>
                            {totalStats.maint.toLocaleString('en-IN')} / {totalStats.blocked.toLocaleString('en-IN')}
                          </strong>
                        </div>
                        <div>
                          <span className="block opacity-80">Pending Req.</span>
                          <strong className={totalStats.pending > 0 ? (locationFilter === 'ALL' ? 'text-amber-300' : 'text-amber-700') : ''}>
                            {totalStats.pending}
                          </strong>
                        </div>
                      </div>
                    </button>
                  )}

                  {branchStats.filter((stat) => !assignedLocationId || stat.loc.id === assignedLocationId).map((stat) => {
                    const active = locationFilter === stat.loc.id;
                    return (
                      <button
                        type="button"
                        key={stat.loc.id}
                        data-testid={`branch-card-${stat.loc.id}`}
                        onClick={() => setLocationFilter(stat.loc.id)}
                        className={`text-left rounded-xl border p-4 transition-all ${
                          active
                            ? 'bg-[#173E34] text-white border-[#173E34] shadow-sm'
                            : 'bg-white text-[#173E34] border-[#DDE3DC] hover:border-[#173E34]/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-[11px] font-semibold uppercase tracking-wider ${active ? 'text-amber-300' : 'text-[#315F91]'}`}>
                            {stat.loc.code} · {stat.loc.badge}
                          </span>
                          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full tabular-nums ${active ? 'bg-white/15 text-white' : 'bg-[#F3F6F1] text-[#5B6A62]'}`}>
                            {stat.stockedItems}/{items.length} items
                          </span>
                        </div>
                        <div className="mt-1 text-[17px] font-semibold">{stat.loc.name}</div>
                        <div className={`mt-3 grid grid-cols-2 gap-2 text-[12px] tabular-nums ${active ? 'text-slate-200' : 'text-[#5B6A62]'}`}>
                          <div>
                            <span className="block opacity-80">On Hand</span>
                            <strong className={`text-[15px] ${active ? 'text-white' : 'text-[#173E34]'}`}>
                              {stat.onHand.toLocaleString('en-IN')}
                            </strong>
                          </div>
                          <div>
                            <span className="block opacity-80">Available</span>
                            <strong className={`text-[15px] ${active ? 'text-emerald-300' : 'text-emerald-700'}`}>
                              {stat.available.toLocaleString('en-IN')}
                            </strong>
                          </div>
                          <div>
                            <span className="block opacity-80">Maint. / Blk</span>
                            <strong className={active ? 'text-white' : 'text-[#173E34]'}>
                              {stat.maint.toLocaleString('en-IN')} / {stat.blocked.toLocaleString('en-IN')}
                            </strong>
                          </div>
                          <div>
                            <span className="block opacity-80">Pending Req.</span>
                            <strong className={stat.pending > 0 ? (active ? 'text-amber-300' : 'text-amber-700') : ''}>
                              {stat.pending}
                            </strong>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'website' && (
            <WebsiteEditor profile={data.profile} change={(profile) => change({ ...data, profile })} />
          )}

          {/* LIVE CATALOG & ITEM MANAGER */}
          {tab === 'catalog' && (
            <div className="space-y-3 md:space-y-6">
              <div className="md:hidden grid grid-cols-2 rounded-xl border border-[#DDE3DC] bg-white p-1" role="group" aria-label="Show">
                {(['items', 'categories'] as const).map((pane) => (
                  <button
                    key={pane}
                    type="button"
                    aria-pressed={catalogPane === pane}
                    onClick={() => setCatalogPane(pane)}
                    className={`min-h-10 rounded-lg text-[14px] font-semibold ${
                      catalogPane === pane ? 'bg-[#173E34] text-white' : 'text-[#5B6A62]'
                    }`}
                  >
                    {pane === 'items' ? `Items (${items.length})` : `Categories (${categories.length})`}
                  </button>
                ))}
              </div>
              <div className="md:bg-white md:rounded-xl md:border border-[#DDE3DC] md:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="hidden md:block">
                  <h2 className="text-[17px] font-semibold text-[#173E34]">Rental catalog</h2>
                  <p className="text-[13px] text-[#5B6A62] mt-0.5">
                    Add single or multiple categories and items with opening stock across{' '}
                    {LOCATIONS.map((l) => l.name).join(', ')}. Publish changes to update {isPostgres ? 'Supabase' : 'the website'}.
                  </p>
                </div>
                {isSuperAdmin ? (
                  <div className="flex flex-wrap gap-2.5 shrink-0 max-md:w-full max-md:[&>button]:w-full max-md:[&>button]:min-h-12 max-md:[&>button]:justify-center">
                    <button
                      data-testid="add-category-btn"
                      onClick={() => setTarget({ kind: 'categories' })}
                      className={`${
                        catalogPane === 'items' ? 'hidden md:inline-flex' : 'inline-flex'
                      } items-center gap-1.5 rounded-lg border border-[#173E34] text-[#173E34] hover:bg-[#173E34]/5 px-3.5 py-2 text-[13px] font-semibold cursor-pointer`}
                    >
                      <FolderPlus className="w-4 h-4" />
                      Add Category
                    </button>
                    <button
                      data-testid="add-item-btn"
                      onClick={() => setTarget({ kind: 'items' })}
                      className={`${
                        catalogPane === 'items' ? 'inline-flex' : 'hidden md:inline-flex'
                      } items-center gap-1.5 rounded-lg bg-[#173E34] hover:bg-[#235945] text-white px-4 py-2 text-[13px] font-semibold cursor-pointer`}
                    >
                      <PackagePlus className="w-4 h-4" />
                      Add Rental Item
                    </button>
                  </div>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 border border-slate-200 text-[12px] font-semibold text-slate-700 shrink-0">
                    <Lock className="w-3.5 h-3.5" />
                    Read-only for branch staff
                  </span>
                )}
              </div>

              {/* Categories Bar */}
              <div
                className={`bg-white rounded-xl border border-[#DDE3DC] p-3 md:p-5 ${
                  catalogPane === 'items' ? 'hidden md:block' : ''
                }`}
              >
                <h3 className="hidden md:block text-[14px] font-semibold text-[#173E34] mb-3">
                  Categories ({categories.length})
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                  {categories.map((cat) => (
                    <div
                      key={cat.id}
                      data-testid={`catalog-category-${cat.code}`}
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
                            {cat.code} · {(() => {
                              const count = items.filter((i) => i.categoryId === cat.id).length;
                              return `${count} ${count === 1 ? 'item' : 'items'}`;
                            })()}
                          </div>
                        </div>
                      </div>
                      {isSuperAdmin && (
                        <>
                          <button
                            className="edit-link ml-auto"
                            aria-label={'Edit ' + cat.name}
                            onClick={() => setTarget({ kind: 'categories', id: cat.id })}
                          >
                            Edit
                          </button>
                          <button
                            onClick={() =>
                              change({
                                ...data,
                                categories: categories.map((c) =>
                                  c.id === cat.id ? { ...c, active: !c.active } : c
                                ),
                              })
                            }
                            className="toggle text-[#173E34] cursor-pointer shrink-0"
                            aria-label={`${cat.active ? 'Hide' : 'Show'} ${cat.name} on the website`}
                            title={cat.active ? 'Hide from storefront' : 'Show on storefront'}
                          >
                            {cat.active ? (
                              <ToggleRight className="w-7 h-7 text-[#1F7A52]" />
                            ) : (
                              <ToggleLeft className="w-7 h-7 text-slate-400" />
                            )}
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Items Table */}
              <div
                className={`panel bg-white rounded-xl border border-[#DDE3DC] overflow-hidden ${
                  catalogPane === 'categories' ? 'hidden md:block' : ''
                }`}
              >
                <div className="tools px-5 py-4 border-b border-[#DDE3DC] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="hidden md:block">
                    <h3 className="text-[15px] font-semibold text-[#173E34]">
                      All Rental Items ({filteredCatalogItems.length} of {items.length})
                    </h3>
                    <span className="text-[12px] text-[#5B6A62]">
                      Hidden categories also hide their items
                    </span>
                  </div>
                  <div className="tools-row flex flex-wrap gap-2">
                    <select
                      aria-label="Filter items by category"
                      value={catalogCategoryFilter}
                      onChange={(e) => setCatalogCategoryFilter(e.target.value)}
                      className="h-9 rounded-lg border border-[#DDE3DC] bg-[#F7F9F5] px-3 text-[13px] text-[#173E34]"
                    >
                      <option value="ALL">All categories</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <div className="search relative w-full sm:w-56">
                      <Search className="w-4 h-4 text-[#5B6A62] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        value={catalogSearch}
                        onChange={(e) => setCatalogSearch(e.target.value)}
                        placeholder="Search item or code..."
                        className="w-full h-9 rounded-lg border border-[#DDE3DC] pl-9 pr-3 text-[13px]"
                      />
                    </div>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="rows rows-catalog w-full text-[13px]">
                    <thead className="bg-[#F7F9F5] text-[#5B6A62] text-[12px]">
                      <tr>
                        <th className="text-left px-5 py-3 font-semibold">Item</th>
                        <th className="text-left px-4 py-3 font-semibold">Category</th>
                        <th className="text-left px-4 py-3 font-semibold">Unit</th>
                        <th className="text-left px-4 py-3 font-semibold">Branch Stock</th>
                        <th className="text-right px-4 py-3 font-semibold">Daily Rate</th>
                        <th className="text-right px-4 py-3 font-semibold">Hourly Rate</th>
                        <th className="text-center px-4 py-3 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDF1EB]">
                      {filteredCatalogItems.map((item) => {
                        const cat = categories.find((c) => c.id === item.categoryId);
                        return (
                          <tr
                            key={item.id}
                            data-testid={`catalog-item-${item.code}`}
                            className={`hover:bg-[#F7F9F5] ${!item.active ? 'opacity-60' : ''}`}
                          >
                            <td className="c-id px-5 py-3">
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
                                  <div className="text-[12px] text-[#5B6A62]">
                                    {item.code}
                                    <span className="lg:hidden"> · {cat?.name || 'Uncategorized'}</span>
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="skip px-4 py-3">{cat?.name || 'Uncategorized'}</td>
                            <td className="skip px-4 py-3 font-medium">
                              {UNIT_LABELS[item.unit].plural}
                            </td>
                            <td className="c-where px-4 py-3">
                              <div className="flex flex-wrap gap-1 tabular-nums text-[11px]">
                                {LOCATIONS.filter((l) => locationFilter === 'ALL' || l.id === locationFilter).map((l) => {
                                  const rec = inventory.find((r) => r.locationId === l.id && r.itemId === item.id);
                                  const avail = rec ? Math.max(0, rec.onHandQty - rec.maintenanceQty - rec.adminBlockQty) : 0;
                                  return (
                                    <span
                                      key={l.id}
                                      className="px-1.5 py-0.5 rounded bg-[#F3F6F1] border border-[#DDE3DC] text-[#173E34]"
                                      title={`${l.name}: ${avail} available of ${rec?.onHandQty ?? 0}`}
                                    >
                                      {l.code}: <strong>{avail}</strong>
                                    </span>
                                  );
                                })}
                              </div>
                            </td>
                            <td className="c-daily px-4 py-3 text-right font-semibold tabular-nums">
                              {formatCurrency(item.dailyRate)}
                            </td>
                            <td className="c-hourly px-4 py-3 text-right tabular-nums text-[#5B6A62]">
                              {formatCurrency(item.hourlyRate)}
                            </td>
                            <td className="c-act px-4 py-3 text-center whitespace-nowrap">
                              {isSuperAdmin ? (
                                <>
                                  <button
                                    className="edit-link mr-3"
                                    aria-label={'Edit ' + item.name}
                                    onClick={() => setTarget({ kind: 'items', id: item.id })}
                                  >
                                    Edit
                                  </button>
                                  <button
                                    onClick={() =>
                                      change({
                                        ...data,
                                        items: items.map((i) =>
                                          i.id === item.id ? { ...i, active: !i.active } : i
                                        ),
                                      })
                                    }
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[12px] font-semibold cursor-pointer ${
                                      item.active
                                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                        : 'bg-slate-100 text-slate-600 border border-slate-200'
                                    }`}
                                  >
                                    {item.active ? 'Active' : 'Hidden'}
                                  </button>
                                </>
                              ) : (
                                <span
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[12px] font-semibold ${
                                    item.active
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : 'bg-slate-100 text-slate-600 border border-slate-200'
                                  }`}
                                >
                                  {item.active ? 'Active' : 'Hidden'}
                                </span>
                              )}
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
              <div className="grid grid-cols-2 xl:grid-cols-5 gap-2.5 sm:gap-4">
                {[
                  {
                    label: 'Active Rental Items',
                    open: () => openTab('catalog'),
                    className: 'hidden xl:flex',
                    val: items.filter((i) => i.active).length,
                    sub: `${categories.filter((c) => c.active).length} active categories`,
                    icon: PackagePlus,
                    accent: 'text-[#315F91] bg-blue-50 border-blue-200',
                  },
                  {
                    label: 'Pending Approvals',
                    open: () => {
                      setBookingStatusFilter('PENDING_APPROVAL');
                      openTab('bookings');
                    },
                    val: pendingApprovals.length,
                    sub: locationFilter === 'ALL' ? 'Across all branches' : `At ${activeLocName}`,
                    icon: Clock,
                    accent: 'text-amber-700 bg-amber-50 border-amber-200',
                  },
                  {
                    label: 'Returns Due / Overdue',
                    open: () => {
                      setBookingStatusFilter('RETURNS_DUE');
                      openTab('bookings');
                    },
                    val: returnAlertsList.length,
                    sub:
                      overdueReturnsCount > 0
                        ? `${overdueReturnsCount} overdue`
                        : 'Next 2 days window',
                    icon: BellRing,
                    accent:
                      overdueReturnsCount > 0
                        ? 'text-rose-700 bg-rose-50 border-rose-200'
                        : 'text-amber-700 bg-amber-50 border-amber-200',
                  },
                  {
                    label: 'Active / Confirmed',
                    open: () => {
                      setBookingStatusFilter('ACTIVE');
                      openTab('bookings');
                    },
                    val: activeConfirmed,
                    sub: 'Reserved across dates',
                    icon: CheckCircle2,
                    accent: 'text-emerald-700 bg-emerald-50 border-emerald-200',
                  },
                  {
                    label: 'Open Maintenance',
                    open: () => openTab('maintenance'),
                    val: openMaintCount,
                    sub: 'Units held from rental',
                    icon: Wrench,
                    accent: 'text-rose-700 bg-rose-50 border-rose-200',
                  },
                ].map((kpi) => (
                  <button
                    key={kpi.label}
                    type="button"
                    onClick={kpi.open}
                    className={`text-left bg-white hover:border-[#173E34]/50 rounded-xl border border-[#DDE3DC] p-3.5 sm:p-5 items-start justify-between cursor-pointer ${
                      kpi.className || 'flex'
                    }`}
                  >
                    <div>
                      <p className="text-[13px] font-medium text-[#5B6A62]">{kpi.label}</p>
                      <p className="text-[30px] font-semibold text-[#173E34] mt-1 tabular-nums leading-none">
                        {kpi.val}
                      </p>
                      <p className="text-[12px] text-[#5B6A62] mt-2">{kpi.sub}</p>
                    </div>
                    <div className={`p-2 sm:p-2.5 rounded-xl border shrink-0 ${kpi.accent}`}>
                      <kpi.icon className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                  </button>
                ))}
              </div>

              {/* Return Date Alerts Panel */}
              <div
                data-testid="return-alerts-panel"
                className="bg-white rounded-xl border border-[#DDE3DC] overflow-hidden"
              >
                <div className="px-5 py-4 border-b border-[#DDE3DC] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[16px] font-semibold text-[#173E34] flex items-center gap-2">
                      <BellRing className="w-4 h-4 text-amber-700" />
                      Upcoming &amp; Overdue Returns
                    </h2>
                    <p className="hidden md:block text-[13px] text-[#5B6A62]">
                      Active bookings due within 2 days or past return date ({activeLocName}).
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[12px] font-semibold px-2.5 py-1 rounded-full border tabular-nums ${
                        overdueReturnsCount > 0
                          ? 'bg-rose-50 text-rose-800 border-rose-200'
                          : returnAlertsList.length > 0
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      }`}
                    >
                      {returnAlertsList.length}{' '}
                      {returnAlertsList.length === 1 ? 'alert' : 'alerts'}
                    </span>
                    {returnAlertsList.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setBookingStatusFilter('RETURNS_DUE');
                          openTab('bookings');
                        }}
                        className="tap text-[12px] max-md:text-[13px] font-semibold text-[#173E34] underline cursor-pointer"
                      >
                        View all
                      </button>
                    )}
                  </div>
                </div>
                {returnAlertsList.length === 0 ? (
                  <div className="p-6 text-center text-[13px] text-[#5B6A62]">
                    No returns due in the next 2 days for {activeLocName}.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="rows rows-returns w-full text-[13px]">
                      <thead className="bg-[#F7F9F5] text-[#5B6A62] text-[12px]">
                        <tr>
                          <th className="text-left px-5 py-2.5 font-semibold">Booking #</th>
                          <th className="text-left px-4 py-2.5 font-semibold">Customer</th>
                          <th className="text-left px-4 py-2.5 font-semibold">Return Date</th>
                          <th className="text-left px-4 py-2.5 font-semibold">Alert</th>
                          <th className="text-left px-4 py-2.5 font-semibold">Status</th>
                          <th className="text-right px-5 py-2.5 font-semibold">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EDF1EB]">
                        {returnAlertsList.map(({ booking: bk, alert }) => (
                          <tr
                            key={bk.id}
                            data-testid={`return-alert-row-${bk.bookingNumber}`}
                            className={
                              alert.severity === 'OVERDUE'
                                ? 'bg-rose-50/40 hover:bg-rose-50/70'
                                : 'bg-amber-50/25 hover:bg-amber-50/50'
                            }
                          >
                            <td className="c-id px-5 py-3 font-semibold text-[#173E34] tabular-nums">
                              <button
                                type="button"
                                onClick={() => setDetailBookingId(bk.id)}
                                className="hover:underline cursor-pointer"
                              >
                                {bk.bookingNumber}
                              </button>
                            </td>
                            <td className="c-who px-4 py-3">
                              <div className="font-medium text-[#173E34]">{bk.customerName}</div>
                              <a href={`tel:${bk.customerPhone}`} className="text-[11px] text-[#5B6A62] hover:underline">
                                {bk.customerPhone}
                              </a>
                            </td>
                            <td className="c-when px-4 py-3 tabular-nums whitespace-nowrap">
                              {bk.displayTo}
                            </td>
                            <td className="c-where px-4 py-3 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                                  alert.severity === 'OVERDUE'
                                    ? 'bg-rose-100 text-rose-800 border-rose-200'
                                    : alert.severity === 'DUE_TODAY'
                                    ? 'bg-orange-100 text-orange-800 border-orange-200'
                                    : 'bg-amber-100 text-amber-800 border-amber-200'
                                }`}
                              >
                                <BellRing className="w-3 h-3" />
                                {alert.label}
                              </span>
                            </td>
                            <td className="c-state px-4 py-3">
                              <StatusBadge status={bk.status} />
                            </td>
                            <td className="c-act px-5 py-3 text-right whitespace-nowrap space-x-1.5">
                              <button
                                type="button"
                                data-testid={`view-booking-${bk.bookingNumber}`}
                                onClick={() => setDetailBookingId(bk.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#DDE3DC] bg-white hover:border-[#173E34] text-[#173E34] text-[12px] font-medium cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                View
                              </button>
                              {onTransitionBooking &&
                                (bk.status === 'IN_PROGRESS' || bk.status === 'RETURN_PENDING') && (
                                  <button
                                    disabled={busyActionKey === `complete-${bk.id}`}
                                    onClick={() =>
                                      runBookingAction(
                                        `complete-${bk.id}`,
                                        () => onTransitionBooking(bk.id, 'complete'),
                                        `Marked ${bk.bookingNumber} returned & completed.`
                                      )
                                    }
                                    className="px-2.5 py-1 rounded-lg bg-[#1F7A52] hover:bg-[#176141] text-white text-[12px] font-semibold disabled:opacity-60"
                                  >
                                    Mark returned
                                  </button>
                                )}
                              {onTransitionBooking && bk.status === 'CONFIRMED' && (
                                <button
                                  disabled={busyActionKey === `handover-${bk.id}`}
                                  onClick={() =>
                                    runBookingAction(
                                      `handover-${bk.id}`,
                                      () => onTransitionBooking(bk.id, 'handover'),
                                      `Marked ${bk.bookingNumber} handed over.`
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-[#173E34] hover:bg-[#235945] text-white text-[12px] font-semibold disabled:opacity-60"
                                >
                                  Hand over
                                </button>
                              )}
                              {onTransitionBooking && bk.status === 'APPROVED' && (
                                <button
                                  disabled={busyActionKey === `confirm-${bk.id}`}
                                  onClick={() =>
                                    runBookingAction(
                                      `confirm-${bk.id}`,
                                      () => onTransitionBooking(bk.id, 'confirm'),
                                      `Confirmed ${bk.bookingNumber}.`
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-[#173E34] hover:bg-[#235945] text-white text-[12px] font-semibold disabled:opacity-60"
                                >
                                  Confirm
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="bg-white rounded-xl border border-[#DDE3DC] overflow-hidden">
                <div className="px-5 py-4 border-b border-[#DDE3DC] flex items-center justify-between">
                  <div>
                    <h2 className="text-[16px] font-semibold text-[#173E34]">Approval Work Queue</h2>
                    <p className="hidden md:block text-[13px] text-[#5B6A62]">
                      Review multi-item tent house booking requests ({activeLocName}).
                    </p>
                  </div>
                  <span className="text-[12px] font-semibold px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 tabular-nums">
                    {pendingApprovals.length} pending
                  </span>
                </div>
                {pendingApprovals.length === 0 ? (
                  <div className="p-8 text-center text-[14px] text-[#5B6A62]">
                    All caught up — no pending approvals for {activeLocName}.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="rows rows-approvals w-full text-[14px]">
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
                            <td className="c-id px-5 py-3.5 font-semibold text-[#173E34] tabular-nums">
                              <button
                                type="button"
                                onClick={() => setDetailBookingId(bk.id)}
                                className="hover:underline cursor-pointer"
                              >
                                {bk.bookingNumber}
                              </button>
                            </td>
                            <td className="c-who px-5 py-3.5">
                              <div className="font-medium text-[#173E34]">{bk.customerName}</div>
                              <div className="text-[12px] text-[#5B6A62]">
                                {bk.items.length} line items · {bk.outboundMethod}
                              </div>
                            </td>
                            <td className="c-where px-5 py-3.5">
                              {LOCATIONS.find((l) => l.id === bk.locationId)?.name}
                            </td>
                            <td className="c-when px-5 py-3.5 tabular-nums text-[13px]">
                              {bk.displayFrom} → {bk.displayTo}
                            </td>
                            <td className="c-total px-5 py-3.5 text-right font-semibold tabular-nums">
                              {formatCurrency(bk.estimatedTotal)}
                            </td>
                            <td className="c-act px-5 py-3.5 text-right space-x-2 whitespace-nowrap">
                              <button
                                type="button"
                                data-testid={`view-booking-${bk.bookingNumber}`}
                                onClick={() => setDetailBookingId(bk.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DDE3DC] bg-white hover:border-[#173E34] text-[#173E34] text-[13px] font-medium cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                View
                              </button>
                              <button
                                disabled={busyActionKey === `approve-${bk.id}`}
                                onClick={() =>
                                  runBookingAction(
                                    `approve-${bk.id}`,
                                    () => onApprove(bk.id),
                                    `Approved ${bk.bookingNumber}.`
                                  )
                                }
                                className="px-3 py-1.5 rounded-lg bg-[#1F7A52] hover:bg-[#176141] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-60"
                              >
                                Approve
                              </button>
                              <button
                                onClick={() => {
                                  setRejectModalId(bk.id);
                                  setRejectReason('');
                                  setRejectError('');
                                }}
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

              <div className="hidden lg:flex bg-amber-50/70 rounded-xl border border-amber-200 p-4 items-start gap-3 text-[14px] text-amber-900">
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" />
                <div>
                  <strong>Multi-Branch Tip:</strong> Select <strong>Vijayawada</strong>,{' '}
                  <strong>Guntur</strong>, or <strong>Hyderabad</strong> above to inspect branch-specific
                  stock, adjust quantities with an audit reason, or transfer stock atomically between godowns.
                </div>
              </div>
            </>
          )}

          {/* BOOKINGS TABLE */}
          {tab === 'bookings' && (
            <div className="panel bg-white rounded-xl border border-[#DDE3DC] overflow-hidden">
              <div className="tools px-5 py-4 border-b border-[#DDE3DC] space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h2 className="hidden md:block text-[16px] font-semibold text-[#173E34]">
                    Bookings ({filteredBookings.length})
                  </h2>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-4 h-4 text-[#5B6A62] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search customer, phone or #..."
                      className="w-full h-9 rounded-lg border border-[#DDE3DC] pl-9 pr-3 text-[13px]"
                    />
                  </div>
                </div>
                <div className="chips swipe flex flex-wrap gap-1.5">
                  {(
                    [
                      ['ALL', 'All'],
                      ['PENDING_APPROVAL', 'Awaiting approval'],
                      ['RETURNS_DUE', `Returns due (${returnAlertsList.length})`],
                      ['AWAITING_CUSTOMER_ACCEPTANCE', 'Action required'],
                      ['ACTIVE', 'Approved / Active'],
                      ['COMPLETED', 'Completed'],
                      ['CLOSED', 'Rejected / Cancelled'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      onClick={() => setBookingStatusFilter(val)}
                      className={`px-3 py-1 rounded-full text-[12px] font-semibold border ${
                        bookingStatusFilter === val
                          ? 'bg-[#173E34] text-white border-[#173E34]'
                          : 'bg-[#F7F9F5] text-[#5B6A62] border-[#DDE3DC]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {filteredBookings.length === 0 ? (
                <div className="p-8 text-center text-[14px] text-[#5B6A62]">
                  No bookings match the current branch and filters.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="rows rows-bookings w-full text-[13px]">
                    <thead className="bg-[#F7F9F5] text-[#5B6A62] text-[12px]">
                      <tr>
                        <th className="text-left px-5 py-3 font-semibold">Booking #</th>
                        <th className="text-left px-4 py-3 font-semibold">Customer</th>
                        <th className="text-left px-4 py-3 font-semibold">Branch</th>
                        <th className="text-left px-4 py-3 font-semibold">Dates</th>
                        <th className="text-left px-4 py-3 font-semibold">Status</th>
                        <th className="text-right px-4 py-3 font-semibold">Estimate</th>
                        <th className="text-right px-5 py-3 font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDF1EB]">
                      {filteredBookings.map((bk) => (
                        <tr
                          key={bk.id}
                          data-testid={`booking-row-${bk.bookingNumber}`}
                          className="hover:bg-[#F7F9F5]"
                        >
                          <td className="c-id px-5 py-3 font-semibold text-[#173E34] tabular-nums whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setDetailBookingId(bk.id)}
                              className="hover:underline cursor-pointer"
                            >
                              {bk.bookingNumber}
                            </button>
                          </td>
                          <td className="c-who px-4 py-3">
                            <div className="font-medium text-[#173E34]">{bk.customerName}</div>
                            <a href={`tel:${bk.customerPhone}`} className="text-[11px] text-[#5B6A62] hover:underline">
                              {bk.customerPhone}
                            </a>
                          </td>
                          <td className="c-where px-4 py-3">
                            {LOCATIONS.find((l) => l.id === bk.locationId)?.name}
                          </td>
                          <td className="c-when px-4 py-3 tabular-nums text-[#5B6A62] whitespace-nowrap">
                            <div>{bk.displayFrom} → {bk.displayTo}</div>
                            {returnAlertByBookingId.has(bk.id) && (() => {
                              const alert = returnAlertByBookingId.get(bk.id)!;
                              return (
                                <span
                                  className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                                    alert.severity === 'OVERDUE'
                                      ? 'bg-rose-100 text-rose-800 border-rose-200'
                                      : alert.severity === 'DUE_TODAY'
                                      ? 'bg-orange-100 text-orange-800 border-orange-200'
                                      : 'bg-amber-100 text-amber-800 border-amber-200'
                                  }`}
                                >
                                  <BellRing className="w-3 h-3" />
                                  {alert.label}
                                </span>
                              );
                            })()}
                          </td>
                          <td className="c-state px-4 py-3">
                            <StatusBadge status={bk.status} />
                          </td>
                          <td className="c-total px-4 py-3 text-right font-semibold tabular-nums">
                            {formatCurrency(bk.estimatedTotal)}
                          </td>
                          <td className="c-act px-5 py-3 text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              data-testid={`view-details-${bk.bookingNumber}`}
                              onClick={() => setDetailBookingId(bk.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#DDE3DC] bg-white hover:border-[#173E34] text-[#173E34] text-[12px] font-medium cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              View details
                            </button>
                            {bk.status === 'PENDING_APPROVAL' && (
                              <>
                                <button
                                  data-testid={`approve-booking-${bk.bookingNumber}`}
                                  disabled={busyActionKey === `approve-${bk.id}`}
                                  onClick={() =>
                                    runBookingAction(
                                      `approve-${bk.id}`,
                                      () => onApprove(bk.id),
                                      `Approved ${bk.bookingNumber}.`
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-[#1F7A52] hover:bg-[#176141] text-white text-[12px] font-semibold disabled:opacity-60"
                                >
                                  Approve
                                </button>
                                <button
                                  data-testid={`reject-booking-${bk.bookingNumber}`}
                                  onClick={() => {
                                    setRejectModalId(bk.id);
                                    setRejectReason('');
                                    setRejectError('');
                                  }}
                                  className="px-2.5 py-1 rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-50 text-[12px] font-semibold"
                                >
                                  Reject
                                </button>
                              </>
                            )}
                            {onTransitionBooking && bk.status === 'APPROVED' && (
                              <button
                                disabled={busyActionKey === `confirm-${bk.id}`}
                                onClick={() =>
                                  runBookingAction(
                                    `confirm-${bk.id}`,
                                    () => onTransitionBooking(bk.id, 'confirm'),
                                    `Confirmed ${bk.bookingNumber}.`
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg bg-[#173E34] hover:bg-[#235945] text-white text-[12px] font-semibold disabled:opacity-60"
                              >
                                Confirm
                              </button>
                            )}
                            {onTransitionBooking && bk.status === 'CONFIRMED' && (
                              <button
                                disabled={busyActionKey === `handover-${bk.id}`}
                                onClick={() =>
                                  runBookingAction(
                                    `handover-${bk.id}`,
                                    () => onTransitionBooking(bk.id, 'handover'),
                                    `Marked ${bk.bookingNumber} handed over.`
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg bg-[#173E34] hover:bg-[#235945] text-white text-[12px] font-semibold disabled:opacity-60"
                              >
                                Hand over
                              </button>
                            )}
                            {onTransitionBooking && bk.status === 'IN_PROGRESS' && (
                              <button
                                disabled={busyActionKey === `return-${bk.id}`}
                                onClick={() =>
                                  runBookingAction(
                                    `return-${bk.id}`,
                                    () => onTransitionBooking(bk.id, 'return_initiate'),
                                    `Return initiated for ${bk.bookingNumber}.`
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 text-[12px] font-semibold disabled:opacity-60"
                              >
                                Return due
                              </button>
                            )}
                            {onTransitionBooking &&
                              (bk.status === 'IN_PROGRESS' || bk.status === 'RETURN_PENDING') && (
                                <button
                                  disabled={busyActionKey === `complete-${bk.id}`}
                                  onClick={() =>
                                    runBookingAction(
                                      `complete-${bk.id}`,
                                      () => onTransitionBooking(bk.id, 'complete'),
                                      `Marked ${bk.bookingNumber} returned & completed.`
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-[#1F7A52] hover:bg-[#176141] text-white text-[12px] font-semibold disabled:opacity-60"
                                >
                                  Mark returned
                                </button>
                              )}
                            {onCancel &&
                              ['APPROVED', 'AWAITING_CUSTOMER_ACCEPTANCE'].includes(
                                bk.status
                              ) && (
                                <button
                                  type="button"
                                  disabled={busyActionKey === `cancel-${bk.id}`}
                                  onClick={() => {
                                    setCancelModalBooking(bk);
                                    setCancelReason('');
                                    setCancelModalError('');
                                  }}
                                  className="px-2.5 py-1 rounded-lg border border-[#DDE3DC] text-[#5B6A62] hover:border-rose-300 hover:text-rose-700 text-[12px] font-medium cursor-pointer disabled:opacity-60"
                                >
                                  Cancel
                                </button>
                              )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* CALENDAR */}
          {tab === 'calendar' && (
            <div className="panel bg-white rounded-xl border border-[#DDE3DC] overflow-hidden">
              <div className="tools px-5 py-4 border-b border-[#DDE3DC] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-[16px] font-semibold text-[#173E34]">
                    <span className="hidden md:inline">Availability Matrix — </span>
                    {locationFilter === 'ALL'
                      ? LOCATIONS[0].name
                      : LOCATIONS.find((l) => l.id === locationFilter)?.name}
                  </h2>
                  {locationFilter === 'ALL' && (
                    <p className="hidden lg:block text-[12px] text-[#5B6A62]">
                      Showing {LOCATIONS[0].name}. Pick a branch pill above to inspect another godown.
                    </p>
                  )}
                </div>
                <label className="text-[13px] font-medium text-[#5B6A62] flex items-center gap-2">
                  <span className="max-md:sr-only">Starting on</span>
                  <input
                    type="date"
                    className="border border-[#DDE3DC] px-2.5 py-1 rounded-lg text-[#173E34]"
                    value={calendarStart}
                    onChange={(e) => {
                      if (e.target.value && e.target.validity.valid) setCalendarStart(e.target.value);
                    }}
                  />
                </label>
              </div>
              <div className="md:overflow-x-auto">
                <table className="rows rows-days w-full text-[13px]">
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

          {/* BRANCH STOCK */}
          {tab === 'inventory' && (
            <div className="panel bg-white rounded-xl border border-[#DDE3DC] overflow-hidden">
              <div className="tools px-5 py-4 border-b border-[#DDE3DC] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="hidden md:block">
                  <h2 className="text-[16px] font-semibold text-[#173E34]">
                    Branch stock — {activeLocName}
                  </h2>
                  <p className="text-[12px] text-[#5B6A62]">
                    Edit quantities directly in the draft, or use <strong>Adjust</strong> /{' '}
                    <strong>Transfer</strong> for immediate audited updates
                    {isPostgres ? ' in Supabase' : ''}.
                  </p>
                </div>
                <div className="tools-row flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter stock by category"
                    value={inventoryCategoryFilter}
                    onChange={(e) => setInventoryCategoryFilter(e.target.value)}
                    className="h-9 rounded-lg border border-[#DDE3DC] bg-[#F7F9F5] px-3 text-[13px] text-[#173E34]"
                  >
                    <option value="ALL">All categories</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <div className="search relative w-full sm:w-52">
                    <Search className="w-4 h-4 text-[#5B6A62] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      value={inventorySearch}
                      onChange={(e) => setInventorySearch(e.target.value)}
                      placeholder="Search item or code..."
                      className="w-full h-9 rounded-lg border border-[#DDE3DC] pl-9 pr-3 text-[13px]"
                    />
                  </div>
                  <button
                    type="button"
                    data-testid="open-transfer-modal-btn"
                    onClick={() =>
                      setTransferModal({
                        fromLocationId: locationFilter === 'ALL' ? LOCATIONS[0]?.id : locationFilter,
                      })
                    }
                    className="max-md:hidden inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#173E34] hover:bg-[#235945] text-white text-[13px] font-semibold"
                  >
                    <ArrowLeftRight className="w-4 h-4" />
                    Transfer Stock
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className={`rows rows-stock w-full text-[13px] ${locationFilter === 'ALL' ? '' : 'one-branch'}`}>
                  <thead className="bg-[#F7F9F5] text-[#5B6A62] text-[12px]">
                    <tr>
                      <th className="text-left px-5 py-3 font-semibold">Branch</th>
                      <th className="text-left px-4 py-3 font-semibold">Item</th>
                      <th className="text-right px-3 py-3 font-semibold">On Hand</th>
                      <th className="text-right px-3 py-3 font-semibold">Maintenance</th>
                      <th className="text-right px-3 py-3 font-semibold">Admin Blocked</th>
                      <th className="text-right px-4 py-3 font-semibold">Available</th>
                      <th className="text-right px-5 py-3 font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1EB]">
                    {scopedInventory.map((r) => {
                      const item = items.find((i) => i.id === r.itemId);
                      const loc = LOCATIONS.find((l) => l.id === r.locationId);
                      const cat = item ? categories.find((c) => c.id === item.categoryId) : undefined;
                      const avail = r.onHandQty - r.maintenanceQty - r.adminBlockQty;
                      const hasNeg =
                        r.onHandQty < 0 || r.maintenanceQty < 0 || r.adminBlockQty < 0 ||
                        !Number.isInteger(r.onHandQty) || !Number.isInteger(r.maintenanceQty) || !Number.isInteger(r.adminBlockQty);
                      const invalid = hasNeg || avail < 0;
                      const savedRow = saved.inventory.find(
                        (s) => s.locationId === r.locationId && s.itemId === r.itemId
                      );
                      const isRowNew = !savedRow;
                      return (
                        <tr
                          key={`${r.locationId}-${r.itemId}`}
                          data-testid={`stock-row-${r.locationId}-${item?.code || r.itemId}`}
                          className={invalid ? 'stock-invalid' : 'hover:bg-[#F7F9F5]'}
                        >
                          <td className="c-where px-5 py-2.5 font-medium whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5">
                              <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-[#EFF3ED] text-[#173E34]">
                                {loc?.code}
                              </span>
                              {loc?.name}
                            </span>
                          </td>
                          <td className="c-id px-4 py-2.5">
                            <div className="font-medium text-[#173E34]">{item?.name}</div>
                            <div className="text-[11px] text-[#5B6A62]">
                              {item?.code}
                              {cat ? ` · ${cat.name}` : ''}
                              {item ? ` · ${UNIT_LABELS[item.unit].plural}` : ''}
                            </div>
                            {invalid && (
                              <div role="alert" className="text-[11px] font-semibold text-rose-700 mt-0.5">
                                {hasNeg
                                  ? 'Use whole numbers 0 or higher.'
                                  : `Maint. + Blocked (${r.maintenanceQty + r.adminBlockQty}) exceeds On Hand (${r.onHandQty}).`}
                              </div>
                            )}
                          </td>
                          {(['onHandQty', 'maintenanceQty', 'adminBlockQty'] as const).map((key) => {
                            const label = {
                              onHandQty: 'Stock',
                              maintenanceQty: 'Maintenance',
                              adminBlockQty: 'Blocked',
                            }[key];
                            return (
                              <td
                                key={key}
                                data-label={{ onHandQty: 'On hand', maintenanceQty: 'Repair', adminBlockQty: 'Blocked' }[key]}
                                className="px-3 py-2.5 text-right"
                              >
                                <input
                                  type="number"
                                  min={0}
                                  step={1}
                                  aria-invalid={invalid && (r[key] < 0 || !Number.isInteger(r[key]) || (avail < 0 && key !== 'onHandQty')) ? true : undefined}
                                  aria-label={label + ' at ' + loc?.name + ' for ' + item?.name}
                                  value={Number.isNaN(r[key]) ? '' : r[key]}
                                  onChange={(e) => {
                                    const parsed = e.target.value === '' ? 0 : Math.floor(e.target.valueAsNumber);
                                    change({
                                      ...data,
                                      inventory: inventory.map((record) =>
                                        record === r ? { ...record, [key]: parsed } : record
                                      ),
                                    });
                                  }}
                                  className="stock-input"
                                />
                              </td>
                            );
                          })}
                          <td className="c-state px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                            <span
                              data-testid={`stock-avail-${r.locationId}-${item?.code || r.itemId}`}
                              className={`inline-block px-2 py-0.5 rounded-full text-[12px] font-semibold ${
                                invalid
                                  ? 'bg-rose-100 text-rose-800'
                                  : avail === 0
                                  ? 'bg-slate-100 text-slate-600'
                                  : 'bg-emerald-50 text-emerald-800'
                              }`}
                            >
                              {Number.isFinite(avail) ? avail.toLocaleString('en-IN') : '—'}
                              <span className="lg:hidden"> free</span>
                            </span>
                          </td>
                          <td className="c-act px-5 py-2.5 text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              disabled={isRowNew}
                              title={isRowNew ? 'Publish this new item first before auditing stock adjustments' : 'Adjust stock with reason'}
                              data-testid={`adjust-stock-${r.locationId}-${item?.code || r.itemId}`}
                              aria-label={`Adjust ${item?.name} at ${loc?.name}`}
                              onClick={() => setAdjustTarget(r)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#DDE3DC] bg-white hover:border-[#173E34] text-[12px] font-semibold text-[#173E34] disabled:opacity-40"
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5" />
                              <span>Adjust</span>
                            </button>
                            <button
                              type="button"
                              aria-label={`Transfer ${item?.name} from ${loc?.name}`}
                              disabled={isRowNew || avail <= 0 || LOCATIONS.length < 2}
                              title={isRowNew ? 'Publish this new item first before transferring' : 'Transfer stock to another branch'}
                              data-testid={`transfer-stock-${r.locationId}-${item?.code || r.itemId}`}
                              onClick={() =>
                                setTransferModal({ fromLocationId: r.locationId, itemId: r.itemId })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#DDE3DC] bg-white hover:border-[#173E34] text-[12px] font-semibold text-[#173E34] disabled:opacity-40"
                            >
                              <ArrowLeftRight className="w-3.5 h-3.5" />
                              <span>Transfer</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {scopedInventory.length === 0 && (
                  <div className="p-8 text-center text-[14px] text-[#5B6A62]">
                    No stock rows match your search or filter.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* MAINTENANCE */}
          {tab === 'maintenance' && (
            <div className="space-y-4">
              <div className="md:bg-white md:rounded-xl md:border border-[#DDE3DC] md:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="hidden md:block">
                  <h2 className="text-[17px] font-semibold text-[#173E34]">
                    Maintenance queue — {activeLocName}
                  </h2>
                  <p className="text-[13px] text-[#5B6A62] mt-0.5">
                    Logging maintenance holds stock from customer rentals until marked repaired.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="max-md:w-full max-md:[&>button]:flex-1 max-md:[&>button]:min-h-10 flex rounded-lg border border-[#DDE3DC] p-0.5 bg-white md:bg-[#F7F9F5]">
                    {(
                      [
                        ['ALL', 'All'],
                        ['ACTIVE', 'Open / Repair'],
                        ['COMPLETED', 'Repaired'],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        onClick={() => setMaintStatusFilter(val)}
                        className={`px-3 py-1 rounded-md text-[12px] font-semibold ${
                          maintStatusFilter === val ? 'bg-[#173E34] text-white' : 'text-[#5B6A62]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    data-testid="open-maintenance-modal-btn"
                    onClick={() => setMaintModalOpen(true)}
                    className="max-md:w-full max-md:min-h-12 max-md:text-[14px] justify-center inline-flex items-center gap-1.5 rounded-lg bg-[#173E34] hover:bg-[#235945] text-white px-4 py-2 text-[13px] font-semibold"
                  >
                    <Plus className="w-4 h-4" />
                    Log Maintenance
                  </button>
                </div>
              </div>

              {scopedMaintenance.length === 0 ? (
                <div className="bg-white rounded-xl border border-[#DDE3DC] p-8 text-center text-[14px] text-[#5B6A62]">
                  No maintenance tasks match this branch and filter.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {scopedMaintenance.map((m) => {
                    const item = items.find((i) => i.id === m.itemId);
                    const done = m.status === 'COMPLETED';
                    return (
                      <div
                        key={m.id}
                        data-testid={`maint-card-${m.id}`}
                        className={`bg-white rounded-xl border p-5 flex flex-col justify-between gap-3 ${
                          done ? 'border-[#DDE3DC] opacity-80' : 'border-[#DDE3DC]'
                        }`}
                      >
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${
                                done
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : m.status === 'IN_REPAIR'
                                  ? 'bg-blue-50 text-blue-800 border-blue-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              {m.status.replace('_', ' ')}
                            </span>
                            <span className="text-[13px] font-semibold text-[#173E34] tabular-nums">
                              {m.quantity} {item ? UNIT_LABELS[item.unit].plural : ''}
                            </span>
                          </div>
                          <div>
                            <h3 className="font-semibold text-[#173E34]">
                              {item?.name || 'Item'} —{' '}
                              {LOCATIONS.find((l) => l.id === m.locationId)?.name}
                            </h3>
                            <p className="text-[11px] font-medium text-[#5B6A62] mt-0.5">
                              {ISSUE_TYPE_LABELS[m.issueType] || m.issueType}
                            </p>
                          </div>
                          <p className="text-[13px] text-[#5B6A62]">{m.description}</p>
                        </div>

                        <div className="space-y-3 pt-2 border-t border-[#EDF1EB]">
                          <div className="text-[12px] text-[#5B6A62] flex justify-between">
                            <span>{m.reportedBy}</span>
                            <span>ETA: {m.expectedCompletion}</span>
                          </div>
                          {!done && onUpdateMaintenance && (
                            <div className="flex gap-2">
                              {m.status === 'OPEN' && (
                                <button
                                  type="button"
                                  disabled={busyActionKey === `maint-${m.id}`}
                                  onClick={() => handleUpdateMaintStatus(m, 'IN_REPAIR')}
                                  className="flex-1 max-md:min-h-11 py-1.5 rounded-lg border border-[#DDE3DC] hover:border-[#173E34] text-[12px] font-semibold text-[#173E34] disabled:opacity-60"
                                >
                                  Start Repair
                                </button>
                              )}
                              <button
                                type="button"
                                data-testid={`mark-repaired-${m.id}`}
                                disabled={busyActionKey === `maint-${m.id}`}
                                onClick={() => handleUpdateMaintStatus(m, 'COMPLETED')}
                                className="flex-1 max-md:min-h-11 py-1.5 rounded-lg bg-[#1F7A52] hover:bg-[#176141] text-white text-[12px] font-semibold disabled:opacity-60"
                              >
                                {busyActionKey === `maint-${m.id}` ? 'Updating...' : 'Mark Repaired'}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* LOCATIONS */}
          {tab === 'locations' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4 max-md:[&>button]:shrink-0 max-md:[&>button]:min-h-11">
                <p className="text-[13px] text-[#5B6A62]">
                  Each active branch maintains its own independent inventory ledger and booking queue.
                </p>
                <button className="primary" onClick={() => setTarget({ kind: 'locations' })}>
                  Add branch
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {LOCATIONS.map((loc) => {
                  const stat = branchStats.find((b) => b.loc.id === loc.id);
                  return (
                    <div
                      key={loc.id}
                      className="bg-white rounded-xl border border-[#DDE3DC] p-5 space-y-2.5 flex flex-col justify-between"
                    >
                      <div className="space-y-2">
                        <span className="text-[12px] font-semibold text-[#315F91] uppercase">
                          {loc.code} · {loc.badge}
                        </span>
                        <h3 className="text-[18px] font-semibold text-[#173E34]">{loc.name}</h3>
                        <p className="text-[13px] text-[#5B6A62]">{loc.address}</p>
                        <p className="text-[13px] text-[#45544C]">{loc.hours}</p>
                        <p className="text-sm">{loc.phone}</p>
                        <p className="text-sm break-all">{loc.email}</p>
                        {stat && (
                          <div className="pt-2 grid grid-cols-3 gap-2 text-center bg-[#F7F9F5] rounded-lg p-2.5 border border-[#EDF1EB] text-[11px] tabular-nums">
                            <div>
                              <span className="text-[#5B6A62] block">On Hand</span>
                              <strong className="text-[13px] text-[#173E34]">{stat.onHand}</strong>
                            </div>
                            <div>
                              <span className="text-[#5B6A62] block">Available</span>
                              <strong className="text-[13px] text-emerald-700">{stat.available}</strong>
                            </div>
                            <div>
                              <span className="text-[#5B6A62] block">Pending</span>
                              <strong className="text-[13px] text-amber-700">{stat.pending}</strong>
                            </div>
                          </div>
                        )}
                      </div>
                      <div className="flex justify-between items-center pt-3 border-t border-[#EDF1EB] text-sm">
                        <span className={loc.active ? 'text-emerald-700 font-medium' : 'text-slate-500'}>
                          {loc.active ? 'Visible' : 'Hidden'}
                        </span>
                        <button
                          className="edit-link"
                          aria-label={'Edit ' + loc.name}
                          onClick={() => setTarget({ kind: 'locations', id: loc.id })}
                        >
                          Edit branch
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* STAFF ACCOUNTS (Super Admin only) */}
          {tab === 'staff' && isSuperAdmin && isPostgres && (
            <div className="space-y-4">
              <div className="bg-white rounded-xl border border-[#DDE3DC] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-[17px] font-semibold text-[#173E34]">Staff Accounts</h2>
                  <p className="text-[13px] text-[#5B6A62] mt-0.5">
                    Assign dedicated Branch Manager logins for Vijayawada, Guntur, and Hyderabad.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0 max-md:[&>button]:min-h-11 max-md:[&>button:last-child]:flex-1 max-md:[&>button]:justify-center">
                  <button
                    type="button"
                    onClick={() => void loadStaff()}
                    disabled={staffLoading}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDE3DC] px-3 py-2 text-[13px] font-semibold text-[#173E34] hover:bg-[#F7F9F5]"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${staffLoading ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                  <button
                    type="button"
                    data-testid="open-add-staff-btn"
                    onClick={() => setAddStaffOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#173E34] hover:bg-[#235945] text-white px-4 py-2 text-[13px] font-semibold"
                  >
                    <UserPlus className="w-4 h-4" />
                    Add Branch Manager
                  </button>
                </div>
              </div>

              {staffError && (
                <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-[13px] text-rose-800 font-medium">
                  {staffError}
                </div>
              )}

              <div className="bg-white rounded-xl border border-[#DDE3DC] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="rows rows-staff w-full text-[13px]" data-testid="staff-accounts-table">
                    <thead className="bg-[#F7F9F5] text-[#5B6A62] text-[12px]">
                      <tr>
                        <th className="text-left px-5 py-3 font-semibold">Staff Member</th>
                        <th className="text-left px-4 py-3 font-semibold">Role</th>
                        <th className="text-left px-4 py-3 font-semibold">Assigned Branch</th>
                        <th className="text-left px-4 py-3 font-semibold">Status</th>
                        <th className="text-right px-5 py-3 font-semibold">Last Sign-in</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDF1EB]">
                      {staffLoading && staffList.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-5 py-8 text-center text-[#5B6A62]">
                            Loading staff accounts...
                          </td>
                        </tr>
                      ) : staffList.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-5 py-8 text-center text-[#5B6A62]">
                            No staff accounts found.
                          </td>
                        </tr>
                      ) : (
                        staffList.map((member) => {
                          const loc = member.locationId
                            ? LOCATIONS.find((l) => l.id === member.locationId)
                            : null;
                          return (
                            <tr key={member.id} data-testid={`staff-row-${member.email}`} className="hover:bg-[#F7F9F5]">
                              <td className="c-id px-5 py-3">
                                <div className="font-semibold text-[#173E34]">{member.name}</div>
                                <div className="text-[12px] text-[#5B6A62]">{member.email}</div>
                              </td>
                              <td className="c-who px-4 py-3">
                                <span
                                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                                    member.role === 'SUPER_ADMIN'
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : 'bg-blue-50 text-blue-800 border-blue-200'
                                  }`}
                                >
                                  {STAFF_ROLE_LABELS[member.role] || member.role}
                                </span>
                              </td>
                              <td className="c-where px-4 py-3 text-[#173E34]">
                                {loc ? `${loc.name} (${loc.code})` : 'All Branches'}
                              </td>
                              <td className="c-state px-4 py-3">
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                    member.active === false
                                      ? 'bg-slate-100 text-slate-600'
                                      : 'bg-emerald-50 text-emerald-700'
                                  }`}
                                >
                                  {member.active === false ? 'Inactive' : 'Active'}
                                </span>
                              </td>
                              <td className="c-when px-5 py-3 text-right text-[#5B6A62] tabular-nums">
                                {member.lastLoginAt || 'Never'}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* AUDIT */}
          {tab === 'audit' && (
            <div className="panel bg-white rounded-xl border border-[#DDE3DC] overflow-hidden">
              <div className="tools px-5 py-4 border-b border-[#DDE3DC] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="hidden md:block">
                  <h2 className="text-[16px] font-semibold text-[#173E34]">
                    Audit Log ({filteredAuditLogs.length})
                  </h2>
                  <p className="text-[12px] text-[#5B6A62]">
                    Showing entries for {activeLocName} (including global actions).
                  </p>
                </div>
                <div className="tools-row flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter audit log by action"
                    value={auditActionFilter}
                    onChange={(e) => setAuditActionFilter(e.target.value)}
                    className="h-9 rounded-lg border border-[#DDE3DC] bg-[#F7F9F5] px-3 text-[13px] text-[#173E34]"
                  >
                    <option value="ALL">All actions</option>
                    {auditActions.map((act) => (
                      <option key={act} value={act}>
                        {act}
                      </option>
                    ))}
                  </select>
                  <div className="search relative w-full sm:w-52">
                    <Search className="w-4 h-4 text-[#5B6A62] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="Search details or actor..."
                      className="w-full h-9 rounded-lg border border-[#DDE3DC] pl-9 pr-3 text-[13px]"
                    />
                  </div>
                  {onRefreshOps && (
                    <button
                      type="button"
                      onClick={() => onRefreshOps()}
                      className="hidden lg:inline-flex items-center gap-1 h-9 px-3 rounded-lg border border-[#DDE3DC] text-[12px] font-semibold text-[#173E34] hover:bg-[#F7F9F5]"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Refresh
                    </button>
                  )}
                </div>
              </div>
              {filteredAuditLogs.length === 0 ? (
                <div className="p-8 text-center text-[14px] text-[#5B6A62]">
                  No audit log entries match the current filters.
                </div>
              ) : (
                <div className="divide-y divide-[#EDF1EB]">
                  {filteredAuditLogs.map((log) => {
                    const loc = LOCATIONS.find((l) => l.id === log.locationId);
                    return (
                      <div
                        key={log.id}
                        data-testid={`audit-row-${log.action}`}
                        className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[13px]"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-[#EFF3ED] text-[#173E34]">
                              {log.action}
                            </span>
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                              {loc ? loc.code : log.locationId === 'ALL' ? 'GLOBAL' : log.locationId}
                            </span>
                            <span className="font-semibold text-[#173E34]">{log.entity}</span>
                          </div>
                          <p className="text-[#5B6A62] mt-1">{log.details}</p>
                        </div>
                        <div className="text-[12px] text-[#5B6A62] tabular-nums shrink-0 sm:text-right">
                          <div>{log.timestamp}</div>
                          <div>{log.actor}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      <AdminNav
        items={navItems}
        tab={tab}
        onOpen={openTab}
        account={{
          name: currentUser?.name || 'Super Admin',
          detail: currentUser
            ? `${STAFF_ROLE_LABELS[currentUser.role]} · ${
                LOCATIONS.find((l) => l.id === currentUser.locationId)?.name || 'All branches'
              }`
            : 'Local admin',
        }}
        connection={isPostgres ? 'Connected to Supabase' : 'Local demo store'}
        onChangePassword={authRequired && currentUser ? () => setChangePwdOpen(true) : undefined}
        onSignOut={authRequired && currentUser ? () => void onLogout() : undefined}
        onExit={onExitAdmin}
      />

      {target && (
        <RecordEditor target={target} data={data} close={() => setTarget(undefined)} apply={change} />
      )}

      {/* Adjust Stock Modal */}
      {adjustTarget && (
        <AdjustStockModal
          row={adjustTarget}
          data={data}
          dirty={dirty}
          close={() => setAdjustTarget(null)}
          onSubmit={async (payload) => {
            if (onAdjustInventory) {
              const res = await onAdjustInventory(payload);
              applyServerInventoryUpdate(res?.updatedRows, res?.revision);
            } else {
              change({
                ...data,
                inventory: data.inventory.map((rec) =>
                  rec.locationId === payload.locationId && rec.itemId === payload.itemId
                    ? {
                        ...rec,
                        onHandQty: payload.onHandQty ?? rec.onHandQty,
                        maintenanceQty: payload.maintenanceQty ?? rec.maintenanceQty,
                        adminBlockQty: payload.adminBlockQty ?? rec.adminBlockQty,
                      }
                    : rec
                ),
              });
            }
            const itemName = items.find((i) => i.id === payload.itemId)?.name || 'item';
            const locName = LOCATIONS.find((l) => l.id === payload.locationId)?.name || 'branch';
            flashNotice(`Adjusted stock for ${itemName} at ${locName} (${payload.reason}).`);
            setAdjustTarget(null);
          }}
        />
      )}

      {/* Transfer Stock Modal */}
      {transferModal && (
        <TransferStockModal
          initialFromLocationId={assignedLocationId || transferModal.fromLocationId}
          lockedFromLocationId={assignedLocationId || undefined}
          initialItemId={transferModal.itemId}
          data={data}
          dirty={dirty}
          close={() => setTransferModal(null)}
          onSubmit={async (payload) => {
            if (onTransferInventory) {
              const res = await onTransferInventory(payload);
              applyServerInventoryUpdate(res?.updatedRows, res?.revision);
            } else {
              change({
                ...data,
                inventory: data.inventory.map((rec) => {
                  if (rec.itemId !== payload.itemId) return rec;
                  if (rec.locationId === payload.fromLocationId) {
                    return { ...rec, onHandQty: rec.onHandQty - payload.quantity };
                  }
                  if (rec.locationId === payload.toLocationId) {
                    return { ...rec, onHandQty: rec.onHandQty + payload.quantity };
                  }
                  return rec;
                }),
              });
            }
            const itemName = items.find((i) => i.id === payload.itemId)?.name || 'item';
            const fromName = LOCATIONS.find((l) => l.id === payload.fromLocationId)?.name;
            const toName = LOCATIONS.find((l) => l.id === payload.toLocationId)?.name;
            flashNotice(`Transferred ${payload.quantity} ${itemName} from ${fromName} to ${toName}.`);
            setTransferModal(null);
          }}
        />
      )}

      {/* Log Maintenance Modal */}
      {maintModalOpen && (
        <LogMaintenanceModal
          defaultLocationId={locationFilter === 'ALL' ? LOCATIONS[0]?.id : locationFilter}
          data={data}
          close={() => setMaintModalOpen(false)}
          onSubmit={async (payload) => {
            if (onCreateMaintenance) {
              const res = await onCreateMaintenance(payload);
              applyServerInventoryUpdate(res?.updatedRows, res?.revision);
            }
            const itemName = items.find((i) => i.id === payload.itemId)?.name || 'item';
            const locName = LOCATIONS.find((l) => l.id === payload.locationId)?.name;
            flashNotice(`Logged maintenance for ${payload.quantity} ${itemName} at ${locName}.`);
            setMaintModalOpen(false);
          }}
        />
      )}

      {/* Change Password Modal */}
      {changePwdOpen && (
        <ChangePasswordModal
          close={() => setChangePwdOpen(false)}
          onSuccess={() => {
            setChangePwdOpen(false);
            flashNotice('Password updated successfully.');
          }}
        />
      )}

      {/* Add Staff Account Modal */}
      {addStaffOpen && isSuperAdmin && isPostgres && (
        <AddStaffModal
          locations={LOCATIONS}
          close={() => setAddStaffOpen(false)}
          onCreated={async (user) => {
            setAddStaffOpen(false);
            setStaffList((prev) => [user, ...prev]);
            flashNotice(`Created account for ${user.name} (${user.email}).`);
            await onRefreshOps?.();
          }}
        />
      )}

      {/* Booking Details Modal */}
      {detailBooking && (
        <BookingDetailsModal
          booking={detailBooking}
          data={data}
          alert={returnAlertByBookingId.get(detailBooking.id)}
          error={actionError}
          busyActionKey={busyActionKey}
          onApprove={() =>
            runBookingAction(
              `approve-${detailBooking.id}`,
              () => onApprove(detailBooking.id),
              `Approved ${detailBooking.bookingNumber}.`
            )
          }
          onOpenReject={() => {
            setRejectModalId(detailBooking.id);
            setRejectReason('');
            setRejectError('');
          }}
          onTransition={
            onTransitionBooking
              ? (action, successMsg) =>
                  runBookingAction(
                    `${action}-${detailBooking.id}`,
                    () => onTransitionBooking(detailBooking.id, action),
                    successMsg
                  )
              : undefined
          }
          onCancel={
            onCancel
              ? () => {
                  setCancelModalBooking(detailBooking);
                  setCancelReason('');
                  setCancelModalError('');
                }
              : undefined
          }
          close={() => setDetailBookingId(null)}
        />
      )}

      {/* Cancel Booking Reason Modal */}
      {cancelModalBooking && (
        <Sheet
          onClose={() => {
            setCancelModalBooking(null);
            setCancelModalError('');
          }}
          aria-labelledby="cancel-modal-title"
          data-testid="cancel-booking-modal"
        >
          <div className="sheet-body p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 id="cancel-modal-title" className="text-[18px] font-semibold text-[#173E34] flex items-center gap-2">
                <XCircle className="w-5 h-5 text-rose-600" />
                Cancel Booking {cancelModalBooking.bookingNumber}
              </h3>
              <button
                type="button"
                aria-label="Close cancel modal"
                onClick={() => {
                  setCancelModalBooking(null);
                  setCancelModalError('');
                }}
                className="p-1 text-[#5B6A62] hover:text-[#173E34] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {cancelModalBooking.status === 'CONFIRMED' && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 flex items-start gap-2 text-[13px] text-amber-900">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <span>
                  This booking is already <strong>Confirmed</strong> (items reserved for handover).
                  Cancelling releases the stock — settle any advance or refund directly with the
                  customer.
                </span>
              </div>
            )}
            <p className="text-[13.5px] text-[#5B6A62]">
              A cancellation reason is required and will be saved in the booking timeline and audit log.
            </p>
            <textarea
              rows={3}
              data-testid="cancel-reason-input"
              value={cancelReason}
              onChange={(e) => {
                setCancelReason(e.target.value);
                if (cancelModalError) setCancelModalError('');
              }}
              placeholder="e.g., Customer postponed event before pickup..."
              className="w-full rounded-xl border border-[#DDE3DC] p-3 text-[14px]"
            />
            {cancelModalError && (
              <p role="alert" className="text-[12.5px] font-medium text-rose-700">
                {cancelModalError}
              </p>
            )}
            <div className="sheet-actions flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setCancelModalBooking(null);
                  setCancelModalError('');
                }}
                className="px-4 py-2 rounded-lg border border-[#DDE3DC] text-[13px] font-medium cursor-pointer"
              >
                Keep booking
              </button>
              <button
                type="button"
                data-testid="confirm-cancel-btn"
                disabled={busyActionKey === `cancel-${cancelModalBooking.id}`}
                onClick={handleConfirmCancel}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[13px] font-semibold cursor-pointer disabled:opacity-60"
              >
                Cancel booking
              </button>
            </div>
          </div>
        </Sheet>
      )}

      {/* Reject Reason Modal */}
      {rejectModalId && (
        <Sheet onClose={() => setRejectModalId(null)} aria-labelledby="reject-modal-title">
          <div className="sheet-body p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 id="reject-modal-title" className="text-[18px] font-semibold text-[#173E34] flex items-center gap-2">
                <XCircle className="w-5 h-5 text-rose-600" />
                Reject Booking Request
              </h3>
              <button
                aria-label="Close reject modal"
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
              data-testid="reject-reason-input"
              value={rejectReason}
              onChange={(e) => {
                setRejectReason(e.target.value);
                setRejectError('');
              }}
              placeholder="e.g., Insufficient chairs for the requested dates..."
              className="w-full rounded-xl border border-[#DDE3DC] p-3 text-[14px]"
            />
            {rejectError && (
              <p role="alert" className="text-[12.5px] font-medium text-rose-700">
                {rejectError}
              </p>
            )}
            <div className="sheet-actions flex justify-end gap-2">
              <button
                onClick={() => setRejectModalId(null)}
                className="px-4 py-2 rounded-lg border border-[#DDE3DC] text-[13px] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                data-testid="confirm-reject-btn"
                disabled={busyActionKey === `reject-${rejectModalId}`}
                onClick={handleConfirmReject}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[13px] font-semibold cursor-pointer disabled:opacity-60"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </Sheet>
      )}
    </div>
  );
}

function AdjustStockModal({
  row,
  data,
  dirty,
  close,
  onSubmit,
}: {
  row: LocationInventoryRecord;
  data: Business;
  dirty: boolean;
  close: () => void;
  onSubmit: (payload: InventoryAdjustPayload) => Promise<void>;
}) {
  const loc = data.locations.find((l) => l.id === row.locationId);
  const item = data.items.find((i) => i.id === row.itemId);
  const [onHandQty, setOnHandQty] = useState(row.onHandQty);
  const [maintenanceQty, setMaintenanceQty] = useState(row.maintenanceQty);
  const [adminBlockQty, setAdminBlockQty] = useState(row.adminBlockQty);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const avail = onHandQty - maintenanceQty - adminBlockQty;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!Number.isInteger(onHandQty) || onHandQty < 0 || !Number.isInteger(maintenanceQty) || maintenanceQty < 0 || !Number.isInteger(adminBlockQty) || adminBlockQty < 0) {
      setError('Quantities must be whole numbers 0 or higher.');
      return;
    }
    if (maintenanceQty + adminBlockQty > onHandQty) {
      setError('Maintenance + Admin Blocked cannot exceed On Hand.');
      return;
    }
    if (!reason.trim()) {
      setError('Enter a reason for the audit log.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSubmit({
        locationId: row.locationId,
        itemId: row.itemId,
        onHandQty,
        maintenanceQty,
        adminBlockQty,
        reason: reason.trim(),
        actor: 'Super Admin',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to adjust stock.');
      setBusy(false);
    }
  }

  return (
    <Sheet onClose={close} aria-labelledby="adjust-stock-title" data-testid="adjust-stock-modal">
      <form
        onSubmit={handleSubmit}
        noValidate
        className="sheet-body p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 id="adjust-stock-title" className="text-[18px] font-semibold text-[#173E34]">
              Adjust Stock
            </h3>
            <p className="text-[13px] text-[#5B6A62]">
              {item?.name} · {loc?.name} ({loc?.code})
            </p>
          </div>
          <button type="button" aria-label="Close adjust modal" onClick={close} className="p-1 text-[#5B6A62]">
            <X className="w-5 h-5" />
          </button>
        </div>

        {dirty && (
          <div className="text-[12px] bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2">
            Note: This updates the live stock ledger immediately and records an audit entry.
          </div>
        )}

        <div className="grid grid-cols-3 gap-3">
          <label className="text-[12px] font-semibold text-[#173E34] space-y-1">
            <span>On Hand</span>
            <input
              type="number"
              min={0}
              step={1}
              data-testid="adjust-on-hand-input"
              value={Number.isNaN(onHandQty) ? '' : onHandQty}
              onChange={(e) => setOnHandQty(e.target.value === '' ? Number.NaN : e.target.valueAsNumber)}
              className="w-full h-10 rounded-lg border border-[#DDE3DC] px-2.5 text-right font-semibold tabular-nums"
            />
          </label>
          <label className="text-[12px] font-semibold text-[#173E34] space-y-1">
            <span>Maintenance</span>
            <input
              type="number"
              min={0}
              step={1}
              data-testid="adjust-maintenance-input"
              value={Number.isNaN(maintenanceQty) ? '' : maintenanceQty}
              onChange={(e) => setMaintenanceQty(e.target.value === '' ? Number.NaN : e.target.valueAsNumber)}
              className="w-full h-10 rounded-lg border border-[#DDE3DC] px-2.5 text-right font-semibold tabular-nums"
            />
          </label>
          <label className="text-[12px] font-semibold text-[#173E34] space-y-1">
            <span>Blocked</span>
            <input
              type="number"
              min={0}
              step={1}
              data-testid="adjust-blocked-input"
              value={Number.isNaN(adminBlockQty) ? '' : adminBlockQty}
              onChange={(e) => setAdminBlockQty(e.target.value === '' ? Number.NaN : e.target.valueAsNumber)}
              className="w-full h-10 rounded-lg border border-[#DDE3DC] px-2.5 text-right font-semibold tabular-nums"
            />
          </label>
        </div>

        <div className="rounded-lg bg-[#F7F9F5] border border-[#DDE3DC] px-3 py-2 flex items-center justify-between text-[13px]">
          <span className="text-[#5B6A62]">Resulting available stock</span>
          <strong className={`tabular-nums ${avail < 0 || !Number.isFinite(avail) ? 'text-rose-700' : 'text-emerald-700'}`}>
            {Number.isFinite(avail) ? avail : '—'} {item ? UNIT_LABELS[item.unit].plural : ''}
          </strong>
        </div>

        <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
          <span>Reason (required for audit log)</span>
          <textarea
            rows={2}
            data-testid="adjust-reason-input"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g., Received new stock batch from supplier"
            className="w-full rounded-lg border border-[#DDE3DC] p-2.5 text-[13px] font-normal"
          />
        </label>

        {error && (
          <p role="alert" className="text-[13px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        <div className="sheet-actions flex justify-end gap-2 pt-1">
          <button type="button" onClick={close} className="px-4 py-2 rounded-lg border border-[#DDE3DC] text-[13px] font-medium">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            data-testid="adjust-submit-btn"
            className="px-4 py-2 rounded-lg bg-[#173E34] hover:bg-[#235945] text-white text-[13px] font-semibold disabled:opacity-60"
          >
            {busy ? 'Saving...' : 'Save Adjustment'}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

function TransferStockModal({
  initialFromLocationId,
  lockedFromLocationId,
  initialItemId,
  data,
  dirty,
  close,
  onSubmit,
}: {
  initialFromLocationId?: string;
  lockedFromLocationId?: string;
  initialItemId?: string;
  data: Business;
  dirty: boolean;
  close: () => void;
  onSubmit: (payload: InventoryTransferPayload) => Promise<void>;
}) {
  const [fromLocationId, setFromLocationId] = useState(
    lockedFromLocationId || initialFromLocationId || data.locations[0]?.id || ''
  );
  const [toLocationId, setToLocationId] = useState(
    data.locations.find((l) => l.id !== (initialFromLocationId || data.locations[0]?.id))?.id || ''
  );
  const [itemId, setItemId] = useState(initialItemId || data.items[0]?.id || '');
  const [quantity, setQuantity] = useState(1);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const sourceRec = data.inventory.find((r) => r.locationId === fromLocationId && r.itemId === itemId);
  const destRec = data.inventory.find((r) => r.locationId === toLocationId && r.itemId === itemId);
  const item = data.items.find((i) => i.id === itemId);
  const sourceAvail = sourceRec
    ? Math.max(0, sourceRec.onHandQty - sourceRec.maintenanceQty - sourceRec.adminBlockQty)
    : 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!fromLocationId || !toLocationId || fromLocationId === toLocationId) {
      setError('Select two different branches.');
      return;
    }
    if (!itemId) {
      setError('Select an item to transfer.');
      return;
    }
    if (!Number.isInteger(quantity) || quantity <= 0) {
      setError('Enter a whole transfer quantity greater than 0.');
      return;
    }
    if (quantity > sourceAvail) {
      setError(`Only ${sourceAvail} ${item ? UNIT_LABELS[item.unit].plural : 'units'} available to transfer.`);
      return;
    }
    if (!reason.trim()) {
      setError('Enter a reason for the transfer audit log.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSubmit({
        fromLocationId,
        toLocationId,
        itemId,
        quantity,
        reason: reason.trim(),
        actor: 'Super Admin',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to transfer stock.');
      setBusy(false);
    }
  }

  return (
    <Sheet onClose={close} aria-labelledby="transfer-stock-title" data-testid="transfer-stock-modal">
      <form
        onSubmit={handleSubmit}
        noValidate
        className="sheet-body p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 id="transfer-stock-title" className="text-[18px] font-semibold text-[#173E34] flex items-center gap-2">
              <ArrowLeftRight className="w-5 h-5" />
              Transfer Between Branches
            </h3>
            <p className="text-[13px] text-[#5B6A62]">Moves stock atomically and logs both branches.</p>
          </div>
          <button type="button" aria-label="Close transfer modal" onClick={close} className="p-1 text-[#5B6A62]">
            <X className="w-5 h-5" />
          </button>
        </div>

        {dirty && (
          <div className="text-[12px] bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2">
            Note: Transfers update the live stock ledger immediately.
          </div>
        )}

        <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
          <span>Item</span>
          <select
            data-testid="transfer-item-select"
            value={itemId}
            onChange={(e) => setItemId(e.target.value)}
            className="w-full h-10 rounded-lg border border-[#DDE3DC] bg-[#F9FAF8] px-3 text-[13px] font-normal"
          >
            {data.items.map((it) => (
              <option key={it.id} value={it.id}>
                {it.name} ({it.code})
              </option>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
            <span>From Branch</span>
            <select
              data-testid="transfer-from-select"
              disabled={Boolean(lockedFromLocationId)}
              value={fromLocationId}
              onChange={(e) => setFromLocationId(e.target.value)}
              className="w-full h-10 rounded-lg border border-[#DDE3DC] bg-[#F9FAF8] px-3 text-[13px] font-normal disabled:opacity-70"
            >
              {data.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({l.code})
                </option>
              ))}
            </select>
          </label>
          <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
            <span>To Branch</span>
            <select
              data-testid="transfer-to-select"
              value={toLocationId}
              onChange={(e) => setToLocationId(e.target.value)}
              className="w-full h-10 rounded-lg border border-[#DDE3DC] bg-[#F9FAF8] px-3 text-[13px] font-normal"
            >
              {data.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({l.code})
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="rounded-lg bg-[#F7F9F5] border border-[#DDE3DC] px-3 py-2 text-[12px] flex justify-between tabular-nums">
          <span>
            Source available: <strong className="text-[#173E34]">{sourceAvail}</strong>
          </span>
          <span>
            Destination on-hand: <strong className="text-[#173E34]">{destRec?.onHandQty ?? 0}</strong>
          </span>
        </div>

        <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
          <span>Quantity to transfer ({item ? UNIT_LABELS[item.unit].plural : ''})</span>
          <input
            type="number"
            min={1}
            step={1}
            data-testid="transfer-qty-input"
            value={Number.isNaN(quantity) ? '' : quantity}
            onChange={(e) => setQuantity(e.target.value === '' ? Number.NaN : e.target.valueAsNumber)}
            className="w-full h-10 rounded-lg border border-[#DDE3DC] px-3 text-[14px] font-semibold tabular-nums"
          />
        </label>

        <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
          <span>Reason (required for audit log)</span>
          <textarea
            rows={2}
            data-testid="transfer-reason-input"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g., Rebalancing chairs for weekend wedding demand"
            className="w-full rounded-lg border border-[#DDE3DC] p-2.5 text-[13px] font-normal"
          />
        </label>

        {error && (
          <p role="alert" className="text-[13px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        <div className="sheet-actions flex justify-end gap-2 pt-1">
          <button type="button" onClick={close} className="px-4 py-2 rounded-lg border border-[#DDE3DC] text-[13px] font-medium">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            data-testid="transfer-submit-btn"
            className="px-4 py-2 rounded-lg bg-[#173E34] hover:bg-[#235945] text-white text-[13px] font-semibold disabled:opacity-60"
          >
            {busy ? 'Transferring...' : 'Transfer Stock'}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

function LogMaintenanceModal({
  defaultLocationId,
  data,
  close,
  onSubmit,
}: {
  defaultLocationId: string;
  data: Business;
  close: () => void;
  onSubmit: (payload: CreateMaintenancePayload) => Promise<void>;
}) {
  const [locationId, setLocationId] = useState(defaultLocationId || data.locations[0]?.id || '');
  const [itemId, setItemId] = useState(data.items[0]?.id || '');
  const [quantity, setQuantity] = useState(1);
  const [issueType, setIssueType] = useState<MaintenanceTask['issueType']>('CLEANING');
  const [description, setDescription] = useState('');
  const [reportedBy, setReportedBy] = useState('Super Admin');
  const [expectedCompletion, setExpectedCompletion] = useState(() => businessDate(3));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const rec = data.inventory.find((r) => r.locationId === locationId && r.itemId === itemId);
  const item = data.items.find((i) => i.id === itemId);
  const available = rec ? Math.max(0, rec.onHandQty - rec.maintenanceQty - rec.adminBlockQty) : 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!Number.isInteger(quantity) || quantity <= 0) {
      setError('Enter a whole quantity greater than 0.');
      return;
    }
    if (quantity > available) {
      setError(`Only ${available} available to hold for maintenance at this branch.`);
      return;
    }
    if (!description.trim()) {
      setError('Describe the maintenance issue.');
      return;
    }
    if (!reportedBy.trim()) {
      setError('Enter who reported this issue.');
      return;
    }
    if (!expectedCompletion) {
      setError('Choose an expected completion date.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSubmit({
        locationId,
        itemId,
        quantity,
        issueType,
        description: description.trim(),
        reportedBy: reportedBy.trim(),
        expectedCompletion,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to log maintenance.');
      setBusy(false);
    }
  }

  return (
    <Sheet onClose={close} aria-labelledby="log-maint-title" data-testid="log-maintenance-modal">
      <form
        onSubmit={handleSubmit}
        noValidate
        className="sheet-body p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 id="log-maint-title" className="text-[18px] font-semibold text-[#173E34] flex items-center gap-2">
              <Wrench className="w-5 h-5" />
              Log Maintenance
            </h3>
            <p className="text-[13px] text-[#5B6A62]">Holds units from rental until repaired.</p>
          </div>
          <button type="button" aria-label="Close maintenance modal" onClick={close} className="p-1 text-[#5B6A62]">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
            <span>Branch</span>
            <select
              data-testid="maint-branch-select"
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
              className="w-full h-10 rounded-lg border border-[#DDE3DC] bg-[#F9FAF8] px-3 text-[13px] font-normal"
            >
              {data.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
            <span>Issue Type</span>
            <select
              data-testid="maint-issue-select"
              value={issueType}
              onChange={(e) => setIssueType(e.target.value as MaintenanceTask['issueType'])}
              className="w-full h-10 rounded-lg border border-[#DDE3DC] bg-[#F9FAF8] px-3 text-[13px] font-normal"
            >
              {(Object.keys(ISSUE_TYPE_LABELS) as Array<MaintenanceTask['issueType']>).map((k) => (
                <option key={k} value={k}>
                  {ISSUE_TYPE_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
          <span>Item</span>
          <select
            data-testid="maint-item-select"
            value={itemId}
            onChange={(e) => setItemId(e.target.value)}
            className="w-full h-10 rounded-lg border border-[#DDE3DC] bg-[#F9FAF8] px-3 text-[13px] font-normal"
          >
            {data.items.map((it) => {
              const row = data.inventory.find((r) => r.locationId === locationId && r.itemId === it.id);
              const av = row ? Math.max(0, row.onHandQty - row.maintenanceQty - row.adminBlockQty) : 0;
              return (
                <option key={it.id} value={it.id}>
                  {it.name} ({av} avail.)
                </option>
              );
            })}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
            <span>Quantity ({item ? UNIT_LABELS[item.unit].plural : ''})</span>
            <input
              type="number"
              min={1}
              step={1}
              data-testid="maint-qty-input"
              value={Number.isNaN(quantity) ? '' : quantity}
              onChange={(e) => setQuantity(e.target.value === '' ? Number.NaN : e.target.valueAsNumber)}
              className="w-full h-10 rounded-lg border border-[#DDE3DC] px-3 text-[14px] font-semibold tabular-nums"
            />
          </label>
          <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
            <span>Expected Completion</span>
            <input
              type="date"
              data-testid="maint-eta-input"
              value={expectedCompletion}
              onChange={(e) => setExpectedCompletion(e.target.value)}
              className="w-full h-10 rounded-lg border border-[#DDE3DC] px-3 text-[13px] font-normal"
            />
          </label>
        </div>

        <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
          <span>Description</span>
          <textarea
            rows={2}
            data-testid="maint-description-input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g., Torn stitching on tent canopy seam"
            className="w-full rounded-lg border border-[#DDE3DC] p-2.5 text-[13px] font-normal"
          />
        </label>

        <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
          <span>Reported By</span>
          <input
            type="text"
            value={reportedBy}
            onChange={(e) => setReportedBy(e.target.value)}
            className="w-full h-10 rounded-lg border border-[#DDE3DC] px-3 text-[13px] font-normal"
          />
        </label>

        {error && (
          <p role="alert" className="text-[13px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        <div className="sheet-actions flex justify-end gap-2 pt-1">
          <button type="button" onClick={close} className="px-4 py-2 rounded-lg border border-[#DDE3DC] text-[13px] font-medium">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            data-testid="maint-submit-btn"
            className="px-4 py-2 rounded-lg bg-[#173E34] hover:bg-[#235945] text-white text-[13px] font-semibold disabled:opacity-60"
          >
            {busy ? 'Logging...' : 'Log Maintenance'}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

function StaffLoginScreen({
  onSuccess,
  onBack,
}: {
  onSuccess: (user: StaffUser) => Promise<void> | void;
  onBack: () => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Enter both your staff email and password.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const user = await loginStaff(trimmedEmail, password);
      await onSuccess(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in. Please try again.');
      setBusy(false);
    }
  }

  return (
    <div className="staff-login min-h-dvh bg-[#FBF9F4] flex flex-col items-center justify-center px-5 py-12 text-[#173E34]">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center gap-3">
          <Logo />
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EFF3ED] border border-[#DDE3DC] text-[12px] font-semibold text-[#173E34]">
            <ShieldCheck className="w-3.5 h-3.5" />
            Staff Portal Sign-In
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          data-testid="staff-login-form"
          className="bg-white rounded-2xl border border-[#EAE5DC] shadow-sm p-7 sm:p-8 space-y-5"
        >
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight text-[#173E34]">
              Sign in to Admin Console
            </h1>
            <p className="text-[14px] text-[#5B6A62] mt-1">
              Manage branch inventory, bookings, maintenance, and catalog across Vijayawada, Guntur, and Hyderabad.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              data-testid="staff-login-error"
              className="flex items-start gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-[13px] font-medium text-rose-800"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <label className="block space-y-1.5 text-[13px] font-semibold text-[#173E34]">
            <span>Email address</span>
            <input
              type="email"
              name="email"
              autoComplete="username"
              data-testid="staff-login-email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@branch.example"
              className="w-full h-[46px] rounded-xl border border-[#DDD7CC] bg-[#FBF9F4] px-3.5 text-[14px] font-normal text-[#173E34] focus:outline-none focus:ring-2 focus:ring-[#173E34]/20 focus:border-[#173E34]"
            />
          </label>

          <label className="block space-y-1.5 text-[13px] font-semibold text-[#173E34]">
            <span>Password</span>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                name="password"
                autoComplete="current-password"
                data-testid="staff-login-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full h-[46px] rounded-xl border border-[#DDD7CC] bg-[#FBF9F4] pl-3.5 pr-11 text-[14px] font-normal text-[#173E34] focus:outline-none focus:ring-2 focus:ring-[#173E34]/20 focus:border-[#173E34]"
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#5B6A62] hover:text-[#173E34] cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </label>

          <button
            type="submit"
            disabled={busy}
            data-testid="staff-login-submit"
            className="w-full h-[46px] rounded-xl bg-[#173E34] hover:bg-[#235945] text-white text-[14px] font-semibold transition-colors cursor-pointer disabled:opacity-60"
          >
            {busy ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <div className="text-center">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[#5B6A62] hover:text-[#173E34] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to website
          </button>
        </div>
      </div>
    </div>
  );
}

function ChangePasswordModal({
  close,
  onSuccess,
}: {
  close: () => void;
  onSuccess: () => void;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!currentPassword) {
      setError('Enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await changeStaffPassword(currentPassword, newPassword);
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
      setBusy(false);
    }
  }

  return (
    <Sheet onClose={close} aria-labelledby="change-pwd-title" data-testid="change-password-modal">
      <form
        onSubmit={handleSubmit}
        noValidate
        className="sheet-body p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 id="change-pwd-title" className="text-[18px] font-semibold text-[#173E34] flex items-center gap-2">
              <KeyRound className="w-5 h-5" />
              Change Password
            </h3>
            <p className="text-[13px] text-[#5B6A62]">Use at least 8 characters.</p>
          </div>
          <button type="button" aria-label="Close password modal" onClick={close} className="p-1 text-[#5B6A62]">
            <X className="w-5 h-5" />
          </button>
        </div>

        <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
          <span>Current Password</span>
          <input
            type="password"
            autoComplete="current-password"
            data-testid="change-pwd-current"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="w-full h-10 rounded-lg border border-[#DDE3DC] px-3 text-[14px] font-normal"
          />
        </label>
        <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
          <span>New Password</span>
          <input
            type="password"
            autoComplete="new-password"
            data-testid="change-pwd-new"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full h-10 rounded-lg border border-[#DDE3DC] px-3 text-[14px] font-normal"
          />
        </label>
        <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
          <span>Confirm New Password</span>
          <input
            type="password"
            autoComplete="new-password"
            data-testid="change-pwd-confirm"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="w-full h-10 rounded-lg border border-[#DDE3DC] px-3 text-[14px] font-normal"
          />
        </label>

        {error && (
          <p role="alert" className="text-[13px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        <div className="sheet-actions flex justify-end gap-2 pt-1">
          <button type="button" onClick={close} className="px-4 py-2 rounded-lg border border-[#DDE3DC] text-[13px] font-medium">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            data-testid="change-pwd-submit"
            className="px-4 py-2 rounded-lg bg-[#173E34] hover:bg-[#235945] text-white text-[13px] font-semibold disabled:opacity-60"
          >
            {busy ? 'Updating...' : 'Update Password'}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

function AddStaffModal({
  locations,
  close,
  onCreated,
}: {
  locations: Business['locations'];
  close: () => void;
  onCreated: (user: StaffUser) => Promise<void> | void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<StaffRole>('LOCATION_MANAGER');
  const [locationId, setLocationId] = useState<string>(locations[0]?.id || '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Enter the staff member name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    if (role !== 'SUPER_ADMIN' && !locationId) {
      setError('Assign a branch for branch-scoped staff.');
      return;
    }
    if (password.length < 8) {
      setError('Temporary password must be at least 8 characters.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const payload: CreateStaffUserPayload = {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        role,
        locationId: role === 'SUPER_ADMIN' ? null : locationId,
        password,
      };
      const user = await createStaffUser(payload);
      await onCreated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create staff account.');
      setBusy(false);
    }
  }

  return (
    <Sheet onClose={close} aria-labelledby="add-staff-title" data-testid="add-staff-modal">
      <form
        onSubmit={handleSubmit}
        noValidate
        className="sheet-body p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 id="add-staff-title" className="text-[18px] font-semibold text-[#173E34] flex items-center gap-2">
              <UserPlus className="w-5 h-5" />
              Add Staff Account
            </h3>
            <p className="text-[13px] text-[#5B6A62]">Create a login scoped to one branch or Super Admin.</p>
          </div>
          <button type="button" aria-label="Close add staff modal" onClick={close} className="p-1 text-[#5B6A62]">
            <X className="w-5 h-5" />
          </button>
        </div>

        <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
          <span>Full Name</span>
          <input
            type="text"
            data-testid="add-staff-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Ramesh Kumar"
            className="w-full h-10 rounded-lg border border-[#DDE3DC] px-3 text-[13px] font-normal"
          />
        </label>

        <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
          <span>Email Address</span>
          <input
            type="email"
            data-testid="add-staff-email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="manager.gnt@example.com"
            className="w-full h-10 rounded-lg border border-[#DDE3DC] px-3 text-[13px] font-normal"
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
            <span>Role</span>
            <select
              data-testid="add-staff-role"
              value={role}
              onChange={(e) => setRole(e.target.value as StaffRole)}
              className="w-full h-10 rounded-lg border border-[#DDE3DC] bg-[#F9FAF8] px-3 text-[13px] font-normal"
            >
              <option value="LOCATION_MANAGER">Branch Manager</option>
              <option value="OPERATIONS_STAFF">Operations Staff</option>
              <option value="MAINTENANCE_STAFF">Maintenance Staff</option>
              <option value="SUPER_ADMIN">Super Admin</option>
            </select>
          </label>
          <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
            <span>Branch</span>
            <select
              data-testid="add-staff-location"
              disabled={role === 'SUPER_ADMIN'}
              value={role === 'SUPER_ADMIN' ? '' : locationId}
              onChange={(e) => setLocationId(e.target.value)}
              className="w-full h-10 rounded-lg border border-[#DDE3DC] bg-[#F9FAF8] px-3 text-[13px] font-normal disabled:opacity-60"
            >
              {role === 'SUPER_ADMIN' ? (
                <option value="">All Branches</option>
              ) : (
                locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.code})
                  </option>
                ))
              )}
            </select>
          </label>
        </div>

        <label className="block text-[12px] font-semibold text-[#173E34] space-y-1">
          <span>Temporary Password (min 8 chars)</span>
          <input
            type="password"
            autoComplete="new-password"
            data-testid="add-staff-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Set a temporary password"
            className="w-full h-10 rounded-lg border border-[#DDE3DC] px-3 text-[13px] font-normal"
          />
        </label>

        {error && (
          <p role="alert" className="text-[13px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        <div className="sheet-actions flex justify-end gap-2 pt-1">
          <button type="button" onClick={close} className="px-4 py-2 rounded-lg border border-[#DDE3DC] text-[13px] font-medium">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            data-testid="add-staff-submit"
            className="px-4 py-2 rounded-lg bg-[#173E34] hover:bg-[#235945] text-white text-[13px] font-semibold disabled:opacity-60"
          >
            {busy ? 'Creating...' : 'Create Account'}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

function BookingDetailsModal({
  booking,
  data,
  alert,
  error,
  busyActionKey,
  onApprove,
  onOpenReject,
  onTransition,
  onCancel,
  close,
}: {
  booking: Booking;
  data: Business;
  alert?: ReturnAlertInfo;
  error?: string;
  busyActionKey: string | null;
  onApprove: () => void;
  onOpenReject: () => void;
  onTransition?: (action: BookingTransitionAction, successMsg: string) => void;
  onCancel?: () => void;
  close: () => void;
}) {
  const loc = data.locations.find((l) => l.id === booking.locationId);
  const durationLabel = formatBookingDuration(booking);

  return (
    <Sheet
      onClose={close}
      dismissable
      className="sheet-wide"
      aria-labelledby="booking-details-title"
      data-testid="booking-details-modal"
    >
      <div id="booking-details-print-area" className="bg-white flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-[#DDE3DC] flex items-start justify-between gap-3 bg-[#FBF9F4]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5B6A62]">
                Booking slip
              </span>
              {alert && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                    alert.severity === 'OVERDUE'
                      ? 'bg-rose-100 text-rose-800 border-rose-200'
                      : alert.severity === 'DUE_TODAY'
                      ? 'bg-orange-100 text-orange-800 border-orange-200'
                      : 'bg-amber-100 text-amber-800 border-amber-200'
                  }`}
                >
                  <BellRing className="w-3 h-3" />
                  {alert.label}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <h3
                id="booking-details-title"
                className="text-[22px] font-semibold text-[#173E34] tabular-nums"
              >
                {booking.bookingNumber}
              </h3>
              <CopyRefButton value={booking.bookingNumber} className="print-hide" />
              <StatusBadge status={booking.status} size="md" />
            </div>
            <p className="text-[12.5px] text-[#5B6A62] mt-1">
              <span className="max-md:hidden">{STATUS_META[booking.status].desc} · </span>
              {booking.createdAt ? `Created ${booking.createdAt}` : ''}
              {booking.status === 'PENDING_APPROVAL' && booking.approvalDueAt
                ? ` · Review by ${booking.approvalDueAt}`
                : ''}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close booking details"
            onClick={close}
            className="print-hide p-1.5 rounded-lg text-[#5B6A62] hover:bg-[#EAE5DC]/60 hover:text-[#173E34] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-5">
          <BookingProgress
            status={booking.status}
            audience="admin"
            reason={
              booking.rejectReason ||
              booking.revisedReason ||
              (booking.status === 'CANCELLED'
                ? booking.timeline[booking.timeline.length - 1]?.note
                : undefined)
            }
          />

          {/* 4 summary cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[12.5px]">
            <div className="rounded-xl border border-[#DDE3DC] bg-[#FBF9F4]/70 p-3.5 space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#5B6A62]">
                Customer
              </div>
              <div className="text-[14px] font-semibold text-[#173E34]">{booking.customerName}</div>
              {booking.customerPhone && (
                <a
                  href={`tel:${booking.customerPhone}`}
                  className="flex items-center gap-1.5 text-[#356B55] hover:underline tabular-nums"
                >
                  <Phone className="w-3.5 h-3.5 shrink-0" />
                  {booking.customerPhone}
                </a>
              )}
              {booking.customerEmail && (
                <a
                  href={`mailto:${booking.customerEmail}`}
                  className="flex items-center gap-1.5 text-[#5B6A62] hover:text-[#173E34] hover:underline truncate"
                >
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{booking.customerEmail}</span>
                </a>
              )}
            </div>

            <div className="rounded-xl border border-[#DDE3DC] bg-[#FBF9F4]/70 p-3.5 space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#5B6A62]">
                Branch & Timing
              </div>
              <div className="text-[14px] font-semibold text-[#173E34]">
                {loc ? `${loc.name} (${loc.code})` : 'Archived branch'}
              </div>
              <div className="tabular-nums text-[#45544C]">
                {booking.displayFrom} → {booking.displayTo}
              </div>
              <div className="text-[12px] text-[#5B6A62]">
                {booking.rentalMode === 'FULL_DAY' ? 'Full-day rental' : 'Hourly rental'} ·{' '}
                <strong className="text-[#173E34]">{durationLabel}</strong>
              </div>
            </div>

            <div className="rounded-xl border border-[#DDE3DC] bg-[#FBF9F4]/70 p-3.5 space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#5B6A62]">
                Fulfilment & Venue
              </div>
              <div className="text-[#173E34] font-semibold">
                {booking.outboundMethod === 'DELIVERY' ? 'Venue delivery' : 'Branch pickup'}
              </div>
              <div className="text-[#5B6A62]">
                Return:{' '}
                <strong className="text-[#45544C]">
                  {booking.returnMethod === 'SHOP_COLLECTION'
                    ? 'Branch collection'
                    : 'Customer drop-off'}
                </strong>
              </div>
              {booking.deliveryAddress && (
                <div className="text-[12px] text-[#45544C] pt-0.5 leading-snug">
                  {booking.deliveryAddress}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-[#DDE3DC] bg-[#FBF9F4]/70 p-3.5 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#5B6A62]">
                Status Breakdown
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#5B6A62]">Payment</span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${PAYMENT_STATUS_META[booking.paymentStatus].tone}`}
                  >
                    {PAYMENT_STATUS_META[booking.paymentStatus].label}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#5B6A62]">Fulfilment</span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${FULFILMENT_STATUS_META[booking.fulfilmentStatus].tone}`}
                  >
                    {FULFILMENT_STATUS_META[booking.fulfilmentStatus].label}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-0.5 border-t border-[#EAE5DC]">
                  <span className="text-[#5B6A62]">Items</span>
                  <strong className="text-[#173E34] tabular-nums">
                    {booking.items.length} line {booking.items.length === 1 ? 'item' : 'items'}
                  </strong>
                </div>
              </div>
            </div>
          </div>

          {(booking.customerNote || booking.adminNote || booking.revisedReason || booking.rejectReason) && (
            <div className="rounded-xl border border-[#DDE3DC] bg-[#F7F9F5] p-3.5 space-y-1.5 text-[13px]">
              {booking.customerNote && (
                <p className="text-[#45544C]">
                  <strong className="text-[#173E34]">Customer note:</strong> {booking.customerNote}
                </p>
              )}
              {booking.adminNote && (
                <p className="text-[#45544C]">
                  <strong className="text-[#173E34]">Admin note:</strong> {booking.adminNote}
                </p>
              )}
              {booking.revisedReason && (
                <p className="text-blue-900">
                  <strong>Revision note:</strong> {booking.revisedReason}
                </p>
              )}
              {booking.rejectReason && (
                <p className="text-rose-800">
                  <strong>Rejection reason:</strong> {booking.rejectReason}
                </p>
              )}
            </div>
          )}

          {/* Godown picking list */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-[14px] font-semibold text-[#173E34]">
                Godown picking list
              </h4>
              <span className="text-[12px] text-[#5B6A62]">
                {loc ? `${loc.name} godown` : 'Branch'} · {durationLabel}
              </span>
            </div>
            <div className="rounded-xl border border-[#DDE3DC] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="rows rows-pick w-full text-[13px]">
                  <thead className="bg-[#F7F9F5] text-[#5B6A62] text-[12px]">
                    <tr>
                      <th className="text-left px-4 py-2.5 font-semibold">Item & Category Code</th>
                      <th className="text-right px-4 py-2.5 font-semibold">Qty</th>
                      <th className="text-right px-4 py-2.5 font-semibold">Rate</th>
                      <th className="text-right px-4 py-2.5 font-semibold">Line Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1EB]">
                    {booking.items.map((bi) => {
                      const meta = data.items.find((i) => i.id === bi.itemId);
                      const cat = meta
                        ? data.categories.find((c) => c.id === meta.categoryId)
                        : undefined;
                      return (
                        <tr key={bi.itemId}>
                          <td className="c-id px-4 py-3">
                            <div className="flex items-center gap-3">
                              {meta && (
                                <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 border border-[#DDE3DC] bg-[#FBF9F4]">
                                  <ItemMedia
                                    src={meta.image}
                                    alt={meta.name}
                                    categoryId={meta.categoryId}
                                    iconSize={18}
                                  />
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="font-semibold text-[#173E34]">
                                  {meta?.name || bi.itemId}
                                </div>
                                <div className="text-[11.5px] text-[#5B6A62] flex flex-wrap items-center gap-1.5 mt-0.5">
                                  {cat && <span>{cat.name}</span>}
                                  {cat && meta?.code && <span>·</span>}
                                  {meta?.code && (
                                    <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-[#F3F5F2] border border-[#DDE3DC] text-[#173E34]">
                                      {meta.code}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="c-who px-4 py-3 text-right font-semibold text-[#173E34] tabular-nums whitespace-nowrap">
                            {bi.quantity} {meta ? UNIT_LABELS[meta.unit].plural : ''}
                          </td>
                          <td className="c-when px-4 py-3 text-right text-[#5B6A62] tabular-nums whitespace-nowrap">
                            {formatCurrency(bi.unitRateSnapshot)}
                          </td>
                          <td className="c-total px-4 py-3 text-right font-semibold text-[#173E34] tabular-nums whitespace-nowrap">
                            {formatCurrency(bi.lineTotalSnapshot)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-[#F7F9F5] border-t border-[#DDE3DC] text-[13px]">
                    <tr>
                      <td colSpan={3} className="px-4 py-2 text-[#5B6A62]">
                        Item rental estimate ({booking.items.length} line{' '}
                        {booking.items.length === 1 ? 'item' : 'items'})
                      </td>
                      <td className="px-4 py-2 text-right font-semibold text-[#173E34] tabular-nums">
                        {formatCurrency(booking.subtotal)}
                      </td>
                    </tr>
                    <tr>
                      <td colSpan={3} className="px-4 py-1.5 text-[12px] text-[#5B6A62]">
                        Delivery / collection
                      </td>
                      <td className="px-4 py-1.5 text-right text-[12px] text-[#5B6A62] tabular-nums">
                        {booking.deliveryFee > 0
                          ? formatCurrency(booking.deliveryFee)
                          : 'Confirmed separately by branch'}
                      </td>
                    </tr>
                    <tr className="border-t border-[#DDE3DC]">
                      <td colSpan={3} className="px-4 py-2.5 font-semibold text-[#173E34]">
                        Estimated total
                      </td>
                      <td className="px-4 py-2.5 text-right text-[15px] font-semibold text-[#173E34] tabular-nums">
                        {formatCurrency(booking.estimatedTotal)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>

          {/* Timeline */}
          <div>
            <h4 className="text-[14px] font-semibold text-[#173E34] mb-2.5">
              Status & audit timeline
            </h4>
            {booking.timeline.length === 0 ? (
              <p className="text-[13px] text-[#5B6A62]">No status events recorded yet.</p>
            ) : (
              <ol className="space-y-3 border-l-2 border-[#DDE3DC] pl-4 ml-1.5">
                {booking.timeline.map((ev) => (
                  <li key={ev.id} className="relative">
                    <span className="absolute -left-[21px] top-1.5 w-2.5 h-2.5 rounded-full bg-[#173E34]" />
                    <div className="text-[13.5px] font-semibold text-[#173E34]">{ev.label}</div>
                    <div className="text-[12px] text-[#5B6A62] tabular-nums">
                      {ev.timestamp} · {ev.actor}
                    </div>
                    {ev.note && <p className="text-[12.5px] text-[#45544C] mt-0.5">{ev.note}</p>}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>

        {error && (
          <p role="alert" className="print-hide px-5 sm:px-6 py-3 border-t border-rose-200 bg-rose-50 text-[13px] font-medium text-rose-800">
            {error}
          </p>
        )}

        {/* Footer actions */}
        <div className="slip-actions print-hide px-5 sm:px-6 py-3.5 border-t border-[#DDE3DC] bg-[#FBF9F4] flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Print slip"
              onClick={() => window.print()}
              className="slip-print inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#DDE3DC] bg-white hover:border-[#173E34] text-[#173E34] text-[13px] font-medium cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span className="max-md:hidden">Print slip</span>
            </button>
            <button
              type="button"
              onClick={close}
              className="max-md:hidden px-3.5 py-2 rounded-lg border border-[#DDE3DC] bg-white hover:border-[#173E34] text-[#5B6A62] text-[13px] font-medium cursor-pointer"
            >
              Close
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {booking.status === 'PENDING_APPROVAL' && (
              <>
                <button
                  disabled={busyActionKey === `approve-${booking.id}`}
                  onClick={onApprove}
                  className="px-3.5 py-2 rounded-lg bg-[#1F7A52] hover:bg-[#176141] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-60"
                >
                  Approve
                </button>
                <button
                  onClick={onOpenReject}
                  className="px-3.5 py-2 rounded-lg border border-rose-300 bg-white text-rose-700 hover:bg-rose-50 text-[13px] font-semibold cursor-pointer"
                >
                  Reject
                </button>
              </>
            )}
            {onTransition && booking.status === 'APPROVED' && (
              <button
                disabled={busyActionKey === `confirm-${booking.id}`}
                onClick={() => onTransition('confirm', `Confirmed ${booking.bookingNumber}.`)}
                className="px-3.5 py-2 rounded-lg bg-[#173E34] hover:bg-[#235945] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-60"
              >
                Confirm
              </button>
            )}
            {onTransition && booking.status === 'CONFIRMED' && (
              <button
                disabled={busyActionKey === `handover-${booking.id}`}
                onClick={() =>
                  onTransition('handover', `Marked ${booking.bookingNumber} handed over.`)
                }
                className="px-3.5 py-2 rounded-lg bg-[#173E34] hover:bg-[#235945] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-60"
              >
                Hand over
              </button>
            )}
            {onTransition && booking.status === 'IN_PROGRESS' && (
              <button
                disabled={busyActionKey === `return_initiate-${booking.id}`}
                onClick={() =>
                  onTransition('return_initiate', `Return initiated for ${booking.bookingNumber}.`)
                }
                className="px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 text-[13px] font-semibold cursor-pointer disabled:opacity-60"
              >
                Return due
              </button>
            )}
            {onTransition &&
              (booking.status === 'IN_PROGRESS' || booking.status === 'RETURN_PENDING') && (
                <button
                  disabled={busyActionKey === `complete-${booking.id}`}
                  onClick={() =>
                    onTransition(
                      'complete',
                      `Marked ${booking.bookingNumber} returned & completed.`
                    )
                  }
                  className="px-3.5 py-2 rounded-lg bg-[#1F7A52] hover:bg-[#176141] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-60"
                >
                  Mark returned
                </button>
              )}
            {onCancel &&
              ['APPROVED', 'CONFIRMED', 'AWAITING_CUSTOMER_ACCEPTANCE'].includes(
                booking.status
              ) && (
                <button
                  type="button"
                  disabled={busyActionKey === `cancel-${booking.id}`}
                  onClick={onCancel}
                  className="px-3.5 py-2 rounded-lg border border-[#DDE3DC] bg-white text-[#5B6A62] hover:border-rose-300 hover:text-rose-700 text-[13px] font-medium cursor-pointer disabled:opacity-60"
                >
                  Cancel booking
                </button>
              )}
          </div>
        </div>
      </div>
    </Sheet>
  );
}
