import React from 'react';
import { BookingStatus } from '../types';
import { STATUS_META } from '../data/mockData';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  PackageCheck,
  RotateCcw,
  XCircle,
} from 'lucide-react';

interface StatusBadgeProps {
  status: BookingStatus;
  size?: 'sm' | 'md';
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, size = 'sm' }) => {
  const meta = STATUS_META[status];

  const Icon = (() => {
    switch (status) {
      case 'PENDING_APPROVAL':
        return Clock;
      case 'AWAITING_CUSTOMER_ACCEPTANCE':
        return AlertCircle;
      case 'APPROVED':
      case 'CONFIRMED':
      case 'COMPLETED':
        return CheckCircle2;
      case 'IN_PROGRESS':
        return PackageCheck;
      case 'RETURN_PENDING':
        return RotateCcw;
      default:
        return XCircle;
    }
  })();

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium whitespace-nowrap ${meta.bg} ${meta.text} ${meta.border} ${
        size === 'sm' ? 'px-2.5 py-0.5 text-[12px]' : 'px-3 py-1 text-[13px]'
      }`}
    >
      <Icon className={size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
      {meta.label}
    </span>
  );
};
