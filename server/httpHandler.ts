import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Business } from '../src/business.ts';
import {
  canAccessLocation,
  formatClearSessionCookie,
  formatSessionCookie,
  readSessionFromCookieHeader,
  signSession,
} from './auth.ts';
import type { SessionUser } from './auth.ts';
import {
  computeAvailabilityWindow,
  formatDisplayDateTime,
  normalizeBookingWindow,
  normalizeWindowFromIso,
} from './availability.ts';
import { hasDatabase } from './db.ts';
import {
  HttpError,
  authenticateStaffInDb,
  changeStaffPasswordInDb,
  checkAvailabilityInDb,
  createBookingInDb,
  createCategoryInDb,
  createItemInDb,
  createLocationInDb,
  createMaintenanceInDb,
  createStaffUserInDb,
  getBookingByIdInDb,
  getDbHealth,
  getMaintenanceByIdInDb,
  getManageBusinessFromDb,
  getPublicBusinessFromDb,
  listAuditLogsInDb,
  listBookingsInDb,
  listMaintenanceInDb,
  listStaffUsersInDb,
  publishBusinessToDb,
  transferStockInDb,
  transitionBookingInDb,
  updateBranchStockInDb,
  updateMaintenanceInDb,
} from './repository.ts';
import {
  availabilityCheckSchema,
  businessSchema,
  createMaintenanceSchema,
  formatZodIssue,
  inventoryAdjustSchema,
  inventoryTransferSchema,
} from './validation.ts';

export function publicData(data: Business) {
  const locations = data.locations.filter((l) => l.active);
  const categories = data.categories.filter((c) => c.active);
  const items = data.items.filter((i) => i.active && categories.some((c) => c.id === i.categoryId));
  const inventory = data.inventory.filter(
    (r) => items.some((i) => i.id === r.itemId) && locations.some((l) => l.id === r.locationId)
  );
  return { revision: data.revision, profile: data.profile, locations, categories, items, inventory };
}

function getFileStorePaths() {
  const directory = resolve(process.env.BUSINESS_DATA_DIR || '.business-data');
  return { directory, file: join(directory, 'store.json') };
}

export function readFileBusiness(defaultBusiness?: Business): Business {
  const { file } = getFileStorePaths();
  if (existsSync(file)) {
    return businessSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  }
  if (defaultBusiness) {
    return businessSchema.parse(defaultBusiness);
  }
  throw new HttpError(
    503,
    'DATABASE_REQUIRED',
    'DATABASE_URL is not configured and no local business store file exists.'
  );
}

export function isPostgresMode(): boolean {
  // Explicit BUSINESS_DATA_DIR (e.g. business.test.mjs) always selects isolated file mode.
  return !process.env.BUSINESS_DATA_DIR && hasDatabase();
}

export interface RequestContext {
  isLocal?: boolean;
  isSecure?: boolean;
  defaultBusiness?: Business;
}

const CUSTOMER_ALLOWED_ACTIONS = new Set(['accept_offer', 'decline_offer', 'cancel']);
const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function jsonResponse(
  status: number,
  value: unknown,
  storage: 'postgres' | 'file',
  extraHeaders?: Record<string, string>
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Storage-Mode': storage,
    ...extraHeaders,
  });
  return new Response(JSON.stringify(value), { status, headers });
}

function getEffectiveHost(request: Request, parsedUrl: URL): string {
  const forwarded = request.headers.get('x-forwarded-host');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return request.headers.get('host') || parsedUrl.host;
}

function getIsSecure(request: Request, ctx?: RequestContext): boolean {
  if (ctx?.isSecure !== undefined) {
    return ctx.isSecure;
  }
  const proto = request.headers.get('x-forwarded-proto');
  if (proto) {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return request.url.startsWith('https://') || Boolean(process.env.VERCEL);
}

function checkSameOrigin(request: Request, effectiveHost: string): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  return origin === `http://${effectiveHost}` || origin === `https://${effectiveHost}`;
}

