import type {
  BookingStatus,
  FulfilmentStatus,
  ItemUnit,
  OutboundMethod,
  PaymentStatus,
  RentalMode,
  ReturnMethod,
} from '../src/types.ts';

export const BUSINESS_TIME_ZONE = 'Asia/Kolkata';
export const BUSINESS_UTC_OFFSET = '+05:30';

export const ITEM_UNITS = ['pcs', 'sets', 'units', 'sqft'] as const;
export const RENTAL_MODES = ['FULL_DAY', 'TIMED'] as const;
export const OUTBOUND_METHODS = ['PICKUP', 'DELIVERY'] as const;
export const RETURN_METHODS = ['CUSTOMER_RETURN', 'SHOP_COLLECTION'] as const;
export const ISSUE_TYPES = [
  'FRAME_DAMAGE',
  'FABRIC_STAIN',
  'CLEANING',
  'MISSING_PART',
] as const;
export const MAINTENANCE_STATUSES = ['OPEN', 'IN_REPAIR', 'COMPLETED'] as const;

export const BOOKING_STATUSES = [
  'PENDING_APPROVAL',
  'AWAITING_CUSTOMER_ACCEPTANCE',
  'APPROVED',
  'CONFIRMED',
  'IN_PROGRESS',
  'RETURN_PENDING',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
] as const;

export const BOOKING_ACTIONS = [
  'approve',
  'reject',
  'revise',
  'accept_offer',
  'decline_offer',
  'cancel',
  'confirm',
  'handover',
  'return_initiate',
  'complete',
] as const;

export type BookingAction = (typeof BOOKING_ACTIONS)[number];
export type IssueType = (typeof ISSUE_TYPES)[number];
export type MaintenanceStatus = (typeof MAINTENANCE_STATUSES)[number];

/**
 * Statuses that actively hold inventory during [startAt, endAt).
 * Terminal statuses (COMPLETED, REJECTED, CANCELLED, EXPIRED) do not block stock.
 */
export const ACTIVE_COMMITMENT_STATUSES: ReadonlySet<string> = new Set<BookingStatus>([
  'PENDING_APPROVAL',
  'AWAITING_CUSTOMER_ACCEPTANCE',
  'APPROVED',
  'CONFIRMED',
  'IN_PROGRESS',
  'RETURN_PENDING',
]);

export function isActiveCommitmentStatus(status: string): boolean {
  return ACTIVE_COMMITMENT_STATUSES.has(status);
}

export interface BookingTransitionSpec {
  action: BookingAction;
  from: readonly BookingStatus[];
  to: BookingStatus;
  requiresReason: boolean;
  label: string;
  paymentStatus?: PaymentStatus;
  fulfilmentStatus?: FulfilmentStatus;
}

/**
 * Authoritative booking state machine matching Spec Section 7.4.
 */
