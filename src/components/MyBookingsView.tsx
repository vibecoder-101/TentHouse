import { useScrollReveals } from '../utils/customerMotion';
import { useBusiness } from '../business';
import React, { useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  MapPin,
  RefreshCw,
  Search,
  Truck,
  XCircle,
} from 'lucide-react';
import { Booking, BookingStatus, RentalCategory, RentalItem } from '../types';
import { STATUS_META } from '../data/mockData';
import { formatCurrency, UNIT_LABELS } from '../utils/availability';
import { StatusBadge } from './StatusBadge';
import {
  BookingProgress,
  CopyRefButton,
  formatBookingDuration,
  FULFILMENT_STATUS_META,
  PAYMENT_STATUS_META,
} from './BookingProgress';
import { ItemMedia } from './ItemMedia';

interface MyBookingsViewProps {
  bookings: Booking[];
  items: RentalItem[];
  categories?: RentalCategory[];
  loading?: boolean;
  error?: string | null;
  requiresLookup?: boolean;
  onRefresh?: () => Promise<void> | void;
  onLookupBooking?: (bookingNumber: string, phone?: string) => Promise<boolean>;
  onAcceptOffer: (bookingId: string) => Promise<void> | void;
  onDeclineOffer: (bookingId: string) => Promise<void> | void;
  onCancelBooking: (bookingId: string) => Promise<void> | void;
  onStartNewBooking: () => void;
}

const FILTER_TABS: Array<{ label: string; value: 'ALL' | BookingStatus }> = [
  { label: 'All', value: 'ALL' },
  { label: 'Awaiting approval', value: 'PENDING_APPROVAL' },
  { label: 'Action required', value: 'AWAITING_CUSTOMER_ACCEPTANCE' },
  { label: 'Confirmed', value: 'CONFIRMED' },
  { label: 'Completed', value: 'COMPLETED' },
];