function requireSameOrigin(request: Request, effectiveHost: string): void {
  if (!checkSameOrigin(request, effectiveHost)) {
    throw new HttpError(403, 'FORBIDDEN', 'Cross-origin request denied.');
  }
}

function requirePostgres(storage: 'postgres' | 'file'): void {
  if (storage !== 'postgres') {
    throw new HttpError(
      503,
      'DATABASE_REQUIRED',
      'This endpoint requires PostgreSQL (DATABASE_URL).'
    );
  }
}

function requireAuth(storage: 'postgres' | 'file', session: SessionUser | null): SessionUser {
  requirePostgres(storage);
  if (!session) {
    throw new HttpError(401, 'AUTH_REQUIRED', 'Please sign in to access the staff portal.');
  }
  return session;
}

function requireSuperAdmin(storage: 'postgres' | 'file', session: SessionUser | null): SessionUser {
  const user = requireAuth(storage, session);
  if (user.role !== 'SUPER_ADMIN') {
    throw new HttpError(403, 'FORBIDDEN', 'Only Super Admin can perform this action.');
  }
  return user;
}

function requireLocationAccess(user: SessionUser, locationId: string): void {
  if (!canAccessLocation(user, locationId)) {
    throw new HttpError(403, 'FORBIDDEN', 'You do not have access to this branch.');
  }
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    throw new HttpError(400, 'INVALID_PATH', 'Invalid URL encoding.');
  }
}

async function readJsonBody(request: Request, maxBytes: number): Promise<unknown> {
  const contentType = (request.headers.get('content-type') || '').toLowerCase();
  if (!contentType.startsWith('application/json')) {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected JSON.');
  }

  const contentLength = request.headers.get('content-length');
  if (contentLength) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new HttpError(
        413,
        'PAYLOAD_TOO_LARGE',
        maxBytes >= 4_500_000
          ? 'Website data exceeds upload limit. Use smaller photos or HTTPS links.'
          : 'Request payload is too large.'
      );
    }
  }

  let totalBytes = 0;
  const chunks: Uint8Array[] = [];
  if (request.body) {
    const reader = request.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // Ignore cancel errors on closed streams.
        }
        throw new HttpError(
          413,
          'PAYLOAD_TOO_LARGE',
          maxBytes >= 4_500_000
            ? 'Website data exceeds upload limit. Use smaller photos or HTTPS links.'
            : 'Request payload is too large.'
        );
      }
      chunks.push(value);
    }
  }

  const buffer = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const text = new TextDecoder('utf-8').decode(buffer);
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Invalid JSON.');
  }
}