export const ALLOWED_BOOKING_TRANSITIONS: Record<BookingAction, BookingTransitionSpec> = {
  approve: {
    action: 'approve',
    from: ['PENDING_APPROVAL'],
    to: 'APPROVED',
    requiresReason: false,
    label: 'Approved by branch',
  },
  reject: {
    action: 'reject',
    from: ['PENDING_APPROVAL', 'AWAITING_CUSTOMER_ACCEPTANCE'],
    to: 'REJECTED',
    requiresReason: true,
    label: 'Rejected by branch',
  },
  revise: {
    action: 'revise',
    from: ['PENDING_APPROVAL', 'AWAITING_CUSTOMER_ACCEPTANCE'],
    to: 'AWAITING_CUSTOMER_ACCEPTANCE',
    requiresReason: true,
    label: 'Revised offer sent by branch',
  },
  accept_offer: {
    action: 'accept_offer',
    from: ['AWAITING_CUSTOMER_ACCEPTANCE'],
    to: 'APPROVED',
    requiresReason: false,
    label: 'Customer accepted revised offer',
  },
  decline_offer: {
    action: 'decline_offer',
    from: ['AWAITING_CUSTOMER_ACCEPTANCE'],
    to: 'CANCELLED',
    requiresReason: false,
    label: 'Customer declined revised offer',
  },
  cancel: {
    action: 'cancel',
    from: ['PENDING_APPROVAL', 'AWAITING_CUSTOMER_ACCEPTANCE', 'APPROVED', 'CONFIRMED'],
    to: 'CANCELLED',
    requiresReason: false,
    label: 'Booking cancelled',
  },
  confirm: {
    action: 'confirm',
    from: ['APPROVED'],
    to: 'CONFIRMED',
    requiresReason: false,
    label: 'Booking confirmed',
    paymentStatus: 'PAID',
    fulfilmentStatus: 'PREPARING',
  },
  handover: {
    action: 'handover',
    from: ['CONFIRMED'],
    to: 'IN_PROGRESS',
    requiresReason: false,
    label: 'Items handed over',
    fulfilmentStatus: 'IN_RENTAL',
  },
  return_initiate: {
    action: 'return_initiate',
    from: ['IN_PROGRESS'],
    to: 'RETURN_PENDING',
    requiresReason: false,
    label: 'Return initiated',
    fulfilmentStatus: 'RETURN_REQUESTED',
  },
  complete: {
    action: 'complete',
    from: ['IN_PROGRESS', 'RETURN_PENDING'],
    to: 'COMPLETED',
    requiresReason: false,
    label: 'Returned and inspected',
    fulfilmentStatus: 'COMPLETED',
  },
};

export function getTransitionSpec(
  fromStatus: string,
  action: string
): BookingTransitionSpec | null {
  if (!Object.prototype.hasOwnProperty.call(ALLOWED_BOOKING_TRANSITIONS, action)) {
    return null;
  }
  const spec = ALLOWED_BOOKING_TRANSITIONS[action as BookingAction];
  return spec.from.includes(fromStatus as BookingStatus) ? spec : null;
}

export function canTransitionBooking(fromStatus: string, action: string): boolean {
  return getTransitionSpec(fromStatus, action) !== null;
}

export interface NormalizedBookingWindow {
  startAt: string;
  endAt: string;
  startMs: number;
  endMs: number;
  durationUnits: number;
  label: string;
  displayFrom: string;
  displayTo: string;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function isValidCalendarDate(dateStr: string): boolean {
  const match = DATE_RE.exec(dateStr);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

function addCalendarDays(dateStr: string, days: number): string {
  const match = DATE_RE.exec(dateStr);
  if (!match) throw new Error(`Invalid date: ${dateStr}`);
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  const y = String(d.getUTCFullYear()).padStart(4, '0');
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDisplayDateTime(ms: number, rentalMode: RentalMode): string {
  const d = new Date(ms);
  const datePart = d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: BUSINESS_TIME_ZONE,
  });
  if (rentalMode === 'FULL_DAY') return datePart;
  const timePart = d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: BUSINESS_TIME_ZONE,
  });
  return `${datePart}, ${timePart}`;
}

/**
 * Normalizes a booking date/time window explicitly in Asia/Kolkata (+05:30)
 * so server OS timezone never shifts half-open boundaries.
 *
 * FULL_DAY is inclusive of toDate: e.g. 2026-12-24 to 2026-12-26 becomes
 * [2026-12-24T00:00:00+05:30, 2026-12-27T00:00:00+05:30) (3 days).
 *
 * TIMED uses [fromDate fromTime +05:30, toDate toTime +05:30) rounded up to whole hours.
 */
