import { useScrollReveals } from '../utils/customerMotion';
import { useBusiness } from '../business';
import React, { useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  MapPin,
  Search,
  Truck,
  XCircle,
} from 'lucide-react';
import { Booking, BookingStatus, RentalItem } from '../types';
import { STATUS_META } from '../data/mockData';
import { formatCurrency, UNIT_LABELS } from '../utils/availability';
import { StatusBadge } from './StatusBadge';

interface MyBookingsViewProps {
  bookings: Booking[];
  items: RentalItem[];
  onAcceptOffer: (bookingId: string) => void;
  onDeclineOffer: (bookingId: string) => void;
  onCancelBooking: (bookingId: string) => void;
  onStartNewBooking: () => void;
}

const FILTER_TABS: Array<{ label: string; value: 'ALL' | BookingStatus }> = [
  { label: 'All', value: 'ALL' },
  { label: 'Awaiting Approval', value: 'PENDING_APPROVAL' },
  { label: 'Action Required', value: 'AWAITING_CUSTOMER_ACCEPTANCE' },
  { label: 'Confirmed', value: 'CONFIRMED' },
  { label: 'Completed', value: 'COMPLETED' },
];

export const MyBookingsView: React.FC<MyBookingsViewProps> = ({
  bookings,
  items,
  onAcceptOffer,
  onDeclineOffer,
  onCancelBooking,
  onStartNewBooking,
}) => {
  const { locations: LOCATIONS } = useBusiness();
  const [filter, setFilter] = useState<'ALL' | BookingStatus>('ALL');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(bookings[0]?.id || '');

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

  return (
    <div className="w-full px-6 sm:px-10 lg:px-14 xl:px-16 2xl:px-24 py-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-7">
        <div>
          <p className="text-[11.5px] font-semibold tracking-[0.2em] uppercase text-[#5B6877] mb-1">
            Customer Portal
          </p>
          <h1 className="text-[28px] sm:text-[32px] font-bold tracking-tight text-[#173E34]">
            My Bookings
          </h1>
        </div>
        <button
          onClick={onStartNewBooking}
          className="rounded-full bg-[#173E34] hover:bg-[#235945] text-white px-5 py-2.5 text-[13.5px] font-semibold cursor-pointer self-start sm:self-auto"
        >
          + New Rental Request
        </button>
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div className="flex flex-wrap gap-2">
          {FILTER_TABS.map((t) => (
            <button
              key={t.value}
              onClick={() => setFilter(t.value)}
              className={`px-3.5 py-1.5 rounded-full text-[13px] font-medium border transition-colors cursor-pointer ${
                filter === t.value
                  ? 'bg-[#173E34] text-white border-[#173E34]'
                  : 'bg-white text-[#4A5568] border-[#EAE5DC] hover:border-[#CFC9BE]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="relative w-full md:w-64">
          <Search className="w-4 h-4 text-[#5B6877] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search booking number..."
            className="w-full h-[40px] rounded-xl border border-[#DDD7CC] bg-white pl-9 pr-3 text-[13.5px]"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-3">
          {filtered.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#EAE5DC] p-8 text-center text-[14px] text-[#5B6877]">
              No bookings match this filter.
            </div>
          ) : (
            filtered.map((bk) => {
              const loc = LOCATIONS.find((l) => l.id === bk.locationId);
              const isSelected = selected?.id === bk.id;
              return (
                <button
                  data-reveal="bookings" key={bk.id}
                  onClick={() => setSelectedId(bk.id)}
                  className={`w-full text-left bg-white rounded-2xl border p-4 transition-all cursor-pointer ${
                    isSelected
                      ? 'border-[#173E34] ring-1 ring-[#173E34] shadow-sm'
                      : 'border-[#EAE5DC] hover:border-[#CFC9BE]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="font-bold text-[#173E34] text-[14px] tabular-nums">
                      {bk.bookingNumber}
                    </span>
                    <StatusBadge status={bk.status} />
                  </div>
                  <div className="text-[13px] text-[#4A5568] flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#5B6877]" />
                    {loc?.name || 'Archived branch'} · {bk.items.length} line {bk.items.length === 1 ? 'item' : 'items'}
                  </div>
                  <div className="text-[12.5px] text-[#5B6877] flex items-center justify-between mt-2 tabular-nums">
                    <span>
                      {bk.displayFrom} → {bk.displayTo}
                    </span>
                    <span className="font-bold text-[#173E34]">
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
                <div>
                  <span className="text-[12px] font-medium text-[#5B6877]">Booking Reference</span>
                  <h2 className="text-[22px] font-bold text-[#173E34] tabular-nums">
                    {selected.bookingNumber}
                  </h2>
                  <p className="text-[13px] text-[#5B6877] mt-1">
                    {STATUS_META[selected.status].desc}
                  </p>
                </div>
                <StatusBadge status={selected.status} size="md" />
              </div>

              {selected.status === 'AWAITING_CUSTOMER_ACCEPTANCE' && (
                <div className="rounded-2xl bg-blue-50 border border-blue-200 p-4 space-y-3">
                  <div className="flex items-start gap-2.5 text-[13.5px] text-blue-900">
                    <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-blue-700" />
                    <div>
                      <strong>Revised Offer from Branch:</strong>{' '}
                      {selected.revisedReason || 'The branch updated your requested quantities.'}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      onClick={() => onAcceptOffer(selected.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#173E34] hover:bg-[#235945] text-white px-4 py-2 text-[13px] font-semibold cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Accept Revised Offer
                    </button>
                    <button
                      onClick={() => onDeclineOffer(selected.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white hover:bg-rose-50 text-rose-700 px-4 py-2 text-[13px] font-semibold cursor-pointer"
                    >
                      <XCircle className="w-4 h-4" />
                      Decline Offer
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-[13px]">
                <div className="bg-[#FBF9F4] rounded-xl p-3.5 border border-[#EAE5DC]">
                  <span className="text-[#5B6877] block text-[11.5px] mb-1">Branch</span>
                  <span className="font-semibold text-[#173E34] flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5" />
                    {LOCATIONS.find((l) => l.id === selected.locationId)?.name || 'Archived branch'}
                  </span>
                </div>
                <div className="bg-[#FBF9F4] rounded-xl p-3.5 border border-[#EAE5DC]">
                  <span className="text-[#5B6877] block text-[11.5px] mb-1">Dates</span>
                  <span className="font-semibold text-[#173E34] flex items-center gap-1.5 tabular-nums">
                    <Calendar className="w-3.5 h-3.5" />
                    {selected.displayFrom} → {selected.displayTo}
                  </span>
                </div>
                <div className="bg-[#FBF9F4] rounded-xl p-3.5 border border-[#EAE5DC]">
                  <span className="text-[#5B6877] block text-[11.5px] mb-1">Fulfilment</span>
                  <span className="font-semibold text-[#173E34] flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5" />
                    {selected.outboundMethod === 'DELIVERY' ? 'Delivery' : 'Pickup'}
                  </span>
                </div>
              </div>

              <div>
                <h3 className="text-[14px] font-bold text-[#173E34] mb-2.5">Requested Items</h3>
                <div className="rounded-xl border border-[#EAE5DC] overflow-hidden">
                  <table className="w-full text-[13.5px]">
                    <thead className="bg-[#FBF9F4] text-[#5B6877] text-[12px]">
                      <tr>
                        <th className="text-left px-4 py-2.5 font-semibold">Item</th>
                        <th className="text-right px-4 py-2.5 font-semibold">Qty</th>
                        <th className="text-right px-4 py-2.5 font-semibold">Rate</th>
                        <th className="text-right px-4 py-2.5 font-semibold">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F3EFE9]">
                      {selected.items.map((bi) => {
                        const meta = items.find((i) => i.id === bi.itemId);
                        return (
                          <tr key={bi.itemId}>
                            <td className="px-4 py-3 font-medium text-[#173E34]">
                              {meta?.name || 'Rental Item'}
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums">
                              {bi.quantity} {meta ? UNIT_LABELS[meta.unit].plural : ''}
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums text-[#5B6877]">
                              {formatCurrency(bi.unitRateSnapshot)}
                            </td>
                            <td className="px-4 py-3 text-right font-semibold text-[#173E34] tabular-nums">
                              {formatCurrency(bi.lineTotalSnapshot)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h3 className="text-[14px] font-bold text-[#173E34] mb-3">Status Timeline</h3>
                <ol className="space-y-3 border-l-2 border-[#EAE5DC] pl-4 ml-1.5">
                  {selected.timeline.map((ev) => (
                    <li key={ev.id} className="relative">
                      <span className="absolute -left-[21px] top-1.5 w-2.5 h-2.5 rounded-full bg-[#173E34]" />
                      <div className="text-[13.5px] font-semibold text-[#173E34]">{ev.label}</div>
                      <div className="text-[12px] text-[#5B6877] tabular-nums">
                        {ev.timestamp} · {ev.actor}
                      </div>
                      {ev.note && (
                        <p className="text-[12.5px] text-[#4A5568] mt-0.5">{ev.note}</p>
                      )}
                    </li>
                  ))}
                </ol>
              </div>

              {(selected.status === 'PENDING_APPROVAL' ||
                selected.status === 'APPROVED' ||
                selected.status === 'CONFIRMED') && (
                <div className="pt-4 border-t border-[#EAE5DC] flex justify-end">
                  <button
                    onClick={() => onCancelBooking(selected.id)}
                    className="rounded-xl border border-[#DDD7CC] hover:border-rose-300 hover:text-rose-700 px-4 py-2 text-[13px] font-medium text-[#5B6877] cursor-pointer"
                  >
                    Cancel Request
                  </button>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