export async function handleWebApiRequest(
  request: Request,
  ctx?: RequestContext
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const storage: 'postgres' | 'file' = isPostgresMode() ? 'postgres' : 'file';
  const effectiveHost = getEffectiveHost(request, url);
  const isSecure = getIsSecure(request, ctx);
  const isLocal = Boolean(ctx?.isLocal);
  const manageUploadLimit = process.env.VERCEL ? 4_500_000 : 16_000_000;

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Cache-Control': 'no-store',
        'X-Storage-Mode': storage,
        Allow: 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      },
    });
  }

  const session: SessionUser | null =
    storage === 'postgres' ? readSessionFromCookieHeader(request.headers.get('cookie')) : null;
  const canManage = storage === 'postgres' ? Boolean(session) : isLocal;

  try {
    if (STATE_CHANGING_METHODS.has(method)) {
      requireSameOrigin(request, effectiveHost);
    }

    // 1. Health check
    if (path === '/api/health') {
      if (method !== 'GET') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      if (storage === 'postgres') {
        const health = await getDbHealth();
        return jsonResponse(200, { ok: true, storage, ...health }, storage);
      }
      const data = readFileBusiness(ctx?.defaultBusiness);
      return jsonResponse(200, { ok: true, storage, revision: data.revision }, storage);
    }

    // 2. Staff authentication
    if (path === '/api/auth/me') {
      if (method !== 'GET') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      return jsonResponse(
        200,
        {
          authenticated: Boolean(session),
          user: session,
          storage,
          authRequired: storage === 'postgres',
        },
        storage
      );
    }

    if (path === '/api/auth/login') {
      if (method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      requirePostgres(storage);
      const input = await readJsonBody(request, 100_000);
      const user = await authenticateStaffInDb(input);
      let token: string;
      try {
        token = signSession(user);
      } catch (err) {
        if (
          typeof err === 'object' &&
          err !== null &&
          'code' in err &&
          (err as { code?: unknown }).code === 'AUTH_NOT_CONFIGURED'
        ) {
          throw new HttpError(
            503,
            'AUTH_NOT_CONFIGURED',
            'Staff authentication secret is not configured on the server.'
          );
        }
        throw err;
      }
      return jsonResponse(200, { user }, storage, {
        'Set-Cookie': formatSessionCookie(token, { secure: isSecure }),
      });
    }

    if (path === '/api/auth/logout') {
      if (method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      return jsonResponse(200, { ok: true }, storage, {
        'Set-Cookie': formatClearSessionCookie(isSecure),
      });
    }

    if (path === '/api/auth/change-password') {
      if (method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      const user = requireAuth(storage, session);
      const input = await readJsonBody(request, 100_000);
      const result = await changeStaffPasswordInDb(user.id, input);
      return jsonResponse(200, result, storage);
    }

    // 3. Staff user management (SUPER_ADMIN only)
    if (path === '/api/staff') {
      const admin = requireSuperAdmin(storage, session);
      if (method === 'GET') {
        const users = await listStaffUsersInDb();
        return jsonResponse(200, { users }, storage);
      }
      if (method === 'POST') {
        const input = await readJsonBody(request, 100_000);
        const user = await createStaffUserInDb(input, admin);
        return jsonResponse(201, { user }, storage);
      }
      throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
    }

    // 4. Public & manage business endpoints
    if (path === '/business.json' || path === '/api/business') {
      if (method !== 'GET') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      const data =
        storage === 'postgres'
          ? await getPublicBusinessFromDb()
          : publicData(readFileBusiness(ctx?.defaultBusiness));
      if (path === '/business.json') {
        if (storage === 'file') {
          // Keep /business.json body identical to static build snapshot (+ canManage)
          // for backward compatibility with business.test.mjs.
          return jsonResponse(200, { ...data, canManage }, storage);
        }
        return jsonResponse(
          200,
          { ...data, canManage, authRequired: true, user: session },
          storage
        );
      }
      return jsonResponse(
        200,
        { ...data, canManage, storage, authRequired: storage === 'postgres', user: session },
        storage
      );
    }

    if (path === '/api/business/manage') {
      if (storage === 'postgres') {
        if (method === 'GET') {
          requireAuth(storage, session);
          const data = await getManageBusinessFromDb();
          return jsonResponse(200, { ...data, storage }, storage);
        }
        if (method === 'PUT') {
          requireSuperAdmin(storage, session);
          const input = await readJsonBody(request, manageUploadLimit);
          const saved = await publishBusinessToDb(input);
          return jsonResponse(200, { ...saved, storage }, storage);
        }
        throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      }

      // File mode (localhost only; preserves business.test.mjs exactly)
      if (!isLocal) {
        throw new HttpError(
          403,
          'FORBIDDEN',
          'Open the staff portal on the server computer using localhost.'
        );
      }
      if (method === 'GET') {
        return jsonResponse(200, { ...readFileBusiness(ctx?.defaultBusiness), storage }, storage);
      }
      if (method !== 'PUT') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      const input = await readJsonBody(request, manageUploadLimit);
      const parsed = businessSchema.safeParse(input);
      if (!parsed.success) {
        throw new HttpError(422, 'VALIDATION_ERROR', formatZodIssue(parsed.error));
      }
      const data = parsed.data;
      const previous = readFileBusiness(ctx?.defaultBusiness);
      if (previous.revision !== data.revision) {
        throw new HttpError(
          409,
          'REVISION_CONFLICT',
          'Someone else published changes. Reload before editing again.'
        );
      }
      data.revision++;
      const sections = (['profile', 'categories', 'items', 'locations', 'inventory'] as const).filter(
        (key) => JSON.stringify(previous[key]) !== JSON.stringify(data[key])
      );
      data.history = [
        {
          id: 'publish-' + data.revision,
          timestamp: formatDisplayDateTime(Date.now(), 'TIMED'),
          actor: 'Staff portal',
          role: 'SUPER_ADMIN',
          locationId: 'ALL',
          action: 'WEBSITE_PUBLISHED',
          entity: 'Version ' + data.revision,
          details: 'Updated ' + (sections.join(', ') || 'website'),
        },
        ...(previous.history || []),
      ].slice(0, 100);
      const { directory, file } = getFileStorePaths();
      mkdirSync(directory, { recursive: true });
      writeFileSync(file + '.tmp', JSON.stringify(data));
      renameSync(file + '.tmp', file);
      return jsonResponse(200, { ...data, storage }, storage);
    }

    // 5. Incremental catalog & branch creation (SUPER_ADMIN only)
    if (path === '/api/categories') {
      if (method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      requireSuperAdmin(storage, session);
      const input = await readJsonBody(request, 1_000_000);
      const category = await createCategoryInDb(input);
      return jsonResponse(201, { category }, storage);
    }

    if (path === '/api/items') {
      if (method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      requireSuperAdmin(storage, session);
      const input = await readJsonBody(request, 2_500_000);
      const created = await createItemInDb(input);
      return jsonResponse(201, created, storage);
    }

    if (path === '/api/locations') {
      if (method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      requireSuperAdmin(storage, session);
      const input = await readJsonBody(request, 1_000_000);
      const created = await createLocationInDb(input);
      return jsonResponse(201, created, storage);
    }

    // 6. Availability check (public)
    if (path === '/api/availability/check') {
      if (method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      const input = await readJsonBody(request, 1_000_000);
      if (storage === 'postgres') {
        const result = await checkAvailabilityInDb(input);
        return jsonResponse(200, result, storage);
      }
      const parsed = availabilityCheckSchema.safeParse(input);
      if (!parsed.success) {
        throw new HttpError(422, 'VALIDATION_ERROR', formatZodIssue(parsed.error));
      }
      const reqData = parsed.data;
      const win =
        reqData.startAt && reqData.endAt
          ? normalizeWindowFromIso(reqData.rentalMode, reqData.startAt, reqData.endAt)
          : normalizeBookingWindow(
              reqData.rentalMode,
              reqData.fromDate as string,
              reqData.fromTime,
              reqData.toDate as string,
              reqData.toTime
            );
      const store = readFileBusiness(ctx?.defaultBusiness);
      if (!store.locations.some((l) => l.id === reqData.locationId)) {
        throw new HttpError(404, 'LOCATION_NOT_FOUND', 'Branch not found.');
      }
      const result = computeAvailabilityWindow({
        locationId: reqData.locationId,
        startAt: win.startAt,
        endAt: win.endAt,
        inventory: store.inventory,
        bookings: [],
        requestedItems: reqData.items,
        excludeBookingId: reqData.excludeBookingId,
      });
      return jsonResponse(
        200,
        {
          ...result,
          durationUnits: win.durationUnits,
          label: win.label,
          displayFrom: win.displayFrom,
          displayTo: win.displayTo,
        },
        storage
      );
    }

    // 7. Bookings
    if (path === '/api/bookings') {
      if (method === 'GET') {
        requirePostgres(storage);
        const bookingNumber = url.searchParams.get('bookingNumber')?.trim() || undefined;
        const phone = url.searchParams.get('phone')?.trim() || undefined;
        const requestedLocation = url.searchParams.get('locationId')?.trim() || undefined;

        if (!session) {
          if (!bookingNumber) {
            throw new HttpError(
              401,
              'AUTH_REQUIRED',
              'Provide a booking reference number or sign in to view bookings.'
            );
          }
          const bookings = await listBookingsInDb({ bookingNumber, phone });
          return jsonResponse(200, { bookings }, storage);
        }

        let effectiveLocation = requestedLocation;
        if (session.role !== 'SUPER_ADMIN' && session.locationId) {
          if (
            requestedLocation &&
            requestedLocation !== 'ALL' &&
            requestedLocation !== session.locationId
          ) {
            throw new HttpError(403, 'FORBIDDEN', 'You do not have access to this branch.');
          }
          effectiveLocation = session.locationId;
        }
        const bookings = await listBookingsInDb({
          locationId: effectiveLocation,
          status: url.searchParams.get('status') || undefined,
          search: url.searchParams.get('search') || undefined,
          bookingNumber,
          phone,
        });
        return jsonResponse(200, { bookings }, storage);
      }

      if (method === 'POST') {
        requirePostgres(storage);
        const input = await readJsonBody(request, 1_000_000);
        const idempotencyKey = request.headers.get('idempotency-key') || undefined;
        const booking = await createBookingInDb(input, idempotencyKey);
        return jsonResponse(201, { booking }, storage);
      }
      throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
    }

    const bookingTransitionMatch = /^\/api\/bookings\/([^/]+)\/transition$/.exec(path);
    if (bookingTransitionMatch) {
      if (method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      requirePostgres(storage);
      const id = decodeSegment(bookingTransitionMatch[1]);
      const input = await readJsonBody(request, 1_000_000);
      const action =
        typeof input === 'object' && input !== null && 'action' in input
          ? String((input as { action: unknown }).action)
          : '';
      if (!CUSTOMER_ALLOWED_ACTIONS.has(action)) {
        const user = requireAuth(storage, session);
        const existing = await getBookingByIdInDb(id);
        if (!existing) throw new HttpError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
        requireLocationAccess(user, existing.locationId);
      } else if (session) {
        const existing = await getBookingByIdInDb(id);
        if (!existing) throw new HttpError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
        requireLocationAccess(session, existing.locationId);
      } else if (action === 'cancel') {
        const existing = await getBookingByIdInDb(id);
        if (!existing) throw new HttpError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
        if (existing.status === 'CONFIRMED') {
          throw new HttpError(
            403,
            'FORBIDDEN',
            'Confirmed bookings cannot be cancelled online. Please contact your branch to modify or cancel.'
          );
        }
      }
      const booking = await transitionBookingInDb(id, input);
      return jsonResponse(200, { booking }, storage);
    }

    const bookingByIdMatch = /^\/api\/bookings\/([^/]+)$/.exec(path);
    if (bookingByIdMatch) {
      if (method !== 'GET') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      const user = requireAuth(storage, session);
      const id = decodeSegment(bookingByIdMatch[1]);
      const booking = await getBookingByIdInDb(id);
      if (!booking) throw new HttpError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
      requireLocationAccess(user, booking.locationId);
      return jsonResponse(200, { booking }, storage);
    }

    // 8. Inventory adjust & atomic inter-branch transfer (branch-scoped RBAC)
    if (path === '/api/inventory/adjust') {
      if (method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      const user = requireAuth(storage, session);
      const input = await readJsonBody(request, 1_000_000);
      const parsed = inventoryAdjustSchema.safeParse(input);
      if (!parsed.success) {
        throw new HttpError(422, 'VALIDATION_ERROR', formatZodIssue(parsed.error));
      }
      requireLocationAccess(user, parsed.data.locationId);
      const inventory = await updateBranchStockInDb({
        ...parsed.data,
        actor: parsed.data.actor ?? user.name,
      });
      return jsonResponse(200, { inventory }, storage);
    }

    if (path === '/api/inventory/transfer') {
      if (method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      const user = requireAuth(storage, session);
      const input = await readJsonBody(request, 1_000_000);
      const parsed = inventoryTransferSchema.safeParse(input);
      if (!parsed.success) {
        throw new HttpError(422, 'VALIDATION_ERROR', formatZodIssue(parsed.error));
      }
      requireLocationAccess(user, parsed.data.fromLocationId);
      const transfer = await transferStockInDb({
        ...parsed.data,
        actor: parsed.data.actor ?? user.name,
      });
      return jsonResponse(200, transfer, storage);
    }

    // 9. Maintenance tasks (branch-scoped RBAC)
    if (path === '/api/maintenance') {
      const user = requireAuth(storage, session);
      if (method === 'GET') {
        const requestedLocation = url.searchParams.get('locationId')?.trim() || undefined;
        let effectiveLocation = requestedLocation;
        if (user.role !== 'SUPER_ADMIN' && user.locationId) {
          if (
            requestedLocation &&
            requestedLocation !== 'ALL' &&
            requestedLocation !== user.locationId
          ) {
            throw new HttpError(403, 'FORBIDDEN', 'You do not have access to this branch.');
          }
          effectiveLocation = user.locationId;
        }
        const tasks = await listMaintenanceInDb(effectiveLocation);
        return jsonResponse(200, { tasks }, storage);
      }
      if (method === 'POST') {
        const input = await readJsonBody(request, 1_000_000);
        const parsed = createMaintenanceSchema.safeParse(input);
        if (!parsed.success) {
          throw new HttpError(422, 'VALIDATION_ERROR', formatZodIssue(parsed.error));
        }
        requireLocationAccess(user, parsed.data.locationId);
        const created = await createMaintenanceInDb(parsed.data);
        return jsonResponse(201, created, storage);
      }
      throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
    }

    const maintenanceByIdMatch = /^\/api\/maintenance\/([^/]+)$/.exec(path);
    if (maintenanceByIdMatch) {
      if (method !== 'PATCH') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      const user = requireAuth(storage, session);
      const id = decodeSegment(maintenanceByIdMatch[1]);
      const existing = await getMaintenanceByIdInDb(id);
      if (!existing) throw new HttpError(404, 'MAINTENANCE_NOT_FOUND', 'Maintenance task not found.');
      requireLocationAccess(user, existing.locationId);
      const input = await readJsonBody(request, 1_000_000);
      const updated = await updateMaintenanceInDb(id, input);
      return jsonResponse(200, updated, storage);
    }

    // 10. Audit logs (branch-scoped RBAC)
    if (path === '/api/audit-logs') {
      if (method !== 'GET') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      if (storage === 'postgres') {
        const user = requireAuth(storage, session);
        const requestedLocation = url.searchParams.get('locationId')?.trim() || undefined;
        let effectiveLocation = requestedLocation;
        if (user.role !== 'SUPER_ADMIN' && user.locationId) {
          if (
            requestedLocation &&
            requestedLocation !== 'ALL' &&
            requestedLocation !== user.locationId
          ) {
            throw new HttpError(403, 'FORBIDDEN', 'You do not have access to this branch.');
          }
          effectiveLocation = user.locationId;
        }
        const limitParam = url.searchParams.get('limit');
        const limit = limitParam ? Number(limitParam) : undefined;
        const logs = await listAuditLogsInDb({
          locationId: effectiveLocation,
          limit: Number.isFinite(limit) ? limit : undefined,
        });
        return jsonResponse(200, { logs }, storage);
      }
      if (!isLocal) {
        throw new HttpError(
          403,
          'FORBIDDEN',
          'Open the staff portal on the server computer using localhost.'
        );
      }
      const data = readFileBusiness(ctx?.defaultBusiness);
      return jsonResponse(200, { logs: data.history || [] }, storage);
    }

    throw new HttpError(404, 'NOT_FOUND', 'API endpoint not found.');
  } catch (error) {
    if (error instanceof HttpError) {
      return jsonResponse(
        error.status,
        {
          error: error.message,
          code: error.code,
          ...(error.details !== undefined ? { details: error.details } : {}),
        },
        storage
      );
    }
    console.error('[api]', method, path, error);
    return jsonResponse(
      500,
      {
        error: 'Unable to read or save business data. Check the server log.',
        code: 'INTERNAL_ERROR',
      },
      storage
    );
  }
}
