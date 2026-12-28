import { changePage, useScrollReveals } from './utils/customerMotion';
import { useEffect, useState } from 'react';
import { businessDate, Business, BusinessContext, loadBusiness } from './business';
import {
  AppView,
  AuditLogEntry,
  AvailabilitySearchState,
  Booking,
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

function Store({data, onChange}: {data: Business; onChange: (data: Business) => void}) {
  const { categories, items, inventory, locations, profile } = data;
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
  const [bookings, setBookings] = useState<Booking[]>(INITIAL_BOOKINGS);
  const [maintenance] = useState(INITIAL_MAINTENANCE);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(INITIAL_AUDIT_LOGS);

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

  if (view === 'admin') {
    return (
      <AdminPortalView
        bookings={bookings}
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
        onExitAdmin={(fresh) => {
          if (fresh) {
            onChange(fresh);
            if (!fresh.locations.some(l => l.id === search.locationId))
              setSearch(prev => ({ ...prev, locationId: fresh.locations[0].id }));
          }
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
