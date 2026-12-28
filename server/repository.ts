import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type {
  AuditLogEntry,
  Booking,
  BookingItem,
  BookingStatus,
  BookingTimelineEvent,
  FulfilmentStatus,
  ItemUnit,
  Location,
  LocationInventoryRecord,
  MaintenanceTask,
  OutboundMethod,
  PaymentStatus,
  RentalCategory,
  RentalItem,
  RentalMode,
  ReturnMethod,
} from '../src/types.ts';
import type { Business, Profile } from '../src/business.ts';
import { getPool, withTransaction } from './db.ts';
import { hashPassword, verifyPassword } from './auth.ts';
import type { SessionUser, StaffRole } from './auth.ts';
import {
  ACTIVE_COMMITMENT_STATUSES,
  calculateBookingPricing,
  computeAvailabilityWindow,
  formatDisplayDateTime,
  getTransitionSpec,
  normalizeBookingWindow,
  normalizeWindowFromIso,
} from './availability.ts';
import type {
  AvailabilityBookingInput,
  AvailabilityWindowResult,
  BookingAction,
} from './availability.ts';
import {
  applyInventoryAdjustment,
  availabilityCheckSchema,
  bookingTransitionSchema,
  businessSchema,
  changePasswordSchema,
  createBookingSchema,
  createMaintenanceSchema,
  createStaffUserSchema,
  formatZodIssue,
  inventoryAdjustSchema,
  inventoryTransferSchema,
  loginSchema,
  updateMaintenanceStatusSchema,
  upsertCategorySchema,
  upsertItemSchema,
  upsertLocationSchema,
} from './validation.ts';

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface PgErrorLike {
  code?: string;
  constraint?: string;
  detail?: string;
}

function asPgError(err: unknown): PgErrorLike | null {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    return err as PgErrorLike;
  }
  return null;
}

function makeId(prefix: string): string {
  return `${prefix}-${randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

function slugPart(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24) || 'item';
}

function nowIstLabel(date: Date = new Date()): string {
  return formatDisplayDateTime(date.getTime(), 'TIMED');
}

function toIsoString(val: Date | string): string {
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

const ACTION_AUDIT_MAP: Record<BookingAction, string> = {
  approve: 'BOOKING_APPROVED',
  reject: 'BOOKING_REJECTED',
  revise: 'BOOKING_REVISED',
  accept_offer: 'BOOKING_OFFER_ACCEPTED',
  decline_offer: 'BOOKING_OFFER_DECLINED',
  cancel: 'BOOKING_CANCELLED',
  confirm: 'BOOKING_CONFIRMED',
  handover: 'BOOKING_HANDED_OVER',
  return_initiate: 'BOOKING_RETURN_INITIATED',
  complete: 'BOOKING_COMPLETED',
};

function mapLocationRow(row: Record<string, unknown>): Location {
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    badge: String(row.badge),
    address: String(row.address),
    city: String(row.city),
    phone: String(row.phone),
    email: String(row.email),
    hours: String(row.hours),
    timeZone: String(row.time_zone),
    supportsPickup: Boolean(row.supports_pickup),
    supportsDelivery: Boolean(row.supports_delivery),
    active: Boolean(row.active),
  };
}

function mapCategoryRow(row: Record<string, unknown>): RentalCategory {
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    shortDesc: String(row.short_desc ?? ''),
    image: String(row.image ?? ''),
    active: Boolean(row.active),
  };
}

function mapItemRow(row: Record<string, unknown>): RentalItem {
  return {
    id: String(row.id),
    code: String(row.code),
    categoryId: String(row.category_id),
    name: String(row.name),
    shortDesc: String(row.short_desc ?? ''),
    description: String(row.description ?? ''),
    image: String(row.image ?? ''),
    unit: String(row.unit) as ItemUnit,
    dailyRate: Number(row.daily_rate),
    hourlyRate: Number(row.hourly_rate),
    material: String(row.material ?? ''),
    ...(row.popular ? { popular: true } : {}),
    active: Boolean(row.active),
  };
}

function mapInventoryRow(row: Record<string, unknown>): LocationInventoryRecord {
  return {
    locationId: String(row.location_id),
    itemId: String(row.item_id),
    onHandQty: Number(row.on_hand_qty),
    maintenanceQty: Number(row.maintenance_qty),
    adminBlockQty: Number(row.admin_block_qty),
  };
}

function mapAuditRow(row: Record<string, unknown>): AuditLogEntry {
  return {
    id: String(row.id),
    timestamp: String(row.timestamp),
    actor: String(row.actor),
    role: String(row.role),
    locationId: String(row.location_id),
    action: String(row.action),
    entity: String(row.entity),
    details: String(row.details),
  };
}

function mapMaintenanceRow(row: Record<string, unknown>): MaintenanceTask {
  return {
    id: String(row.id),
    locationId: String(row.location_id),
    itemId: String(row.item_id),
    quantity: Number(row.quantity),
    issueType: String(row.issue_type) as MaintenanceTask['issueType'],
    description: String(row.description ?? ''),
    status: String(row.status) as MaintenanceTask['status'],
    reportedBy: String(row.reported_by),
    expectedCompletion: String(row.expected_completion),
    createdAt: nowIstLabel(row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at))),
  };
}

async function appendAuditLog(
  client: PoolClient,
  entry: {
    actor: string;
    role: string;
    locationId: string;
    action: string;
    entity: string;
    details: string;
  }
): Promise<AuditLogEntry> {
  const id = makeId('aud');
  const timestamp = nowIstLabel();
  await client.query(
    `INSERT INTO public.audit_logs (id, timestamp, actor, role, location_id, action, entity, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [id, timestamp, entry.actor, entry.role, entry.locationId, entry.action, entry.entity, entry.details]
  );
  return { id, timestamp, ...entry };
}

