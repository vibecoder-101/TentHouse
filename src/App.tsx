import React, { useState } from 'react';
import {
  AppView,
  AuditLogEntry,
  AvailabilitySearchState,
  Booking,
  LocationInventoryRecord,
  RentalCategory,
  RentalItem,
} from './types';
import {
  INITIAL_AUDIT_LOGS,
  INITIAL_BOOKINGS,
  INITIAL_CATEGORIES,
  INITIAL_INVENTORY,
  INITIAL_ITEMS,
  INITIAL_MAINTENANCE,
} from './data/mockData';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { HomeView } from './components/HomeView';
import { BookingFlowView } from './components/BookingFlowView';
import { MyBookingsView } from './components/MyBookingsView';
import { AboutView, HowItWorksView, LocationsView } from './components/InfoViews';
import { AdminPortalView } from './components/AdminPortalView';

export function App() {
  const [view, setView] = useState<AppView>('home');
  const [search, setSearch] = useState<AvailabilitySearchState>({
    locationId: 'loc-vja',
    rentalMode: 'FULL_DAY',
    fromDate: '2026-12-24',
    fromTime: '10:00',
    toDate: '2026-12-27',
    toTime: '18:00',
  });
  const [preselectedCategory, setPreselectedCategory] = useState<string | null>(null);
  const [categories, setCategories] = useState<RentalCategory[]>(INITIAL_CATEGORIES);
  const [items, setItems] = useState<RentalItem[]>(INITIAL_ITEMS);
  const [bookings, setBookings] = useState<Booking[]>(INITIAL_BOOKINGS);
  const [inventory, setInventory] = useState<LocationInventoryRecord[]>(INITIAL_INVENTORY);
  const [maintenance] = useState(INITIAL_MAINTENANCE);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(INITIAL_AUDIT_LOGS);

  const navigate = (next: AppView) => {
    setView(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectCategory = (categoryId: string) => {
    setPreselectedCategory(categoryId);
    navigate('booking');
  };

  const handleSelectLocation = (locationId: string) => {
    setSearch((prev) => ({ ...prev, locationId }));
    navigate('booking');
  };

  const handleAddCategory = (cat: RentalCategory) => {
    setCategories((prev) => [...prev, cat]);
    setAuditLogs((prev) => [
      {
        id: `aud-${Date.now()}`,
        timestamp: '22 Dec 2026, 09:20 PM',
        actor: 'Super Admin',
        role: 'SUPER_ADMIN',
        locationId: 'ALL',
        action: 'CATEGORY_CREATED',
        entity: cat.code,
        details: `Created new rental category "${cat.name}".`,
      },
      ...prev,
    ]);
  };

  const handleToggleCategory = (categoryId: string) => {
    setCategories((prev) =>
      prev.map((c) => (c.id === categoryId ? { ...c, active: !c.active } : c))
    );
  };

  const handleAddItem = (item: RentalItem, stockByLocation: Record<string, number>) => {
    setItems((prev) => [item, ...prev]);
    setInventory((prev) => [
      ...prev,
      ...Object.entries(stockByLocation).map(([locationId, onHandQty]) => ({
        locationId,
        itemId: item.id,
        onHandQty,
        maintenanceQty: 0,
        adminBlockQty: 0,
      })),
    ]);
    setAuditLogs((prev) => [
      {
        id: `aud-${Date.now()}`,
        timestamp: '22 Dec 2026, 09:22 PM',
        actor: 'Super Admin',
        role: 'SUPER_ADMIN',
        locationId: 'ALL',
        action: 'ITEM_CREATED',
        entity: item.code,
        details: `Added "${item.name}" (${item.unit}) to live catalog across 3 branches.`,
      },
      ...prev,
    ]);
  };

  const handleToggleItem = (itemId: string) => {
    setItems((prev) =>
      prev.map((i) => (i.id === itemId ? { ...i, active: !i.active } : i))
    );
  };

  const handleUpdateStock = (locationId: string, itemId: string, onHandQty: number) => {
    setInventory((prev) =>
      prev.map((r) =>
        r.locationId === locationId && r.itemId === itemId ? { ...r, onHandQty } : r
      )
    );
  };

  const handleCreateBooking = (newBooking: Booking) => {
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

  const appendTimelineAndAudit = (
    bookingId: string,
    status: Booking['status'],
    label: string,
    actor: string,
    action: string,
    note?: string
  ) => {
    const ts = '22 Dec 2026, 09:25 PM';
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

  if (view === 'admin') {
    return (
      <AdminPortalView
        bookings={bookings}
        categories={categories}
        items={items}
        inventory={inventory}
        maintenance={maintenance}
        auditLogs={auditLogs}
        onApprove={(id) =>
          appendTimelineAndAudit(
            id,
            'APPROVED',
            'Approved by admin',
            'Super Admin',
            'BOOKING_APPROVED',
            'Multi-item reservation hold verified and approved.'
          )
        }
        onReject={(id, reason) =>
          appendTimelineAndAudit(
            id,
            'REJECTED',
            'Request rejected by admin',
            'Super Admin',
            'BOOKING_REJECTED',
            reason
          )
        }
        onAddCategory={handleAddCategory}
        onToggleCategory={handleToggleCategory}
        onAddItem={handleAddItem}
        onToggleItem={handleToggleItem}
        onUpdateStock={handleUpdateStock}
        onExitAdmin={() => navigate('home')}
      />
    );
  }

  const pendingCount = bookings.filter(
    (b) => b.status === 'PENDING_APPROVAL' || b.status === 'AWAITING_CUSTOMER_ACCEPTANCE'
  ).length;

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F5]">
      <Navbar
        activeView={view}
        categories={categories}
        onNavigate={navigate}
        onSelectCategory={handleSelectCategory}
        pendingCount={pendingCount}
      />
      <main className="flex-1">
        {view === 'home' && (
          <HomeView
            search={search}
            categories={categories}
            items={items}
            onChangeSearch={setSearch}
            onCheckAvailability={() => {
              setPreselectedCategory(null);
              navigate('booking');
            }}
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
            initialCategoryId={preselectedCategory}
            onSubmitBooking={handleCreateBooking}
            onViewMyBookings={() => navigate('my-bookings')}
          />
        )}
        {view === 'my-bookings' && (
          <MyBookingsView
            bookings={bookings}
            items={items}
            onAcceptOffer={(id) =>
              appendTimelineAndAudit(
                id,
                'APPROVED',
                'Customer accepted revised offer',
                'Customer',
                'OFFER_ACCEPTED'
              )
            }
            onDeclineOffer={(id) =>
              appendTimelineAndAudit(
                id,
                'CANCELLED',
                'Customer declined revised offer',
                'Customer',
                'OFFER_DECLINED'
              )
            }
            onCancelBooking={(id) =>
              appendTimelineAndAudit(
                id,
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
