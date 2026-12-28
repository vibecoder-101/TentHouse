import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Business } from './src/business.ts';
import { INITIAL_CATEGORIES, INITIAL_INVENTORY, INITIAL_ITEMS, LOCATIONS } from './src/data/mockData.ts';
import { closePool, hasDatabase } from './server/db.ts';
import {
  computeAvailabilityWindow,
  formatDisplayDateTime,
  normalizeBookingWindow,
  normalizeWindowFromIso,
} from './server/availability.ts';
import {
  HttpError,
  checkAvailabilityInDb,
  createBookingInDb,
  createCategoryInDb,
  createItemInDb,
  createLocationInDb,
  createMaintenanceInDb,
  getBookingByIdInDb,
  getDbHealth,
  getManageBusinessFromDb,
  getPublicBusinessFromDb,
  listAuditLogsInDb,
  listBookingsInDb,
  listMaintenanceInDb,
  publishBusinessToDb,
  transferStockInDb,
  transitionBookingInDb,
  updateBranchStockInDb,
  updateMaintenanceInDb,
} from './server/repository.ts';
import { availabilityCheckSchema, businessSchema, formatZodIssue } from './server/validation.ts';

const defaults: Business = {
  revision: 0, locations: LOCATIONS, categories: INITIAL_CATEGORIES,
  items: INITIAL_ITEMS, inventory: INITIAL_INVENTORY,
  profile: {
    name: 'Mandap & More', tagline: 'Tent House Rentals', logo: '',
    email: 'hello@mandapandmore.example', phone: '+91 866 248 9100',
    intro: 'Tent house rentals', heroTitle: 'Rent equipment',
    heroAccent: 'for any function.',
    heroBody: 'Choose shamianas, chairs, tables, lights and cooking vessels. Rent by the hour or by the day.',
    gallery: [
      { image: '/images/shamiana.webp', alt: 'Rows of chairs and folding tables under a striped shamiana' },
      { image: '/images/mandapam.webp', alt: 'Flower-decorated mandapam at the end of an aisle lined with chairs' },
      { image: '/images/aisle-seating.webp', alt: 'Covered chairs with navy sashes set in rows on a lawn' },
    ],
    aboutTitle: 'From a few chairs to a full shamiana',
    aboutBody: 'Need extra seating for a housewarming, tables for a community lunch or a stage for a school programme? Rent just the items you need, in the quantities you need. Choose your nearest branch to check rates and availability.',
    aboutPhoto: '/images/seating.webp',
    footer: 'Chairs, tables, shamianas, cooking vessels and lighting for family functions, meetings, school programmes and community events.',
    deliveryNote: 'Collect your rentals at the branch or request delivery to your venue.',
    estimateNote: 'Demo prices. Your branch will confirm the final amount.',
    approvalNote: 'All bookings require branch approval prior to confirmation.',
    deliveryFee: 700, collectionFee: 500,
    steps: [
      { title: 'Choose your branch and dates', body: 'Rent by the day or by the hour. Full-day rentals include the end date.' },
      { title: 'Build your rental list', body: 'Add the quantities you need and check the estimate for your dates.' },
      { title: 'Arrange pickup or delivery', body: 'Choose from the services available at your branch and tell us how you’ll return the items.' },
      { title: 'Wait for branch approval', body: 'The team reviews your request and confirms availability or proposes changes.' },
    ],
  },
};

function publicData(data: Business) {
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

function readFileBusiness(): Business {
  const { file } = getFileStorePaths();
  return existsSync(file)
    ? businessSchema.parse(JSON.parse(readFileSync(file, 'utf8')))
    : businessSchema.parse(defaults);
}

function isPostgresMode(): boolean {
  // Explicit BUSINESS_DATA_DIR (e.g. business.test.mjs) always selects isolated file mode.
  return !process.env.BUSINESS_DATA_DIR && hasDatabase();
}

function getStorageMode(): 'postgres' | 'file' {
  return isPostgresMode() ? 'postgres' : 'file';
}

function sendJson(
  res: ServerResponse,
  status: number,
  value: unknown,
  extraHeaders?: Record<string, string>
) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(value));
}

function isSameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = req.headers.host || '';
  return origin === `http://${host}` || origin === `https://${host}`;
}

function checkCanManage(req: IncomingMessage): boolean {
  const isLocal =
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '') &&
    /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host || '');
  // DEMO-ONLY: ALLOW_REMOTE_ADMIN=true bypasses localhost restriction until real auth is added.
  return isLocal || process.env.ALLOW_REMOTE_ADMIN === 'true';
}

async function readJsonBody(req: IncomingMessage, maxBytes: number): Promise<unknown> {
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (!contentType.startsWith('application/json')) {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected JSON.');
  }
  let body = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    body += chunk;
    if (body.length > maxBytes) {
      throw new HttpError(
        413,
        'PAYLOAD_TOO_LARGE',
        maxBytes >= 16_000_000
          ? 'Website data exceeds 16 MB. Use smaller photos or HTTPS links.'
          : 'Request payload is too large.'
      );
    }
  }
  try {
    return JSON.parse(body);
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Invalid JSON.');
  }
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    throw new HttpError(400, 'INVALID_PATH', 'Invalid URL encoding.');
  }
}

const CUSTOMER_ALLOWED_ACTIONS = new Set(['accept_offer', 'decline_offer', 'cancel']);

function requireManage(req: IncomingMessage) {
  if (!checkCanManage(req) || !isSameOrigin(req)) {
    throw new HttpError(
      403,
      'FORBIDDEN',
      'Open the staff portal on the server computer using localhost.'
    );
  }
}

function requireSameOrigin(req: IncomingMessage) {
  if (!isSameOrigin(req)) {
    throw new HttpError(403, 'FORBIDDEN', 'Cross-origin request denied.');
  }
}

function requirePostgres(storage: 'postgres' | 'file') {
  if (storage !== 'postgres') {
    throw new HttpError(
      503,
      'DATABASE_REQUIRED',
      'This endpoint requires PostgreSQL (DATABASE_URL).'
    );
  }
}