async function appendMovement(
  client: PoolClient,
  entry: {
    locationId: string;
    itemId: string;
    movementType: string;
    qtyDelta: number;
    reason: string;
    referenceType?: string;
    referenceId?: string;
    actor?: string;
  }
): Promise<void> {
  if (entry.qtyDelta === 0) return;
  await client.query(
    `INSERT INTO public.inventory_movements
       (id, location_id, item_id, movement_type, qty_delta, reason, reference_type, reference_id, actor)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      makeId('mov'),
      entry.locationId,
      entry.itemId,
      entry.movementType,
      entry.qtyDelta,
      entry.reason,
      entry.referenceType ?? null,
      entry.referenceId ?? null,
      entry.actor ?? 'Staff portal',
    ]
  );
}

async function readBusinessFromClient(
  client: PoolClient,
  includeManage: boolean
): Promise<Business> {
  const metaRes = await client.query(`SELECT revision FROM public.app_meta WHERE key = 'business'`);
  const profileRes = await client.query(`SELECT data FROM public.site_profile WHERE id = 'default'`);
  const locRes = await client.query(`SELECT * FROM public.locations ORDER BY sort_order ASC, name ASC`);
  const catRes = await client.query(`SELECT * FROM public.rental_categories ORDER BY sort_order ASC, name ASC`);
  const itemRes = await client.query(`SELECT * FROM public.rental_items ORDER BY sort_order ASC, name ASC`);
  const invRes = await client.query(`SELECT * FROM public.location_inventory ORDER BY location_id ASC, item_id ASC`);
  const histRes = includeManage
    ? await client.query(`SELECT * FROM public.audit_logs ORDER BY created_at DESC LIMIT 100`)
    : { rows: [] as Record<string, unknown>[] };

  if (!profileRes.rows[0]) {
    throw new HttpError(500, 'PROFILE_MISSING', 'Site profile has not been initialized in database.');
  }

  const revision = metaRes.rows[0] ? Number(metaRes.rows[0].revision) : 0;
  const profile = profileRes.rows[0].data as Profile;
  const allLocations = locRes.rows.map(mapLocationRow);
  const allCategories = catRes.rows.map(mapCategoryRow);
  const allItems = itemRes.rows.map(mapItemRow);
  const allInventory = invRes.rows.map(mapInventoryRow);

  if (includeManage) {
    return {
      revision,
      profile,
      locations: allLocations,
      categories: allCategories,
      items: allItems,
      inventory: allInventory,
      history: histRes.rows.map(mapAuditRow),
    };
  }

  const locations = allLocations.filter((l) => l.active);
  const categories = allCategories.filter((c) => c.active);
  const activeCatIds = new Set(categories.map((c) => c.id));
  const activeLocIds = new Set(locations.map((l) => l.id));
  const items = allItems.filter((i) => i.active && activeCatIds.has(i.categoryId));
  const activeItemIds = new Set(items.map((i) => i.id));
  const inventory = allInventory.filter(
    (r) => activeLocIds.has(r.locationId) && activeItemIds.has(r.itemId)
  );

  return { revision, profile, locations, categories, items, inventory };
}

export async function getPublicBusinessFromDb(): Promise<Business> {
  const client = await getPool().connect();
  try {
    return await readBusinessFromClient(client, false);
  } finally {
    client.release();
  }
}

export async function getManageBusinessFromDb(): Promise<Business> {
  const client = await getPool().connect();
  try {
    return await readBusinessFromClient(client, true);
  } finally {
    client.release();
  }
}

export async function getDbHealth(): Promise<{ revision: number; dbTime: string }> {
  const pool = getPool();
  const [timeRes, metaRes] = await Promise.all([
    pool.query(`SELECT now() AS db_time`),
    pool.query(`SELECT revision FROM public.app_meta WHERE key = 'business'`),
  ]);
  const dbTime = timeRes.rows[0]?.db_time;
  return {
    revision: metaRes.rows[0] ? Number(metaRes.rows[0].revision) : 0,
    dbTime: dbTime instanceof Date ? dbTime.toISOString() : String(dbTime),
  };
}

export async function publishBusinessToDb(rawDraft: unknown): Promise<Business> {
  const parsed = businessSchema.safeParse(rawDraft);
  if (!parsed.success) {
    throw new HttpError(422, 'VALIDATION_ERROR', formatZodIssue(parsed.error));
  }
  const data = parsed.data;

  try {
    return await withTransaction(async (client) => {
      await client.query(
        `INSERT INTO public.app_meta (key, revision) VALUES ('business', 0) ON CONFLICT (key) DO NOTHING`
      );
      const lockRes = await client.query(
        `SELECT revision FROM public.app_meta WHERE key = 'business' FOR UPDATE`
      );
      const currentRevision = Number(lockRes.rows[0].revision);
      if (currentRevision !== data.revision) {
        throw new HttpError(
          409,
          'REVISION_CONFLICT',
          'Someone else published changes. Reload before editing again.'
        );
      }

      const previous = await readBusinessFromClient(client, false);
      const prevLocRes = await client.query(`SELECT * FROM public.locations`);
      const prevCatRes = await client.query(`SELECT * FROM public.rental_categories`);
      const prevItemRes = await client.query(`SELECT * FROM public.rental_items`);
      const prevInvRes = await client.query(`SELECT * FROM public.location_inventory`);
      const prevProfileRes = await client.query(`SELECT data FROM public.site_profile WHERE id = 'default'`);
      const prevFullRes = [prevLocRes, prevCatRes, prevItemRes, prevInvRes, prevProfileRes];
      const prevLocIds = new Set(prevFullRes[0].rows.map((r) => String(r.id)));
      const prevCatIds = new Set(prevFullRes[1].rows.map((r) => String(r.id)));
      const prevItemIds = new Set(prevFullRes[2].rows.map((r) => String(r.id)));
      const prevInvMap = new Map<string, { onHand: number; maint: number; block: number }>();
      for (const r of prevFullRes[3].rows) {
        prevInvMap.set(`${r.location_id}::${r.item_id}`, {
          onHand: Number(r.on_hand_qty),
          maint: Number(r.maintenance_qty),
          block: Number(r.admin_block_qty),
        });
      }
      const prevProfile = prevFullRes[4].rows[0]?.data ?? previous.profile;

      const nextLocIds = new Set(data.locations.map((l) => l.id));
      const nextCatIds = new Set(data.categories.map((c) => c.id));
      const nextItemIds = new Set(data.items.map((i) => i.id));

      const removedLocIds = [...prevLocIds].filter((id) => !nextLocIds.has(id));
      const removedCatIds = [...prevCatIds].filter((id) => !nextCatIds.has(id));
      const removedItemIds = [...prevItemIds].filter((id) => !nextItemIds.has(id));

      // Guard referenced records before hard delete (recommend deactivating instead).
      if (removedLocIds.length > 0) {
        const ref = await client.query(
          `SELECT id FROM public.bookings WHERE location_id = ANY($1::text[]) LIMIT 1`,
          [removedLocIds]
        );
        const refMnt = await client.query(
          `SELECT id FROM public.maintenance_tasks WHERE location_id = ANY($1::text[]) LIMIT 1`,
          [removedLocIds]
        );
        const refMov = await client.query(
          `SELECT id FROM public.inventory_movements WHERE location_id = ANY($1::text[]) LIMIT 1`,
          [removedLocIds]
        );
        if (ref.rows.length > 0 || refMnt.rows.length > 0 || refMov.rows.length > 0) {
          throw new HttpError(
            422,
            'LOCATION_IN_USE',
            'Cannot delete a branch that has bookings, maintenance tasks, or stock history. Deactivate it instead.'
          );
        }
      }

      if (removedItemIds.length > 0) {
        const refBk = await client.query(
          `SELECT id FROM public.booking_items WHERE item_id = ANY($1::text[]) LIMIT 1`,
          [removedItemIds]
        );
        const refMnt = await client.query(
          `SELECT id FROM public.maintenance_tasks WHERE item_id = ANY($1::text[]) LIMIT 1`,
          [removedItemIds]
        );
        const refMov = await client.query(
          `SELECT id FROM public.inventory_movements WHERE item_id = ANY($1::text[]) LIMIT 1`,
          [removedItemIds]
        );
        if (refBk.rows.length > 0 || refMnt.rows.length > 0 || refMov.rows.length > 0) {
          throw new HttpError(
            422,
            'ITEM_IN_USE',
            'Cannot delete an item that has bookings, maintenance tasks, or stock history. Deactivate it instead.'
          );
        }
      }

      if (removedCatIds.length > 0) {
        const refItem = await client.query(
          `SELECT id FROM public.rental_items
           WHERE category_id = ANY($1::text[]) AND NOT (id = ANY($2::text[]))
           LIMIT 1`,
          [removedCatIds, removedItemIds]
        );
        if (refItem.rows.length > 0) {
          throw new HttpError(
            422,
            'CATEGORY_IN_USE',
            'Cannot delete a category that still has items assigned to it. Deactivate it instead.'
          );
        }
      }

      const nextRevision = currentRevision + 1;

      await client.query(
        `INSERT INTO public.site_profile (id, revision, data, updated_at)
         VALUES ('default', $1, $2::jsonb, now())
         ON CONFLICT (id) DO UPDATE SET revision = EXCLUDED.revision, data = EXCLUDED.data, updated_at = now()`,
        [nextRevision, JSON.stringify(data.profile)]
      );

      for (let i = 0; i < data.locations.length; i++) {
        const loc = data.locations[i];
        await client.query(
          `INSERT INTO public.locations
             (id, code, name, badge, city, address, phone, email, hours, time_zone, supports_pickup, supports_delivery, active, sort_order, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,now())
           ON CONFLICT (id) DO UPDATE SET
             code = EXCLUDED.code, name = EXCLUDED.name, badge = EXCLUDED.badge, city = EXCLUDED.city,
             address = EXCLUDED.address, phone = EXCLUDED.phone, email = EXCLUDED.email, hours = EXCLUDED.hours,
             time_zone = EXCLUDED.time_zone, supports_pickup = EXCLUDED.supports_pickup,
             supports_delivery = EXCLUDED.supports_delivery, active = EXCLUDED.active,
             sort_order = EXCLUDED.sort_order, updated_at = now()`,
          [
            loc.id, loc.code, loc.name, loc.badge, loc.city, loc.address, loc.phone, loc.email,
            loc.hours, loc.timeZone, loc.supportsPickup, loc.supportsDelivery, loc.active, i,
          ]
        );
      }

      for (let i = 0; i < data.categories.length; i++) {
        const cat = data.categories[i];
        await client.query(
          `INSERT INTO public.rental_categories
             (id, code, name, short_desc, image, active, sort_order, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,now())
           ON CONFLICT (id) DO UPDATE SET
             code = EXCLUDED.code, name = EXCLUDED.name, short_desc = EXCLUDED.short_desc,
             image = EXCLUDED.image, active = EXCLUDED.active, sort_order = EXCLUDED.sort_order,
             updated_at = now()`,
          [cat.id, cat.code, cat.name, cat.shortDesc, cat.image, cat.active, i]
        );
      }

      for (let i = 0; i < data.items.length; i++) {
        const item = data.items[i];
        await client.query(
          `INSERT INTO public.rental_items
             (id, code, category_id, name, short_desc, description, image, unit, daily_rate, hourly_rate, material, popular, active, sort_order, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,now())
           ON CONFLICT (id) DO UPDATE SET
             code = EXCLUDED.code, category_id = EXCLUDED.category_id, name = EXCLUDED.name,
             short_desc = EXCLUDED.short_desc, description = EXCLUDED.description, image = EXCLUDED.image,
             unit = EXCLUDED.unit, daily_rate = EXCLUDED.daily_rate, hourly_rate = EXCLUDED.hourly_rate,
             material = EXCLUDED.material, popular = EXCLUDED.popular, active = EXCLUDED.active,
             sort_order = EXCLUDED.sort_order, updated_at = now()`,
          [
            item.id, item.code, item.categoryId, item.name, item.shortDesc, item.description,
            item.image, item.unit, item.dailyRate, item.hourlyRate, item.material,
            Boolean(item.popular), item.active, i,
          ]
        );
      }

      let inventoryChanged = 0;
      for (const inv of data.inventory) {
        const prev = prevInvMap.get(`${inv.locationId}::${inv.itemId}`);
        const changed =
          !prev ||
          prev.onHand !== inv.onHandQty ||
          prev.maint !== inv.maintenanceQty ||
          prev.block !== inv.adminBlockQty;
        if (!changed) continue;
        inventoryChanged++;
        await client.query(
          `INSERT INTO public.location_inventory
             (location_id, item_id, on_hand_qty, maintenance_qty, admin_block_qty, version, updated_at)
           VALUES ($1,$2,$3,$4,$5,1,now())
           ON CONFLICT (location_id, item_id) DO UPDATE SET
             on_hand_qty = EXCLUDED.on_hand_qty,
             maintenance_qty = EXCLUDED.maintenance_qty,
             admin_block_qty = EXCLUDED.admin_block_qty,
             version = public.location_inventory.version + 1,
             updated_at = now()`,
          [inv.locationId, inv.itemId, inv.onHandQty, inv.maintenanceQty, inv.adminBlockQty]
        );
        const onHandDelta = prev ? inv.onHandQty - prev.onHand : inv.onHandQty;
        if (onHandDelta !== 0) {
          await appendMovement(client, {
            locationId: inv.locationId,
            itemId: inv.itemId,
            movementType: prev ? 'PUBLISH_ADJUSTMENT' : 'OPENING_STOCK',
            qtyDelta: onHandDelta,
            reason: `Website publish v${nextRevision}`,
            referenceType: 'PUBLISH',
            referenceId: `publish-${nextRevision}`,
          });
        }
      }

      if (removedLocIds.length > 0) {
        await client.query(
          `DELETE FROM public.location_inventory WHERE location_id = ANY($1::text[])`,
          [removedLocIds]
        );
      }
      if (removedItemIds.length > 0) {
        await client.query(
          `DELETE FROM public.location_inventory WHERE item_id = ANY($1::text[])`,
          [removedItemIds]
        );
        await client.query(`DELETE FROM public.rental_items WHERE id = ANY($1::text[])`, [
          removedItemIds,
        ]);
      }
      if (removedCatIds.length > 0) {
        await client.query(`DELETE FROM public.rental_categories WHERE id = ANY($1::text[])`, [
          removedCatIds,
        ]);
      }
      if (removedLocIds.length > 0) {
        await client.query(`DELETE FROM public.locations WHERE id = ANY($1::text[])`, [
          removedLocIds,
        ]);
      }

      await client.query(
        `UPDATE public.app_meta SET revision = $1, updated_at = now() WHERE key = 'business'`,
        [nextRevision]
      );

      const sections: string[] = [];
      if (JSON.stringify(prevProfile) !== JSON.stringify(data.profile)) sections.push('profile');
      const addedCats = data.categories.filter((c) => !prevCatIds.has(c.id)).length;
      const addedItems = data.items.filter((i) => !prevItemIds.has(i.id)).length;
      const addedLocs = data.locations.filter((l) => !prevLocIds.has(l.id)).length;
      if (
        addedCats > 0 ||
        removedCatIds.length > 0 ||
        JSON.stringify(prevFullRes[1].rows.map(mapCategoryRow).sort((a, b) => a.id.localeCompare(b.id))) !==
          JSON.stringify([...data.categories].sort((a, b) => a.id.localeCompare(b.id)))
      ) {
        sections.push(
          addedCats > 0 ? `categories (+${addedCats})` : 'categories'
        );
      }
      if (
        addedItems > 0 ||
        removedItemIds.length > 0 ||
        JSON.stringify(prevFullRes[2].rows.map(mapItemRow).sort((a, b) => a.id.localeCompare(b.id))) !==
          JSON.stringify([...data.items].sort((a, b) => a.id.localeCompare(b.id)))
      ) {
        sections.push(addedItems > 0 ? `items (+${addedItems})` : 'items');
      }
      if (
        addedLocs > 0 ||
        removedLocIds.length > 0 ||
        JSON.stringify(prevFullRes[0].rows.map(mapLocationRow).sort((a, b) => a.id.localeCompare(b.id))) !==
          JSON.stringify([...data.locations].sort((a, b) => a.id.localeCompare(b.id)))
      ) {
        sections.push(addedLocs > 0 ? `locations (+${addedLocs})` : 'locations');
      }
      if (inventoryChanged > 0) sections.push(`inventory (${inventoryChanged} updated)`);

      await appendAuditLog(client, {
        actor: 'Staff portal',
        role: 'SUPER_ADMIN',
        locationId: 'ALL',
        action: 'WEBSITE_PUBLISHED',
        entity: `Version ${nextRevision}`,
        details: `Updated ${sections.join(', ') || 'website'}`,
      });

      return await readBusinessFromClient(client, true);
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const pgErr = asPgError(err);
    if (pgErr?.code === '23505') {
      throw new HttpError(409, 'DUPLICATE_CODE', 'A duplicate ID or code already exists.');
    }
    if (pgErr?.code === '23503') {
      throw new HttpError(422, 'REFERENCE_CONFLICT', 'Referenced record does not exist or is in use.');
    }
    if (pgErr?.code === '23514') {
      throw new HttpError(422, 'CONSTRAINT_VIOLATION', 'One or more values violate database rules.');
    }
    throw err;
  }
}

export async function createLocationInDb(rawInput: unknown): Promise<{
  location: Location;
  inventory: LocationInventoryRecord[];
}> {
  const parsed = upsertLocationSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, 'VALIDATION_ERROR', formatZodIssue(parsed.error));
  }
  const input = parsed.data;
  const id = input.id ?? `loc-${slugPart(input.code)}-${randomUUID().slice(0, 6)}`;

  try {
    return await withTransaction(async (client) => {
      const sortOrder =
        input.sortOrder ??
        Number(
          (await client.query(`SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM public.locations`)).rows[0].next
        );
      const res = await client.query(
        `INSERT INTO public.locations
           (id, code, name, badge, city, address, phone, email, hours, time_zone, supports_pickup, supports_delivery, active, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         RETURNING *`,
        [
          id, input.code, input.name, input.badge, input.city, input.address, input.phone, input.email,
          input.hours, input.timeZone, input.supportsPickup, input.supportsDelivery, input.active, sortOrder,
        ]
      );
      const location = mapLocationRow(res.rows[0]);
      const itemsRes = await client.query(`SELECT id FROM public.rental_items ORDER BY sort_order ASC, name ASC`);
      const inventory: LocationInventoryRecord[] = [];
      for (const row of itemsRes.rows) {
        const itemId = String(row.id);
        await client.query(
          `INSERT INTO public.location_inventory (location_id, item_id, on_hand_qty, maintenance_qty, admin_block_qty)
           VALUES ($1, $2, 0, 0, 0)`,
          [id, itemId]
        );
        inventory.push({ locationId: id, itemId, onHandQty: 0, maintenanceQty: 0, adminBlockQty: 0 });
      }
      await appendAuditLog(client, {
        actor: 'Staff portal',
        role: 'SUPER_ADMIN',
        locationId: id,
        action: 'LOCATION_CREATED',
        entity: `${location.name} (${location.code})`,
        details: `Added branch ${location.name} in ${location.city}.`,
      });
      return { location, inventory };
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const pgErr = asPgError(err);
    if (pgErr?.code === '23505') {
      throw new HttpError(409, 'DUPLICATE_CODE', `A branch with ID or code "${input.code}" already exists.`);
    }
    throw err;
  }
}

export async function createCategoryInDb(rawInput: unknown): Promise<RentalCategory> {
  const parsed = upsertCategorySchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, 'VALIDATION_ERROR', formatZodIssue(parsed.error));
  }
  const input = parsed.data;
  const id = input.id ?? `cat-${slugPart(input.name)}-${randomUUID().slice(0, 6)}`;

  try {
    return await withTransaction(async (client) => {
      const sortOrder =
        input.sortOrder ??
        Number(
          (await client.query(`SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM public.rental_categories`)).rows[0].next
        );
      const res = await client.query(
        `INSERT INTO public.rental_categories (id, code, name, short_desc, image, active, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING *`,
        [id, input.code, input.name, input.shortDesc, input.image, input.active, sortOrder]
      );
      const category = mapCategoryRow(res.rows[0]);
      await appendAuditLog(client, {
        actor: 'Staff portal',
        role: 'SUPER_ADMIN',
        locationId: 'ALL',
        action: 'CATEGORY_CREATED',
        entity: `${category.name} (${category.code})`,
        details: `Added category ${category.name}.`,
      });
      return category;
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const pgErr = asPgError(err);
    if (pgErr?.code === '23505') {
      throw new HttpError(409, 'DUPLICATE_CODE', `A category with ID or code "${input.code}" already exists.`);
    }
    throw err;
  }
}

export async function createItemInDb(rawInput: unknown): Promise<{
  item: RentalItem;
  inventory: LocationInventoryRecord[];
}> {
  const parsed = upsertItemSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, 'VALIDATION_ERROR', formatZodIssue(parsed.error));
  }
  const input = parsed.data;
  const id = input.id ?? `item-${slugPart(input.name)}-${randomUUID().slice(0, 6)}`;

  try {
    return await withTransaction(async (client) => {
      const catCheck = await client.query(
        `SELECT id FROM public.rental_categories WHERE id = $1`,
        [input.categoryId]
      );
      if (catCheck.rows.length === 0) {
        throw new HttpError(422, 'CATEGORY_NOT_FOUND', 'Select a valid category.');
      }

      const sortOrder =
        input.sortOrder ??
        Number(
          (await client.query(`SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM public.rental_items`)).rows[0].next
        );
      const res = await client.query(
        `INSERT INTO public.rental_items
           (id, code, category_id, name, short_desc, description, image, unit, daily_rate, hourly_rate, material, popular, active, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         RETURNING *`,
        [
          id, input.code, input.categoryId, input.name, input.shortDesc, input.description,
          input.image, input.unit, input.dailyRate, input.hourlyRate, input.material,
          Boolean(input.popular), input.active, sortOrder,
        ]
      );
      const item = mapItemRow(res.rows[0]);

      const locsRes = await client.query(
        `SELECT id, name FROM public.locations ORDER BY sort_order ASC, name ASC`
      );
      const knownLocIds = new Set(locsRes.rows.map((r) => String(r.id)));
      if (input.stockByLocation) {
        for (const locId of Object.keys(input.stockByLocation)) {
          if (!knownLocIds.has(locId)) {
            throw new HttpError(422, 'LOCATION_NOT_FOUND', `Unknown branch ID: ${locId}`);
          }
        }
      }

      const inventory: LocationInventoryRecord[] = [];
      const summaryParts: string[] = [];
      for (const locRow of locsRes.rows) {
        const locationId = String(locRow.id);
        const locName = String(locRow.name);
        const rawStock = input.stockByLocation?.[locationId];
        const onHandQty =
          typeof rawStock === 'number' ? rawStock : rawStock?.onHandQty ?? 0;
        const maintenanceQty =
          typeof rawStock === 'number' ? 0 : rawStock?.maintenanceQty ?? 0;
        const adminBlockQty =
          typeof rawStock === 'number' ? 0 : rawStock?.adminBlockQty ?? 0;

        await client.query(
          `INSERT INTO public.location_inventory
             (location_id, item_id, on_hand_qty, maintenance_qty, admin_block_qty, version)
           VALUES ($1,$2,$3,$4,$5,0)`,
          [locationId, id, onHandQty, maintenanceQty, adminBlockQty]
        );
        if (onHandQty > 0) {
          await appendMovement(client, {
            locationId,
            itemId: id,
            movementType: 'OPENING_STOCK',
            qtyDelta: onHandQty,
            reason: `Opening stock for ${item.name}`,
            referenceType: 'ITEM',
            referenceId: id,
          });
        }
        inventory.push({ locationId, itemId: id, onHandQty, maintenanceQty, adminBlockQty });
        summaryParts.push(`${locName}: ${onHandQty}`);
      }

      await appendAuditLog(client, {
        actor: 'Staff portal',
        role: 'SUPER_ADMIN',
        locationId: 'ALL',
        action: 'ITEM_CREATED',
        entity: `${item.name} (${item.code})`,
        details: `Added item (${item.unit}, ₹${item.dailyRate}/day). Stock — ${summaryParts.join(', ')}.`,
      });

      return { item, inventory };
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const pgErr = asPgError(err);
    if (pgErr?.code === '23505') {
      throw new HttpError(409, 'DUPLICATE_CODE', `An item with ID or code "${input.code}" already exists.`);
    }
    if (pgErr?.code === '23514') {
      throw new HttpError(422, 'CONSTRAINT_VIOLATION', 'One or more item values violate database rules.');
    }
    throw err;
  }
}

export async function updateBranchStockInDb(rawInput: unknown): Promise<
  LocationInventoryRecord & { available: number; version: number }
> {
  const parsed = inventoryAdjustSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, 'VALIDATION_ERROR', formatZodIssue(parsed.error));
  }
  const input = parsed.data;
  const actor = input.actor ?? 'Staff portal';

  return withTransaction(async (client) => {
    const lockRes = await client.query(
      `SELECT li.location_id, li.item_id, li.on_hand_qty, li.maintenance_qty, li.admin_block_qty, li.version,
              l.name AS location_name, i.name AS item_name
       FROM public.location_inventory li
       JOIN public.locations l ON l.id = li.location_id
       JOIN public.rental_items i ON i.id = li.item_id
       WHERE li.location_id = $1 AND li.item_id = $2
       FOR UPDATE OF li`,
      [input.locationId, input.itemId]
    );
    const row = lockRes.rows[0];
    if (!row) {
      throw new HttpError(404, 'INVENTORY_NOT_FOUND', 'Inventory record not found for that branch and item.');
    }

    const current = {
      onHandQty: Number(row.on_hand_qty),
      maintenanceQty: Number(row.maintenance_qty),
      adminBlockQty: Number(row.admin_block_qty),
    };
    const adjusted = applyInventoryAdjustment(current, input);
    if (!adjusted.ok) {
      throw new HttpError(422, 'INVALID_STOCK_LEVEL', adjusted.error);
    }

    const { next, deltas } = adjusted;
    const anyChanged =
      deltas.onHandDelta !== 0 ||
      deltas.maintenanceDelta !== 0 ||
      deltas.adminBlockDelta !== 0;
    const nextVersion = anyChanged ? Number(row.version) + 1 : Number(row.version);

    if (anyChanged) {
      await client.query(
        `UPDATE public.location_inventory
         SET on_hand_qty = $3, maintenance_qty = $4, admin_block_qty = $5, version = $6, updated_at = now()
         WHERE location_id = $1 AND item_id = $2`,
        [input.locationId, input.itemId, next.onHandQty, next.maintenanceQty, next.adminBlockQty, nextVersion]
      );
      if (deltas.onHandDelta !== 0) {
        await appendMovement(client, {
          locationId: input.locationId,
          itemId: input.itemId,
          movementType: 'STOCK_ADJUSTED',
          qtyDelta: deltas.onHandDelta,
          reason: input.reason,
          referenceType: 'ADJUSTMENT',
          actor,
        });
      }
      if (deltas.maintenanceDelta !== 0) {
        await appendMovement(client, {
          locationId: input.locationId,
          itemId: input.itemId,
          movementType: 'MAINTENANCE_ADJUSTED',
          qtyDelta: deltas.maintenanceDelta,
          reason: input.reason,
          referenceType: 'ADJUSTMENT',
          actor,
        });
      }
      if (deltas.adminBlockDelta !== 0) {
        await appendMovement(client, {
          locationId: input.locationId,
          itemId: input.itemId,
          movementType: 'ADMIN_BLOCK_ADJUSTED',
          qtyDelta: deltas.adminBlockDelta,
          reason: input.reason,
          referenceType: 'ADJUSTMENT',
          actor,
        });
      }
      await appendAuditLog(client, {
        actor,
        role: 'LOCATION_MANAGER',
        locationId: input.locationId,
        action: 'STOCK_ADJUSTED',
        entity: `${row.item_name} @ ${row.location_name}`,
        details: `${input.reason} (onHand ${current.onHandQty}→${next.onHandQty}, maint ${current.maintenanceQty}→${next.maintenanceQty}, block ${current.adminBlockQty}→${next.adminBlockQty})`,
      });
    }

    return {
      locationId: input.locationId,
      itemId: input.itemId,
      ...next,
      available: next.onHandQty - next.maintenanceQty - next.adminBlockQty,
      version: nextVersion,
    };
  });
}

export async function transferStockInDb(rawInput: unknown): Promise<{
  transferId: string;
  itemId: string;
  quantity: number;
  from: LocationInventoryRecord & { available: number };
  to: LocationInventoryRecord & { available: number };
}> {
  const parsed = inventoryTransferSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, 'VALIDATION_ERROR', formatZodIssue(parsed.error));
  }
  const input = parsed.data;
  const actor = input.actor ?? 'Staff portal';
  const transferId = makeId('xfr');

  return withTransaction(async (client) => {
    // Lock both rows in deterministic sorted order to prevent deadlocks.
    const sortedLocs = [input.fromLocationId, input.toLocationId].sort();
    const lockRes = await client.query(
      `SELECT li.location_id, li.item_id, li.on_hand_qty, li.maintenance_qty, li.admin_block_qty,
              l.name AS location_name, i.name AS item_name
       FROM public.location_inventory li
       JOIN public.locations l ON l.id = li.location_id
       JOIN public.rental_items i ON i.id = li.item_id
       WHERE li.item_id = $1 AND li.location_id = ANY($2::text[])
       ORDER BY li.location_id ASC
       FOR UPDATE OF li`,
      [input.itemId, sortedLocs]
    );

    const src = lockRes.rows.find((r) => String(r.location_id) === input.fromLocationId);
    const dst = lockRes.rows.find((r) => String(r.location_id) === input.toLocationId);
    if (!src || !dst) {
      throw new HttpError(404, 'INVENTORY_NOT_FOUND', 'Item inventory record missing at source or destination branch.');
    }

    const srcOnHand = Number(src.on_hand_qty);
    const srcMaint = Number(src.maintenance_qty);
    const srcBlock = Number(src.admin_block_qty);
    const srcUnblocked = srcOnHand - srcMaint - srcBlock;
    if (srcUnblocked < input.quantity) {
      throw new HttpError(
        409,
        'INSUFFICIENT_STOCK',
        `Only ${srcUnblocked} unblocked units available at ${src.location_name} to transfer.`,
        { available: srcUnblocked, requested: input.quantity }
      );
    }

    const nextSrcOnHand = srcOnHand - input.quantity;
    const nextDstOnHand = Number(dst.on_hand_qty) + input.quantity;

    await client.query(
      `UPDATE public.location_inventory
       SET on_hand_qty = $3, version = version + 1, updated_at = now()
       WHERE location_id = $1 AND item_id = $2`,
      [input.fromLocationId, input.itemId, nextSrcOnHand]
    );
    await client.query(
      `UPDATE public.location_inventory
       SET on_hand_qty = $3, version = version + 1, updated_at = now()
       WHERE location_id = $1 AND item_id = $2`,
      [input.toLocationId, input.itemId, nextDstOnHand]
    );

    await appendMovement(client, {
      locationId: input.fromLocationId,
      itemId: input.itemId,
      movementType: 'TRANSFER_OUT',
      qtyDelta: -input.quantity,
      reason: `${input.reason} (to ${dst.location_name})`,
      referenceType: 'TRANSFER',
      referenceId: transferId,
      actor,
    });
    await appendMovement(client, {
      locationId: input.toLocationId,
      itemId: input.itemId,
      movementType: 'TRANSFER_IN',
      qtyDelta: input.quantity,
      reason: `${input.reason} (from ${src.location_name})`,
      referenceType: 'TRANSFER',
      referenceId: transferId,
      actor,
    });

    await appendAuditLog(client, {
      actor,
      role: 'SUPER_ADMIN',
      locationId: input.fromLocationId,
      action: 'STOCK_TRANSFERRED',
      entity: String(src.item_name),
      details: `Transferred ${input.quantity} from ${src.location_name} (${srcOnHand}→${nextSrcOnHand}) to ${dst.location_name} (${dst.on_hand_qty}→${nextDstOnHand}). Reason: ${input.reason}`,
    });

    return {
      transferId,
      itemId: input.itemId,
      quantity: input.quantity,
      from: {
        locationId: input.fromLocationId,
        itemId: input.itemId,
        onHandQty: nextSrcOnHand,
        maintenanceQty: srcMaint,
        adminBlockQty: srcBlock,
        available: nextSrcOnHand - srcMaint - srcBlock,
      },
      to: {
        locationId: input.toLocationId,
        itemId: input.itemId,
        onHandQty: nextDstOnHand,
        maintenanceQty: Number(dst.maintenance_qty),
        adminBlockQty: Number(dst.admin_block_qty),
        available: nextDstOnHand - Number(dst.maintenance_qty) - Number(dst.admin_block_qty),
      },
    };
  });
}

async function fetchOverlappingActiveBookings(
  client: PoolClient,
  locationId: string,
  startAt: string,
  endAt: string
): Promise<AvailabilityBookingInput[]> {
  const activeStatuses = [...ACTIVE_COMMITMENT_STATUSES];
  const bkRes = await client.query(
    `SELECT b.id, b.location_id, b.status, b.start_at, b.end_at,
            bi.item_id, bi.quantity
     FROM public.bookings b
     JOIN public.booking_items bi ON bi.booking_id = b.id
     WHERE b.location_id = $1
       AND b.status = ANY($2::text[])
       AND b.end_at > $3::timestamptz
       AND b.start_at < $4::timestamptz`,
    [locationId, activeStatuses, startAt, endAt]
  );

  const byBooking = new Map<
    string,
    {
      id: string;
      locationId: string;
      status: string;
      startAt: Date;
      endAt: Date;
      items: Array<{ itemId: string; quantity: number }>;
    }
  >();
  for (const row of bkRes.rows) {
    const id = String(row.id);
    let entry = byBooking.get(id);
    if (!entry) {
      entry = {
        id,
        locationId: String(row.location_id),
        status: String(row.status),
        startAt: row.start_at instanceof Date ? row.start_at : new Date(String(row.start_at)),
        endAt: row.end_at instanceof Date ? row.end_at : new Date(String(row.end_at)),
        items: [],
      };
      byBooking.set(id, entry);
    }
    entry.items.push({ itemId: String(row.item_id), quantity: Number(row.quantity) });
  }
  return [...byBooking.values()];
}

export async function checkAvailabilityInDb(rawInput: unknown): Promise<
  AvailabilityWindowResult & {
    durationUnits: number;
    label: string;
    displayFrom: string;
    displayTo: string;
  }
> {
  const parsed = availabilityCheckSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, 'VALIDATION_ERROR', formatZodIssue(parsed.error));
  }
  const input = parsed.data;
  const win =
    input.startAt && input.endAt
      ? normalizeWindowFromIso(input.rentalMode, input.startAt, input.endAt)
      : normalizeBookingWindow(
          input.rentalMode,
          input.fromDate as string,
          input.fromTime,
          input.toDate as string,
          input.toTime
        );

  const client = await getPool().connect();
  try {
    const locCheck = await client.query(`SELECT id FROM public.locations WHERE id = $1`, [
      input.locationId,
    ]);
    if (locCheck.rows.length === 0) {
      throw new HttpError(404, 'LOCATION_NOT_FOUND', 'Branch not found.');
    }

    const itemIds = input.items.map((i) => i.itemId);
    const invRes = await client.query(
      `SELECT location_id, item_id, on_hand_qty, maintenance_qty, admin_block_qty
       FROM public.location_inventory
       WHERE location_id = $1 AND item_id = ANY($2::text[])`,
      [input.locationId, itemIds]
    );
    const bookings = await fetchOverlappingActiveBookings(
      client,
      input.locationId,
      win.startAt,
      win.endAt
    );

    const result = computeAvailabilityWindow({
      locationId: input.locationId,
      startAt: win.startAt,
      endAt: win.endAt,
      inventory: invRes.rows.map(mapInventoryRow),
      bookings,
      requestedItems: input.items,
      excludeBookingId: input.excludeBookingId,
    });

    return {
      ...result,
      durationUnits: win.durationUnits,
      label: win.label,
      displayFrom: win.displayFrom,
      displayTo: win.displayTo,
    };
  } finally {
    client.release();
  }
}

async function hydrateBookings(
  client: PoolClient,
  bookingRows: Record<string, unknown>[]
): Promise<Booking[]> {
  if (bookingRows.length === 0) return [];
  const ids = bookingRows.map((r) => String(r.id));
  const itemsRes = await client.query(
    `SELECT booking_id, item_id, quantity, unit_rate_snapshot, line_total_snapshot
     FROM public.booking_items
     WHERE booking_id = ANY($1::text[])
     ORDER BY id ASC`,
    [ids]
  );
  const histRes = await client.query(
    `SELECT id, booking_id, label, actor, note, created_at
     FROM public.booking_status_history
     WHERE booking_id = ANY($1::text[])
     ORDER BY created_at ASC, id ASC`,
    [ids]
  );

  const itemsByBk = new Map<string, BookingItem[]>();
  for (const r of itemsRes.rows) {
    const bkId = String(r.booking_id);
    const list = itemsByBk.get(bkId) ?? [];
    list.push({
      itemId: String(r.item_id),
      quantity: Number(r.quantity),
      unitRateSnapshot: Number(r.unit_rate_snapshot),
      lineTotalSnapshot: Number(r.line_total_snapshot),
    });
    itemsByBk.set(bkId, list);
  }

  const histByBk = new Map<string, BookingTimelineEvent[]>();
  for (const r of histRes.rows) {
    const bkId = String(r.booking_id);
    const list = histByBk.get(bkId) ?? [];
    list.push({
      id: String(r.id),
      label: String(r.label),
      timestamp: nowIstLabel(r.created_at instanceof Date ? r.created_at : new Date(String(r.created_at))),
      actor: String(r.actor),
      ...(r.note ? { note: String(r.note) } : {}),
    });
    histByBk.set(bkId, list);
  }

  return bookingRows.map((row) => {
    const id = String(row.id);
    return {
      id,
      bookingNumber: String(row.booking_number),
      customerName: String(row.customer_name),
      customerEmail: String(row.customer_email ?? ''),
      customerPhone: String(row.customer_phone),
      locationId: String(row.location_id),
      rentalMode: String(row.rental_mode) as RentalMode,
      startAt: toIsoString(row.start_at as Date | string),
      endAt: toIsoString(row.end_at as Date | string),
      displayFrom: String(row.display_from),
      displayTo: String(row.display_to),
      status: String(row.status) as BookingStatus,
      paymentStatus: String(row.payment_status) as PaymentStatus,
      fulfilmentStatus: String(row.fulfilment_status) as FulfilmentStatus,
      outboundMethod: String(row.outbound_method) as OutboundMethod,
      returnMethod: String(row.return_method) as ReturnMethod,
      ...(row.delivery_address ? { deliveryAddress: String(row.delivery_address) } : {}),
      items: itemsByBk.get(id) ?? [],
      subtotal: Number(row.subtotal),
      deliveryFee: Number(row.delivery_fee),
      estimatedTotal: Number(row.estimated_total),
      ...(row.approval_due_at ? { approvalDueAt: String(row.approval_due_at) } : {}),
      ...(row.customer_note ? { customerNote: String(row.customer_note) } : {}),
      ...(row.admin_note ? { adminNote: String(row.admin_note) } : {}),
      ...(row.revised_reason ? { revisedReason: String(row.revised_reason) } : {}),
      ...(row.reject_reason ? { rejectReason: String(row.reject_reason) } : {}),
      createdAt: nowIstLabel(row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at))),
      timeline: histByBk.get(id) ?? [],
    };
  });
}

export async function createBookingInDb(
  rawInput: unknown,
  idempotencyKeyHeader?: string
): Promise<Booking> {
  const parsed = createBookingSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, 'VALIDATION_ERROR', formatZodIssue(parsed.error));
  }
  const input = parsed.data;
  const idempotencyKey = idempotencyKeyHeader?.trim() || input.idempotencyKey || null;
  if (idempotencyKey && idempotencyKey.length > 128) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Idempotency key must be 128 characters or fewer.');
  }

  const win =
    input.startAt && input.endAt
      ? normalizeWindowFromIso(input.rentalMode, input.startAt, input.endAt)
      : normalizeBookingWindow(
          input.rentalMode,
          input.fromDate as string,
          input.fromTime,
          input.toDate as string,
          input.toTime
        );

  try {
    return await withTransaction(async (client) => {
      // Serialize concurrent retries sharing the same idempotency key (transaction-scoped lock).
      if (idempotencyKey) {
        await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [idempotencyKey]);
        const existingRes = await client.query(
          `SELECT * FROM public.bookings WHERE idempotency_key = $1`,
          [idempotencyKey]
        );
        if (existingRes.rows[0]) {
          const [hydrated] = await hydrateBookings(client, existingRes.rows);
          return hydrated;
        }
      }

      const locRes = await client.query(`SELECT * FROM public.locations WHERE id = $1`, [input.locationId]);
      const profileRes = await client.query(`SELECT data FROM public.site_profile WHERE id = 'default'`);
      const locRow = locRes.rows[0];
      if (!locRow) {
        throw new HttpError(404, 'LOCATION_NOT_FOUND', 'Selected branch was not found.');
      }
      if (!locRow.active) {
        throw new HttpError(422, 'LOCATION_INACTIVE', 'Selected branch is currently inactive.');
      }
      if (input.outboundMethod === 'DELIVERY' && !locRow.supports_delivery) {
        throw new HttpError(422, 'DELIVERY_UNAVAILABLE', 'This branch does not offer venue delivery.');
      }
      if (input.outboundMethod === 'PICKUP' && !locRow.supports_pickup) {
        throw new HttpError(422, 'PICKUP_UNAVAILABLE', 'This branch does not offer customer pickup.');
      }
      const profile = (profileRes.rows[0]?.data ?? {
        name: 'Mandap & More',
        deliveryFee: 0,
        collectionFee: 0,
      }) as Pick<Profile, 'name' | 'deliveryFee' | 'collectionFee'>;

      // Lock ALL relevant inventory rows in deterministic sorted item_id order to prevent
      // deadlocks and serialize concurrent bookings for overlapping items at this branch.
      const sortedItemIds = input.items.map((i) => i.itemId).sort();
      const invLockRes = await client.query(
        `SELECT location_id, item_id, on_hand_qty, maintenance_qty, admin_block_qty
         FROM public.location_inventory
         WHERE location_id = $1 AND item_id = ANY($2::text[])
         ORDER BY item_id ASC
         FOR UPDATE`,
        [input.locationId, sortedItemIds]
      );
      const itemRowsRes = await client.query(
        `SELECT id, name, unit, daily_rate, hourly_rate, active
         FROM public.rental_items
         WHERE id = ANY($1::text[])`,
        [sortedItemIds]
      );

      const itemById = new Map<string, Record<string, unknown>>();
      for (const r of itemRowsRes.rows) itemById.set(String(r.id), r);
      for (const itemId of sortedItemIds) {
        const itemRow = itemById.get(itemId);
        if (!itemRow) {
          throw new HttpError(422, 'ITEM_NOT_FOUND', `Rental item not found: ${itemId}`);
        }
        if (!itemRow.active) {
          throw new HttpError(422, 'ITEM_INACTIVE', `Item "${itemRow.name}" is currently unavailable.`);
        }
      }

      const invByItem = new Set(invLockRes.rows.map((r) => String(r.item_id)));
      for (const itemId of sortedItemIds) {
        if (!invByItem.has(itemId)) {
          const itemName = String(itemById.get(itemId)?.name ?? itemId);
          throw new HttpError(
            409,
            'INSUFFICIENT_AVAILABILITY',
            `No stock record found for "${itemName}" at this branch.`,
            { items: [{ itemId, available: 0, requestedQty: input.items.find((i) => i.itemId === itemId)?.quantity ?? 0 }] }
          );
        }
      }

      const overlappingBookings = await fetchOverlappingActiveBookings(
        client,
        input.locationId,
        win.startAt,
        win.endAt
      );
      const availability = computeAvailabilityWindow({
        locationId: input.locationId,
        startAt: win.startAt,
        endAt: win.endAt,
        inventory: invLockRes.rows.map(mapInventoryRow),
        bookings: overlappingBookings,
        requestedItems: input.items,
      });

      if (!availability.allAvailable) {
        const shortages = availability.items
          .filter((entry) => !entry.sufficient)
          .map((entry) => ({
            ...entry,
            name: String(itemById.get(entry.itemId)?.name ?? entry.itemId),
          }));
        throw new HttpError(
          409,
          'INSUFFICIENT_AVAILABILITY',
          'One or more requested items do not have enough stock for your dates.',
          { items: shortages }
        );
      }

      // Compute authoritative server-side pricing strictly from DB item rates (delivery/collection settled separately by branch).
      const pricing = calculateBookingPricing({
        rentalMode: input.rentalMode,
        durationUnits: win.durationUnits,
        items: input.items.map((line) => {
          const itemRow = itemById.get(line.itemId)!;
          return {
            itemId: line.itemId,
            quantity: line.quantity,
            dailyRate: Number(itemRow.daily_rate),
            hourlyRate: Number(itemRow.hourly_rate),
            unit: String(itemRow.unit) as ItemUnit,
          };
        }),
        outboundMethod: input.outboundMethod,
        returnMethod: input.returnMethod,
        deliveryFeeRate: 0,
        collectionFeeRate: 0,
      });

      const bookingId = makeId('bk');
      const locCode =
        String(locRow.code || 'MM')
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '') || 'MM';
      const istYear = Number(
        new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: 'Asia/Kolkata' }).format(
          Date.now()
        )
      );
      const counterRes = await client.query(
        `INSERT INTO public.booking_counters (location_code, year, last_number, updated_at)
         VALUES ($1, $2, 1, now())
         ON CONFLICT (location_code, year)
         DO UPDATE SET last_number = public.booking_counters.last_number + 1, updated_at = now()
         RETURNING last_number`,
        [locCode, istYear]
      );
      const seq = Number(counterRes.rows[0].last_number);
      const bookingNumber = `${locCode}-${istYear}-${String(seq).padStart(4, '0')}`;
      const approvalDueAt = nowIstLabel(new Date(Date.now() + 86_400_000));

      const insertRes = await client.query(
        `INSERT INTO public.bookings (
           id, booking_number, location_id, customer_name, customer_email, customer_phone,
           rental_mode, start_at, end_at, display_from, display_to,
           status, payment_status, fulfilment_status,
           outbound_method, return_method, delivery_address,
           subtotal, delivery_fee, estimated_total,
           approval_due_at, customer_note, idempotency_key
         ) VALUES (
           $1,$2,$3,$4,$5,$6,
           $7,$8::timestamptz,$9::timestamptz,$10,$11,
           'PENDING_APPROVAL','NOT_DUE','NOT_READY',
           $12,$13,$14,
           $15,$16,$17,
           $18,$19,$20
         )
         RETURNING *`,
        [
          bookingId,
          bookingNumber,
          input.locationId,
          input.customerName,
          input.customerEmail ?? '',
          input.customerPhone,
          input.rentalMode,
          win.startAt,
          win.endAt,
          win.displayFrom,
          win.displayTo,
          input.outboundMethod,
          input.returnMethod,
          input.outboundMethod === 'DELIVERY' ? input.deliveryAddress!.trim() : null,
          pricing.subtotal,
          pricing.deliveryFee,
          pricing.estimatedTotal,
          approvalDueAt,
          input.customerNote ?? null,
          idempotencyKey,
        ]
      );

      for (const line of pricing.items) {
        await client.query(
          `INSERT INTO public.booking_items
             (id, booking_id, item_id, quantity, unit_rate_snapshot, line_total_snapshot)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [
            makeId('bki'),
            bookingId,
            line.itemId,
            line.quantity,
            line.unitRateSnapshot,
            line.lineTotalSnapshot,
          ]
        );
      }

      await client.query(
        `INSERT INTO public.booking_status_history (id, booking_id, from_status, to_status, actor, label, note)
         VALUES ($1,$2,NULL,'PENDING_APPROVAL',$3,'Booking request submitted',$4)`,
        [
          makeId('bsh'),
          bookingId,
          input.customerName,
          'Temporary multi-item hold created pending branch approval.',
        ]
      );

      const itemSummary = pricing.items
        .map((line) => `${line.quantity} ${itemById.get(line.itemId)?.name ?? line.itemId}`)
        .join(', ');
      await appendAuditLog(client, {
        actor: input.customerName,
        role: 'CUSTOMER',
        locationId: input.locationId,
        action: 'BOOKING_REQUESTED',
        entity: bookingNumber,
        details: `Held ${itemSummary} (${win.displayFrom} – ${win.displayTo}). Total ₹${pricing.estimatedTotal}.`,
      });

      const [hydrated] = await hydrateBookings(client, insertRes.rows);
      return hydrated;
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const pgErr = asPgError(err);
    if (pgErr?.code === '23505' && idempotencyKey) {
      const client = await getPool().connect();
      try {
        const existingRes = await client.query(
          `SELECT * FROM public.bookings WHERE idempotency_key = $1`,
          [idempotencyKey]
        );
        if (existingRes.rows[0]) {
          const [hydrated] = await hydrateBookings(client, existingRes.rows);
          return hydrated;
        }
      } finally {
        client.release();
      }
    }
    if (pgErr?.code === '23514') {
      throw new HttpError(422, 'CONSTRAINT_VIOLATION', 'Booking violates database constraints.');
    }
    throw err;
  }
}

export async function listBookingsInDb(filters?: {
  locationId?: string;
  status?: string;
  search?: string;
  bookingNumber?: string;
  phone?: string;
}): Promise<Booking[]> {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filters?.locationId && filters.locationId !== 'ALL') {
    params.push(filters.locationId);
    conditions.push(`location_id = $${params.length}`);
  }
  if (filters?.status && filters.status !== 'ALL') {
    params.push(filters.status);
    conditions.push(`status = $${params.length}`);
  }
  if (filters?.bookingNumber?.trim()) {
    params.push(filters.bookingNumber.trim());
    conditions.push(`upper(booking_number) = upper($${params.length})`);
  }
  if (filters?.phone?.trim()) {
    const digits = filters.phone.replace(/\D/g, '');
    if (digits.length > 0) {
      params.push(digits.slice(-10));
      conditions.push(`right(regexp_replace(customer_phone, '\\D', '', 'g'), 10) = $${params.length}`);
    }
  }
  if (filters?.search?.trim()) {
    params.push(`%${filters.search.trim()}%`);
    const idx = params.length;
    conditions.push(
      `(booking_number ILIKE $${idx} OR customer_name ILIKE $${idx} OR customer_phone ILIKE $${idx})`
    );
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const client = await getPool().connect();
  try {
    const res = await client.query(
      `SELECT * FROM public.bookings ${where} ORDER BY created_at DESC LIMIT 500`,
      params
    );
    return await hydrateBookings(client, res.rows);
  } finally {
    client.release();
  }
}

export async function getBookingByIdInDb(id: string): Promise<Booking | null> {
  const client = await getPool().connect();
  try {
    const res = await client.query(`SELECT * FROM public.bookings WHERE id = $1`, [id]);
    if (!res.rows[0]) return null;
    const [hydrated] = await hydrateBookings(client, res.rows);
    return hydrated;
  } finally {
    client.release();
  }
}

export async function transitionBookingInDb(
  bookingId: string,
  rawInput: unknown
): Promise<Booking> {
  const parsed = bookingTransitionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, 'VALIDATION_ERROR', formatZodIssue(parsed.error));
  }
  const input = parsed.data;

  return withTransaction(async (client) => {
    const lockRes = await client.query(
      `SELECT * FROM public.bookings WHERE id = $1 FOR UPDATE`,
      [bookingId]
    );
    const row = lockRes.rows[0];
    if (!row) {
      throw new HttpError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
    }

    const fromStatus = String(row.status);
    const spec = getTransitionSpec(fromStatus, input.action);
    if (!spec) {
      throw new HttpError(
        409,
        'INVALID_TRANSITION',
        `Cannot perform "${input.action}" when booking status is "${fromStatus}".`
      );
    }

    const isCustomerAction =
      input.action === 'accept_offer' || input.action === 'decline_offer';
    const actor = input.actor ?? (isCustomerAction ? String(row.customer_name) : 'Staff portal');
    const locationId = String(row.location_id);
    let nextSubtotal = Number(row.subtotal);
    let nextDeliveryFee = Number(row.delivery_fee);
    let nextEstimatedTotal = Number(row.estimated_total);

    if (input.action === 'revise' && input.items) {
      const sortedItemIds = input.items.map((i) => i.itemId).sort();
      const invLockRes = await client.query(
        `SELECT location_id, item_id, on_hand_qty, maintenance_qty, admin_block_qty
         FROM public.location_inventory
         WHERE location_id = $1 AND item_id = ANY($2::text[])
         ORDER BY item_id ASC
         FOR UPDATE`,
        [locationId, sortedItemIds]
      );
      const itemRowsRes = await client.query(
        `SELECT id, name, unit, daily_rate, hourly_rate
         FROM public.rental_items
         WHERE id = ANY($1::text[])`,
        [sortedItemIds]
      );
      const profileRes = await client.query(`SELECT data FROM public.site_profile WHERE id = 'default'`);
      const itemById = new Map<string, Record<string, unknown>>();
      for (const r of itemRowsRes.rows) itemById.set(String(r.id), r);
      for (const itemId of sortedItemIds) {
        if (!itemById.has(itemId)) {
          throw new HttpError(422, 'ITEM_NOT_FOUND', `Rental item not found: ${itemId}`);
        }
      }

      const startAtIso = toIsoString(row.start_at as Date | string);
      const endAtIso = toIsoString(row.end_at as Date | string);
      const overlapping = await fetchOverlappingActiveBookings(
        client,
        locationId,
        startAtIso,
        endAtIso
      );
      const availability = computeAvailabilityWindow({
        locationId,
        startAt: startAtIso,
        endAt: endAtIso,
        inventory: invLockRes.rows.map(mapInventoryRow),
        bookings: overlapping,
        requestedItems: input.items,
        excludeBookingId: bookingId,
      });
      if (!availability.allAvailable) {
        const shortages = availability.items
          .filter((entry) => !entry.sufficient)
          .map((entry) => ({
            ...entry,
            name: String(itemById.get(entry.itemId)?.name ?? entry.itemId),
          }));
        throw new HttpError(
          409,
          'INSUFFICIENT_AVAILABILITY',
          'Revised quantities exceed available stock for the booking dates.',
          { items: shortages }
        );
      }

      const rentalMode = String(row.rental_mode) as RentalMode;
      const win = normalizeWindowFromIso(rentalMode, startAtIso, endAtIso);
      const profile = (profileRes.rows[0]?.data ?? {
        deliveryFee: 0,
        collectionFee: 0,
      }) as Pick<Profile, 'deliveryFee' | 'collectionFee'>;
      const pricing = calculateBookingPricing({
        rentalMode,
        durationUnits: win.durationUnits,
        items: input.items.map((line) => {
          const itemRow = itemById.get(line.itemId)!;
          return {
            itemId: line.itemId,
            quantity: line.quantity,
            dailyRate: Number(itemRow.daily_rate),
            hourlyRate: Number(itemRow.hourly_rate),
          };
        }),
        outboundMethod: String(row.outbound_method) as OutboundMethod,
        returnMethod: String(row.return_method) as ReturnMethod,
        deliveryFeeRate: 0,
        collectionFeeRate: 0,
      });

      await client.query(`DELETE FROM public.booking_items WHERE booking_id = $1`, [bookingId]);
      for (const line of pricing.items) {
        await client.query(
          `INSERT INTO public.booking_items
             (id, booking_id, item_id, quantity, unit_rate_snapshot, line_total_snapshot)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [
            makeId('bki'),
            bookingId,
            line.itemId,
            line.quantity,
            line.unitRateSnapshot,
            line.lineTotalSnapshot,
          ]
        );
      }
      nextSubtotal = pricing.subtotal;
      nextDeliveryFee = pricing.deliveryFee;
      nextEstimatedTotal = pricing.estimatedTotal;
    }

    const nextPayment = spec.paymentStatus ?? String(row.payment_status);
    const nextFulfilment = spec.fulfilmentStatus ?? String(row.fulfilment_status);
    const nextRejectReason =
      input.action === 'reject' ? input.reason ?? null : (row.reject_reason as string | null);
    const nextRevisedReason =
      input.action === 'revise' ? input.reason ?? null : (row.revised_reason as string | null);
    const nextAdminNote =
      !isCustomerAction && input.note ? input.note : (row.admin_note as string | null);

    const updatedRes = await client.query(
      `UPDATE public.bookings
       SET status = $2,
           payment_status = $3,
           fulfilment_status = $4,
           subtotal = $5,
           delivery_fee = $6,
           estimated_total = $7,
           reject_reason = $8,
           revised_reason = $9,
           admin_note = $10,
           updated_at = now()
       WHERE id = $1
       RETURNING *`,
      [
        bookingId,
        spec.to,
        nextPayment,
        nextFulfilment,
        nextSubtotal,
        nextDeliveryFee,
        nextEstimatedTotal,
        nextRejectReason,
        nextRevisedReason,
        nextAdminNote,
      ]
    );

    const historyNote = input.reason || input.note || null;
    await client.query(
      `INSERT INTO public.booking_status_history
         (id, booking_id, from_status, to_status, actor, label, note)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [makeId('bsh'), bookingId, fromStatus, spec.to, actor, spec.label, historyNote]
    );

    await appendAuditLog(client, {
      actor,
      role: isCustomerAction ? 'CUSTOMER' : 'LOCATION_MANAGER',
      locationId,
      action: ACTION_AUDIT_MAP[input.action],
      entity: String(row.booking_number),
      details: `${spec.label} (${fromStatus} → ${spec.to})${historyNote ? `. ${historyNote}` : ''}`,
    });

    const [hydrated] = await hydrateBookings(client, updatedRes.rows);
    return hydrated;
  });
}

export async function listMaintenanceInDb(locationId?: string): Promise<MaintenanceTask[]> {
  const client = await getPool().connect();
  try {
    const res =
      locationId && locationId !== 'ALL'
        ? await client.query(
            `SELECT * FROM public.maintenance_tasks WHERE location_id = $1 ORDER BY created_at DESC`,
            [locationId]
          )
        : await client.query(`SELECT * FROM public.maintenance_tasks ORDER BY created_at DESC`);
    return res.rows.map(mapMaintenanceRow);
  } finally {
    client.release();
  }
}

export async function createMaintenanceInDb(rawInput: unknown): Promise<{
  task: MaintenanceTask;
  inventory: LocationInventoryRecord & { available: number };
}> {
  const parsed = createMaintenanceSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, 'VALIDATION_ERROR', formatZodIssue(parsed.error));
  }
  const input = parsed.data;

  return withTransaction(async (client) => {
    const lockRes = await client.query(
      `SELECT li.location_id, li.item_id, li.on_hand_qty, li.maintenance_qty, li.admin_block_qty,
              l.name AS location_name, i.name AS item_name
       FROM public.location_inventory li
       JOIN public.locations l ON l.id = li.location_id
       JOIN public.rental_items i ON i.id = li.item_id
       WHERE li.location_id = $1 AND li.item_id = $2
       FOR UPDATE OF li`,
      [input.locationId, input.itemId]
    );
    const inv = lockRes.rows[0];
    if (!inv) {
      throw new HttpError(404, 'INVENTORY_NOT_FOUND', 'Inventory record not found for that branch and item.');
    }

    const onHand = Number(inv.on_hand_qty);
    const maint = Number(inv.maintenance_qty);
    const block = Number(inv.admin_block_qty);
    const unblocked = onHand - maint - block;
    if (unblocked < input.quantity) {
      throw new HttpError(
        409,
        'INSUFFICIENT_STOCK',
        `Only ${unblocked} unblocked units available at ${inv.location_name} to place into maintenance.`,
        { available: unblocked, requested: input.quantity }
      );
    }

    const nextMaint = maint + input.quantity;
    await client.query(
      `UPDATE public.location_inventory
       SET maintenance_qty = $3, version = version + 1, updated_at = now()
       WHERE location_id = $1 AND item_id = $2`,
      [input.locationId, input.itemId, nextMaint]
    );

    const taskId = makeId('mnt');
    const taskRes = await client.query(
      `INSERT INTO public.maintenance_tasks
         (id, location_id, item_id, quantity, issue_type, description, status, reported_by, expected_completion)
       VALUES ($1,$2,$3,$4,$5,$6,'OPEN',$7,$8)
       RETURNING *`,
      [
        taskId,
        input.locationId,
        input.itemId,
        input.quantity,
        input.issueType,
        input.description,
        input.reportedBy,
        input.expectedCompletion,
      ]
    );

    await appendMovement(client, {
      locationId: input.locationId,
      itemId: input.itemId,
      movementType: 'MAINTENANCE_BLOCK',
      qtyDelta: -input.quantity,
      reason: `${input.issueType}: ${input.description}`,
      referenceType: 'MAINTENANCE',
      referenceId: taskId,
      actor: input.reportedBy,
    });

    await appendAuditLog(client, {
      actor: input.reportedBy,
      role: 'OPERATIONS_STAFF',
      locationId: input.locationId,
      action: 'MAINTENANCE_CREATED',
      entity: taskId.toUpperCase(),
      details: `Blocked ${input.quantity} ${inv.item_name} at ${inv.location_name} (${input.issueType}).`,
    });

    return {
      task: mapMaintenanceRow(taskRes.rows[0]),
      inventory: {
        locationId: input.locationId,
        itemId: input.itemId,
        onHandQty: onHand,
        maintenanceQty: nextMaint,
        adminBlockQty: block,
        available: onHand - nextMaint - block,
      },
    };
  });
}