export function normalizeBookingWindow(
  rentalMode: RentalMode,
  fromDate: string,
  fromTime: string | undefined,
  toDate: string,
  toTime: string | undefined
): NormalizedBookingWindow {
  if (!isValidCalendarDate(fromDate) || !isValidCalendarDate(toDate)) {
    throw new Error('Choose valid rental start and end dates (YYYY-MM-DD).');
  }

  if (rentalMode === 'FULL_DAY') {
    if (toDate < fromDate) {
      throw new Error('End date must be on or after the start date.');
    }
    const startIso = `${fromDate}T00:00:00${BUSINESS_UTC_OFFSET}`;
    const exclusiveEndDate = addCalendarDays(toDate, 1);
    const endIso = `${exclusiveEndDate}T00:00:00${BUSINESS_UTC_OFFSET}`;
    const startMs = Date.parse(startIso);
    const endMs = Date.parse(endIso);
    const days = Math.max(1, Math.round((endMs - startMs) / 86_400_000));
    const displayToMs = Date.parse(`${toDate}T00:00:00${BUSINESS_UTC_OFFSET}`);
    return {
      startAt: new Date(startMs).toISOString(),
      endAt: new Date(endMs).toISOString(),
      startMs,
      endMs,
      durationUnits: days,
      label: days === 1 ? '1 day' : `${days} days`,
      displayFrom: formatDisplayDateTime(startMs, 'FULL_DAY'),
      displayTo: formatDisplayDateTime(displayToMs, 'FULL_DAY'),
    };
  }

  const effectiveFromTime = fromTime && fromTime.trim() ? fromTime.trim() : '10:00';
  const effectiveToTime = toTime && toTime.trim() ? toTime.trim() : '18:00';
  if (!TIME_RE.test(effectiveFromTime) || !TIME_RE.test(effectiveToTime)) {
    throw new Error('Choose valid rental start and end times (HH:mm).');
  }

  const startIso = `${fromDate}T${effectiveFromTime}:00${BUSINESS_UTC_OFFSET}`;
  const endIso = `${toDate}T${effectiveToTime}:00${BUSINESS_UTC_OFFSET}`;
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    throw new Error('End date and time must be after the start date and time.');
  }

  const hours = Math.max(1, Math.ceil((endMs - startMs) / 3_600_000));
  return {
    startAt: new Date(startMs).toISOString(),
    endAt: new Date(endMs).toISOString(),
    startMs,
    endMs,
    durationUnits: hours,
    label: hours === 1 ? '1 hour' : `${hours} hours`,
    displayFrom: formatDisplayDateTime(startMs, 'TIMED'),
    displayTo: formatDisplayDateTime(endMs, 'TIMED'),
  };
}

/**
 * Normalizes an explicit ISO [startAt, endAt) window.
 */
export function normalizeWindowFromIso(
  rentalMode: RentalMode,
  startAt: string | Date,
  endAt: string | Date
): NormalizedBookingWindow {
  const startMs = startAt instanceof Date ? startAt.getTime() : Date.parse(startAt);
  const endMs = endAt instanceof Date ? endAt.getTime() : Date.parse(endAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    throw new Error('End timestamp must be after the start timestamp.');
  }

  if (rentalMode === 'FULL_DAY') {
    const days = Math.max(1, Math.ceil((endMs - startMs) / 86_400_000));
    const displayEndMs = endMs - 1 >= startMs ? endMs - 1 : startMs;
    return {
      startAt: new Date(startMs).toISOString(),
      endAt: new Date(endMs).toISOString(),
      startMs,
      endMs,
      durationUnits: days,
      label: days === 1 ? '1 day' : `${days} days`,
      displayFrom: formatDisplayDateTime(startMs, 'FULL_DAY'),
      displayTo: formatDisplayDateTime(displayEndMs, 'FULL_DAY'),
    };
  }

  const hours = Math.max(1, Math.ceil((endMs - startMs) / 3_600_000));
  return {
    startAt: new Date(startMs).toISOString(),
    endAt: new Date(endMs).toISOString(),
    startMs,
    endMs,
    durationUnits: hours,
    label: hours === 1 ? '1 hour' : `${hours} hours`,
    displayFrom: formatDisplayDateTime(startMs, 'TIMED'),
    displayTo: formatDisplayDateTime(endMs, 'TIMED'),
  };
}

