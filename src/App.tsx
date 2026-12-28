import { changePage, useScrollReveals } from './utils/customerMotion';
import { useCallback, useEffect, useState } from 'react';
import {
  adjustInventoryApi,
  BookingTransitionAction,
  businessDate,
  Business,
  BusinessContext,
  createBookingApi,
  CreateBookingPayload,
  createMaintenanceApi,
  CreateMaintenancePayload,
  InventoryAdjustPayload,
  InventoryTransferPayload,
  listAuditLogsApi,
  listBookingsApi,
  listMaintenanceApi,
  loadBusiness,
  transferInventoryApi,
  transitionBookingApi,
  updateMaintenanceStatusApi,
} from './business';
import {
  AppView,
  AuditLogEntry,
  AvailabilitySearchState,
  Booking,
  LocationInventoryRecord,
  MaintenanceTask,
} from './types';
import {
  INITIAL_AUDIT_LOGS,
  INITIAL_BOOKINGS,
  INITIAL_MAINTENANCE,
} from './data/mockData';
import { cancelIntro, Intro, introPending } from './components/Intro';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { HomeView } from './components/HomeView';
import { BookingFlowView } from './components/BookingFlowView';
import { MyBookingsView } from './components/MyBookingsView';
import { AboutView, HowItWorksView, LocationsView } from './components/InfoViews';
import { AdminPortalView } from './components/AdminPortalView';

export function App() {
  const [data, setData] = useState<Business>();
  const [error, setError] = useState('');
  const [intro, setIntro] = useState(introPending);
  useEffect(() => {
    let live = true;
    loadBusiness().then(result => { if (live) setData(result); })
      .catch(err => { if (live) { cancelIntro(); setIntro(false); setError(err.message); } });
    return () => { live = false; };
  }, []);
  if (!data) return <div className="boot" role="status">{error || 'Loading rentals...'}
    {error && <button className="block mx-auto mt-3 underline" onClick={() => location.reload()}>Try again</button>}
  </div>;
  return <BusinessContext.Provider value={data}>
    {intro && <Intro onDone={() => setIntro(false)} />}
    <Store data={data} onChange={setData} />
  </BusinessContext.Provider>;
}