export async function updateMaintenanceInDb(
  id: string,
  rawInput: unknown
): Promise<{
  task: MaintenanceTask;
  inventory: LocationInventoryRecord & { available: number };
}> {
  const parsed = updateMaintenanceStatusSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, 'VALIDATION_ERROR', formatZodIssue(parsed.error));
  }
  const input = parsed.data;
  const actor = input.actor ?? 'Staff portal';

  return withTransaction(async (client) => {
    const taskLock = await client.query(
      `SELECT * FROM public.maintenance_tasks WHERE id = $1 FOR UPDATE`,
      [id]
    );
    const existing = taskLock.rows[0];
    if (!existing) {
      throw new HttpError(404, 'MAINTENANCE_NOT_FOUND', 'Maintenance task not found.');
    }

    const locationId = String(existing.location_id);
    const itemId = String(existing.item_id);
    const invLock = await client.query(
      `SELECT li.on_hand_qty, li.maintenance_qty, li.admin_block_qty,
              l.name AS location_name, i.name AS item_name
       FROM public.location_inventory li
       JOIN public.locations l ON l.id = li.location_id
       JOIN public.rental_items i ON i.id = li.item_id
       WHERE li.location_id = $1 AND li.item_id = $2
       FOR UPDATE OF li`,
      [locationId, itemId]
    );
    const inv = invLock.rows[0];
    const onHand = Number(inv.on_hand_qty);
    let maint = Number(inv.maintenance_qty);
    const block = Number(inv.admin_block_qty);
    const prevStatus = String(existing.status);
    const shouldRelease =
      prevStatus !== 'COMPLETED' &&
      input.status === 'COMPLETED' &&
      input.releaseBlock !== false;

    if (shouldRelease) {
      const released = Math.min(maint, Number(existing.quantity));
      maint -= released;
      await client.query(
        `UPDATE public.location_inventory
         SET maintenance_qty = $3, version = version + 1, updated_at = now()
         WHERE location_id = $1 AND item_id = $2`,
        [locationId, itemId, maint]
      );
      if (released > 0) {
        await appendMovement(client, {
          locationId,
          itemId,
          movementType: 'MAINTENANCE_RELEASE',
          qtyDelta: released,
          reason: `Completed maintenance task ${id}`,
          referenceType: 'MAINTENANCE',
          referenceId: id,
          actor,
        });
      }
    }

    const updatedRes = await client.query(
      `UPDATE public.maintenance_tasks SET status = $2, updated_at = now() WHERE id = $1 RETURNING *`,
      [id, input.status]
    );

    await appendAuditLog(client, {
      actor,
      role: 'OPERATIONS_STAFF',
      locationId,
      action: input.status === 'COMPLETED' ? 'MAINTENANCE_COMPLETED' : 'MAINTENANCE_UPDATED',
      entity: id.toUpperCase(),
      details: `${inv.item_name} @ ${inv.location_name}: ${prevStatus} → ${input.status}${shouldRelease ? ' (maintenance block released)' : ''}`,
    });

    return {
      task: mapMaintenanceRow(updatedRes.rows[0]),
      inventory: {
        locationId,
        itemId,
        onHandQty: onHand,
        maintenanceQty: maint,
        adminBlockQty: block,
        available: onHand - maint - block,
      },
    };
  });
}