export const MyBookingsView: React.FC<MyBookingsViewProps> = ({
  bookings,
  items,
  categories = [],
  loading,
  error,
  requiresLookup,
  onRefresh,
  onLookupBooking,
  onAcceptOffer,
  onDeclineOffer,
  onCancelBooking,
  onStartNewBooking,
}) => {
  const { locations: LOCATIONS } = useBusiness();
  const [filter, setFilter] = useState<'ALL' | BookingStatus>('ALL');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(bookings[0]?.id || '');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [lookupNumber, setLookupNumber] = useState('');
  const [lookupPhone, setLookupPhone] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupNotice, setLookupNotice] = useState<string | null>(null);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onLookupBooking) return;
    const trimmed = lookupNumber.trim();
    if (!trimmed) {
      setActionError('Enter your booking reference number.');
      return;
    }
    setLookupBusy(true);
    setActionError(null);
    setLookupNotice(null);
    try {
      const found = await onLookupBooking(trimmed, lookupPhone.trim() || undefined);
      if (!found) {
        setActionError(`No booking found matching "${trimmed}". Check your reference number and try again.`);
      } else {
        setLookupNotice(`Found booking ${trimmed.toUpperCase()}.`);
        setLookupNumber('');
        setLookupPhone('');
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to look up booking.');
    } finally {
      setLookupBusy(false);
    }
  };

  const runAction = async (bookingId: string, fn: (id: string) => Promise<void> | void) => {
    setBusyId(bookingId);
    setActionError(null);
    try {
      await fn(bookingId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update this booking.');
    } finally {
      setBusyId(null);
    }
  };

  useScrollReveals(filter + ':' + query, 'bookings');
  const filtered = bookings.filter((b) => {
    if (filter !== 'ALL' && b.status !== filter) return false;
    if (query.trim()) {
      const q = query.toLowerCase();
      return (
        b.bookingNumber.toLowerCase().includes(q) ||
        b.customerName.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const selected = filtered.find((b) => b.id === selectedId) || filtered[0] || null;
  const displayError = actionError || error;

  return (
    <div className="frame py-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-7">
        <div>
          <h1 className="text-[32px] sm:text-[42px] font-semibold tracking-tight text-[#173E34]">
            My bookings
          </h1>
        </div>
        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          {onRefresh && (
            <button
              type="button"
              onClick={() => onRefresh()}
              disabled={loading}
              aria-label="Refresh bookings"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#DDD7CC] bg-white hover:border-[#173E34] px-4 py-2.5 text-[14px] font-medium text-[#173E34] cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          )}
          <button
            onClick={onStartNewBooking}
            className="rounded-full bg-[#173E34] hover:bg-[#235945] text-white px-5 py-2.5 text-[14px] font-semibold cursor-pointer"
          >
            New rental request
          </button>
        </div>
      </div>

      {displayError && (
        <div role="alert" className="mb-5 flex items-start gap-2.5 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-[14px] text-rose-800">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{displayError}</span>
        </div>
      )}

      {lookupNotice && (
        <div role="status" className="mb-5 flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-[14px] text-emerald-900">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
          <span>{lookupNotice}</span>
        </div>
      )}

      {requiresLookup && onLookupBooking && (
        <form
          onSubmit={handleLookup}
          className="mb-6 bg-white rounded-2xl border border-[#EAE5DC] p-5 flex flex-col md:flex-row md:items-end gap-3"
        >
          <div className="flex-1 min-w-0">
            <label className="block text-[12px] font-semibold text-[#173E34] mb-1">
              Find my booking
            </label>
            <input
              type="text"
              data-testid="booking-lookup-number"
              value={lookupNumber}
              onChange={(e) => setLookupNumber(e.target.value)}
              placeholder="Enter booking reference (e.g., VJA-2026-0001)"
              className="w-full h-[42px] rounded-xl border border-[#DDD7CC] bg-[#FBF9F4] px-3.5 text-[14px]"
            />
          </div>
          <div className="w-full md:w-56">
            <label className="block text-[12px] font-semibold text-[#5B6A62] mb-1">
              Phone (optional)
            </label>
            <input
              type="tel"
              data-testid="booking-lookup-phone"
              value={lookupPhone}
              onChange={(e) => setLookupPhone(e.target.value)}
              placeholder="+91 98XXX XXXXX"
              className="w-full h-[42px] rounded-xl border border-[#DDD7CC] bg-[#FBF9F4] px-3.5 text-[14px]"
            />
          </div>
          <button
            type="submit"
            disabled={lookupBusy}
            data-testid="booking-lookup-submit"
            className="h-[42px] px-5 rounded-xl bg-[#173E34] hover:bg-[#235945] text-white text-[14px] font-semibold cursor-pointer disabled:opacity-60 shrink-0"
          >
            {lookupBusy ? 'Searching...' : 'Find booking'}
          </button>
        </form>
      )}

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div className="flex flex-wrap gap-2">
          {FILTER_TABS.map((t) => (
            <button
              key={t.value}
              onClick={() => setFilter(t.value)}
              className={`px-3.5 py-1.5 rounded-full text-[13px] font-medium border transition-colors cursor-pointer ${
                filter === t.value
                  ? 'bg-[#173E34] text-white border-[#173E34]'
                  : 'bg-white text-[#45544C] border-[#EAE5DC] hover:border-[#CFC9BE]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="relative w-full md:w-64">
          <Search className="w-4 h-4 text-[#5B6A62] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search booking number..."
            className="w-full h-[40px] rounded-xl border border-[#DDD7CC] bg-white pl-9 pr-3 text-[14px]"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-3">
          {filtered.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#EAE5DC] p-8 text-center text-[14px] text-[#5B6A62]">
              {requiresLookup && bookings.length === 0
                ? 'Submit a rental request or enter your booking reference above to track its status.'
                : 'No bookings match this filter.'}
            </div>
          ) : (
            filtered.map((bk) => {
              const loc = LOCATIONS.find((l) => l.id === bk.locationId);
              const isSelected = selected?.id === bk.id;
              return (
                <button
                  data-reveal="bookings"
                  data-testid={`my-booking-card-${bk.bookingNumber}`}
                  key={bk.id}
                  onClick={() => setSelectedId(bk.id)}
                  className={`w-full text-left bg-white rounded-2xl border p-4 transition-all cursor-pointer ${
                    isSelected
                      ? 'border-[#173E34] ring-1 ring-[#173E34] shadow-sm'
                      : 'border-[#EAE5DC] hover:border-[#CFC9BE]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="font-semibold text-[#173E34] text-[14px] tabular-nums">
                      {bk.bookingNumber}
                    </span>
                    <StatusBadge status={bk.status} />
                  </div>
                  <div className="text-[13px] text-[#45544C] flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#5B6A62]" />
                    {loc?.name || 'Archived branch'} · {bk.items.length} line {bk.items.length === 1 ? 'item' : 'items'}
                  </div>
                  <div className="text-[13px] text-[#5B6A62] flex items-center justify-between mt-2 tabular-nums">
                    <span>
                      {bk.displayFrom} → {bk.displayTo}
                    </span>
                    <span className="font-semibold text-[#173E34]">
                      {formatCurrency(bk.estimatedTotal)}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="lg:col-span-7">
          {selected ? (
            <div className="bg-white rounded-2xl border border-[#EAE5DC] p-6 sm:p-7 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-5 border-b border-[#EAE5DC]">
                <div className="min-w-0">
                  <span className="text-[12px] font-medium text-[#5B6A62]">Booking reference</span>
                  <div className="flex flex-wrap items-center gap-2 mt-0.5">
                    <h2 className="text-[22px] font-semibold text-[#173E34] tabular-nums">
                      {selected.bookingNumber}
                    </h2>
                    <CopyRefButton value={selected.bookingNumber} />
                  </div>
                  <p className="text-[13px] text-[#5B6A62] mt-1">
                    {STATUS_META[selected.status].desc}
                    {selected.createdAt ? ` · Requested ${selected.createdAt}` : ''}
                  </p>
                </div>
                <StatusBadge status={selected.status} size="md" />
              </div>

              <BookingProgress
                status={selected.status}
                audience="customer"
                reason={
                  selected.rejectReason ||
                  selected.revisedReason ||
                  (selected.status === 'CANCELLED'
                    ? selected.timeline[selected.timeline.length - 1]?.note
                    : undefined)
                }
              />

              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DDE3DC] bg-[#FBF9F4] px-2.5 py-1 text-[#45544C]">
                  <strong className="text-[#173E34]">Payment:</strong>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${PAYMENT_STATUS_META[selected.paymentStatus].tone}`}
                  >
                    {PAYMENT_STATUS_META[selected.paymentStatus].label}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DDE3DC] bg-[#FBF9F4] px-2.5 py-1 text-[#45544C]">
                  <strong className="text-[#173E34]">Fulfilment:</strong>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${FULFILMENT_STATUS_META[selected.fulfilmentStatus].tone}`}
                  >
                    {FULFILMENT_STATUS_META[selected.fulfilmentStatus].label}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-[#DDE3DC] bg-[#FBF9F4] px-2.5 py-1 text-[#45544C]">
                  <Clock className="w-3.5 h-3.5 text-[#5B6A62]" />
                  {selected.rentalMode === 'FULL_DAY' ? 'Full day' : 'Hourly'} ·{' '}
                  <strong className="text-[#173E34]">{formatBookingDuration(selected)}</strong>
                </span>
              </div>

              {selected.status === 'AWAITING_CUSTOMER_ACCEPTANCE' && (
                <div className="rounded-2xl bg-blue-50 border border-blue-200 p-4 space-y-3">
                  <div className="flex items-start gap-2.5 text-[14px] text-blue-900">
                    <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-blue-700" />
                    <div>
                      <strong>Revised offer from the branch:</strong>{' '}
                      {selected.revisedReason || 'The branch updated your requested quantities.'}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      disabled={busyId === selected.id}
                      onClick={() => runAction(selected.id, onAcceptOffer)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#173E34] hover:bg-[#235945] text-white px-4 py-2 text-[13px] font-semibold cursor-pointer disabled:opacity-60"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Accept revised offer
                    </button>
                    <button
                      disabled={busyId === selected.id}
                      onClick={() => runAction(selected.id, onDeclineOffer)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white hover:bg-rose-50 text-rose-700 px-4 py-2 text-[13px] font-semibold cursor-pointer disabled:opacity-60"
                    >
                      <XCircle className="w-4 h-4" />
                      Decline offer
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-[13px]">
                <div className="bg-[#FBF9F4] rounded-xl p-3.5 border border-[#EAE5DC]">
                  <span className="text-[#5B6A62] block text-[12px] mb-1">Branch</span>
                  {(() => {
                    const loc = LOCATIONS.find((l) => l.id === selected.locationId);
                    return (
                      <>
                        <span className="font-semibold text-[#173E34] flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 shrink-0" />
                          {loc ? `${loc.name} (${loc.code})` : 'Archived branch'}
                        </span>
                        {loc?.phone && (
                          <a
                            href={`tel:${loc.phone}`}
                            className="text-[12px] text-[#356B55] hover:underline mt-0.5 inline-block tabular-nums"
                          >
                            {loc.phone}
                          </a>
                        )}
                      </>
                    );
                  })()}
                </div>
                <div className="bg-[#FBF9F4] rounded-xl p-3.5 border border-[#EAE5DC]">
                  <span className="text-[#5B6A62] block text-[12px] mb-1">
                    Dates ({formatBookingDuration(selected)})
                  </span>
                  <span className="font-semibold text-[#173E34] flex items-center gap-1.5 tabular-nums">
                    <Calendar className="w-3.5 h-3.5 shrink-0" />
                    {selected.displayFrom} → {selected.displayTo}
                  </span>
                </div>
                <div className="bg-[#FBF9F4] rounded-xl p-3.5 border border-[#EAE5DC]">
                  <span className="text-[#5B6A62] block text-[12px] mb-1">Delivery / Pickup</span>
                  <span className="font-semibold text-[#173E34] flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5 shrink-0" />
                    {selected.outboundMethod === 'DELIVERY' ? 'Venue delivery' : 'Branch pickup'}
                  </span>
                  <span className="text-[12px] text-[#5B6A62] block mt-0.5">
                    Return:{' '}
                    {selected.returnMethod === 'SHOP_COLLECTION'
                      ? 'Branch collection'
                      : 'Customer drop-off'}
                  </span>
                </div>
              </div>

              {(selected.deliveryAddress || selected.customerNote) && (
                <div className="rounded-xl bg-[#FBF9F4] border border-[#EAE5DC] p-3.5 text-[13px] space-y-1.5">
                  {selected.deliveryAddress && (
                    <p className="text-[#45544C]">
                      <strong className="text-[#173E34]">Venue address:</strong>{' '}
                      {selected.deliveryAddress}
                    </p>
                  )}
                  {selected.customerNote && (
                    <p className="text-[#45544C]">
                      <strong className="text-[#173E34]">Your note:</strong>{' '}
                      {selected.customerNote}
                    </p>
                  )}
                </div>
              )}

              <div>
                <h3 className="text-[14px] font-semibold text-[#173E34] mb-2.5">
                  Requested items ({selected.items.length})
                </h3>
                <div className="rounded-xl border border-[#EAE5DC] overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-[13.5px]">
                      <thead className="bg-[#FBF9F4] text-[#5B6A62] text-[12px]">
                        <tr>
                          <th className="text-left px-4 py-2.5 font-semibold">Item & Code</th>
                          <th className="text-right px-4 py-2.5 font-semibold">Qty</th>
                          <th className="text-right px-4 py-2.5 font-semibold">Rate</th>
                          <th className="text-right px-4 py-2.5 font-semibold">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F3EFE9]">
                        {selected.items.map((bi) => {
                          const meta = items.find((i) => i.id === bi.itemId);
                          const cat = meta
                            ? categories.find((c) => c.id === meta.categoryId)
                            : undefined;
                          return (
                            <tr key={bi.itemId}>
                              <td className="px-4 py-3">
                                <div className="flex items-center gap-3">
                                  {meta && (
                                    <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 border border-[#EAE5DC] bg-[#FBF9F4]">
                                      <ItemMedia
                                        src={meta.image}
                                        alt={meta.name}
                                        categoryId={meta.categoryId}
                                        iconSize={18}
                                      />
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <div className="font-medium text-[#173E34]">
                                      {meta?.name || 'Rental Item'}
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
                              <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                                {bi.quantity} {meta ? UNIT_LABELS[meta.unit].plural : ''}
                              </td>
                              <td className="px-4 py-3 text-right tabular-nums text-[#5B6A62] whitespace-nowrap">
                                {formatCurrency(bi.unitRateSnapshot)}
                              </td>
                              <td className="px-4 py-3 text-right font-semibold text-[#173E34] tabular-nums whitespace-nowrap">
                                {formatCurrency(bi.lineTotalSnapshot)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className="bg-[#FBF9F4] border-t border-[#EAE5DC] text-[13px]">
                        <tr>
                          <td colSpan={3} className="px-4 py-2 text-[#5B6A62]">
                            Item rental estimate
                          </td>
                          <td className="px-4 py-2 text-right font-semibold text-[#173E34] tabular-nums">
                            {formatCurrency(selected.subtotal)}
                          </td>
                        </tr>
                        <tr>
                          <td colSpan={3} className="px-4 py-1.5 text-[#5B6A62] text-[12px]">
                            Delivery / collection charges
                          </td>
                          <td className="px-4 py-1.5 text-right text-[12px] text-[#5B6A62] tabular-nums">
                            {selected.deliveryFee > 0
                              ? formatCurrency(selected.deliveryFee)
                              : 'Confirmed by branch'}
                          </td>
                        </tr>
                        <tr className="border-t border-[#EAE5DC]">
                          <td colSpan={3} className="px-4 py-2.5 font-semibold text-[#173E34]">
                            Estimated total
                          </td>
                          <td className="px-4 py-2.5 text-right font-semibold text-[15px] text-[#173E34] tabular-nums">
                            {formatCurrency(selected.estimatedTotal)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              </div>

              <div>
                <h3 className="text-[14px] font-semibold text-[#173E34] mb-3">Status timeline</h3>
                <ol className="space-y-3 border-l-2 border-[#EAE5DC] pl-4 ml-1.5">
                  {selected.timeline.map((ev) => (
                    <li key={ev.id} className="relative">
                      <span className="absolute -left-[21px] top-1.5 w-2.5 h-2.5 rounded-full bg-[#173E34]" />
                      <div className="text-[14px] font-semibold text-[#173E34]">{ev.label}</div>
                      <div className="text-[12px] text-[#5B6A62] tabular-nums">
                        {ev.timestamp} · {ev.actor}
                      </div>
                      {ev.note && (
                        <p className="text-[13px] text-[#45544C] mt-0.5">{ev.note}</p>
                      )}
                    </li>
                  ))}
                </ol>
              </div>

              {(selected.status === 'PENDING_APPROVAL' || selected.status === 'APPROVED') && (
                <div className="pt-4 border-t border-[#EAE5DC] flex justify-end">
                  <button
                    disabled={busyId === selected.id}
                    data-testid="my-booking-cancel-btn"
                    onClick={() => runAction(selected.id, onCancelBooking)}
                    className="rounded-xl border border-[#DDD7CC] hover:border-rose-300 hover:text-rose-700 px-4 py-2 text-[13px] font-medium text-[#5B6A62] cursor-pointer disabled:opacity-60"
                  >
                    {busyId === selected.id ? 'Updating...' : 'Cancel request'}
                  </button>
                </div>
              )}

              {selected.status === 'CONFIRMED' && (() => {
                const loc = LOCATIONS.find((l) => l.id === selected.locationId);
                return (
                  <div className="pt-4 border-t border-[#EAE5DC] text-[12.5px] text-[#5B6A62]">
                    This booking is confirmed and being prepared for handover. To change or cancel
                    it, please call{' '}
                    <strong className="text-[#173E34]">{loc?.name || 'your branch'}</strong>
                    {loc?.phone ? (
                      <>
                        {' '}
                        at{' '}
                        <a href={`tel:${loc.phone}`} className="text-[#356B55] hover:underline font-medium tabular-nums">
                          {loc.phone}
                        </a>
                      </>
                    ) : null}
                    .
                  </div>
                );
              })()}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