function Store({ data, onChange }: { data: Business; onChange: (data: Business) => void }) {
  const { categories, items, inventory, locations, profile, storage } = data;
  const isPostgres = storage === 'postgres';
  useEffect(() => { document.title = profile.name + ' \u2014 ' + profile.tagline; }, [profile]);
  const [view, setView] = useState<AppView>('home');
  const [search, setSearch] = useState<AvailabilitySearchState>(() => ({
    locationId: locations[0].id,
    rentalMode: 'FULL_DAY',
    fromDate: businessDate(1),
    fromTime: '10:00',
    toDate: businessDate(4),
    toTime: '18:00',
  }));
  const [preselectedCategory, setPreselectedCategory] = useState<string | null>(null);
  const [bookings, setBookings] = useState<Booking[]>(() => (isPostgres ? [] : INITIAL_BOOKINGS));
  const [maintenance, setMaintenance] = useState<MaintenanceTask[]>(() =>
    isPostgres ? [] : INITIAL_MAINTENANCE
  );
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(() =>
    isPostgres ? [] : INITIAL_AUDIT_LOGS
  );
  const [opsLoading, setOpsLoading] = useState<boolean>(isPostgres);
  const [opsError, setOpsError] = useState<string | null>(null);

  const refreshOps = useCallback(async () => {
    if (!isPostgres) return;
    setOpsLoading(true);
    setOpsError(null);
    try {
      const [liveBookings, liveMaintenance, liveAudit] = await Promise.all([
        listBookingsApi(),
        listMaintenanceApi(),
        listAuditLogsApi(),
      ]);
      setBookings(liveBookings);
      setMaintenance(liveMaintenance);
      setAuditLogs(liveAudit);
    } catch (err) {
      setOpsError(err instanceof Error ? err.message : 'Unable to load live records.');
    } finally {
      setOpsLoading(false);
    }
  }, [isPostgres]);

  useEffect(() => {
    if (isPostgres) {
      void refreshOps();
    }
  }, [isPostgres, refreshOps]);

  useScrollReveals(view);

  const navigate = (next: AppView, category: string | null = null) => {
    const update = () => {
      setPreselectedCategory(category);
      setView(next);
    };
    if (next === 'admin' || view === 'admin' || next === view) {
      update();
      window.scrollTo({ top: 0, behavior: next === view ? 'auto' : 'instant' });
      return;
    }
    changePage(update);
  };

  const handleSelectCategory = (categoryId: string) => {
    navigate('booking', categoryId);
  };

  const handleSelectLocation = (locationId: string) => {
    setSearch((prev) => ({ ...prev, locationId }));
    navigate('booking');
  };

  const handleCreateBookingLocal = (newBooking: Booking) => {
    setBookings((prev) => [newBooking, ...prev]);
    setAuditLogs((prev) => [
      {
        id: `aud-${Date.now()}`,
        timestamp: newBooking.createdAt,
        actor: newBooking.customerName,
        role: 'CUSTOMER',
        locationId: newBooking.locationId,
        action: 'BOOKING_REQUESTED',
        entity: newBooking.bookingNumber,
        details: `Created pending hold for ${newBooking.items.length} line item(s).`,
      },
      ...prev,
    ]);
  };

  const handleCreateBookingRequest = async (payload: CreateBookingPayload): Promise<Booking> => {
    const created = await createBookingApi(payload);
    setBookings((prev) => {
      if (prev.some((b) => b.id === created.id)) return prev;
      return [created, ...prev];
    });
    void refreshOps();
    return created;
  };

  const applyLocalTransition = (
    bookingId: string,
    status: Booking['status'],
    label: string,
    actor: string,
    action: string,
    note?: string
  ) => {
    const ts = new Date().toLocaleString('en-IN');
    setBookings((prev) =>
      prev.map((b) =>
        b.id === bookingId
          ? {
              ...b,
              status,
              rejectReason: status === 'REJECTED' ? note : b.rejectReason,
              timeline: [
                ...b.timeline,
                { id: `t-${Date.now()}`, label, timestamp: ts, actor, note },
              ],
            }
          : b
      )
    );
    const bk = bookings.find((b) => b.id === bookingId);
    if (bk) {
      setAuditLogs((prev) => [
        {
          id: `aud-${Date.now()}`,
          timestamp: ts,
          actor,
          role: actor === 'Super Admin' ? 'SUPER_ADMIN' : 'CUSTOMER',
          locationId: bk.locationId,
          action,
          entity: bk.bookingNumber,
          details: note || label,
        },
        ...prev,
      ]);
    }
  };

  const runTransition = async (
    bookingId: string,
    action: BookingTransitionAction,
    fallbackStatus: Booking['status'],
    label: string,
    actor: string,
    auditAction: string,
    reason?: string
  ) => {
    if (isPostgres) {
      const updated = await transitionBookingApi(bookingId, {
        action,
        actor,
        reason,
        note: reason,
      });
      setBookings((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      void listAuditLogsApi().then(setAuditLogs).catch(() => {});
      return;
    }
    applyLocalTransition(bookingId, fallbackStatus, label, actor, auditAction, reason);
  };

  const patchStoreInventory = (rows?: LocationInventoryRecord[], revision?: number) => {
    if (!rows?.length && revision === undefined) return;
    onChange({
      ...data,
      revision: revision ?? data.revision,
      inventory: rows?.length
        ? (() => {
            const next = [...data.inventory];
            for (const row of rows) {
              const idx = next.findIndex(
                (r) => r.locationId === row.locationId && r.itemId === row.itemId
              );
              if (idx >= 0) next[idx] = row;
              else next.push(row);
            }
            return next;
          })()
        : data.inventory,
    });
  };

  const handleAdjustInventory = async (payload: InventoryAdjustPayload) => {
    if (!isPostgres) {
      const existing = data.inventory.find(
        (r) => r.locationId === payload.locationId && r.itemId === payload.itemId
      );
      if (!existing) return;
      const updated: LocationInventoryRecord = {
        ...existing,
        onHandQty: payload.onHandQty ?? existing.onHandQty,
        maintenanceQty: payload.maintenanceQty ?? existing.maintenanceQty,
        adminBlockQty: payload.adminBlockQty ?? existing.adminBlockQty,
      };
      patchStoreInventory([updated]);
      setAuditLogs((prev) => [
        {
          id: `aud-${Date.now()}`,
          timestamp: new Date().toLocaleString('en-IN'),
          actor: payload.actor || 'Super Admin',
          role: 'SUPER_ADMIN',
          locationId: payload.locationId,
          action: 'STOCK_ADJUSTED',
          entity: payload.itemId,
          details: payload.reason,
        },
        ...prev,
      ]);
      return { updatedRows: [updated] };
    }
    const res = await adjustInventoryApi(payload);
    const updatedRows = res.inventory ? [res.inventory] : undefined;
    patchStoreInventory(updatedRows);
    void listAuditLogsApi().then(setAuditLogs).catch(() => {});
    return { updatedRows };
  };

  const handleTransferInventory = async (payload: InventoryTransferPayload) => {
    if (!isPostgres) {
      const from = data.inventory.find(
        (r) => r.locationId === payload.fromLocationId && r.itemId === payload.itemId
      );
      const to = data.inventory.find(
        (r) => r.locationId === payload.toLocationId && r.itemId === payload.itemId
      );
      if (!from || !to) return;
      const updatedFrom = { ...from, onHandQty: from.onHandQty - payload.quantity };
      const updatedTo = { ...to, onHandQty: to.onHandQty + payload.quantity };
      patchStoreInventory([updatedFrom, updatedTo]);
      setAuditLogs((prev) => [
        {
          id: `aud-${Date.now()}`,
          timestamp: new Date().toLocaleString('en-IN'),
          actor: payload.actor || 'Super Admin',
          role: 'SUPER_ADMIN',
          locationId: payload.fromLocationId,
          action: 'STOCK_TRANSFERRED',
          entity: payload.itemId,
          details: `Transferred ${payload.quantity} to ${payload.toLocationId}: ${payload.reason}`,
        },
        ...prev,
      ]);
      return { updatedRows: [updatedFrom, updatedTo] };
    }
    const res = await transferInventoryApi(payload);
    const updatedRows = [res.from, res.to].filter(Boolean) as LocationInventoryRecord[];
    patchStoreInventory(updatedRows);
    void listAuditLogsApi().then(setAuditLogs).catch(() => {});
    return { updatedRows };
  };

  const handleCreateMaintenance = async (payload: CreateMaintenancePayload) => {
    if (!isPostgres) {
      const task: MaintenanceTask = {
        id: `mnt-${Date.now()}`,
        locationId: payload.locationId,
        itemId: payload.itemId,
        quantity: payload.quantity,
        issueType: payload.issueType,
        description: payload.description,
        status: 'OPEN',
        reportedBy: payload.reportedBy,
        expectedCompletion: payload.expectedCompletion,
        createdAt: businessDate(),
      };
      setMaintenance((prev) => [task, ...prev]);
      const rec = data.inventory.find(
        (r) => r.locationId === payload.locationId && r.itemId === payload.itemId
      );
      const updatedRows = rec
        ? [{ ...rec, maintenanceQty: rec.maintenanceQty + payload.quantity }]
        : undefined;
      patchStoreInventory(updatedRows);
      setAuditLogs((prev) => [
        {
          id: `aud-${Date.now()}`,
          timestamp: new Date().toLocaleString('en-IN'),
          actor: payload.reportedBy,
          role: 'SUPER_ADMIN',
          locationId: payload.locationId,
          action: 'MAINTENANCE_CREATED',
          entity: task.id,
          details: `${payload.quantity} unit(s): ${payload.description}`,
        },
        ...prev,
      ]);
      return { updatedRows };
    }
    const res = await createMaintenanceApi(payload);
    const updatedRows = res.inventory ? [res.inventory] : undefined;
    patchStoreInventory(updatedRows);
    await refreshOps();
    return { updatedRows };
  };

  const handleUpdateMaintenance = async (id: string, status: MaintenanceTask['status']) => {
    if (!isPostgres) {
      const existing = maintenance.find((m) => m.id === id);
      if (!existing) return;
      setMaintenance((prev) => prev.map((m) => (m.id === id ? { ...m, status } : m)));
      let updatedRows: LocationInventoryRecord[] | undefined;
      if (status === 'COMPLETED' && existing.status !== 'COMPLETED') {
        const rec = data.inventory.find(
          (r) => r.locationId === existing.locationId && r.itemId === existing.itemId
        );
        if (rec) {
          updatedRows = [
            { ...rec, maintenanceQty: Math.max(0, rec.maintenanceQty - existing.quantity) },
          ];
          patchStoreInventory(updatedRows);
        }
      }
      setAuditLogs((prev) => [
        {
          id: `aud-${Date.now()}`,
          timestamp: new Date().toLocaleString('en-IN'),
          actor: 'Super Admin',
          role: 'SUPER_ADMIN',
          locationId: existing.locationId,
          action: status === 'COMPLETED' ? 'MAINTENANCE_COMPLETED' : 'MAINTENANCE_UPDATED',
          entity: existing.id,
          details: `Status set to ${status}`,
        },
        ...prev,
      ]);
      return { updatedRows };
    }
    const res = await updateMaintenanceStatusApi(id, status, status === 'COMPLETED');
    const updatedRows = res.inventory ? [res.inventory] : undefined;
    patchStoreInventory(updatedRows);
    await refreshOps();
    return { updatedRows };
  };

  if (view === 'admin') {
    return (
      <AdminPortalView
        bookings={bookings}
        maintenance={maintenance}
        auditLogs={auditLogs}
        onApprove={(id) =>
          runTransition(
            id,
            'approve',
            'APPROVED',
            'Approved by admin',
            'Super Admin',
            'BOOKING_APPROVED',
            'Multi-item reservation hold verified and approved.'
          )
        }
        onReject={(id, reason) =>
          runTransition(
            id,
            'reject',
            'REJECTED',
            'Request rejected by admin',
            'Super Admin',
            'BOOKING_REJECTED',
            reason
          )
        }
        onCancel={(id, reason) =>
          runTransition(
            id,
            'cancel',
            'CANCELLED',
            'Booking cancelled by admin',
            'Super Admin',
            'BOOKING_CANCELLED',
            reason || 'Cancelled by branch admin.'
          )
        }
        onAdjustInventory={handleAdjustInventory}
        onTransferInventory={handleTransferInventory}
        onCreateMaintenance={handleCreateMaintenance}
        onUpdateMaintenance={handleUpdateMaintenance}
        onRefreshOps={refreshOps}
        onExitAdmin={(fresh) => {
          if (fresh) {
            onChange(fresh);
            if (!fresh.locations.some((l) => l.id === search.locationId)) {
              setSearch((prev) => ({ ...prev, locationId: fresh.locations[0].id }));
            }
          }
          if (isPostgres) void refreshOps();
          navigate('home');
        }}
      />
    );
  }

  const pendingCount = bookings.filter(
    (b) => b.status === 'PENDING_APPROVAL' || b.status === 'AWAITING_CUSTOMER_ACCEPTANCE'
  ).length;

  return (
    <div className="customer-site min-h-screen flex flex-col bg-[#FBF9F4]">
      <Navbar
        activeView={view}
        categories={categories}
        onNavigate={navigate}
        onSelectCategory={handleSelectCategory}
        pendingCount={pendingCount}
      />
      <main className="customer-page flex-1" tabIndex={-1}>
        {view === 'home' && (
          <HomeView
            search={search}
            categories={categories}
            items={items}
            onChangeSearch={setSearch}
            onCheckAvailability={() => navigate('booking')}
            onSelectCategory={handleSelectCategory}
            onSelectLocation={handleSelectLocation}
            onNavigate={navigate}
          />
        )}
        {view === 'booking' && (
          <BookingFlowView
            search={search}
            categories={categories}
            items={items}
            onChangeSearch={setSearch}
            inventory={inventory}
            bookings={bookings}
            selectedCategoryFilter={preselectedCategory ?? 'ALL'}
            setSelectedCategoryFilter={setPreselectedCategory}
            storage={storage}
            onSubmitBooking={handleCreateBookingLocal}
            onSubmitBookingRequest={handleCreateBookingRequest}
            onViewMyBookings={() => navigate('my-bookings')}
          />
        )}
        {view === 'my-bookings' && (
          <MyBookingsView
            bookings={bookings}
            items={items}
            loading={opsLoading}
            error={opsError}
            onRefresh={isPostgres ? refreshOps : undefined}
            onAcceptOffer={(id) =>
              runTransition(
                id,
                'accept_offer',
                'APPROVED',
                'Customer accepted revised offer',
                'Customer',
                'OFFER_ACCEPTED'
              )
            }
            onDeclineOffer={(id) =>
              runTransition(
                id,
                'decline_offer',
                'CANCELLED',
                'Customer declined revised offer',
                'Customer',
                'OFFER_DECLINED'
              )
            }
            onCancelBooking={(id) =>
              runTransition(
                id,
                'cancel',
                'CANCELLED',
                'Booking cancelled by customer',
                'Customer',
                'BOOKING_CANCELLED'
              )
            }
            onStartNewBooking={() => navigate('booking')}
          />
        )}
        {view === 'locations' && (
          <LocationsView
            inventory={inventory}
            categories={categories}
            items={items}
            onSelectLocation={handleSelectLocation}
          />
        )}
        {view === 'how-it-works' && (
          <HowItWorksView onBookNow={() => navigate('booking')} />
        )}
        {view === 'about' && (
          <AboutView
            categoryCount={categories.filter((c) => c.active).length}
            itemCount={items.filter((i) => i.active).length}
            onBookNow={() => navigate('booking')}
          />
        )}
      </main>
      <Footer onNavigate={navigate} />
    </div>
  );
}

export default App;
