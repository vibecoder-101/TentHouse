import type { Booking, BookingStatus } from '../types';

export type ReturnAlertSeverity = 'OVERDUE' | 'DUE_TODAY' | 'DUE_SOON';

export interface ReturnAlertInfo {
  severity: ReturnAlertSeverity;
  diffDays: number;
  label: string;
  returnDate: string; // YYYY-MM-DD in Asia/Kolkata
  sortRank: number;
}

const RETURN_TRACKED_STATUSES = new Set<BookingStatus>([
  'APPROVED',
  'CONFIRMED',
  'IN_PROGRESS',
  'RETURN_PENDING',
]);

function toIstDateString(ms: number): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(ms);
}

function dateDiffDays(fromYmd: string, toYmd: string): number {
  const fromMs = Date.parse(`${fromYmd}T00:00:00Z`);
  const toMs = Date.parse(`${toYmd}T00:00:00Z`);
  return Math.round((toMs - fromMs) / 86_400_000);
}

/**
 * Classifies an active booking's return deadline against today in Asia/Kolkata.
 * FULL_DAY bookings store an exclusive next-day midnight endAt, so subtract 1ms
 * to inspect the actual inclusive last rental day.
 * Alerts trigger when return is overdue, due today, or within `windowDays` (default 2 days).
 */
export function getBookingReturnAlert(
  booking: Pick<Booking, 'status' | 'rentalMode' | 'endAt'>,
  nowMs = Date.now(),
  windowDays = 2
): ReturnAlertInfo | null {
  if (!RETURN_TRACKED_STATUSES.has(booking.status)) return null;

  const endMs = Date.parse(booking.endAt);
  if (!Number.isFinite(endMs)) return null;

  const todayYmd = toIstDateString(nowMs);
  const effectiveEndMs = booking.rentalMode === 'FULL_DAY' ? Math.max(0, endMs - 1) : endMs;
  const returnDate = toIstDateString(effectiveEndMs);
  const diffDays = dateDiffDays(todayYmd, returnDate);

  if (diffDays < 0 || (booking.rentalMode === 'TIMED' && nowMs >= endMs)) {
    const overdueDays = Math.abs(diffDays);
    const label =
      overdueDays >= 1
        ? `Overdue by ${overdueDays} ${overdueDays === 1 ? 'day' : 'days'}`
        : 'Return overdue';
    return { severity: 'OVERDUE', diffDays, label, returnDate, sortRank: 0 };
  }

  if (diffDays === 0) {
    return { severity: 'DUE_TODAY', diffDays: 0, label: 'Return due today', returnDate, sortRank: 1 };
  }

  if (diffDays <= windowDays) {
    return {
      severity: 'DUE_SOON',
      diffDays,
      label: diffDays === 1 ? 'Return tomorrow' : `Return in ${diffDays} days`,
      returnDate,
      sortRank: 2,
    };
  }

  return null;
}
