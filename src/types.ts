export type RentalMode = 'FULL_DAY' | 'TIMED';

export type ItemUnit = 'pcs' | 'sets' | 'units' | 'sqft';

export type BookingStatus =
  | 'PENDING_APPROVAL'
  | 'AWAITING_CUSTOMER_ACCEPTANCE'
  | 'APPROVED'
  | 'CONFIRMED'
  | 'IN_PROGRESS'
  | 'RETURN_PENDING'
  | 'COMPLETED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'EXPIRED';

export type PaymentStatus =
  | 'NOT_DUE'
  | 'PENDING'
  | 'PARTIALLY_PAID'
  | 'PAID'
  | 'FAILED'
  | 'REFUND_PENDING'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED';

export type FulfilmentStatus =
  | 'NOT_READY'
  | 'PREPARING'
  | 'READY'
  | 'DISPATCHED'
  | 'HANDED_OVER'
  | 'IN_RENTAL'
  | 'RETURN_REQUESTED'
  | 'RETURN_INSPECTED'
  | 'COMPLETED';

export type OutboundMethod = 'PICKUP' | 'DELIVERY';
export type ReturnMethod = 'CUSTOMER_RETURN' | 'SHOP_COLLECTION';

export type AppView =
  | 'home'
  | 'booking'
  | 'my-bookings'
  | 'locations'
  | 'how-it-works'
  | 'about'
  | 'admin';

export type AdminTab =
  | 'website'
  | 'dashboard'
  | 'catalog'
  | 'bookings'
  | 'calendar'
  | 'inventory'
  | 'maintenance'
  | 'locations'
  | 'staff'
  | 'audit';

export type StaffRole =
  | 'SUPER_ADMIN'
  | 'LOCATION_MANAGER'
  | 'OPERATIONS_STAFF'
  | 'MAINTENANCE_STAFF';

export interface StaffUser {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
  locationId: string | null;
  active?: boolean;
  lastLoginAt?: string | null;
  createdAt?: string;
}

export interface Location {
  id: string;
  code: string;
  name: string;
  badge: string;
  address: string;
  city: string;
  phone: string;
  email: string;
  hours: string;
  timeZone: string;
  supportsPickup: boolean;
  supportsDelivery: boolean;
  active: boolean;
}

export interface RentalCategory {
  id: string;
  code: string;
  name: string;
  shortDesc: string;
  image: string;
  active: boolean;
}

export interface RentalItem {
  id: string;
  code: string;
  categoryId: string;
  name: string;
  shortDesc: string;
  description: string;
  image: string;
  unit: ItemUnit;
  dailyRate: number;
  hourlyRate: number;
  material: string;
  popular?: boolean;
  active: boolean;
}

export interface LocationInventoryRecord {
  locationId: string;
  itemId: string;
  onHandQty: number;
  maintenanceQty: number;
  adminBlockQty: number;
}

export interface BookingItem {
  itemId: string;
  quantity: number;
  unitRateSnapshot: number;
  lineTotalSnapshot: number;
}

export interface BookingTimelineEvent {
  id: string;
  label: string;
  timestamp: string;
  actor: string;
  note?: string;
}

export interface Booking {
  id: string;
  bookingNumber: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  locationId: string;
  rentalMode: RentalMode;
  startAt: string; // ISO string
  endAt: string;   // ISO string
  displayFrom: string;
  displayTo: string;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  fulfilmentStatus: FulfilmentStatus;
  outboundMethod: OutboundMethod;
  returnMethod: ReturnMethod;
  deliveryAddress?: string;
  items: BookingItem[];
  subtotal: number;
  deliveryFee: number;
  estimatedTotal: number;
  approvalDueAt?: string;
  customerNote?: string;
  adminNote?: string;
  revisedReason?: string;
  rejectReason?: string;
  createdAt: string;
  timeline: BookingTimelineEvent[];
}

export interface MaintenanceTask {
  id: string;
  locationId: string;
  itemId: string;
  quantity: number;
  issueType: 'FRAME_DAMAGE' | 'FABRIC_STAIN' | 'CLEANING' | 'MISSING_PART';
  description: string;
  status: 'OPEN' | 'IN_REPAIR' | 'COMPLETED';
  reportedBy: string;
  expectedCompletion: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: string;
  locationId: string;
  action: string;
  entity: string;
  details: string;
}

export interface AvailabilitySearchState {
  locationId: string;
  rentalMode: RentalMode;
  fromDate: string; // YYYY-MM-DD
  fromTime: string; // HH:mm
  toDate: string;   // YYYY-MM-DD
  toTime: string;   // HH:mm
}
