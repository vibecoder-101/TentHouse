import { createContext, useContext } from 'react';
import type {
  AuditLogEntry,
  Booking,
  Location,
  LocationInventoryRecord,
  MaintenanceTask,
  OutboundMethod,
  RentalCategory,
  RentalItem,
  RentalMode,
  ReturnMethod,
  StaffRole,
  StaffUser,
} from './types';

export interface Profile {
  name: string;
  tagline: string;
  logo: string;
  phone: string;
  email: string;
  intro: string;
  heroTitle: string;
  heroAccent: string;
  heroBody: string;
  gallery: { image: string; alt: string }[];
  aboutTitle: string;
  aboutBody: string;
  aboutPhoto: string;
  footer: string;
  deliveryNote: string;
  estimateNote: string;
  approvalNote: string;
  deliveryFee: number;
  collectionFee: number;
  steps: { title: string; body: string }[];
}

export interface Business {
  revision: number;
  storage?: 'postgres' | 'file';
  canManage?: boolean;
  authRequired?: boolean;
  user?: StaffUser | null;
  history?: AuditLogEntry[];
  profile: Profile;
  locations: Location[];
  categories: RentalCategory[];
  items: RentalItem[];
  inventory: LocationInventoryRecord[];
}

export interface AuthMeResponse {
  authenticated: boolean;
  user: StaffUser | null;
  storage?: 'postgres' | 'file';
  authRequired?: boolean;
}

export interface CreateStaffUserPayload {
  name: string;
  email: string;
  role: StaffRole;
  locationId: string | null;
  password: string;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;
  constructor(status: number, message: string, code?: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface AvailabilityItemInput {
  itemId: string;
  quantity: number;
}

export interface AvailabilityCheckPayload {
  locationId: string;
  rentalMode: RentalMode;
  fromDate?: string;
  fromTime?: string;
  toDate?: string;
  toTime?: string;
  startAt?: string;
  endAt?: string;
  items: AvailabilityItemInput[];
}

export interface AvailabilityItemSnapshot {
  itemId: string;
  onHand: number;
  maintenance: number;
  adminBlocked: number;
  peakReserved: number;
  available: number;
  requestedQty: number;
  sufficient: boolean;
  shortfall?: number;
}

export interface AvailabilityCheckResponse {
  locationId?: string;
  startAt?: string;
  endAt?: string;
  allAvailable: boolean;
  items: AvailabilityItemSnapshot[];
  durationUnits?: number;
  label?: string;
  displayFrom?: string;
  displayTo?: string;
}

export interface CreateBookingPayload {
  locationId: string;
  rentalMode: RentalMode;
  fromDate: string;
  fromTime: string;
  toDate: string;
  toTime: string;
  outboundMethod: OutboundMethod;
  returnMethod: ReturnMethod;
  deliveryAddress?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerNote?: string;
  items: AvailabilityItemInput[];
  idempotencyKey?: string;
}

export type BookingTransitionAction =
  | 'approve'
  | 'reject'
  | 'revise'
  | 'accept_offer'
  | 'decline_offer'
  | 'cancel'
  | 'confirm'
  | 'handover'
  | 'return_initiate'
  | 'complete';

export interface BookingTransitionPayload {
  action: BookingTransitionAction;
  actor?: string;
  reason?: string;
  note?: string;
  items?: AvailabilityItemInput[];
}

export interface InventoryAdjustPayload {
  locationId: string;
  itemId: string;
  onHandQty?: number;
  maintenanceQty?: number;
  adminBlockQty?: number;
  onHandDelta?: number;
  maintenanceDelta?: number;
  adminBlockDelta?: number;
  reason: string;
  actor?: string;
}

export interface InventoryTransferPayload {
  fromLocationId: string;
  toLocationId: string;
  itemId: string;
  quantity: number;
  reason: string;
  actor?: string;
}

export interface CreateMaintenancePayload {
  locationId: string;
  itemId: string;
  quantity: number;
  issueType: MaintenanceTask['issueType'];
  description: string;
  reportedBy: string;
  expectedCompletion: string;
}

async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    cache: 'no-store',
    credentials: 'include',
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });
  const isJson = response.headers.get('content-type')?.includes('application/json');
  if (!isJson) {
    throw new ApiError(response.status, 'Could not reach the server API. Please try again.');
  }
  const result = await response.json();
  if (!response.ok) {
    throw new ApiError(
      response.status,
      result?.error || result?.message || `Request failed (${response.status}).`,
      result?.code,
      result?.details
    );
  }
  return result as T;
}

export const BusinessContext = createContext<Business | null>(null);
export function useBusiness() {
  const data = useContext(BusinessContext);
  if (!data) throw new Error('Business data is unavailable');
  return data;
}

function normalizeInventoryRow(raw?: Partial<LocationInventoryRecord> | null): LocationInventoryRecord | undefined {
  if (!raw || !raw.locationId || !raw.itemId) return undefined;
  return {
    locationId: raw.locationId,
    itemId: raw.itemId,
    onHandQty: Number(raw.onHandQty ?? 0),
    maintenanceQty: Number(raw.maintenanceQty ?? 0),
    adminBlockQty: Number(raw.adminBlockQty ?? 0),
  };
}

export async function loadBusiness(manage = false, draft?: Business): Promise<Business> {
  if (manage) {
    return apiRequest<Business>('/api/business/manage', {
      method: draft ? 'PUT' : 'GET',
      headers: draft ? { 'Content-Type': 'application/json' } : undefined,
      body: draft ? JSON.stringify(draft) : undefined,
    });
  }
  try {
    return await apiRequest<Business>('/api/business');
  } catch (err) {
    // Pure static hosting fallback (no Vite/API middleware serving /api/business)
    if (err instanceof ApiError && (err.status === 404 || err.message.includes('reach the server API'))) {
      return apiRequest<Business>('/business.json');
    }
    throw err;
  }
}