export interface AvailabilityInventoryInput {
  locationId: string;
  itemId: string;
  onHandQty: number;
  maintenanceQty: number;
  adminBlockQty: number;
}

export interface AvailabilityBookingInput {
  id?: string;
  locationId: string;
  status: BookingStatus | string;
  startAt: string | Date;
  endAt: string | Date;
  items: ReadonlyArray<{ itemId: string; quantity: number }>;
}

export interface SingleItemAvailability {
  onHand: number;
  maintenance: number;
  adminBlocked: number;
  peakReserved: number;
  available: number;
}

export interface ItemAvailabilityResult extends SingleItemAvailability {
  itemId: string;
  requestedQty?: number;
  sufficient: boolean;
  shortfall: number;
}

export interface AvailabilityWindowResult {
  locationId: string;
  startAt: string;
  endAt: string;
  items: ItemAvailabilityResult[];
  allAvailable: boolean;
}

/**
 * Pure half-open interval [startMs, endMs) event-sweep algorithm matching Spec Section 8.2.
 * Calculates peak concurrent commitments across active bookings plus maintenance & admin blocks.
 */
export function computeItemAvailability(
  locationId: string,
  itemId: string,
  inventory: ReadonlyArray<AvailabilityInventoryInput>,
  bookings: ReadonlyArray<AvailabilityBookingInput>,
  startMs: number,
  endMs: number,
  excludeBookingId?: string
): SingleItemAvailability {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    throw new Error('Invalid availability window: endAt must be after startAt.');
  }

  const rec = inventory.find(
    (row) => row.locationId === locationId && row.itemId === itemId
  );
  if (!rec) {
    return { onHand: 0, maintenance: 0, adminBlocked: 0, peakReserved: 0, available: 0 };
  }

  const blocked = rec.maintenanceQty + rec.adminBlockQty;
  let initialCommitted = blocked;
  const events: Array<{ at: number; delta: number; order: number }> = [];

  for (const booking of bookings) {
    if (excludeBookingId && booking.id === excludeBookingId) continue;
    if (booking.locationId !== locationId) continue;
    if (!ACTIVE_COMMITMENT_STATUSES.has(booking.status)) continue;

    const bStart =
      booking.startAt instanceof Date ? booking.startAt.getTime() : Date.parse(booking.startAt);
    const bEnd =
      booking.endAt instanceof Date ? booking.endAt.getTime() : Date.parse(booking.endAt);
    if (!Number.isFinite(bStart) || !Number.isFinite(bEnd)) continue;
    // Half-open [bStart, bEnd) vs [startMs, endMs): touching endpoints do NOT overlap.
    if (bEnd <= startMs || bStart >= endMs) continue;

    let qty = 0;
    for (const line of booking.items) {
      if (line.itemId === itemId && line.quantity > 0) {
        qty += line.quantity;
      }
    }
    if (qty <= 0) continue;

    if (bStart <= startMs) {
      initialCommitted += qty;
    } else {
      events.push({ at: bStart, delta: +qty, order: 1 });
    }

    if (bEnd < endMs) {
      events.push({ at: bEnd, delta: -qty, order: 0 });
    }
  }

  // Sort releases (order: 0) before new starts (order: 1) at the same timestamp.
  events.sort((a, b) => a.at - b.at || a.order - b.order);

  let running = initialCommitted;
  let peak = initialCommitted;
  for (const ev of events) {
    running += ev.delta;
    if (running > peak) peak = running;
  }

  const peakReserved = Math.max(0, peak - blocked);
  const available = Math.max(0, rec.onHandQty - peak);

  return {
    onHand: rec.onHandQty,
    maintenance: rec.maintenanceQty,
    adminBlocked: rec.adminBlockQty,
    peakReserved,
    available,
  };
}

