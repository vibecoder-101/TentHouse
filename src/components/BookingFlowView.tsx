import { changePage, useScrollReveals } from '../utils/customerMotion';
import { useBusiness } from '../business';
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  Info,
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import {
  AvailabilitySearchState,
  Booking,
  LocationInventoryRecord,
  OutboundMethod,
  RentalCategory,
  RentalItem,
  ReturnMethod,
} from '../types';
import {
  computeItemAvailability,
  formatCurrency,
  formatShortDate,
  normalizeWindow,
  UNIT_LABELS,
} from '../utils/availability';
import { StatusBadge } from './StatusBadge';
import { ItemMedia } from './ItemMedia';

interface BookingFlowViewProps {
  search: AvailabilitySearchState;
  categories: RentalCategory[];
  items: RentalItem[];
  onChangeSearch: (next: AvailabilitySearchState) => void;
  inventory: LocationInventoryRecord[];
  bookings: Booking[];
  selectedCategoryFilter: string;
  setSelectedCategoryFilter: (id: string) => void;
  onSubmitBooking: (booking: Booking) => void;
  onViewMyBookings: () => void;
}

type Step = 'select' | 'fulfilment' | 'review' | 'submitted';

export const BookingFlowView: React.FC<BookingFlowViewProps> = ({
  search,
  categories,
  items,
  onChangeSearch,
  inventory,
  bookings,
  selectedCategoryFilter,
  setSelectedCategoryFilter,
  onSubmitBooking,
  onViewMyBookings,
}) => {
  const { locations: LOCATIONS, profile } = useBusiness();
  const activeCategories = useMemo(() => categories.filter((c) => c.active), [categories]);
  const activeItems = useMemo(() => items.filter((i) => i.active), [items]);

  const [step, setStep] = useState<Step>('select');
  useScrollReveals(step + ':' + selectedCategoryFilter, 'catalog');
  const goToStep = (next: Step) => changePage(() => setStep(next));
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [preferredMethod, setOutboundMethod] = useState<OutboundMethod>('DELIVERY');
  const [returnMethod, setReturnMethod] = useState<ReturnMethod>('SHOP_COLLECTION');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdBooking, setCreatedBooking] = useState<Booking | null>(null);

  const selectedLocation = LOCATIONS.find((l) => l.id === search.locationId) || LOCATIONS[0];
  const outboundMethod = !selectedLocation.supportsDelivery ? 'PICKUP' :
    !selectedLocation.supportsPickup ? 'DELIVERY' : preferredMethod;
  const windowInfo = useMemo(
    () =>
      normalizeWindow(
        search.rentalMode,
        search.fromDate,
        search.fromTime,
        search.toDate,
        search.toTime
      ),
    [search]
  );

  const visibleItems = useMemo(
    () =>
      activeItems.filter(
        (item) =>
          selectedCategoryFilter === 'ALL' || item.categoryId === selectedCategoryFilter
      ),
    [activeItems, selectedCategoryFilter]
  );

  const availabilityByItem = useMemo(() => {
    const map: Record<string, ReturnType<typeof computeItemAvailability>> = {};
    for (const item of activeItems) {
      map[item.id] = computeItemAvailability(
        search.locationId,
        item.id,
        inventory,
        bookings,
        windowInfo.startMs,
        windowInfo.endMs
      );
    }
    return map;
  }, [activeItems, search.locationId, inventory, bookings, windowInfo.startMs, windowInfo.endMs]);

  const selectedItems = useMemo(
    () =>
      activeItems
        .filter((i) => (quantities[i.id] || 0) > 0)
        .map((item) => {
          const qty = quantities[item.id] || 0;
          const unitRate = search.rentalMode === 'FULL_DAY' ? item.dailyRate : item.hourlyRate;
          const lineTotal = unitRate * qty * windowInfo.durationUnits;
          const avail = availabilityByItem[item.id]?.available ?? 0;
          return { item, qty, unitRate, lineTotal, avail };
        }),
    [activeItems, quantities, search.rentalMode, windowInfo.durationUnits, availabilityByItem]
  );

  const hasInsufficientStock = selectedItems.some((entry) => entry.qty > entry.avail);
  const subtotal = selectedItems.reduce((sum, entry) => sum + entry.lineTotal, 0);
  const deliveryFee =
    outboundMethod === 'DELIVERY' ? (profile.deliveryFee + (returnMethod === 'SHOP_COLLECTION' ? profile.collectionFee : 0)) : 0;
  const estimatedTotal = subtotal + deliveryFee;

  const getStepSize = (unit: RentalItem['unit']) =>
    unit === 'sqft' ? 100 : unit === 'pcs' ? 5 : 1;

  const updateQty = (itemId: string, next: number) => {
    const clamped = Math.max(0, Math.floor(next));
    setQuantities((prev) => ({ ...prev, [itemId]: clamped }));
  };

  const validWindow = windowInfo.endMs > windowInfo.startMs &&
    (search.rentalMode === 'FULL_DAY' || Boolean(search.fromTime && search.toTime));

  const handleContinueToFulfilment = () => {
    if (!validWindow) {
      setFormError('Choose valid dates and an end time after the start.');
      return;
    }
    if (selectedItems.length === 0) {
      setFormError('Select at least one rental item to continue.');
      return;
    }
    if (hasInsufficientStock) {
      setFormError(
        'One or more selected items exceed available stock for your chosen dates. Please adjust the quantity.'
      );
      return;
    }
    setFormError(null);
    goToStep('fulfilment');
  };

  const handleContinueToReview = () => {
    if (!customerName.trim() || !customerPhone.trim()) {
      setFormError('Please enter your full name and phone number.');
      return;
    }
    if (outboundMethod === 'DELIVERY' && !deliveryAddress.trim()) {
      setFormError('Please provide a delivery venue address.');
      return;
    }
    setFormError(null);
    goToStep('review');
  };

  const handleFinalSubmit = () => {
    if (!acceptedTerms) {
      setFormError('Please acknowledge that your request requires branch approval.');
      return;
    }
    setFormError(null);
    const num = `${profile.name.split(/\s+/).map(word => word[0]).join('').replace(/[^a-z0-9]/gi, '').toUpperCase() || 'EV'}-${new Date().getFullYear()}-${Math.floor(1050 + Math.random() * 890)}`;
    const nowLabel = new Date().toLocaleString('en-IN');
    const newBooking: Booking = {
      id: `bk-${Date.now()}`,
      bookingNumber: num,
      customerName: customerName.trim(),
      customerEmail: customerEmail.trim() || 'customer@example.test',
      customerPhone: customerPhone.trim(),
      locationId: search.locationId,
      rentalMode: search.rentalMode,
      startAt: new Date(windowInfo.startMs).toISOString(),
      endAt: new Date(windowInfo.endMs).toISOString(),
      displayFrom: formatShortDate(search.fromDate, search.fromTime, search.rentalMode),
      displayTo: formatShortDate(search.toDate, search.toTime, search.rentalMode),
      status: 'PENDING_APPROVAL',
      paymentStatus: 'NOT_DUE',
      fulfilmentStatus: 'NOT_READY',
      outboundMethod,
      returnMethod,
      deliveryAddress: outboundMethod === 'DELIVERY' ? deliveryAddress.trim() : undefined,
      items: selectedItems.map((i) => ({
        itemId: i.item.id,
        quantity: i.qty,
        unitRateSnapshot: i.unitRate,
        lineTotalSnapshot: i.lineTotal,
      })),
      subtotal,
      deliveryFee,
      estimatedTotal,
      approvalDueAt: new Date(Date.now() + 86400000).toLocaleString('en-IN'),
      customerNote: customerNote.trim() || undefined,
      createdAt: nowLabel,
      timeline: [
        {
          id: `ev-${Date.now()}`,
          label: 'Booking request submitted',
          timestamp: nowLabel,
          actor: customerName.trim(),
          note: 'Temporary multi-item hold placed awaiting branch approval.',
        },
      ],
    };
    changePage(() => {
      onSubmitBooking(newBooking);
      setCreatedBooking(newBooking);
      setStep('submitted');
    });
  };

  if (step === 'submitted' && createdBooking) {
    return (
      <div className="max-w-[760px] mx-auto px-5 sm:px-8 py-14">
        <div className="bg-white rounded-[24px] border border-[#EAE5DC] p-8 sm:p-10 text-center shadow-sm">
          <div className="w-16 h-16 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto mb-5">
            <Clock className="w-8 h-8 text-amber-700" />
          </div>
          <div className="flex justify-center mb-3">
            <StatusBadge status={createdBooking.status} size="md" />
          </div>
          <h1 className="text-[28px] sm:text-[32px] font-bold text-[#173E34] tracking-tight">
            Request Submitted
          </h1>
          <p className="mt-2 text-[15px] text-[#5B6877] max-w-lg mx-auto">
            Your event rental request is{' '}
            <strong className="text-[#173E34]">awaiting branch approval</strong>. It is not
            confirmed yet — the {selectedLocation.name} team will review your hold shortly.
          </p>

          <div className="mt-7 bg-[#FBF9F4] rounded-2xl border border-[#EAE5DC] p-5 text-left grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13.5px]">
            <div>
              <span className="text-[#5B6877] block text-[12px]">Booking Reference</span>
              <span className="font-bold text-[#173E34] text-[15px] tabular-nums">
                {createdBooking.bookingNumber}
              </span>
            </div>
            <div>
              <span className="text-[#5B6877] block text-[12px]">Branch</span>
              <span className="font-semibold text-[#173E34]">{selectedLocation.name}</span>
            </div>
            <div>
              <span className="text-[#5B6877] block text-[12px]">Rental Period</span>
              <span className="font-semibold text-[#173E34] tabular-nums">
                {createdBooking.displayFrom} → {createdBooking.displayTo}
              </span>
            </div>
            <div>
              <span className="text-[#5B6877] block text-[12px]">Estimated Total</span>
              <span className="font-bold text-[#173E34] tabular-nums">
                {formatCurrency(createdBooking.estimatedTotal)}
              </span>
            </div>
          </div>

          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={onViewMyBookings}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-[#173E34] hover:bg-[#235945] text-white px-6 py-3 text-[14px] font-semibold cursor-pointer"
            >
              Track in My Bookings
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              onClick={() => changePage(() => {
                setCreatedBooking(null);
                setQuantities({});
                setStep('select');
              })}
              className="w-full sm:w-auto rounded-full border border-[#CFC9BE] bg-white hover:border-[#173E34] px-6 py-3 text-[14px] font-medium text-[#173E34] cursor-pointer"
            >
              Start Another Request
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full px-6 sm:px-10 lg:px-14 xl:px-16 2xl:px-24 py-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-7">
        <div>
          <p className="text-[11.5px] font-semibold tracking-[0.2em] uppercase text-[#5B6877] mb-1">
            Event Rental Catalog
          </p>
          <h1 className="text-[28px] sm:text-[34px] font-bold tracking-tight text-[#173E34]">
            {step === 'select' && 'Choose your rentals'}
            {step === 'fulfilment' && 'Fulfilment & Contact Details'}
            {step === 'review' && 'Review & Submit Request'}
          </h1>
        </div>
        <div className="flex items-center gap-2 text-[13px] font-medium">
          {[
            { id: 'select', label: '1. Select Items' },
            { id: 'fulfilment', label: '2. Details' },
            { id: 'review', label: '3. Review' },
          ].map((s, idx) => {
            const active = step === s.id;
            const done =
              (step === 'fulfilment' && idx === 0) || (step === 'review' && idx <= 1);
            return (
              <div
                key={s.id}
                className={`px-3.5 py-1.5 rounded-full border ${
                  active
                    ? 'bg-[#173E34] text-white border-[#173E34]'
                    : done
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-white text-[#5B6877] border-[#EAE5DC]'
                }`}
              >
                {s.label}
              </div>
            );
          })}
        </div>
      </div>

      {step === 'select' && (
        <>
          {/* Date & Location bar */}
          <div className="bg-white rounded-2xl border border-[#EAE5DC] p-4 sm:p-5 mb-5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-[1fr_1fr_minmax(266px,1.35fr)_minmax(266px,1.35fr)_1fr] gap-4">
            <div>
              <label className="block text-[12px] font-medium text-[#5B6877] mb-1.5">
                Location
              </label>
              <select
                value={search.locationId}
                onChange={(e) => onChangeSearch({ ...search, locationId: e.target.value })}
                className="w-full h-[42px] rounded-xl border border-[#DDD7CC] px-3 text-[13.5px] font-medium text-[#173E34]"
              >
                {LOCATIONS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#5B6877] mb-1.5">
                Rental Mode
              </label>
              <div className="h-[42px] grid grid-cols-2 p-1 rounded-xl bg-[#F3EFE9] border border-[#EAE5DC]">
                <button
                  type="button"
                  onClick={() => onChangeSearch({ ...search, rentalMode: 'FULL_DAY' })}
                  className={`rounded-lg text-[12.5px] font-semibold cursor-pointer ${
                    search.rentalMode === 'FULL_DAY'
                      ? 'bg-[#173E34] text-white'
                      : 'text-[#4A5568]'
                  }`}
                >
                  Full Day
                </button>
                <button
                  type="button"
                  onClick={() => onChangeSearch({ ...search, rentalMode: 'TIMED' })}
                  className={`rounded-lg text-[12.5px] font-semibold cursor-pointer ${
                    search.rentalMode === 'TIMED'
                      ? 'bg-[#173E34] text-white'
                      : 'text-[#4A5568]'
                  }`}
                >
                  Hourly
                </button>
              </div>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#5B6877] mb-1.5">From</label>
              <div className="flex gap-1.5">
                <input
                  type="date"
                  value={search.fromDate}
                  onChange={(e) => onChangeSearch({ ...search, fromDate: e.target.value })}
                  className="min-w-0 w-full h-[42px] rounded-xl border border-[#DDD7CC] px-2.5 text-[13px] tabular-nums"
                />
                {search.rentalMode === 'TIMED' && (
                  <input
                    type="time"
                    aria-label="Start time" value={search.fromTime}
                    onChange={(e) => onChangeSearch({ ...search, fromTime: e.target.value })}
                    className="w-[112px] shrink-0 h-[42px] rounded-xl border border-[#DDD7CC] px-2 text-[12.5px] tabular-nums"
                  />
                )}
              </div>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#5B6877] mb-1.5">
                To {search.rentalMode === 'FULL_DAY' ? '(Inclusive)' : ''}
              </label>
              <div className="flex gap-1.5">
                <input
                  type="date"
                  value={search.toDate}
                  min={search.fromDate}
                  onChange={(e) => onChangeSearch({ ...search, toDate: e.target.value })}
                  className="min-w-0 w-full h-[42px] rounded-xl border border-[#DDD7CC] px-2.5 text-[13px] tabular-nums"
                />
                {search.rentalMode === 'TIMED' && (
                  <input
                    type="time"
                    aria-label="End time" value={search.toTime}
                    onChange={(e) => onChangeSearch({ ...search, toTime: e.target.value })}
                    className="w-[112px] shrink-0 h-[42px] rounded-xl border border-[#DDD7CC] px-2 text-[12.5px] tabular-nums"
                  />
                )}
              </div>
            </div>
            <div className="flex flex-col justify-end">
              <div className="h-[42px] rounded-xl bg-[#FBF9F4] border border-[#EAE5DC] px-3 flex items-center justify-between text-[13px]">
                <span className="text-[#5B6877]">Duration</span>
                <span className="font-bold text-[#173E34] tabular-nums">
                  {validWindow ? windowInfo.label : 'Check dates'}
                </span>
              </div>
            </div>
          </div>

          {/* Dynamic Category Filter Pills */}
          <div className="flex flex-wrap gap-2 mb-6">
            <button
              onClick={() => setSelectedCategoryFilter('ALL')}
              className={`px-4 py-2 rounded-full text-[13px] font-semibold border transition-colors cursor-pointer ${
                selectedCategoryFilter === 'ALL'
                  ? 'bg-[#173E34] text-white border-[#173E34]'
                  : 'bg-white text-[#4A5568] border-[#EAE5DC] hover:border-[#CFC9BE]'
              }`}
            >
              All Categories ({activeItems.length})
            </button>
            {activeCategories.map((cat) => {
              const cnt = activeItems.filter((i) => i.categoryId === cat.id).length;
              return (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategoryFilter(cat.id)}
                  className={`px-4 py-2 rounded-full text-[13px] font-semibold border transition-colors cursor-pointer ${
                    selectedCategoryFilter === cat.id
                      ? 'bg-[#173E34] text-white border-[#173E34]'
                      : 'bg-white text-[#4A5568] border-[#EAE5DC] hover:border-[#CFC9BE]'
                  }`}
                >
                  {cat.name} ({cnt})
                </button>
              );
            })}
          </div>
        </>
      )}

      {formError && (
        <div className="mb-6 flex items-start gap-2.5 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-[13.5px] text-rose-800">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{formError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        <div className="lg:col-span-8 space-y-4">
          {step === 'select' && visibleItems.length === 0 && <p>No rentals are listed here yet. Choose another category or contact the branch.</p>}
          {step === 'select' &&
            visibleItems.map((item) => {
              const avail = availabilityByItem[item.id] || { available: 0 };
              const qty = quantities[item.id] || 0;
              const rate = search.rentalMode === 'FULL_DAY' ? item.dailyRate : item.hourlyRate;
              const unitMeta = UNIT_LABELS[item.unit];
              const stepSize = getStepSize(item.unit);
              const cat = categories.find((c) => c.id === item.categoryId);
              const overLimit = qty > avail.available;

              return (
                <div
                  data-reveal="catalog"
                  key={item.id}
                  className={`bg-white rounded-2xl border p-5 flex flex-col sm:flex-row gap-5 transition-colors ${
                    overLimit
                      ? 'border-rose-300 ring-1 ring-rose-200'
                      : qty > 0
                      ? 'border-[#173E34]/40 shadow-sm'
                      : 'border-[#EAE5DC]'
                  }`}
                >
                  <div className="w-full sm:w-36 h-36 rounded-xl bg-[#FBF9F4] border border-[#EAE5DC] shrink-0 overflow-hidden">
                    <ItemMedia
                      src={item.image}
                      alt={item.name}
                      categoryId={item.categoryId}
                      iconSize={36}
                    />
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#356B55]">
                            {cat?.name} · {item.code}
                          </span>
                          <h3 className="text-[18px] font-bold text-[#173E34] mt-0.5">
                            {item.name}
                          </h3>
                          <p className="text-[12.5px] text-[#5B6877]">{item.material}</p>
                        </div>
                        <div className="text-right">
                          <span className="text-[18px] font-bold text-[#173E34] tabular-nums">
                            {formatCurrency(rate)}
                          </span>
                          <span className="text-[12.5px] text-[#5B6877]">
                            {' '}
                            / {unitMeta.short} · {search.rentalMode === 'FULL_DAY' ? 'day' : 'hr'}
                          </span>
                        </div>
                      </div>
                      <p className="mt-2 text-[13.5px] leading-relaxed text-[#4A5568]">
                        {item.description || item.shortDesc}
                      </p>
                    </div>

                    <div className="mt-4 pt-3.5 border-t border-[#EAE5DC] flex flex-wrap items-center justify-between gap-3">
                      <div>
                        {avail.available > 0 ? (
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-semibold tabular-nums ${
                              avail.available <= (item.unit === 'sqft' ? 400 : 10)
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {avail.available} {unitMeta.plural} available
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-semibold bg-rose-50 text-rose-800 border border-rose-200">
                            Unavailable for selected dates
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-[12.5px] font-medium text-[#5B6877]">
                          Qty ({unitMeta.plural})
                        </span>
                        <div className="inline-flex items-center rounded-xl border border-[#DDD7CC] bg-[#FBF9F4]">
                          <button
                            type="button"
                            onClick={() => updateQty(item.id, qty - stepSize)}
                            className="w-9 h-9 flex items-center justify-center text-[#173E34] hover:bg-white rounded-l-xl cursor-pointer"
                            aria-label={`Decrease ${item.name}`}
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <input
                            type="number"
                            min={0}
                            value={qty}
                            onChange={(e) => updateQty(item.id, Number(e.target.value))}
                            className="w-16 h-9 text-center bg-transparent text-[14px] font-bold text-[#173E34] tabular-nums focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => updateQty(item.id, qty + stepSize)}
                            className="w-9 h-9 flex items-center justify-center text-[#173E34] hover:bg-white rounded-r-xl cursor-pointer"
                            aria-label={`Increase ${item.name}`}
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {overLimit && (
                      <p className="mt-2.5 text-[12.5px] text-rose-700 font-medium">
                        Requested {qty} exceeds {avail.available} {unitMeta.plural} available at{' '}
                        {selectedLocation.name}.
                      </p>
                    )}
                  </div>
                </div>
              );
            })}

          {step === 'fulfilment' && (
            <div className="bg-white rounded-2xl border border-[#EAE5DC] p-6 sm:p-8 space-y-7">
              <div>
                <h3 className="text-[16px] font-bold text-[#173E34] mb-3">
                  Outbound Fulfilment
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {[
                    {
                      id: 'DELIVERY' as OutboundMethod,
                      title: 'Venue Delivery & Setup',
                      desc: 'Our crew delivers items directly to your event venue.',
                      icon: Truck,
                    },
                    {
                      id: 'PICKUP' as OutboundMethod,
                      title: 'Customer Pickup',
                      desc: `Collect from ${selectedLocation.name} warehouse.`,
                      icon: MapPin,
                    },
                  ].filter(opt => opt.id === 'DELIVERY' ? selectedLocation.supportsDelivery : selectedLocation.supportsPickup).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setOutboundMethod(opt.id)}
                      className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                        outboundMethod === opt.id
                          ? 'border-[#173E34] bg-[#173E34]/[0.03] ring-1 ring-[#173E34]'
                          : 'border-[#EAE5DC] hover:border-[#CFC9BE]'
                      }`}
                    >
                      <opt.icon className="w-5 h-5 text-[#173E34] mb-2" />
                      <div className="font-bold text-[#173E34] text-[14.5px]">{opt.title}</div>
                      <div className="text-[12.5px] text-[#5B6877] mt-0.5">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-[16px] font-bold text-[#173E34] mb-3">Return Method</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {[
                    {
                      id: 'SHOP_COLLECTION' as ReturnMethod,
                      title: 'Shop Collection',
                      desc: 'Our team dismantles and collects after your event.',
                    },
                    {
                      id: 'CUSTOMER_RETURN' as ReturnMethod,
                      title: 'Customer Return',
                      desc: `Drop off at ${selectedLocation.name} branch.`,
                    },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setReturnMethod(opt.id)}
                      className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                        returnMethod === opt.id
                          ? 'border-[#173E34] bg-[#173E34]/[0.03] ring-1 ring-[#173E34]'
                          : 'border-[#EAE5DC] hover:border-[#CFC9BE]'
                      }`}
                    >
                      <div className="font-bold text-[#173E34] text-[14.5px]">{opt.title}</div>
                      <div className="text-[12.5px] text-[#5B6877] mt-0.5">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t border-[#EAE5DC] space-y-4">
                <h3 className="text-[16px] font-bold text-[#173E34]">Contact Details</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[12.5px] font-medium text-[#5B6877] mb-1.5">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="e.g., Arjun Rao"
                      className="w-full h-[44px] rounded-xl border border-[#DDD7CC] px-3.5 text-[14px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12.5px] font-medium text-[#5B6877] mb-1.5">
                      Phone Number *
                    </label>
                    <input
                      type="tel"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="+91 98XXX XXXXX"
                      className="w-full h-[44px] rounded-xl border border-[#DDD7CC] px-3.5 text-[14px]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[12.5px] font-medium text-[#5B6877] mb-1.5">
                    Email (optional)
                  </label>
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full h-[44px] rounded-xl border border-[#DDD7CC] px-3.5 text-[14px]"
                  />
                </div>
                {outboundMethod === 'DELIVERY' && (
                  <div>
                    <label className="block text-[12.5px] font-medium text-[#5B6877] mb-1.5">
                      Delivery Venue Address *
                    </label>
                    <textarea
                      rows={2}
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder="Venue name, street, landmark, postal code"
                      className="w-full rounded-xl border border-[#DDD7CC] px-3.5 py-2.5 text-[14px]"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-[12.5px] font-medium text-[#5B6877] mb-1.5">
                    Setup Instructions (optional)
                  </label>
                  <textarea
                    rows={2}
                    value={customerNote}
                    onChange={(e) => setCustomerNote(e.target.value)}
                    placeholder="Tent placement, gate access, stage draping notes..."
                    className="w-full rounded-xl border border-[#DDD7CC] px-3.5 py-2.5 text-[14px]"
                  />
                </div>
              </div>
            </div>
          )}

          {step === 'review' && (
            <div className="bg-white rounded-2xl border border-[#EAE5DC] p-6 sm:p-8 space-y-6">
              <div className="flex items-start gap-3 rounded-xl bg-amber-50 border border-amber-200 p-4 text-[13.5px] text-amber-900">
                <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" />
                <div>
                  <strong>Branch approval required:</strong> Submitting creates a temporary
                  inventory hold. Your booking becomes confirmed only after the{' '}
                  {selectedLocation.name} manager approves it.
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13.5px] pb-5 border-b border-[#EAE5DC]">
                <div>
                  <span className="text-[#5B6877] block text-[12px]">Customer</span>
                  <span className="font-semibold text-[#173E34]">{customerName}</span>
                  <span className="block text-[#5B6877]">{customerPhone}</span>
                </div>
                <div>
                  <span className="text-[#5B6877] block text-[12px]">Fulfilment</span>
                  <span className="font-semibold text-[#173E34]">
                    Outbound: {outboundMethod === 'DELIVERY' ? 'Venue Delivery' : 'Customer Pickup'}
                  </span>
                  <span className="block text-[#5B6877]">
                    Return:{' '}
                    {returnMethod === 'SHOP_COLLECTION'
                      ? 'Shop Collection'
                      : 'Customer Return'}
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                <h4 className="text-[14px] font-bold text-[#173E34]">Requested Event Items</h4>
                {selectedItems.map(({ item, qty, unitRate, lineTotal }) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between text-[14px] py-2 border-b border-[#F3EFE9]"
                  >
                    <div>
                      <span className="font-semibold text-[#173E34]">{item.name}</span>
                      <span className="text-[#5B6877] text-[13px] ml-2 tabular-nums">
                        {qty} {UNIT_LABELS[item.unit].plural} × {formatCurrency(unitRate)} ×{' '}
                        {windowInfo.label}
                      </span>
                    </div>
                    <span className="font-bold text-[#173E34] tabular-nums">
                      {formatCurrency(lineTotal)}
                    </span>
                  </div>
                ))}
              </div>

              <label className="flex items-start gap-2.5 text-[13.5px] text-[#4A5568] cursor-pointer pt-2">
                <input
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  className="mt-1 rounded border-[#CFC9BE]"
                />
                <span>
                  I understand this is a booking request subject to branch approval and that
                  final rates, taxes, and deposits are confirmed by the shop.
                </span>
              </label>
            </div>
          )}
        </div>

        {/* Sticky Right Summary */}
        <aside className="lg:col-span-4 lg:sticky lg:top-[96px]">
          <div className="bg-white rounded-2xl border border-[#EAE5DC] p-6 shadow-sm space-y-5">
            <div>
              <h3 className="text-[16px] font-bold text-[#173E34]">Event Estimate</h3>
              <p className="text-[12.5px] text-[#5B6877] mt-0.5 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5" />
                {selectedLocation.name} · {search.rentalMode === 'FULL_DAY' ? 'Full Day' : 'Hourly'}
              </p>
              <p className="text-[12.5px] text-[#5B6877] mt-1 flex items-center gap-1.5 tabular-nums">
                <Calendar className="w-3.5 h-3.5" />
                {formatShortDate(search.fromDate, search.fromTime, search.rentalMode)} →{' '}
                {formatShortDate(search.toDate, search.toTime, search.rentalMode)} ({windowInfo.label})
              </p>
            </div>

            <div className="border-t border-[#EAE5DC] pt-4 space-y-2.5 text-[13.5px]">
              {selectedItems.length === 0 ? (
                <p className="text-[#5B6877] italic">
                  Add tents, chairs, tables, or vessels from the list to build your quote.
                </p>
              ) : (
                selectedItems.map(({ item, qty, lineTotal }) => (
                  <div key={item.id} className="flex justify-between gap-2">
                    <span className="text-[#4A5568]">
                      {qty} {UNIT_LABELS[item.unit].plural} × {item.name}
                    </span>
                    <span className="font-semibold text-[#173E34] tabular-nums shrink-0">
                      {formatCurrency(lineTotal)}
                    </span>
                  </div>
                ))
              )}
              {deliveryFee > 0 && selectedItems.length > 0 && (
                <div className="flex justify-between text-[#5B6877] pt-2 border-t border-[#F3EFE9]">
                  <span>Est. transport / setup</span>
                  <span className="font-semibold text-[#173E34] tabular-nums">
                    {formatCurrency(deliveryFee)}
                  </span>
                </div>
              )}
              <div className="flex justify-between pt-3 border-t border-[#EAE5DC] text-[16px]">
                <span className="font-bold text-[#173E34]">Estimated total</span>
                <span className="font-bold text-[#173E34] tabular-nums">
                  {formatCurrency(selectedItems.length > 0 ? estimatedTotal : 0)}
                </span>
              </div>
            </div>

            <div className="flex items-start gap-2 rounded-xl bg-[#FBF9F4] border border-[#EAE5DC] p-3 text-[12px] text-[#5B6877]">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#356B55]" />
              <span>
                {profile.estimateNote}
              </span>
            </div>

            <div className="space-y-2.5">
              {step === 'select' && (
                <button
                  onClick={handleContinueToFulfilment}
                  className="w-full h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#173E34] hover:bg-[#235945] text-white text-[14px] font-semibold cursor-pointer"
                >
                  Continue to Details
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
              {step === 'fulfilment' && (
                <>
                  <button
                    onClick={handleContinueToReview}
                    className="w-full h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#173E34] hover:bg-[#235945] text-white text-[14px] font-semibold cursor-pointer"
                  >
                    Review Request
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => goToStep('select')}
                    className="w-full h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DDD7CC] text-[#173E34] text-[13.5px] font-medium hover:bg-[#FBF9F4] cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Back to Items
                  </button>
                </>
              )}
              {step === 'review' && (
                <>
                  <button
                    onClick={handleFinalSubmit}
                    className="w-full h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#173E34] hover:bg-[#235945] text-white text-[14px] font-semibold cursor-pointer"
                  >
                    Submit Booking Request
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => goToStep('fulfilment')}
                    className="w-full h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DDD7CC] text-[#173E34] text-[13.5px] font-medium hover:bg-[#FBF9F4] cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Edit Details
                  </button>
                </>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