export async function listAuditLogsInDb(filters?: {
  locationId?: string;
  limit?: number;
}): Promise<AuditLogEntry[]> {
  const limit = Math.min(Math.max(1, Math.floor(filters?.limit ?? 200)), 500);
  const client = await getPool().connect();
  try {
    const res =
      filters?.locationId && filters.locationId !== 'ALL'
        ? await client.query(
            `SELECT * FROM public.audit_logs WHERE location_id = $1 OR location_id = 'ALL' ORDER BY created_at DESC LIMIT $2`,
            [filters.locationId, limit]
          )
        : await client.query(
            `SELECT * FROM public.audit_logs ORDER BY created_at DESC LIMIT $1`,
            [limit]
          );
    return res.rows.map(mapAuditRow);
  } finally {
    client.release();
  }
}

export async function getMaintenanceByIdInDb(id: string): Promise<MaintenanceTask | null> {
  const client = await getPool().connect();
  try {
    const res = await client.query(`SELECT * FROM public.maintenance_tasks WHERE id = $1`, [id]);
    return res.rows[0] ? mapMaintenanceRow(res.rows[0]) : null;
  } finally {
    client.release();
  }
}

export interface StaffUserRecord {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
  locationId: string | null;
  active: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

function mapStaffUserRow(row: Record<string, unknown>): StaffUserRecord {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    role: String(row.role) as StaffRole,
    locationId: row.location_id ? String(row.location_id) : null,
    active: Boolean(row.active),
    lastLoginAt: row.last_login_at
      ? nowIstLabel(
          row.last_login_at instanceof Date
            ? row.last_login_at
            : new Date(String(row.last_login_at))
        )
      : null,
    createdAt: nowIstLabel(
      row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at))
    ),
  };
}