export async function checkAvailabilityApi(
  payload: AvailabilityCheckPayload
): Promise<AvailabilityCheckResponse> {
  return apiRequest<AvailabilityCheckResponse>('/api/availability/check', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getAuthMe(): Promise<AuthMeResponse> {
  return apiRequest<AuthMeResponse>('/api/auth/me');
}

export async function loginStaff(email: string, password: string): Promise<StaffUser> {
  const res = await apiRequest<{ user: StaffUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  return res.user;
}

export async function logoutStaff(): Promise<void> {
  await apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
}

export async function changeStaffPassword(currentPassword: string, newPassword: string): Promise<void> {
  await apiRequest<{ ok: boolean }>('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export async function listStaffUsers(): Promise<StaffUser[]> {
  const res = await apiRequest<{ users?: StaffUser[]; staff?: StaffUser[] } | StaffUser[]>('/api/staff');
  return Array.isArray(res) ? res : res.users || res.staff || [];
}

export async function createStaffUser(payload: CreateStaffUserPayload): Promise<StaffUser> {
  const res = await apiRequest<{ user: StaffUser }>('/api/staff', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.user;
}

export async function listBookingsApi(filters?: {
  locationId?: string;
  status?: string;
  search?: string;
  bookingNumber?: string;
  phone?: string;
}): Promise<Booking[]> {
  const params = new URLSearchParams();
  if (filters?.locationId && filters.locationId !== 'ALL') params.set('locationId', filters.locationId);
  if (filters?.status && filters.status !== 'ALL') params.set('status', filters.status);
  if (filters?.search?.trim()) params.set('search', filters.search.trim());
  if (filters?.bookingNumber?.trim()) params.set('bookingNumber', filters.bookingNumber.trim());
  if (filters?.phone?.trim()) params.set('phone', filters.phone.trim());
  const qs = params.toString();
  const res = await apiRequest<{ bookings: Booking[] }>(`/api/bookings${qs ? `?${qs}` : ''}`);
  return Array.isArray(res) ? res : res.bookings || [];
}

export async function createBookingApi(payload: CreateBookingPayload): Promise<Booking> {
  const headers: Record<string, string> = {};
  if (payload.idempotencyKey) headers['Idempotency-Key'] = payload.idempotencyKey;
  const res = await apiRequest<{ booking: Booking }>('/api/bookings', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return 'booking' in res ? res.booking : res;
}

export async function transitionBookingApi(
  bookingId: string,
  payload: BookingTransitionPayload
): Promise<Booking> {
  const res = await apiRequest<{ booking: Booking }>(
    `/api/bookings/${encodeURIComponent(bookingId)}/transition`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return 'booking' in res ? res.booking : res;
}

export async function adjustInventoryApi(
  payload: InventoryAdjustPayload
): Promise<{ inventory?: LocationInventoryRecord }> {
  const res = await apiRequest<{ inventory?: LocationInventoryRecord }>('/api/inventory/adjust', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return { inventory: normalizeInventoryRow(res.inventory) };
}

export async function transferInventoryApi(
  payload: InventoryTransferPayload
): Promise<{ from?: LocationInventoryRecord; to?: LocationInventoryRecord }> {
  const res = await apiRequest<{ from?: LocationInventoryRecord; to?: LocationInventoryRecord }>('/api/inventory/transfer', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return {
    from: normalizeInventoryRow(res.from),
    to: normalizeInventoryRow(res.to),
  };
}

export async function listMaintenanceApi(locationId?: string): Promise<MaintenanceTask[]> {
  const qs = locationId && locationId !== 'ALL' ? `?locationId=${encodeURIComponent(locationId)}` : '';
  const res = await apiRequest<{ tasks: MaintenanceTask[] }>(`/api/maintenance${qs}`);
  return Array.isArray(res) ? res : res.tasks || [];
}

export async function createMaintenanceApi(
  payload: CreateMaintenancePayload
): Promise<{ task?: MaintenanceTask; inventory?: LocationInventoryRecord }> {
  const res = await apiRequest<{ task?: MaintenanceTask; inventory?: LocationInventoryRecord }>('/api/maintenance', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return { task: res.task, inventory: normalizeInventoryRow(res.inventory) };
}

export async function updateMaintenanceStatusApi(
  id: string,
  status: MaintenanceTask['status'],
  releaseBlock?: boolean
): Promise<{ task?: MaintenanceTask; inventory?: LocationInventoryRecord }> {
  const res = await apiRequest<{ task?: MaintenanceTask; inventory?: LocationInventoryRecord }>(
    `/api/maintenance/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status, ...(releaseBlock !== undefined ? { releaseBlock } : {}) }),
    }
  );
  return { task: res.task, inventory: normalizeInventoryRow(res.inventory) };
}

export async function listAuditLogsApi(filters?: { locationId?: string; limit?: number }): Promise<AuditLogEntry[]> {
  const params = new URLSearchParams();
  if (filters?.locationId && filters.locationId !== 'ALL') params.set('locationId', filters.locationId);
  if (filters?.limit) params.set('limit', String(filters.limit));
  const qs = params.toString();
  const res = await apiRequest<{ logs: AuditLogEntry[] }>(`/api/audit-logs${qs ? `?${qs}` : ''}`);
  return Array.isArray(res) ? res : res.logs || [];
}

export function businessDate(offset = 0) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' })
    .format(Date.now() + offset * 86400000);
}
