import React, { useState } from 'react';
import { AlertCircle, Check, Copy, XCircle } from 'lucide-react';
import type { Booking, BookingStatus, FulfilmentStatus, PaymentStatus } from '../types';

export const PAYMENT_STATUS_META: Record<PaymentStatus, { label: string; tone: string }> = {
  NOT_DUE: { label: 'Settled offline / TBD', tone: 'bg-[#F3F5F2] text-[#5B6A62] border-[#DDE3DC]' },
  PENDING: { label: 'Pending', tone: 'bg-amber-50 text-amber-800 border-amber-200' },
  PARTIALLY_PAID: { label: 'Advance paid', tone: 'bg-blue-50 text-blue-800 border-blue-200' },
  PAID: { label: 'Paid', tone: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  FAILED: { label: 'Failed', tone: 'bg-rose-50 text-rose-800 border-rose-200' },
  REFUND_PENDING: { label: 'Refund pending', tone: 'bg-orange-50 text-orange-800 border-orange-200' },
  PARTIALLY_REFUNDED: { label: 'Partly refunded', tone: 'bg-amber-50 text-amber-800 border-amber-200' },
  REFUNDED: { label: 'Refunded', tone: 'bg-[#F3F5F2] text-[#5B6A62] border-[#DDE3DC]' },
};

export const FULFILMENT_STATUS_META: Record<FulfilmentStatus, { label: string; tone: string }> = {
  NOT_READY: { label: 'Not ready', tone: 'bg-[#F3F5F2] text-[#5B6A62] border-[#DDE3DC]' },
  PREPARING: { label: 'Preparing', tone: 'bg-amber-50 text-amber-800 border-amber-200' },
  READY: { label: 'Ready at godown', tone: 'bg-sky-50 text-sky-800 border-sky-200' },
  DISPATCHED: { label: 'Dispatched', tone: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  HANDED_OVER: { label: 'Handed over', tone: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  IN_RENTAL: { label: 'In use', tone: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  RETURN_REQUESTED: { label: 'Return due', tone: 'bg-orange-50 text-orange-800 border-orange-200' },
  RETURN_INSPECTED: { label: 'Inspected', tone: 'bg-teal-50 text-teal-800 border-teal-200' },
  COMPLETED: { label: 'Completed', tone: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
};

export function formatBookingDuration(
  booking: Pick<Booking, 'rentalMode' | 'startAt' | 'endAt'>
): string {
  const startMs = new Date(booking.startAt).getTime();
  const endMs = new Date(booking.endAt).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return booking.rentalMode === 'FULL_DAY' ? '1 day' : '1 hour';
  }
  if (booking.rentalMode === 'FULL_DAY') {
    const days = Math.max(1, Math.round((endMs - startMs) / 86_400_000));
    return days === 1 ? '1 day' : `${days} days`;
  }
  const hours = Math.max(1, Math.ceil((endMs - startMs) / 3_600_000));
  return hours === 1 ? '1 hour' : `${hours} hours`;
}

export const CopyRefButton: React.FC<{ value: string; className?: string }> = ({
  value,
  className = '',
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback silently if clipboard permission unavailable
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title="Copy booking reference"
      aria-label={`Copy booking reference ${value}`}
      className={`inline-flex items-center gap-1 rounded-lg border border-[#DDE3DC] bg-white hover:border-[#173E34] px-2 py-1 text-[11.5px] font-medium text-[#45544C] hover:text-[#173E34] transition-colors cursor-pointer ${className}`}
    >
      {copied ? <Check className="w-3.5 h-3.5 text-[#1F7A52]" /> : <Copy className="w-3.5 h-3.5" />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
};

interface BookingProgressProps {
  status: BookingStatus;
  audience: 'customer' | 'admin';
  reason?: string;
}

const STEPS: Array<{ label: string; sub: string }> = [
  { label: 'Requested', sub: 'Hold placed' },
  { label: 'Approved', sub: 'Branch reviewed' },
  { label: 'Confirmed', sub: 'Ready to pack' },
  { label: 'Handed over', sub: 'In use' },
  { label: 'Returned', sub: 'Inspected & closed' },
];

function getStepIndex(status: BookingStatus): number {
  switch (status) {
    case 'PENDING_APPROVAL':
    case 'AWAITING_CUSTOMER_ACCEPTANCE':
      return 0;
    case 'APPROVED':
      return 1;
    case 'CONFIRMED':
      return 2;
    case 'IN_PROGRESS':
    case 'RETURN_PENDING':
      return 3;
    case 'COMPLETED':
      return 4;
    default:
      return -1;
  }
}

export function getNextStepSummary(status: BookingStatus, audience: 'customer' | 'admin'): string {
  if (audience === 'customer') {
    switch (status) {
      case 'PENDING_APPROVAL':
        return 'The branch is checking stock and will approve your request or propose a revised quantity shortly.';
      case 'AWAITING_CUSTOMER_ACCEPTANCE':
        return 'Review the revised offer above and accept or decline to keep your items reserved.';
      case 'APPROVED':
        return 'Approved by the branch. They will confirm your booking and coordinate pickup/delivery timing with you.';
      case 'CONFIRMED':
        return 'Your items are reserved and being prepared for pickup or venue delivery.';
      case 'IN_PROGRESS':
        return 'Your rental is currently in use. Return or schedule collection by the listed return date.';
      case 'RETURN_PENDING':
        return 'Return is in progress. Once items are counted and inspected, this booking will close as Completed.';
      case 'COMPLETED':
        return 'All items have been returned and inspected. Thank you for renting with us!';
      case 'REJECTED':
        return 'This request could not be approved and your hold was released. Contact the branch or submit a new request.';
      case 'CANCELLED':
        return 'This booking was cancelled and reserved stock was released.';
      case 'EXPIRED':
        return 'This request timed out before confirmation. You can submit a new booking request anytime.';
    }
  }
  switch (status) {
    case 'PENDING_APPROVAL':
      return 'Check stock availability and click Approve or Reject (with reason) to respond.';
    case 'AWAITING_CUSTOMER_ACCEPTANCE':
      return 'Waiting for the customer to accept or decline your revised offer.';
    case 'APPROVED':
      return 'Click Confirm once terms/advance are settled with the customer to mark it ready for packing.';
    case 'CONFIRMED':
      return 'Items are held. Click Hand over when the customer picks up or your team delivers them.';
    case 'IN_PROGRESS':
      return 'Items are with the customer. Mark Return due when collection starts, or Mark returned once counted.';
    case 'RETURN_PENDING':
      return 'Inspect all returned items and click Mark returned to release stock cleanly.';
    case 'COMPLETED':
      return 'Closed cleanly. All items have been reconciled and are back in inventory.';
    case 'REJECTED':
      return 'Rejected — temporary hold released back to branch availability.';
    case 'CANCELLED':
      return 'Cancelled — future commitment released back to branch availability.';
    case 'EXPIRED':
      return 'Expired — hold released automatically.';
  }
}

export const BookingProgress: React.FC<BookingProgressProps> = ({ status, audience, reason }) => {
  const activeIdx = getStepIndex(status);
  const stopped = activeIdx === -1;

  return (
    <div className="space-y-3">
      {stopped ? (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 flex items-start gap-2.5 text-[13px] text-rose-900">
          <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" />
          <div>
            <strong>
              {status === 'REJECTED'
                ? 'Not approved'
                : status === 'CANCELLED'
                ? 'Booking cancelled'
                : 'Request expired'}
            </strong>
            {reason && <span className="block mt-0.5">{reason}</span>}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-5 gap-1.5 sm:gap-2" aria-label="Booking progress">
          {STEPS.map((s, idx) => {
            const done = idx < activeIdx || status === 'COMPLETED';
            const current = idx === activeIdx && status !== 'COMPLETED';
            return (
              <div key={s.label} className="flex flex-col items-center text-center min-w-0">
                <div className="w-full flex items-center">
                  <div
                    className={`h-[2px] flex-1 ${
                      idx === 0 ? 'bg-transparent' : done || current ? 'bg-[#1F7A52]' : 'bg-[#DDE3DC]'
                    }`}
                  />
                  <div
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-semibold shrink-0 border transition-colors ${
                      done
                        ? 'bg-[#1F7A52] border-[#1F7A52] text-white'
                        : current
                        ? 'bg-[#173E34] border-[#173E34] text-white ring-4 ring-[#173E34]/10'
                        : 'bg-white border-[#D0D7D0] text-[#7A8880]'
                    }`}
                  >
                    {done ? <Check className="w-3.5 h-3.5" /> : idx + 1}
                  </div>
                  <div
                    className={`h-[2px] flex-1 ${
                      idx === STEPS.length - 1
                        ? 'bg-transparent'
                        : done
                        ? 'bg-[#1F7A52]'
                        : 'bg-[#DDE3DC]'
                    }`}
                  />
                </div>
                <span
                  className={`mt-1.5 text-[11px] sm:text-[12px] font-semibold leading-tight truncate max-w-full ${
                    done || current ? 'text-[#173E34]' : 'text-[#7A8880]'
                  }`}
                >
                  {s.label}
                </span>
                <span className="hidden sm:block text-[10.5px] text-[#5B6A62] leading-tight mt-0.5">
                  {s.sub}
                </span>
              </div>
            );
          })}
        </div>
      )}

      <div className="rounded-xl bg-[#F7F9F5] border border-[#DDE3DC] px-3.5 py-2.5 flex items-start gap-2 text-[12.5px] text-[#45544C]">
        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#356B55]" />
        <span>
          <strong className="text-[#173E34]">
            {audience === 'customer' ? 'What happens next: ' : 'Next step: '}
          </strong>
          {getNextStepSummary(status, audience)}
        </span>
      </div>
    </div>
  );
};