export async function authenticateStaffInDb(rawInput: unknown): Promise<SessionUser> {
  const parsed = loginSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, 'VALIDATION_ERROR', formatZodIssue(parsed.error));
  }
  const input = parsed.data;

  return withTransaction(async (client) => {
    const res = await client.query(
      `SELECT id, email, name, role, location_id, password_hash, active
       FROM public.staff_users
       WHERE lower(email) = lower($1)`,
      [input.email]
    );
    const row = res.rows[0];
    if (!row || !row.active || !verifyPassword(input.password, String(row.password_hash))) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    await client.query(
      `UPDATE public.staff_users SET last_login_at = now(), updated_at = now() WHERE id = $1`,
      [row.id]
    );

    const user: SessionUser = {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: String(row.role) as StaffRole,
      locationId: row.location_id ? String(row.location_id) : null,
    };

    await appendAuditLog(client, {
      actor: user.name,
      role: user.role,
      locationId: user.locationId ?? 'ALL',
      action: 'STAFF_LOGIN',
      entity: user.email,
      details: 'Signed in to staff portal.',
    });

    return user;
  });
}

export async function changeStaffPasswordInDb(
  staffId: string,
  rawInput: unknown
): Promise<{ ok: true }> {
  const parsed = changePasswordSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, 'VALIDATION_ERROR', formatZodIssue(parsed.error));
  }
  const input = parsed.data;

  return withTransaction(async (client) => {
    const res = await client.query(
      `SELECT id, email, name, role, location_id, password_hash, active
       FROM public.staff_users
       WHERE id = $1
       FOR UPDATE`,
      [staffId]
    );
    const row = res.rows[0];
    if (!row || !row.active) {
      throw new HttpError(401, 'AUTH_REQUIRED', 'Staff account is unavailable.');
    }
    if (!verifyPassword(input.currentPassword, String(row.password_hash))) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect.');
    }

    const nextHash = hashPassword(input.newPassword);
    await client.query(
      `UPDATE public.staff_users SET password_hash = $2, updated_at = now() WHERE id = $1`,
      [staffId, nextHash]
    );

    await appendAuditLog(client, {
      actor: String(row.name),
      role: String(row.role),
      locationId: row.location_id ? String(row.location_id) : 'ALL',
      action: 'STAFF_PASSWORD_CHANGED',
      entity: String(row.email),
      details: 'Updated staff account password.',
    });

    return { ok: true };
  });
}

