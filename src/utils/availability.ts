import { Booking, ItemUnit, LocationInventoryRecord, RentalMode } from '../types';

const ACTIVE_COMMITMENT_STATUSES = new Set([
  'PENDING_APPROVAL',
  'AWAITING_CUSTOMER_ACCEPTANCE',
  'APPROVED',
  'CONFIRMED',
  'IN_PROGRESS',
  'RETURN_PENDING',
]);

export const UNIT_LABELS: Record<ItemUnit, { short: string; plural: string }> = {
  pcs: { short: 'pc', plural: 'pcs' },
  sets: { short: 'set', plural: 'sets' },
  units: { short: 'unit', plural: 'units' },
  sqft: { short: 'sq.ft.', plural: 'sq.ft.' },
};

export function normalizeWindow(
  rentalMode: RentalMode,
  fromDate: string,
  fromTime: string,
  toDate: string,
  toTime: string
): { startMs: number; endMs: number; durationUnits: number; label: string } {
  if (rentalMode === 'FULL_DAY') {
    const start = new Date(`${fromDate}T00:00:00`);
    const end = new Date(`${toDate}T00:00:00`);
    end.setDate(end.getDate() + 1);
    const days = Math.max(1, Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
    return {
      startMs: start.getTime(),
      endMs: end.getTime(),
      durationUnits: days,
      label: days === 1 ? '1 day' : `${days} days`,
    };
  }

  const start = new Date(`${fromDate}T${fromTime || '10:00'}:00`);
  const end = new Date(`${toDate}T${toTime || '18:00'}:00`);
  const hours = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60)));
  return {
    startMs: start.getTime(),
    endMs: end.getTime(),
    durationUnits: hours,
    label: hours === 1 ? '1 hour' : `${hours} hours`,
  };
}

/**
 * Half-open interval event-sweep algorithm matching Spec Section 8.2.
 * Calculates peak concurrent commitments in [startMs, endMs) for any rental item.
 */
export function computeItemAvailability(
  locationId: string,
  itemId: string,
  inventory: LocationInventoryRecord[],
  bookings: Booking[],
  startMs: number,
  endMs: number
): {
  onHand: number;
  maintenance: number;
  adminBlocked: number;
  peakReserved: number;
  available: number;
} {
  const rec = inventory.find((r) => r.locationId === locationId && r.itemId === itemId);
  if (!rec) {
    return { onHand: 0, maintenance: 0, adminBlocked: 0, peakReserved: 0, available: 0 };
  }

  const events: Array<{ at: number; delta: number; order: number }> = [];
  let initialCommitted = rec.maintenanceQty + rec.adminBlockQty;

  for (const booking of bookings) {
    if (booking.locationId !== locationId) continue;
    if (!ACTIVE_COMMITMENT_STATUSES.has(booking.status)) continue;

    const bStart = new Date(booking.startAt).getTime();
    const bEnd = new Date(booking.endAt).getTime();
    if (bEnd <= startMs || bStart >= endMs) continue;

    const item = booking.items.find((i) => i.itemId === itemId);
    if (!item || item.quantity <= 0) continue;

    if (bStart <= startMs) {
      initialCommitted += item.quantity;
    } else {
      events.push({ at: bStart, delta: +item.quantity, order: 1 });
    }

    if (bEnd < endMs) {
      events.push({ at: bEnd, delta: -item.quantity, order: 0 });
    }
  }

  events.sort((a, b) => a.at - b.at || a.order - b.order);

  let running = initialCommitted;
  let peak = initialCommitted;
  for (const ev of events) {
    running += ev.delta;
    if (running > peak) peak = running;
  }

  const peakReserved = Math.max(0, peak - (rec.maintenanceQty + rec.adminBlockQty));
  const available = Math.max(0, rec.onHandQty - peak);

  return {
    onHand: rec.onHandQty,
    maintenance: rec.maintenanceQty,
    adminBlocked: rec.adminBlockQty,
    peakReserved,
    available,
  };
}

export function formatShortDate(dateStr: string, timeStr?: string, mode?: RentalMode): string {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T${timeStr || '10:00'}:00`);
  const day = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  if (mode === 'FULL_DAY') return day;
  if (!timeStr) return day;
  const t = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
  return `${day}, ${t}`;
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}