export interface ComputeAvailabilityWindowInput {
  locationId: string;
  startAt: string | Date;
  endAt: string | Date;
  inventory: ReadonlyArray<AvailabilityInventoryInput>;
  bookings: ReadonlyArray<AvailabilityBookingInput>;
  requestedItems: ReadonlyArray<{ itemId: string; quantity?: number }>;
  excludeBookingId?: string;
}

export function computeAvailabilityWindow(
  input: ComputeAvailabilityWindowInput
): AvailabilityWindowResult {
  const startMs =
    input.startAt instanceof Date ? input.startAt.getTime() : Date.parse(input.startAt);
  const endMs = input.endAt instanceof Date ? input.endAt.getTime() : Date.parse(input.endAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    throw new Error('Invalid availability window: endAt must be after startAt.');
  }

  const items: ItemAvailabilityResult[] = input.requestedItems.map((reqItem) => {
    const avail = computeItemAvailability(
      input.locationId,
      reqItem.itemId,
      input.inventory,
      input.bookings,
      startMs,
      endMs,
      input.excludeBookingId
    );
    const requestedQty = reqItem.quantity;
    const needed = requestedQty ?? 0;
    const sufficient = requestedQty === undefined ? avail.available > 0 : avail.available >= needed;
    const shortfall = requestedQty === undefined ? 0 : Math.max(0, needed - avail.available);
    return {
      itemId: reqItem.itemId,
      ...(requestedQty !== undefined ? { requestedQty } : {}),
      ...avail,
      sufficient,
      shortfall,
    };
  });

  return {
    locationId: input.locationId,
    startAt: new Date(startMs).toISOString(),
    endAt: new Date(endMs).toISOString(),
    items,
    allAvailable: items.every((entry) => entry.sufficient),
  };
}

export interface PricingLineInput {
  itemId: string;
  quantity: number;
  dailyRate: number;
  hourlyRate: number;
  unit?: ItemUnit;
}

export interface PricingInput {
  rentalMode: RentalMode;
  durationUnits: number;
  items: ReadonlyArray<PricingLineInput>;
  outboundMethod: OutboundMethod;
  returnMethod: ReturnMethod;
  deliveryFeeRate: number;
  collectionFeeRate: number;
}

export interface PricingLineResult {
  itemId: string;
  quantity: number;
  unitRateSnapshot: number;
  lineTotalSnapshot: number;
}

export interface PricingResult {
  items: PricingLineResult[];
  subtotal: number;
  deliveryFee: number;
  estimatedTotal: number;
}

/**
 * Authoritative server-side booking pricing calculation.
 * Delivery fee applies for outbound DELIVERY; collection fee applies for return SHOP_COLLECTION.
 */
export function calculateBookingPricing(input: PricingInput): PricingResult {
  if (!Number.isInteger(input.durationUnits) || input.durationUnits < 1) {
    throw new Error('Duration units must be a positive integer.');
  }
  const items: PricingLineResult[] = input.items.map((line) => {
    const unitRateSnapshot = input.rentalMode === 'FULL_DAY' ? line.dailyRate : line.hourlyRate;
    const lineTotalSnapshot = unitRateSnapshot * line.quantity * input.durationUnits;
    return {
      itemId: line.itemId,
      quantity: line.quantity,
      unitRateSnapshot,
      lineTotalSnapshot,
    };
  });
  const subtotal = items.reduce((sum, line) => sum + line.lineTotalSnapshot, 0);
  const deliveryFee =
    (input.outboundMethod === 'DELIVERY' ? input.deliveryFeeRate : 0) +
    (input.returnMethod === 'SHOP_COLLECTION' ? input.collectionFeeRate : 0);
  return {
    items,
    subtotal,
    deliveryFee,
    estimatedTotal: subtotal + deliveryFee,
  };
}