const api: Connect.NextHandleFunction = async (req, res, next) => {
  const rawUrl = req.url || '/';
  const url = new URL(rawUrl, `http://${req.headers.host || 'localhost'}`);
  const path = url.pathname;
  const isApiRoute = path === '/business.json' || path.startsWith('/api/');
  if (!isApiRoute) return next();

  const method = (req.method || 'GET').toUpperCase();
  const storage = getStorageMode();
  const canManage = checkCanManage(req);
  const headers = { 'X-Storage-Mode': storage };

  try {
    // 1. Health check
    if (path === '/api/health') {
      if (method !== 'GET') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      if (storage === 'postgres') {
        const health = await getDbHealth();
        return sendJson(res, 200, { ok: true, storage, ...health }, headers);
      }
      const data = readFileBusiness();
      return sendJson(res, 200, { ok: true, storage, revision: data.revision }, headers);
    }

    // 2. Public & manage business endpoints
    if (path === '/business.json' || path === '/api/business') {
      if (method !== 'GET') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      const data = storage === 'postgres' ? await getPublicBusinessFromDb() : publicData(readFileBusiness());
      // Keep /business.json body identical to the static build snapshot (plus canManage)
      // for backward compatibility with business.test.mjs.
      if (path === '/business.json') {
        return sendJson(res, 200, { ...data, canManage }, headers);
      }
      return sendJson(res, 200, { ...data, canManage, storage }, headers);
    }

    if (path === '/api/business/manage') {
      requireManage(req);
      if (method === 'GET') {
        const data = storage === 'postgres' ? await getManageBusinessFromDb() : readFileBusiness();
        return sendJson(res, 200, { ...data, storage }, headers);
      }
      if (method !== 'PUT') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      const input = await readJsonBody(req, 16_000_000);
      if (storage === 'postgres') {
        const saved = await publishBusinessToDb(input);
        return sendJson(res, 200, { ...saved, storage }, headers);
      }
      const parsed = businessSchema.safeParse(input);
      if (!parsed.success) {
        throw new HttpError(422, 'VALIDATION_ERROR', formatZodIssue(parsed.error));
      }
      const data = parsed.data;
      const previous = readFileBusiness();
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
      return sendJson(res, 200, { ...data, storage }, headers);
    }

    // 3. Incremental catalog & branch creation
    if (path === '/api/categories') {
      if (method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      requireManage(req);
      requirePostgres(storage);
      const input = await readJsonBody(req, 1_000_000);
      const category = await createCategoryInDb(input);
      return sendJson(res, 201, { category }, headers);
    }

    if (path === '/api/items') {
      if (method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      requireManage(req);
      requirePostgres(storage);
      const input = await readJsonBody(req, 2_500_000);
      const created = await createItemInDb(input);
      return sendJson(res, 201, created, headers);
    }

    if (path === '/api/locations') {
      if (method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      requireManage(req);
      requirePostgres(storage);
      const input = await readJsonBody(req, 1_000_000);
      const created = await createLocationInDb(input);
      return sendJson(res, 201, created, headers);
    }

    // 4. Availability check (public)
    if (path === '/api/availability/check') {
      if (method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      requireSameOrigin(req);
      const input = await readJsonBody(req, 1_000_000);
      if (storage === 'postgres') {
        const result = await checkAvailabilityInDb(input);
        return sendJson(res, 200, result, headers);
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
      const store = readFileBusiness();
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
      return sendJson(
        res,
        200,
        {
          ...result,
          durationUnits: win.durationUnits,
          label: win.label,
          displayFrom: win.displayFrom,
          displayTo: win.displayTo,
        },
        headers
      );
    }

    // 5. Bookings
    if (path === '/api/bookings') {
      if (method === 'GET') {
        requirePostgres(storage);
        const bookings = await listBookingsInDb({
          locationId: url.searchParams.get('locationId') || undefined,
          status: url.searchParams.get('status') || undefined,
          search: url.searchParams.get('search') || undefined,
        });
        return sendJson(res, 200, { bookings }, headers);
      }
      if (method === 'POST') {
        requireSameOrigin(req);
        requirePostgres(storage);
        const input = await readJsonBody(req, 1_000_000);
        const headerKey = req.headers['idempotency-key'];
        const idempotencyKey = Array.isArray(headerKey) ? headerKey[0] : headerKey;
        const booking = await createBookingInDb(input, idempotencyKey);
        return sendJson(res, 201, { booking }, headers);
      }
      throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
    }

    const bookingTransitionMatch = /^\/api\/bookings\/([^/]+)\/transition$/.exec(path);
    if (bookingTransitionMatch) {
      if (method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      requireSameOrigin(req);
      requirePostgres(storage);
      const id = decodeSegment(bookingTransitionMatch[1]);
      const input = await readJsonBody(req, 1_000_000);
      const action =
        typeof input === 'object' && input !== null && 'action' in input
          ? String((input as { action: unknown }).action)
          : '';
      if (!CUSTOMER_ALLOWED_ACTIONS.has(action) && !canManage) {
        throw new HttpError(403, 'FORBIDDEN', 'Staff access on localhost is required for this booking action.');
      }
      const booking = await transitionBookingInDb(id, input);
      return sendJson(res, 200, { booking }, headers);
    }

    const bookingByIdMatch = /^\/api\/bookings\/([^/]+)$/.exec(path);
    if (bookingByIdMatch) {
      if (method !== 'GET') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      requirePostgres(storage);
      const id = decodeSegment(bookingByIdMatch[1]);
      const booking = await getBookingByIdInDb(id);
      if (!booking) throw new HttpError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
      return sendJson(res, 200, { booking }, headers);
    }

    // 6. Inventory adjust & atomic inter-branch transfer
    if (path === '/api/inventory/adjust') {
      if (method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      requireManage(req);
      requirePostgres(storage);
      const input = await readJsonBody(req, 1_000_000);
      const inventory = await updateBranchStockInDb(input);
      return sendJson(res, 200, { inventory }, headers);
    }

    if (path === '/api/inventory/transfer') {
      if (method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      requireManage(req);
      requirePostgres(storage);
      const input = await readJsonBody(req, 1_000_000);
      const transfer = await transferStockInDb(input);
      return sendJson(res, 200, transfer, headers);
    }

    // 7. Maintenance tasks
    if (path === '/api/maintenance') {
      requireManage(req);
      requirePostgres(storage);
      if (method === 'GET') {
        const tasks = await listMaintenanceInDb(url.searchParams.get('locationId') || undefined);
        return sendJson(res, 200, { tasks }, headers);
      }
      if (method === 'POST') {
        const input = await readJsonBody(req, 1_000_000);
        const created = await createMaintenanceInDb(input);
        return sendJson(res, 201, created, headers);
      }
      throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
    }

    const maintenanceByIdMatch = /^\/api\/maintenance\/([^/]+)$/.exec(path);
    if (maintenanceByIdMatch) {
      if (method !== 'PATCH') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      requireManage(req);
      requirePostgres(storage);
      const id = decodeSegment(maintenanceByIdMatch[1]);
      const input = await readJsonBody(req, 1_000_000);
      const updated = await updateMaintenanceInDb(id, input);
      return sendJson(res, 200, updated, headers);
    }

    // 8. Audit logs
    if (path === '/api/audit-logs') {
      if (method !== 'GET') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method unavailable.');
      requireManage(req);
      if (storage === 'postgres') {
        const limitParam = url.searchParams.get('limit');
        const limit = limitParam ? Number(limitParam) : undefined;
        const logs = await listAuditLogsInDb({
          locationId: url.searchParams.get('locationId') || undefined,
          limit: Number.isFinite(limit) ? limit : undefined,
        });
        return sendJson(res, 200, { logs }, headers);
      }
      const data = readFileBusiness();
      return sendJson(res, 200, { logs: data.history || [] }, headers);
    }

    throw new HttpError(404, 'NOT_FOUND', 'API endpoint not found.');
  } catch (error) {
    if (error instanceof HttpError) {
      return sendJson(
        res,
        error.status,
        {
          error: error.message,
          code: error.code,
          ...(error.details !== undefined ? { details: error.details } : {}),
        },
        headers
      );
    }
    console.error('[api]', method, path, error);
    return sendJson(
      res,
      500,
      {
        error: 'Unable to read or save business data. Check the server log.',
        code: 'INTERNAL_ERROR',
      },
      headers
    );
  }
};

let isBuildCommand = false;

export const businessServer: Plugin = {
  name: 'business-data',
  configResolved(config) {
    isBuildCommand = config.command === 'build';
  },
  // Static hosts serve the public snapshot. Dev and preview serve live data at the same URL.
  async generateBundle() {
    let snapshot: ReturnType<typeof publicData>;
    if (isPostgresMode()) {
      try {
        snapshot = publicData(await getPublicBusinessFromDb());
      } catch (error) {
        console.warn(
          '[business-data] Unable to reach PostgreSQL during build; falling back to local snapshot.',
          error instanceof Error ? error.message : error
        );
        snapshot = publicData(readFileBusiness());
      } finally {
        if (isBuildCommand) {
          await closePool();
        }
      }
    } else {
      snapshot = publicData(readFileBusiness());
    }
    this.emitFile({ type: 'asset', fileName: 'business.json', source: JSON.stringify(snapshot) });
  },
  configureServer(server) {
    server.middlewares.use(api);
  },
  configurePreviewServer(server) {
    server.middlewares.use(api);
  },
};
