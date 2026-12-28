import { changePage, useScrollReveals } from '../utils/customerMotion';
import {
  ApiError,
  AvailabilityItemSnapshot,
  checkAvailabilityApi,
  CreateBookingPayload,
  useBusiness,
} from '../business';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Clock,
  Info,
  Loader2,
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
import './catalog.css';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface BookingFlowViewProps {
  search: AvailabilitySearchState;
  categories: RentalCategory[];
  items: RentalItem[];
  onChangeSearch: (next: AvailabilitySearchState) => void;
  inventory: LocationInventoryRecord[];
  bookings: Booking[];
  selectedCategoryFilter: string;
  setSelectedCategoryFilter: (id: string) => void;
  storage?: 'postgres' | 'file';
  onSubmitBooking: (booking: Booking) => void;
  onSubmitBookingRequest?: (payload: CreateBookingPayload) => Promise<Booking>;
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
  storage,
  onSubmitBooking,
  onSubmitBookingRequest,
  onViewMyBookings,
}) => {
  const { locations: LOCATIONS, profile } = useBusiness();
  const isPostgres = storage === 'postgres';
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
  const [submitting, setSubmitting] = useState(false);
  const [checkingAvailability, setCheckingAvailability] = useState(false);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [liveAvailability, setLiveAvailability] = useState<Record<string, AvailabilityItemSnapshot> | null>(null);
  const idempotencyRef = useRef<{ signature: string; key: string } | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (formError) errorRef.current?.scrollIntoView({ block: 'center' }); }, [formError]);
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

  const validWindow =
    Boolean(search.fromDate && search.toDate) &&
    windowInfo.endMs > windowInfo.startMs &&
    (search.rentalMode === 'FULL_DAY' || Boolean(search.fromTime && search.toTime));

  // Debounced live availability check against Postgres backend
  useEffect(() => {
    if (!isPostgres || !validWindow || activeItems.length === 0) {
      setLiveAvailability(null);
      setAvailabilityError(null);
      setCheckingAvailability(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setCheckingAvailability(true);
      setAvailabilityError(null);
      try {
        const res = await checkAvailabilityApi({
          locationId: search.locationId,
          rentalMode: search.rentalMode,
          fromDate: search.fromDate,
          ...(search.fromTime ? { fromTime: search.fromTime } : {}),
          toDate: search.toDate,
          ...(search.toTime ? { toTime: search.toTime } : {}),
          items: activeItems.map((it) => ({ itemId: it.id, quantity: 1 })),
        });
        if (cancelled) return;
        const map: Record<string, AvailabilityItemSnapshot> = {};
        for (const entry of res.items || []) {
          map[entry.itemId] = entry;
        }
        setLiveAvailability(map);
        setAvailabilityError(null);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 409 && err.details && typeof err.details === 'object') {
          const maybeItems = (err.details as { items?: AvailabilityItemSnapshot[] }).items;
          if (Array.isArray(maybeItems)) {
            const map: Record<string, AvailabilityItemSnapshot> = {};
            for (const entry of maybeItems) map[entry.itemId] = entry;
            setLiveAvailability(map);
            setAvailabilityError(null);
            return;
          }
        }
        setLiveAvailability(null);
        setAvailabilityError(
          err instanceof Error
            ? `Could not verify live availability: ${err.message}`
            : 'Could not verify live availability. Please check your dates and try again.'
        );
      } finally {
        if (!cancelled) setCheckingAvailability(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    isPostgres,
    validWindow,
    search.locationId,
    search.rentalMode,
    search.fromDate,
    search.fromTime,
    search.toDate,
    search.toTime,
    activeItems,
    bookings,
    inventory,
  ]);

  const availabilityByItem = useMemo(() => {
    const map: Record<string, ReturnType<typeof computeItemAvailability>> = {};
    for (const item of activeItems) {
      if (isPostgres && liveAvailability && liveAvailability[item.id]) {
        const live = liveAvailability[item.id];
        map[item.id] = {
          onHand: live.onHand,
          maintenance: live.maintenance,
          adminBlocked: live.adminBlocked,
          peakReserved: live.peakReserved,
          available: live.available,
        };
      } else if (isPostgres && availabilityError) {
        map[item.id] = { onHand: 0, maintenance: 0, adminBlocked: 0, peakReserved: 0, available: 0 };
      } else {
        map[item.id] = computeItemAvailability(
          search.locationId,
          item.id,
          inventory,
          bookings,
          windowInfo.startMs,
          windowInfo.endMs
        );
      }
    }
    return map;
  }, [
    activeItems,
    isPostgres,
    liveAvailability,
    availabilityError,
    search.locationId,
    inventory,
    bookings,
    windowInfo.startMs,
    windowInfo.endMs,
  ]);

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
  const deliveryFee = 0;
  const estimatedTotal = subtotal;

  const getStepSize = (unit: RentalItem['unit']) =>
    unit === 'sqft' ? 100 : unit === 'pcs' ? 5 : 1;

  const updateQty = (itemId: string, next: number) => {
    const clamped = Math.max(0, Math.floor(Number.isFinite(next) ? next : 0));
    setQuantities((prev) => ({ ...prev, [itemId]: clamped }));
  };

  const handleContinueToFulfilment = () => {
    if (!validWindow) {
      setFormError('Choose valid dates and an end time after the start.');
      return;
    }
    if (isPostgres && availabilityError) {
      setFormError(availabilityError);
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
    if (customerPhone.replace(/\D/g, '').length < 10) {
      setFormError('Please enter a valid 10-digit phone number.');
      return;
    }
    if (customerEmail.trim() && !EMAIL_RE.test(customerEmail.trim())) {
      setFormError('Please enter a valid email address or leave it blank.');
      return;
    }
    if (outboundMethod === 'DELIVERY' && !deliveryAddress.trim()) {
      setFormError('Please provide a delivery venue address.');
      return;
    }
    setFormError(null);
    goToStep('review');
  };

  const handleFinalSubmit = async () => {
    if (submitting) return;
    if (!acceptedTerms) {
      setFormError('Please acknowledge that your request requires branch approval.');
      return;
    }
    setFormError(null);

    if (isPostgres && onSubmitBookingRequest) {
      const payloadItems = selectedItems.map((i) => ({ itemId: i.item.id, quantity: i.qty }));
      const signature = JSON.stringify({
        locationId: search.locationId,
        rentalMode: search.rentalMode,
        fromDate: search.fromDate,
        fromTime: search.fromTime,
        toDate: search.toDate,
        toTime: search.toTime,
        outboundMethod,
        returnMethod,
        deliveryAddress: outboundMethod === 'DELIVERY' ? deliveryAddress.trim() : undefined,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerEmail: customerEmail.trim(),
        customerNote: customerNote.trim(),
        items: payloadItems,
      });
      if (!idempotencyRef.current || idempotencyRef.current.signature !== signature) {
        idempotencyRef.current = { signature, key: crypto.randomUUID() };
      }

      setSubmitting(true);
      try {
        const created = await onSubmitBookingRequest({
          locationId: search.locationId,
          rentalMode: search.rentalMode,
          fromDate: search.fromDate,
          fromTime: search.fromTime || '10:00',
          toDate: search.toDate,
          toTime: search.toTime || '18:00',
          outboundMethod,
          returnMethod,
          deliveryAddress: outboundMethod === 'DELIVERY' ? deliveryAddress.trim() : undefined,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          customerEmail: customerEmail.trim() || undefined,
          customerNote: customerNote.trim() || undefined,
          items: payloadItems,
          idempotencyKey: idempotencyRef.current.key,
        });
        idempotencyRef.current = null;
        changePage(() => {
          setCreatedBooking(created);
          setStep('submitted');
        });
      } catch (err) {
        setFormError(
          err instanceof Error
            ? err.message
            : 'Unable to submit your booking request. Please try again.'
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const locCode =
      (selectedLocation.code || 'MM').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'MM';
    const year = new Date().getFullYear();
    const prefix = `${locCode}-${year}-`;
    const maxSeq = bookings.reduce((max, b) => {
      if (!b.bookingNumber.startsWith(prefix)) return max;
      const n = Number(b.bookingNumber.slice(prefix.length));
      return Number.isInteger(n) && n > max ? n : max;
    }, 0);
    const num = `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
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
          <h1 className="text-[28px] sm:text-[32px] font-semibold text-[#173E34] tracking-tight">
            Request submitted
          </h1>
          <p className="mt-2 text-[15px] text-[#5B6A62] max-w-lg mx-auto">
            Your event rental request is{' '}
            <strong className="text-[#173E34]">awaiting branch approval</strong>. It is not
            confirmed yet — the {selectedLocation.name} team will review your hold shortly.
          </p>

          <div className="mt-7 bg-[#FBF9F4] rounded-2xl border border-[#EAE5DC] p-5 text-left grid grid-cols-1 sm:grid-cols-2 gap-4 text-[14px]">
            <div>
              <span className="text-[#5B6A62] block text-[12px]">Booking reference</span>
              <span data-testid="booking-submitted-number" className="font-semibold text-[#173E34] text-[15px] tabular-nums">
                {createdBooking.bookingNumber}
              </span>
            </div>
            <div>
              <span className="text-[#5B6A62] block text-[12px]">Branch</span>
              <span className="font-semibold text-[#173E34]">{selectedLocation.name}</span>
            </div>
            <div>
              <span className="text-[#5B6A62] block text-[12px]">Rental period</span>
              <span className="font-semibold text-[#173E34] tabular-nums">
                {createdBooking.displayFrom} → {createdBooking.displayTo}
              </span>
            </div>
            <div>
              <span className="text-[#5B6A62] block text-[12px]">Estimated total</span>
              <span className="font-semibold text-[#173E34] tabular-nums">
                {formatCurrency(createdBooking.estimatedTotal)}
              </span>
            </div>
          </div>

          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={onViewMyBookings}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-[#173E34] hover:bg-[#235945] text-white px-6 py-3 text-[14px] font-semibold cursor-pointer"
            >
              Track in My bookings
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
              Start another request
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="frame py-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-7">
        <div>
          <h1 className="text-[32px] sm:text-[42px] font-semibold tracking-tight text-[#173E34]">
            {step === 'select' && 'Choose your rentals'}
            {step === 'fulfilment' && 'Delivery and contact details'}
            {step === 'review' && 'Review your request'}
          </h1>
        </div>
        <div className="flex items-center gap-2 text-[13px] font-medium">
          {[
            { id: 'select', label: '1. Items' },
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
                    : 'bg-white text-[#5B6A62] border-[#EAE5DC]'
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
          <div className="bg-white rounded-2xl border border-[#EAE5DC] p-4 sm:p-5 mb-5 grid grid-cols-2 xl:grid-cols-[1fr_1fr_minmax(266px,1.35fr)_minmax(266px,1.35fr)_1fr] gap-4">
            <div>
              <label className="block text-[12px] font-medium text-[#5B6A62] mb-1.5">
                Location
              </label>
              <select
                value={search.locationId}
                onChange={(e) => onChangeSearch({ ...search, locationId: e.target.value })}
                className="w-full h-[42px] rounded-xl border border-[#DDD7CC] px-3 text-[14px] font-medium text-[#173E34]"
              >
                {LOCATIONS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#5B6A62] mb-1.5">
                Rental type
              </label>
              <div className="h-[42px] grid grid-cols-2 p-1 rounded-xl bg-[#F3EFE9] border border-[#EAE5DC]">
                <button
                  type="button"
                  onClick={() => onChangeSearch({ ...search, rentalMode: 'FULL_DAY' })}
                  className={`rounded-lg text-[13px] font-semibold cursor-pointer ${
                    search.rentalMode === 'FULL_DAY'
                      ? 'bg-[#173E34] text-white'
                      : 'text-[#45544C]'
                  }`}
                >
                  Full day
                </button>
                <button
                  type="button"
                  onClick={() => onChangeSearch({ ...search, rentalMode: 'TIMED' })}
                  className={`rounded-lg text-[13px] font-semibold cursor-pointer ${
                    search.rentalMode === 'TIMED'
                      ? 'bg-[#173E34] text-white'
                      : 'text-[#45544C]'
                  }`}
                >
                  Hourly
                </button>
              </div>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#5B6A62] mb-1.5">From</label>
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
                    className="w-[112px] shrink-0 h-[42px] rounded-xl border border-[#DDD7CC] px-2 text-[13px] tabular-nums"
                  />
                )}
              </div>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#5B6A62] mb-1.5">
                To {search.rentalMode === 'FULL_DAY' ? '(inclusive)' : ''}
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
                    className="w-[112px] shrink-0 h-[42px] rounded-xl border border-[#DDD7CC] px-2 text-[13px] tabular-nums"
                  />
                )}
              </div>
            </div>
            <div className="flex flex-col justify-end max-xl:col-span-2">
              <div className="h-[42px] rounded-xl bg-[#FBF9F4] border border-[#EAE5DC] px-3 flex items-center justify-between text-[13px]">
                <span className="text-[#5B6A62]">Duration</span>
                <span className="font-semibold text-[#173E34] tabular-nums">
                  {validWindow ? windowInfo.label : 'Check dates'}
                </span>
              </div>
            </div>
          </div>

          {/* Dynamic Category Filter Pills */}
          <div className="pills flex flex-wrap gap-2 mb-6">
            <button
              onClick={() => setSelectedCategoryFilter('ALL')}
              className={`px-4 py-2 rounded-full text-[13px] font-semibold border transition-colors cursor-pointer ${
                selectedCategoryFilter === 'ALL'
                  ? 'bg-[#173E34] text-white border-[#173E34]'
                  : 'bg-white text-[#45544C] border-[#EAE5DC] hover:border-[#CFC9BE]'
              }`}
            >
              All rentals ({activeItems.length})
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
                      : 'bg-white text-[#45544C] border-[#EAE5DC] hover:border-[#CFC9BE]'
                  }`}
                >
                  {cat.name} ({cnt})
                </button>
              );
            })}
          </div>
        </>
      )}

      {step === 'select' && isPostgres && checkingAvailability && (
        <div role="status" className="mb-4 flex items-center gap-2 text-[13px] text-[#356B55] font-medium">
          <Loader2 className="w-4 h-4 animate-spin" />
          Checking live branch availability...
        </div>
      )}

      {step === 'select' && availabilityError && (
        <div
          role="alert"
          data-testid="booking-availability-error"
          className="mb-5 flex items-start gap-2.5 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-[14px] text-amber-900"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <span>{availabilityError}</span>
        </div>
      )}

      {formError && (
        <div ref={errorRef} role="alert" data-testid="booking-form-error" className="mb-6 flex items-start gap-2.5 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-[14px] text-rose-800">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{formError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        <div className="lg:col-span-8 space-y-4">
          {step === 'select' && visibleItems.length === 0 && <p>No rentals are listed here yet. Choose another category or contact the branch.</p>}
          {step === 'select' && <div className="catalog">
            {visibleItems.map((item) => {
              const avail = availabilityByItem[item.id] || { available: 0 };
              const qty = quantities[item.id] || 0;
              const rate = search.rentalMode === 'FULL_DAY' ? item.dailyRate : item.hourlyRate;
              const unitMeta = UNIT_LABELS[item.unit];
              const stepSize = getStepSize(item.unit);
              const overLimit = qty > avail.available;
              const low = avail.available <= (item.unit === 'sqft' ? 400 : 10);

              return (
                <article
                  data-reveal="catalog"
                  key={item.id}
                  className="rental"
                  data-state={overLimit ? 'over' : qty > 0 ? 'added' : undefined}
                >
                  <div className="rental-photo">
                    <ItemMedia src={item.image} alt={item.name} categoryId={item.categoryId} />
                  </div>
                  <div className="rental-body">
                    <h3>{item.name}</h3>
                    <p className="rental-price">
                      <b>{formatCurrency(rate)}</b> / {unitMeta.short} per {search.rentalMode === 'FULL_DAY' ? 'day' : 'hour'}
                    </p>
                    <p className="rental-about">{item.description || item.shortDesc}</p>
                    {item.material && <p className="rental-material">{item.material}</p>}
                    <div className="rental-foot">
                      <span className="rental-stock" data-level={avail.available <= 0 ? 'none' : low ? 'low' : 'ok'}>
                        {avail.available > 0
                          ? `${avail.available.toLocaleString('en-IN')} ${unitMeta.plural} available`
                          : 'Not available on these dates'}
                      </span>
                      <div className="stepper">
                        <button type="button" disabled={qty === 0} onClick={() => updateQty(item.id, qty - stepSize)} aria-label={`Decrease ${item.name}`}>
                          <Minus className="w-4 h-4" />
                        </button>
                        <input
                          type="number" min={0} inputMode="numeric" value={qty}
                          data-testid={`booking-qty-${item.code}`}
                          aria-label={`${item.name} quantity in ${unitMeta.plural}`}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => updateQty(item.id, Number(e.target.value))}
                        />
                        <button type="button" data-testid={`booking-inc-${item.code}`} onClick={() => updateQty(item.id, qty + stepSize)} aria-label={`Increase ${item.name}`}>
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                      {overLimit && (
                        <p className="rental-over" role="alert">
                          You asked for {qty}. {selectedLocation.name} has {avail.available} {unitMeta.plural} on these dates.
                        </p>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}</div>}

          {step === 'select' && selectedItems.length > 0 && (
            <div className="quote-bar">
              <span>
                <b>{formatCurrency(estimatedTotal)}</b>
                {selectedItems.length} {selectedItems.length === 1 ? 'item' : 'items'}, {windowInfo.label}
              </span>
              <button type="button" onClick={handleContinueToFulfilment}>Continue <ArrowRight className="w-4 h-4" /></button>
            </div>
          )}

          {step === 'fulfilment' && (
            <div className="bg-white rounded-2xl border border-[#EAE5DC] p-6 sm:p-8 space-y-7">
              <div>
                <h3 className="text-[16px] font-semibold text-[#173E34] mb-3">
                  Getting the items to you
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {[
                    {
                      id: 'DELIVERY' as OutboundMethod,
                      title: 'Venue delivery',
                      desc: 'We deliver the rented items to your address.',
                      icon: Truck,
                    },
                    {
                      id: 'PICKUP' as OutboundMethod,
                      title: 'Customer pickup',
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
                      <div className="font-semibold text-[#173E34] text-[15px]">{opt.title}</div>
                      <div className="text-[13px] text-[#5B6A62] mt-0.5">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-[16px] font-semibold text-[#173E34] mb-3">Returning the items</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {[
                    {
                      id: 'SHOP_COLLECTION' as ReturnMethod,
                      title: 'We collect',
                      desc: 'We collect the rented items after your function.',
                    },
                    {
                      id: 'CUSTOMER_RETURN' as ReturnMethod,
                      title: 'You return',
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
                      <div className="font-semibold text-[#173E34] text-[15px]">{opt.title}</div>
                      <div className="text-[13px] text-[#5B6A62] mt-0.5">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t border-[#EAE5DC] space-y-4">
                <h3 className="text-[16px] font-semibold text-[#173E34]">Contact details</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[13px] font-medium text-[#5B6A62] mb-1.5">
                      Full name *
                    </label>
                    <input
                      type="text"
                      data-testid="booking-customer-name"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="e.g., Arjun Rao"
                      className="w-full h-[44px] rounded-xl border border-[#DDD7CC] px-3.5 text-[14px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[13px] font-medium text-[#5B6A62] mb-1.5">
                      Phone number *
                    </label>
                    <input
                      type="tel"
                      data-testid="booking-customer-phone"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="+91 98XXX XXXXX"
                      className="w-full h-[44px] rounded-xl border border-[#DDD7CC] px-3.5 text-[14px]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-[#5B6A62] mb-1.5">
                    Email (optional)
                  </label>
                  <input
                    type="email"
                    data-testid="booking-customer-email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full h-[44px] rounded-xl border border-[#DDD7CC] px-3.5 text-[14px]"
                  />
                </div>
                {outboundMethod === 'DELIVERY' && (
                  <div>
                    <label className="block text-[13px] font-medium text-[#5B6A62] mb-1.5">
                      Delivery address *
                    </label>
                    <textarea
                      rows={2}
                      data-testid="booking-delivery-address"
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder="Venue name, street, landmark, postal code"
                      className="w-full rounded-xl border border-[#DDD7CC] px-3.5 py-2.5 text-[14px]"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-[13px] font-medium text-[#5B6A62] mb-1.5">
                    Rental notes (optional)
                  </label>
                  <textarea
                    rows={2}
                    value={customerNote}
                    onChange={(e) => setCustomerNote(e.target.value)}
                    placeholder="Gate access, delivery landmarks or collection time..."
                    className="w-full rounded-xl border border-[#DDD7CC] px-3.5 py-2.5 text-[14px]"
                  />
                </div>
              </div>
            </div>
          )}

          {step === 'review' && (
            <div className="bg-white rounded-2xl border border-[#EAE5DC] p-6 sm:p-8 space-y-6">
              <div className="flex items-start gap-3 rounded-xl bg-amber-50 border border-amber-200 p-4 text-[14px] text-amber-900">
                <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" />
                <div>
                  <strong>Branch approval required:</strong> Submitting creates a temporary
                  inventory hold. Your booking becomes confirmed only after the{' '}
                  {selectedLocation.name} manager approves it.
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[14px] pb-5 border-b border-[#EAE5DC]">
                <div>
                  <span className="text-[#5B6A62] block text-[12px]">Customer</span>
                  <span className="font-semibold text-[#173E34]">{customerName}</span>
                  <span className="block text-[#5B6A62]">{customerPhone}</span>
                </div>
                <div>
                  <span className="text-[#5B6A62] block text-[12px]">Fulfilment</span>
                  <span className="font-semibold text-[#173E34]">
                    Outbound: {outboundMethod === 'DELIVERY' ? 'Venue delivery' : 'Customer pickup'}
                  </span>
                  <span className="block text-[#5B6A62]">
                    Return:{' '}
                    {returnMethod === 'SHOP_COLLECTION'
                      ? 'We collect'
                      : 'You return'}
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                <h4 className="text-[14px] font-semibold text-[#173E34]">Requested items</h4>
                {selectedItems.map(({ item, qty, unitRate, lineTotal }) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between text-[14px] py-2 border-b border-[#F3EFE9]"
                  >
                    <div>
                      <span className="font-semibold text-[#173E34]">{item.name}</span>
                      <span className="text-[#5B6A62] text-[13px] ml-2 tabular-nums">
                        {qty} {UNIT_LABELS[item.unit].plural} × {formatCurrency(unitRate)} ×{' '}
                        {windowInfo.label}
                      </span>
                    </div>
                    <span className="font-semibold text-[#173E34] tabular-nums">
                      {formatCurrency(lineTotal)}
                    </span>
                  </div>
                ))}
              </div>

              <label className="flex items-start gap-2.5 text-[14px] text-[#45544C] cursor-pointer pt-2">
                <input
                  type="checkbox"
                  data-testid="booking-accept-terms"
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
              <h3 className="text-[16px] font-semibold text-[#173E34]">Your estimate</h3>
              <p className="text-[13px] text-[#5B6A62] mt-0.5 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5" />
                {selectedLocation.name} · {search.rentalMode === 'FULL_DAY' ? 'Full day' : 'Hourly'}
              </p>
              <p className="text-[13px] text-[#5B6A62] mt-1 flex items-center gap-1.5 tabular-nums">
                <Calendar className="w-3.5 h-3.5" />
                {formatShortDate(search.fromDate, search.fromTime, search.rentalMode)} →{' '}
                {formatShortDate(search.toDate, search.toTime, search.rentalMode)} ({windowInfo.label})
              </p>
            </div>

            <div className="border-t border-[#EAE5DC] pt-4 space-y-2.5 text-[14px]">
              {selectedItems.length === 0 ? (
                <p className="text-[#5B6A62]">
                  Add tents, chairs, tables, or vessels from the list to build your quote.
                </p>
              ) : (
                selectedItems.map(({ item, qty, lineTotal }) => (
                  <div key={item.id} className="flex justify-between gap-2">
                    <span className="text-[#45544C]">
                      {qty} {UNIT_LABELS[item.unit].plural} × {item.name}
                    </span>
                    <span className="font-semibold text-[#173E34] tabular-nums shrink-0">
                      {formatCurrency(lineTotal)}
                    </span>
                  </div>
                ))
              )}
              {(outboundMethod === 'DELIVERY' || returnMethod === 'SHOP_COLLECTION') && selectedItems.length > 0 && (
                <div className="flex justify-between gap-3 text-[#5B6A62] pt-2 border-t border-[#F3EFE9] text-[13px]">
                  <span>Delivery / collection</span>
                  <span className="font-medium text-[#173E34] text-right">
                    Confirmed by branch
                  </span>
                </div>
              )}
              <div className="flex justify-between pt-3 border-t border-[#EAE5DC] text-[16px]">
                <span className="font-semibold text-[#173E34]">Item rental estimate</span>
                <span className="font-semibold text-[#173E34] tabular-nums">
                  {formatCurrency(selectedItems.length > 0 ? estimatedTotal : 0)}
                </span>
              </div>
            </div>

            <div className="flex items-start gap-2 rounded-xl bg-[#FBF9F4] border border-[#EAE5DC] p-3 text-[12px] text-[#5B6A62]">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#356B55]" />
              <span>
                {profile.estimateNote}
              </span>
            </div>

            <div className="space-y-2.5">
              {step === 'select' && (
                <button
                  data-testid="booking-continue-details"
                  disabled={Boolean(isPostgres && (checkingAvailability || availabilityError))}
                  onClick={handleContinueToFulfilment}
                  className="w-full h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#173E34] hover:bg-[#235945] text-white text-[14px] font-semibold cursor-pointer disabled:opacity-60"
                >
                  Continue to details
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
              {step === 'fulfilment' && (
                <>
                  <button
                    data-testid="booking-continue-review"
                    onClick={handleContinueToReview}
                    className="w-full h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#173E34] hover:bg-[#235945] text-white text-[14px] font-semibold cursor-pointer"
                  >
                    Review request
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => goToStep('select')}
                    className="w-full h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DDD7CC] text-[#173E34] text-[14px] font-medium hover:bg-[#FBF9F4] cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Back to items
                  </button>
                </>
              )}
              {step === 'review' && (
                <>
                  <button
                    data-testid="booking-submit-btn"
                    disabled={submitting}
                    onClick={handleFinalSubmit}
                    className="w-full h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#173E34] hover:bg-[#235945] text-white text-[14px] font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Submitting request...
                      </>
                    ) : (
                      <>
                        Submit booking request
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                  <button
                    disabled={submitting}
                    onClick={() => goToStep('fulfilment')}
                    className="w-full h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DDD7CC] text-[#173E34] text-[14px] font-medium hover:bg-[#FBF9F4] cursor-pointer disabled:opacity-60"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Edit details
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