export async function listStaffUsersInDb(): Promise<StaffUserRecord[]> {
  const client = await getPool().connect();
  try {
    const res = await client.query(
      `SELECT id, email, name, role, location_id, active, last_login_at, created_at
       FROM public.staff_users
       ORDER BY created_at ASC, name ASC`
    );
    return res.rows.map(mapStaffUserRow);
  } finally {
    client.release();
  }
}

export async function createStaffUserInDb(
  rawInput: unknown,
  actorUser?: SessionUser
): Promise<StaffUserRecord> {
  const parsed = createStaffUserSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, 'VALIDATION_ERROR', formatZodIssue(parsed.error));
  }
  const input = parsed.data;
  const locationId = input.role === 'SUPER_ADMIN' ? (input.locationId ?? null) : (input.locationId ?? null);

  try {
    return await withTransaction(async (client) => {
      if (locationId) {
        const locRes = await client.query(`SELECT id FROM public.locations WHERE id = $1`, [
          locationId,
        ]);
        if (locRes.rows.length === 0) {
          throw new HttpError(422, 'LOCATION_NOT_FOUND', 'Selected branch was not found.');
        }
      }

      const dupRes = await client.query(
        `SELECT id FROM public.staff_users WHERE lower(email) = lower($1)`,
        [input.email]
      );
      if (dupRes.rows.length > 0) {
        throw new HttpError(409, 'DUPLICATE_EMAIL', 'A staff account with this email already exists.');
      }

      const id = makeId('staff');
      const passwordHash = hashPassword(input.password);
      const insertRes = await client.query(
        `INSERT INTO public.staff_users (id, email, name, role, location_id, password_hash, active)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, email, name, role, location_id, active, last_login_at, created_at`,
        [id, input.email, input.name, input.role, locationId, passwordHash, input.active]
      );

      await appendAuditLog(client, {
        actor: actorUser?.name ?? 'Staff portal',
        role: actorUser?.role ?? 'SUPER_ADMIN',
        locationId: locationId ?? 'ALL',
        action: 'STAFF_CREATED',
        entity: input.email,
        details: `Created ${input.role} account for ${input.name}${locationId ? ` (${locationId})` : ''}.`,
      });

      return mapStaffUserRow(insertRes.rows[0]);
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const pgErr = asPgError(err);
    if (pgErr?.code === '23505') {
      throw new HttpError(409, 'DUPLICATE_EMAIL', 'A staff account with this email already exists.');
    }
    if (pgErr?.code === '23503') {
      throw new HttpError(422, 'LOCATION_NOT_FOUND', 'Selected branch was not found.');
    }
    throw err;
  }
}
