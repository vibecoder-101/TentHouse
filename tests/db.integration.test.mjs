import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closePool, getPool, hasDatabase, withTransaction } from '../server/db.ts';
import {
  HttpError,
  authenticateStaffInDb,
  changeStaffPasswordInDb,
  checkAvailabilityInDb,
  createBookingInDb,
  createCategoryInDb,
  createItemInDb,
  createMaintenanceInDb,
  createStaffUserInDb,
  getManageBusinessFromDb,
  listAuditLogsInDb,
  listStaffUsersInDb,
  publishBusinessToDb,
  transferStockInDb,
  transitionBookingInDb,
  updateBranchStockInDb,
  updateMaintenanceInDb,
} from '../server/repository.ts';

assert.equal(hasDatabase(), true, 'DATABASE_URL must be configured in .env for integration tests');

const EXPECTED_TABLES = [
  'app_meta',
  'site_profile',
  'locations',
  'rental_categories',
  'rental_items',
  'location_inventory',
  'inventory_movements',
  'bookings',
  'booking_items',
  'booking_status_history',
  'maintenance_tasks',
  'audit_logs',
  'staff_users',
  'booking_counters',
];

let initialBookingCounters = [];

function newRunId() {
  return randomUUID().replace(/-/g, '').slice(0, 6);
}

/**
 * Cleans up all records created during a test run in strict reverse FK order.
 * Never deletes seeded Vijayawada/Guntur/Hyderabad locations, categories, items, or history.
 */
async function cleanupRun(tracker) {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    if (tracker.auditLogIds.length > 0 || tracker.runId) {
      const pattern = `%${tracker.runId}%`;
      await client.query(
        `DELETE FROM public.audit_logs
         WHERE id = ANY($1::text[])
            OR actor LIKE $2
            OR entity LIKE $2
            OR details LIKE $2`,
        [tracker.auditLogIds, pattern]
      );
    }

    if (tracker.bookingIds.length > 0) {
      await client.query(
        `DELETE FROM public.booking_status_history WHERE booking_id = ANY($1::text[])`,
        [tracker.bookingIds]
      );
      await client.query(
        `DELETE FROM public.booking_items WHERE booking_id = ANY($1::text[])`,
        [tracker.bookingIds]
      );
      await client.query(
        `DELETE FROM public.bookings WHERE id = ANY($1::text[])`,
        [tracker.bookingIds]
      );
    }

    if (tracker.itemIds.length > 0 || tracker.locationIds.length > 0 || tracker.runId) {
      const pattern = `%${tracker.runId}%`;
      await client.query(
        `DELETE FROM public.inventory_movements
         WHERE item_id = ANY($1::text[])
            OR location_id = ANY($2::text[])
            OR reference_id = ANY($3::text[])
            OR reason LIKE $4
            OR actor LIKE $4`,
        [tracker.itemIds, tracker.locationIds, tracker.maintenanceIds, pattern]
      );
    }

    if (tracker.maintenanceIds.length > 0 || tracker.itemIds.length > 0) {
      await client.query(
        `DELETE FROM public.maintenance_tasks
         WHERE id = ANY($1::text[]) OR item_id = ANY($2::text[])`,
        [tracker.maintenanceIds, tracker.itemIds]
      );
    }

    if (tracker.itemIds.length > 0 || tracker.locationIds.length > 0) {
      await client.query(
        `DELETE FROM public.location_inventory
         WHERE item_id = ANY($1::text[]) OR location_id = ANY($2::text[])`,
        [tracker.itemIds, tracker.locationIds]
      );
    }

    if (tracker.itemIds.length > 0) {
      await client.query(`DELETE FROM public.rental_items WHERE id = ANY($1::text[])`, [
        tracker.itemIds,
      ]);
    }

    if (tracker.staffUserIds.length > 0) {
      await client.query(`DELETE FROM public.staff_users WHERE id = ANY($1::text[])`, [
        tracker.staffUserIds,
      ]);
    }

    if (tracker.categoryIds.length > 0) {
      await client.query(`DELETE FROM public.rental_categories WHERE id = ANY($1::text[])`, [
        tracker.categoryIds,
      ]);
    }

    if (tracker.locationIds.length > 0) {
      await client.query(`DELETE FROM public.locations WHERE id = ANY($1::text[])`, [
        tracker.locationIds,
      ]);
    }

    if (tracker.restoreProfile) {
      await client.query(
        `UPDATE public.site_profile
         SET revision = $1, data = $2::jsonb, updated_at = $3::timestamptz
         WHERE id = 'default'`,
        [
          tracker.restoreProfile.revision,
          JSON.stringify(tracker.restoreProfile.data),
          tracker.restoreProfile.updatedAt,
        ]
      );
    }

    if (tracker.restoreRevision !== undefined) {
      await client.query(
        `UPDATE public.app_meta SET revision = $1, updated_at = now() WHERE key = 'business'`,
        [tracker.restoreRevision]
      );
    }

    if (tracker.restoreBookingCounters) {
      await client.query(`DELETE FROM public.booking_counters`);
      for (const row of initialBookingCounters) {
        await client.query(
          `INSERT INTO public.booking_counters (location_code, year, last_number, updated_at)
           VALUES ($1, $2, $3, $4::timestamptz)`,
          [row.location_code, row.year, row.last_number, row.updated_at]
        );
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

function makeTracker(runId) {
  return {
    runId,
    locationIds: [],
    categoryIds: [],
    itemIds: [],
    bookingIds: [],
    maintenanceIds: [],
    auditLogIds: [],
    staffUserIds: [],
    restoreProfile: undefined,
    restoreRevision: undefined,
    restoreBookingCounters: true,
  };
}

before(async () => {
  const res = await getPool().query(
    `SELECT location_code, year, last_number, updated_at FROM public.booking_counters`
  );
  initialBookingCounters = res.rows;
});

after(async () => {
  await closePool();
});

describe('postgres integration: security, RLS, and CHECK constraints', () => {
  it('enables RLS on all 14 public tables and revokes anon/authenticated privileges', async () => {
    const pool = getPool();
    const rlsRes = await pool.query(
      `SELECT tablename, rowsecurity
       FROM pg_tables
       WHERE schemaname = 'public' AND tablename = ANY($1::text[])`,
      [EXPECTED_TABLES]
    );
    assert.equal(rlsRes.rows.length, 14, 'All 14 expected public tables must exist');
    for (const row of rlsRes.rows) {
      assert.equal(row.rowsecurity, true, `RLS must be enabled on public.${row.tablename}`);
    }

    const privRes = await pool.query(
      `SELECT grantee, table_name, privilege_type
       FROM information_schema.role_table_grants
       WHERE table_schema = 'public'
         AND table_name = ANY($1::text[])
         AND grantee IN ('anon', 'authenticated')`,
      [EXPECTED_TABLES]
    );
    assert.equal(
      privRes.rows.length,
      0,
      `Expected zero anon/authenticated grants, found: ${JSON.stringify(privRes.rows)}`
    );
  });

  it('rejects bad direct inserts via DB CHECK constraints (and rolls back cleanly)', async () => {
    const runId = newRunId();
    const catId = `test-${runId}-chk-cat`;
    const itemId = `test-${runId}-chk-item`;

    await withTransaction(async (client) => {
      await client.query(
        `INSERT INTO public.rental_categories (id, code, name) VALUES ($1, $2, $3)`,
        [catId, `TC-${runId}`, `Check Cat ${runId}`]
      );

      // Invalid unit check
      await client.query('SAVEPOINT sp_unit');
      await assert.rejects(
        () =>
          client.query(
            `INSERT INTO public.rental_items (id, code, category_id, name, unit, daily_rate, hourly_rate)
             VALUES ($1, $2, $3, 'Bad Unit', 'boxes', 10, 2)`,
            [`test-${runId}-badunit`, `TU-${runId}`, catId]
          ),
        (err) => err?.code === '23514'
      );
      await client.query('ROLLBACK TO SAVEPOINT sp_unit');

      // Valid item for inventory/booking checks
      await client.query(
        `INSERT INTO public.rental_items (id, code, category_id, name, unit, daily_rate, hourly_rate)
         VALUES ($1, $2, $3, 'Valid Item', 'pcs', 10, 2)`,
        [itemId, `TI-${runId}`, catId]
      );

      // Negative qty check
      await client.query('SAVEPOINT sp_neg');
      await assert.rejects(
        () =>
          client.query(
            `INSERT INTO public.location_inventory (location_id, item_id, on_hand_qty, maintenance_qty, admin_block_qty)
             VALUES ('loc-vja', $1, -5, 0, 0)`,
            [itemId]
          ),
        (err) => err?.code === '23514'
      );
      await client.query('ROLLBACK TO SAVEPOINT sp_neg');

      // maintenance + blocked > on_hand check
      await client.query('SAVEPOINT sp_alloc');
      await assert.rejects(
        () =>
          client.query(
            `INSERT INTO public.location_inventory (location_id, item_id, on_hand_qty, maintenance_qty, admin_block_qty)
             VALUES ('loc-vja', $1, 10, 6, 5)`,
            [itemId]
          ),
        (err) => err?.code === '23514'
      );
      await client.query('ROLLBACK TO SAVEPOINT sp_alloc');

      // end_at <= start_at check
      await client.query('SAVEPOINT sp_win');
      await assert.rejects(
        () =>
          client.query(
            `INSERT INTO public.bookings (
               id, booking_number, location_id, customer_name, customer_phone,
               rental_mode, start_at, end_at, display_from, display_to,
               status, payment_status, fulfilment_status, outbound_method, return_method,
               subtotal, delivery_fee, estimated_total
             ) VALUES (
               $1, $2, 'loc-vja', 'Bad Win', '9848011111',
               'TIMED', '2027-01-10T14:00:00+05:30', '2027-01-10T10:00:00+05:30', 'd1', 'd2',
               'PENDING_APPROVAL', 'NOT_DUE', 'NOT_READY', 'PICKUP', 'CUSTOMER_RETURN',
               100, 0, 100
             )`,
            [`test-${runId}-badwin`, `TB-${runId}`]
          ),
        (err) => err?.code === '23514'
      );
      await client.query('ROLLBACK TO SAVEPOINT sp_win');

      // Force rollback so nothing touches committed state
      throw new Error('ROLLBACK_SENTINEL');
    }).catch((err) => {
      if (err.message !== 'ROLLBACK_SENTINEL') throw err;
    });
  });
});

describe('postgres integration: multi-category/item CRUD, 3-branch stock, and transfers', () => {
  it('creates 3 categories and 6 items with exact location_inventory rows for all 3 branches', async (t) => {
    const runId = newRunId();
    const tracker = makeTracker(runId);
    t.after(() => cleanupRun(tracker));

    const pool = getPool();
    const catDefs = [
      { id: `test-${runId}-cat-1`, code: `T${runId}C1`, name: `Test Decor ${runId}` },
      { id: `test-${runId}-cat-2`, code: `T${runId}C2`, name: `Test Audio ${runId}` },
      { id: `test-${runId}-cat-3`, code: `T${runId}C3`, name: `Test Floral ${runId}` },
    ];
    for (const c of catDefs) {
      const cat = await createCategoryInDb({ ...c, shortDesc: `Cat ${runId}` });
      tracker.categoryIds.push(cat.id);
    }

    const units = ['pcs', 'sets', 'units', 'sqft', 'pcs', 'sets'];
    for (let i = 0; i < 6; i++) {
      const itemId = `test-${runId}-item-${i + 1}`;
      const { item, inventory } = await createItemInDb({
        id: itemId,
        code: `T${runId}I${i + 1}`,
        categoryId: catDefs[i % 3].id,
        name: `Test Item ${i + 1} ${runId}`,
        unit: units[i],
        dailyRate: 100 + i * 50,
        hourlyRate: 25 + i * 10,
        stockByLocation: {
          'loc-vja': 20 + i,
          'loc-gnt': 30 + i,
          'loc-hyd': 40 + i,
        },
      });
      tracker.itemIds.push(item.id);
      assert.equal(inventory.length, 3, 'Must create inventory for VJA, GNT, and HYD');
    }

    const invCount = await pool.query(
      `SELECT count(*)::int AS cnt FROM public.location_inventory WHERE item_id = ANY($1::text[])`,
      [tracker.itemIds]
    );
    assert.equal(invCount.rows[0].cnt, 18, '6 items x 3 branches = 18 location_inventory rows');

    // FK protection: category with items cannot be deleted directly
    await assert.rejects(
      () => pool.query(`DELETE FROM public.rental_categories WHERE id = $1`, [catDefs[0].id]),
      (err) => err?.code === '23503'
    );
  });

  it('maintains 3-branch stock independently and records exact ledger deltas', async (t) => {
    const runId = newRunId();
    const tracker = makeTracker(runId);
    t.after(() => cleanupRun(tracker));

    const cat = await createCategoryInDb({
      id: `test-${runId}-cat-ind`,
      code: `T${runId}CI`,
      name: `Test Independent ${runId}`,
    });
    tracker.categoryIds.push(cat.id);

    const chair = await createItemInDb({
      id: `test-${runId}-chairs`,
      code: `T${runId}CH`,
      categoryId: cat.id,
      name: `Test Chairs ${runId}`,
      unit: 'pcs',
      dailyRate: 15,
      hourlyRate: 5,
      stockByLocation: { 'loc-vja': 100, 'loc-gnt': 50, 'loc-hyd': 200 },
    });
    tracker.itemIds.push(chair.item.id);

    const shamiana = await createItemInDb({
      id: `test-${runId}-sham`,
      code: `T${runId}SH`,
      categoryId: cat.id,
      name: `Test Shamiana ${runId}`,
      unit: 'sqft',
      dailyRate: 12,
      hourlyRate: 3,
      stockByLocation: { 'loc-vja': 500, 'loc-gnt': 400, 'loc-hyd': 600 },
    });
    tracker.itemIds.push(shamiana.item.id);

    const cooler = await createItemInDb({
      id: `test-${runId}-cool`,
      code: `T${runId}CL`,
      categoryId: cat.id,
      name: `Test Cooler ${runId}`,
      unit: 'units',
      dailyRate: 500,
      hourlyRate: 120,
      stockByLocation: { 'loc-vja': 10, 'loc-gnt': 8, 'loc-hyd': 12 },
    });
    tracker.itemIds.push(cooler.item.id);

    // Adjust each branch independently for different items
    const vjaAdj = await updateBranchStockInDb({
      locationId: 'loc-vja',
      itemId: chair.item.id,
      onHandDelta: 25,
      reason: `Restock VJA chairs ${runId}`,
      actor: `tester-${runId}`,
    });
    assert.equal(vjaAdj.onHandQty, 125);

    const gntAdj = await updateBranchStockInDb({
      locationId: 'loc-gnt',
      itemId: shamiana.item.id,
      onHandDelta: -100,
      reason: `Damaged GNT shamiana ${runId}`,
      actor: `tester-${runId}`,
    });
    assert.equal(gntAdj.onHandQty, 300);

    const hydAdj = await updateBranchStockInDb({
      locationId: 'loc-hyd',
      itemId: cooler.item.id,
      onHandQty: 15,
      adminBlockQty: 2,
      reason: `VIP hold HYD coolers ${runId}`,
      actor: `tester-${runId}`,
    });
    assert.equal(hydAdj.onHandQty, 15);
    assert.equal(hydAdj.available, 13);

    const pool = getPool();
    // Verify untouched branches stayed exact
    const checkRes = await pool.query(
      `SELECT location_id, item_id, on_hand_qty, maintenance_qty, admin_block_qty
       FROM public.location_inventory WHERE item_id = ANY($1::text[])`,
      [tracker.itemIds]
    );
    const byKey = new Map(checkRes.rows.map((r) => [`${r.location_id}:${r.item_id}`, r]));
    assert.equal(byKey.get(`loc-gnt:${chair.item.id}`).on_hand_qty, 50);
    assert.equal(byKey.get(`loc-hyd:${chair.item.id}`).on_hand_qty, 200);
    assert.equal(byKey.get(`loc-vja:${shamiana.item.id}`).on_hand_qty, 500);
    assert.equal(byKey.get(`loc-hyd:${shamiana.item.id}`).on_hand_qty, 600);
    assert.equal(byKey.get(`loc-vja:${cooler.item.id}`).on_hand_qty, 10);
    assert.equal(byKey.get(`loc-gnt:${cooler.item.id}`).on_hand_qty, 8);

    // Verify exact movement ledger deltas
    const movRes = await pool.query(
      `SELECT location_id, item_id, movement_type, qty_delta
       FROM public.inventory_movements
       WHERE item_id = ANY($1::text[]) AND movement_type IN ('STOCK_ADJUSTED','ADMIN_BLOCK_ADJUSTED')`,
      [tracker.itemIds]
    );
    const deltas = movRes.rows.map((r) => ({
      loc: r.location_id,
      item: r.item_id,
      type: r.movement_type,
      delta: Number(r.qty_delta),
    }));
    assert.ok(deltas.some((d) => d.loc === 'loc-vja' && d.item === chair.item.id && d.delta === 25));
    assert.ok(deltas.some((d) => d.loc === 'loc-gnt' && d.item === shamiana.item.id && d.delta === -100));
    assert.ok(deltas.some((d) => d.loc === 'loc-hyd' && d.item === cooler.item.id && d.type === 'STOCK_ADJUSTED' && d.delta === 3));
    assert.ok(deltas.some((d) => d.loc === 'loc-hyd' && d.item === cooler.item.id && d.type === 'ADMIN_BLOCK_ADJUSTED' && d.delta === 2));
  });

  it('transfers stock atomically from VJA -> GNT, leaves HYD untouched, and rolls back over-transfer', async (t) => {
    const runId = newRunId();
    const tracker = makeTracker(runId);
    t.after(() => cleanupRun(tracker));

    const cat = await createCategoryInDb({
      id: `test-${runId}-cat-xfr`,
      code: `T${runId}CX`,
      name: `Test Transfer ${runId}`,
    });
    tracker.categoryIds.push(cat.id);

    const { item } = await createItemInDb({
      id: `test-${runId}-xfr-item`,
      code: `T${runId}XI`,
      categoryId: cat.id,
      name: `Test Transfer Chairs ${runId}`,
      unit: 'pcs',
      dailyRate: 20,
      hourlyRate: 5,
      stockByLocation: {
        'loc-vja': { onHandQty: 30, maintenanceQty: 5, adminBlockQty: 5 }, // 20 unblocked
        'loc-gnt': 10,
        'loc-hyd': 40,
      },
    });
    tracker.itemIds.push(item.id);

    // Over-transfer (25 > 20 unblocked) must fail with 409 and change nothing
    await assert.rejects(
      () =>
        transferStockInDb({
          fromLocationId: 'loc-vja',
          toLocationId: 'loc-gnt',
          itemId: item.id,
          quantity: 25,
          reason: `Over-transfer test ${runId}`,
          actor: `tester-${runId}`,
        }),
      (err) => err instanceof HttpError && err.status === 409 && err.code === 'INSUFFICIENT_STOCK'
    );

    const pool = getPool();
    const afterFail = await pool.query(
      `SELECT location_id, on_hand_qty FROM public.location_inventory WHERE item_id = $1`,
      [item.id]
    );
    const mapFail = new Map(afterFail.rows.map((r) => [r.location_id, Number(r.on_hand_qty)]));
    assert.equal(mapFail.get('loc-vja'), 30);
    assert.equal(mapFail.get('loc-gnt'), 10);
    assert.equal(mapFail.get('loc-hyd'), 40);

    // Valid transfer of 15 units VJA -> GNT
    const xfr = await transferStockInDb({
      fromLocationId: 'loc-vja',
      toLocationId: 'loc-gnt',
      itemId: item.id,
      quantity: 15,
      reason: `Event rebalance ${runId}`,
      actor: `tester-${runId}`,
    });
    assert.equal(xfr.from.onHandQty, 15);
    assert.equal(xfr.from.available, 5);
    assert.equal(xfr.to.onHandQty, 25);

    const afterOk = await pool.query(
      `SELECT location_id, on_hand_qty FROM public.location_inventory WHERE item_id = $1`,
      [item.id]
    );
    const mapOk = new Map(afterOk.rows.map((r) => [r.location_id, Number(r.on_hand_qty)]));
    assert.equal(mapOk.get('loc-vja'), 15);
    assert.equal(mapOk.get('loc-gnt'), 25);
    assert.equal(mapOk.get('loc-hyd'), 40);

    const movRes = await pool.query(
      `SELECT location_id, movement_type, qty_delta
       FROM public.inventory_movements
       WHERE reference_id = $1
       ORDER BY qty_delta ASC`,
      [xfr.transferId]
    );
    assert.equal(movRes.rows.length, 2);
    assert.equal(movRes.rows[0].location_id, 'loc-vja');
    assert.equal(movRes.rows[0].movement_type, 'TRANSFER_OUT');
    assert.equal(Number(movRes.rows[0].qty_delta), -15);
    assert.equal(movRes.rows[1].location_id, 'loc-gnt');
    assert.equal(movRes.rows[1].movement_type, 'TRANSFER_IN');
    assert.equal(Number(movRes.rows[1].qty_delta), 15);
  });
});

describe('postgres integration: concurrency, idempotency, lifecycle, maintenance, and pricing', () => {
  it('prevents overselling under concurrent bookings (2 x 7 against stock 10)', async (t) => {
    const runId = newRunId();
    const tracker = makeTracker(runId);
    t.after(() => cleanupRun(tracker));

    const cat = await createCategoryInDb({
      id: `test-${runId}-cat-race`,
      code: `T${runId}CR`,
      name: `Test Race ${runId}`,
    });
    tracker.categoryIds.push(cat.id);

    const { item } = await createItemInDb({
      id: `test-${runId}-race-item`,
      code: `T${runId}RI`,
      categoryId: cat.id,
      name: `Test Race Chairs ${runId}`,
      unit: 'pcs',
      dailyRate: 100,
      hourlyRate: 25,
      stockByLocation: { 'loc-vja': 10, 'loc-gnt': 10, 'loc-hyd': 10 },
    });
    tracker.itemIds.push(item.id);

    const payload = (suffix) => ({
      locationId: 'loc-vja',
      rentalMode: 'FULL_DAY',
      fromDate: '2027-02-10',
      toDate: '2027-02-11',
      outboundMethod: 'PICKUP',
      returnMethod: 'CUSTOMER_RETURN',
      customerName: `Race Buyer ${suffix} ${runId}`,
      customerPhone: '9848012345',
      items: [{ itemId: item.id, quantity: 7 }],
    });

    const results = await Promise.allSettled([
      createBookingInDb(payload('A')),
      createBookingInDb(payload('B')),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    for (const f of fulfilled) tracker.bookingIds.push(f.value.id);

    assert.equal(fulfilled.length, 1, 'Exactly ONE concurrent booking must succeed');
    assert.equal(rejected.length, 1, 'Exactly ONE concurrent booking must fail');
    assert.equal(rejected[0].reason?.status, 409);
    assert.equal(rejected[0].reason?.code, 'INSUFFICIENT_AVAILABILITY');
  });

  it('honors idempotencyKey and creates only one booking row', async (t) => {
    const runId = newRunId();
    const tracker = makeTracker(runId);
    t.after(() => cleanupRun(tracker));

    const cat = await createCategoryInDb({
      id: `test-${runId}-cat-idem`,
      code: `T${runId}CD`,
      name: `Test Idem ${runId}`,
    });
    tracker.categoryIds.push(cat.id);

    const { item } = await createItemInDb({
      id: `test-${runId}-idem-item`,
      code: `T${runId}ID`,
      categoryId: cat.id,
      name: `Test Idem Item ${runId}`,
      unit: 'units',
      dailyRate: 250,
      hourlyRate: 70,
      stockByLocation: { 'loc-vja': 20, 'loc-gnt': 20, 'loc-hyd': 20 },
    });
    tracker.itemIds.push(item.id);

    const key = `test-idem-${runId}-${randomUUID().slice(0, 8)}`;
    const req = {
      locationId: 'loc-vja',
      rentalMode: 'FULL_DAY',
      fromDate: '2027-03-01',
      toDate: '2027-03-02',
      outboundMethod: 'PICKUP',
      returnMethod: 'CUSTOMER_RETURN',
      customerName: `Idem Customer ${runId}`,
      customerPhone: '9848099999',
      items: [{ itemId: item.id, quantity: 3 }],
      idempotencyKey: key,
    };

    const first = await createBookingInDb(req);
    tracker.bookingIds.push(first.id);
    const second = await createBookingInDb(req, key);
    assert.equal(second.id, first.id);
    assert.equal(second.bookingNumber, first.bookingNumber);

    const countRes = await getPool().query(
      `SELECT count(*)::int AS cnt FROM public.bookings WHERE idempotency_key = $1`,
      [key]
    );
    assert.equal(countRes.rows[0].cnt, 1);
  });

  it('runs complete booking lifecycles: approve->confirm->handover->complete, reject releases stock, revise->accept_offer->cancel', async (t) => {
    const runId = newRunId();
    const tracker = makeTracker(runId);
    t.after(() => cleanupRun(tracker));

    const cat = await createCategoryInDb({
      id: `test-${runId}-cat-lc`,
      code: `T${runId}CL`,
      name: `Test Lifecycle ${runId}`,
    });
    tracker.categoryIds.push(cat.id);

    const { item } = await createItemInDb({
      id: `test-${runId}-lc-item`,
      code: `T${runId}LI`,
      categoryId: cat.id,
      name: `Test LC Item ${runId}`,
      unit: 'pcs',
      dailyRate: 50,
      hourlyRate: 15,
      stockByLocation: { 'loc-gnt': 10, 'loc-vja': 10, 'loc-hyd': 10 },
    });
    tracker.itemIds.push(item.id);

    // 1. Happy lifecycle: create -> approve -> confirm -> handover -> complete
    const bk1 = await createBookingInDb({
      locationId: 'loc-gnt',
      rentalMode: 'FULL_DAY',
      fromDate: '2027-04-01',
      toDate: '2027-04-02', // 2 days
      outboundMethod: 'PICKUP',
      returnMethod: 'CUSTOMER_RETURN',
      customerName: `LC1 ${runId}`,
      customerPhone: '9848011122',
      items: [{ itemId: item.id, quantity: 6 }],
    });
    tracker.bookingIds.push(bk1.id);
    assert.equal(bk1.status, 'PENDING_APPROVAL');

    const approved = await transitionBookingInDb(bk1.id, { action: 'approve', actor: `staff-${runId}` });
    assert.equal(approved.status, 'APPROVED');
    const confirmed = await transitionBookingInDb(bk1.id, { action: 'confirm', actor: `staff-${runId}` });
    assert.equal(confirmed.status, 'CONFIRMED');
    assert.equal(confirmed.paymentStatus, 'PAID');
    const handed = await transitionBookingInDb(bk1.id, { action: 'handover', actor: `staff-${runId}` });
    assert.equal(handed.status, 'IN_PROGRESS');
    const completed = await transitionBookingInDb(bk1.id, { action: 'complete', actor: `staff-${runId}` });
    assert.equal(completed.status, 'COMPLETED');
    assert.equal(completed.timeline.length, 5);

    // Disallowed jump after COMPLETED
    await assert.rejects(
      () => transitionBookingInDb(bk1.id, { action: 'approve', actor: `staff-${runId}` }),
      (err) => err instanceof HttpError && err.status === 409 && err.code === 'INVALID_TRANSITION'
    );

    // 2. Reject releases stock
    const bk2 = await createBookingInDb({
      locationId: 'loc-gnt',
      rentalMode: 'FULL_DAY',
      fromDate: '2027-04-10',
      toDate: '2027-04-10',
      outboundMethod: 'PICKUP',
      returnMethod: 'CUSTOMER_RETURN',
      customerName: `LC2 ${runId}`,
      customerPhone: '9848011133',
      items: [{ itemId: item.id, quantity: 8 }],
    });
    tracker.bookingIds.push(bk2.id);

    const availHeld = await checkAvailabilityInDb({
      locationId: 'loc-gnt',
      rentalMode: 'FULL_DAY',
      fromDate: '2027-04-10',
      toDate: '2027-04-10',
      items: [{ itemId: item.id, quantity: 5 }],
    });
    assert.equal(availHeld.items[0].available, 2);

    const rejected = await transitionBookingInDb(bk2.id, {
      action: 'reject',
      reason: `Date full ${runId}`,
      actor: `staff-${runId}`,
    });
    assert.equal(rejected.status, 'REJECTED');
    assert.equal(rejected.rejectReason, `Date full ${runId}`);

    const availReleased = await checkAvailabilityInDb({
      locationId: 'loc-gnt',
      rentalMode: 'FULL_DAY',
      fromDate: '2027-04-10',
      toDate: '2027-04-10',
      items: [{ itemId: item.id, quantity: 10 }],
    });
    assert.equal(availReleased.items[0].available, 10);

    // 3. Revise replaces qty atomically -> accept_offer -> cancel
    const bk3 = await createBookingInDb({
      locationId: 'loc-gnt',
      rentalMode: 'FULL_DAY',
      fromDate: '2027-04-15',
      toDate: '2027-04-16', // 2 days
      outboundMethod: 'PICKUP',
      returnMethod: 'CUSTOMER_RETURN',
      customerName: `LC3 ${runId}`,
      customerPhone: '9848011144',
      items: [{ itemId: item.id, quantity: 9 }],
    });
    tracker.bookingIds.push(bk3.id);
    assert.equal(bk3.subtotal, 9 * 50 * 2);

    const revised = await transitionBookingInDb(bk3.id, {
      action: 'revise',
      reason: `Adjusted qty ${runId}`,
      items: [{ itemId: item.id, quantity: 4 }],
      actor: `staff-${runId}`,
    });
    assert.equal(revised.status, 'AWAITING_CUSTOMER_ACCEPTANCE');
    assert.equal(revised.items[0].quantity, 4);
    assert.equal(revised.subtotal, 4 * 50 * 2);

    const accepted = await transitionBookingInDb(bk3.id, {
      action: 'accept_offer',
      actor: `LC3 ${runId}`,
    });
    assert.equal(accepted.status, 'APPROVED');

    const cancelled = await transitionBookingInDb(bk3.id, {
      action: 'cancel',
      note: `Cancelled by customer ${runId}`,
      actor: `LC3 ${runId}`,
    });
    assert.equal(cancelled.status, 'CANCELLED');
  });

  it('blocks and releases maintenance stock atomically', async (t) => {
    const runId = newRunId();
    const tracker = makeTracker(runId);
    t.after(() => cleanupRun(tracker));

    const cat = await createCategoryInDb({
      id: `test-${runId}-cat-mnt`,
      code: `T${runId}CM`,
      name: `Test Maint ${runId}`,
    });
    tracker.categoryIds.push(cat.id);

    const { item } = await createItemInDb({
      id: `test-${runId}-mnt-item`,
      code: `T${runId}MI`,
      categoryId: cat.id,
      name: `Test Maint Item ${runId}`,
      unit: 'units',
      dailyRate: 400,
      hourlyRate: 100,
      stockByLocation: { 'loc-hyd': 10, 'loc-vja': 10, 'loc-gnt': 10 },
    });
    tracker.itemIds.push(item.id);

    // Blocking more than unblocked stock fails with 409
    await assert.rejects(
      () =>
        createMaintenanceInDb({
          locationId: 'loc-hyd',
          itemId: item.id,
          quantity: 12,
          issueType: 'FRAME_DAMAGE',
          description: `Too many ${runId}`,
          reportedBy: `ops-${runId}`,
          expectedCompletion: '2027-05-01',
        }),
      (err) => err instanceof HttpError && err.status === 409 && err.code === 'INSUFFICIENT_STOCK'
    );

    const created = await createMaintenanceInDb({
      locationId: 'loc-hyd',
      itemId: item.id,
      quantity: 4,
      issueType: 'CLEANING',
      description: `Deep clean ${runId}`,
      reportedBy: `ops-${runId}`,
      expectedCompletion: '2027-05-02',
    });
    tracker.maintenanceIds.push(created.task.id);
    assert.equal(created.inventory.maintenanceQty, 4);
    assert.equal(created.inventory.available, 6);

    const completed = await updateMaintenanceInDb(created.task.id, {
      status: 'COMPLETED',
      actor: `ops-${runId}`,
    });
    assert.equal(completed.task.status, 'COMPLETED');
    assert.equal(completed.inventory.maintenanceQty, 0);
    assert.equal(completed.inventory.available, 10);

    // Re-updating COMPLETED must not double-release maintenance_qty
    const repeat = await updateMaintenanceInDb(created.task.id, {
      status: 'COMPLETED',
      actor: `ops-${runId}`,
    });
    assert.equal(repeat.inventory.maintenanceQty, 0);
    assert.equal(repeat.inventory.available, 10);
  });

  it('ignores tampered client pricing fields and stores authoritative DB rates and fees', async (t) => {
    const runId = newRunId();
    const tracker = makeTracker(runId);
    t.after(() => cleanupRun(tracker));

    const cat = await createCategoryInDb({
      id: `test-${runId}-cat-prc`,
      code: `T${runId}CP`,
      name: `Test Pricing ${runId}`,
    });
    tracker.categoryIds.push(cat.id);

    const { item } = await createItemInDb({
      id: `test-${runId}-prc-item`,
      code: `T${runId}PI`,
      categoryId: cat.id,
      name: `Test Pricing Item ${runId}`,
      unit: 'pcs',
      dailyRate: 100,
      hourlyRate: 30,
      stockByLocation: { 'loc-vja': 25, 'loc-gnt': 25, 'loc-hyd': 25 },
    });
    tracker.itemIds.push(item.id);

    // Online booking pricing strictly counts item rentals (delivery/collection settled separately by branch).
    const expectedFee = 0;

    const bk = await createBookingInDb({
      locationId: 'loc-vja',
      rentalMode: 'FULL_DAY',
      fromDate: '2027-06-01',
      toDate: '2027-06-03', // 3 days
      outboundMethod: 'DELIVERY',
      returnMethod: 'SHOP_COLLECTION',
      deliveryAddress: `Tamper Test Hall ${runId}`,
      customerName: `Tamper User ${runId}`,
      customerPhone: '9848022222',
      items: [{ itemId: item.id, quantity: 5, unitRateSnapshot: 1, lineTotalSnapshot: 1 }],
      subtotal: 1,
      deliveryFee: 0,
      estimatedTotal: 1,
    });
    tracker.bookingIds.push(bk.id);

    assert.equal(bk.items[0].unitRateSnapshot, 100);
    assert.equal(bk.items[0].lineTotalSnapshot, 1500);
    assert.equal(bk.subtotal, 1500);
    assert.equal(bk.deliveryFee, expectedFee);
    assert.equal(bk.estimatedTotal, 1500 + expectedFee);
  });

  it('enforces optimistic locking on publishBusinessToDb and appends audit_logs', async (t) => {
    const runId = newRunId();
    const tracker = makeTracker(runId);
    t.after(() => cleanupRun(tracker));

    const pool = getPool();
    const origProfRes = await pool.query(
      `SELECT revision, data, updated_at FROM public.site_profile WHERE id = 'default'`
    );
    const origMetaRes = await pool.query(
      `SELECT revision FROM public.app_meta WHERE key = 'business'`
    );
    const baseRevision = Number(origMetaRes.rows[0].revision);

    const current = await getManageBusinessFromDb();

    // Stale revision must throw 409 REVISION_CONFLICT
    const staleDraft = structuredClone(current);
    staleDraft.revision = Math.max(0, baseRevision - 1);
    if (baseRevision === 0) staleDraft.revision = 999;
    await assert.rejects(
      () => publishBusinessToDb(staleDraft),
      (err) => err instanceof HttpError && err.status === 409 && err.code === 'REVISION_CONFLICT'
    );

    // Fresh revision publishes cleanly and writes audit_logs
    tracker.restoreProfile = {
      revision: Number(origProfRes.rows[0].revision),
      data: origProfRes.rows[0].data,
      updatedAt: origProfRes.rows[0].updated_at,
    };
    tracker.restoreRevision = baseRevision;

    const freshDraft = structuredClone(current);
    freshDraft.profile.estimateNote = `${current.profile.estimateNote} [test-${runId}]`;
    const saved = await publishBusinessToDb(freshDraft);
    assert.equal(saved.revision, baseRevision + 1);
    assert.equal(saved.history[0].action, 'WEBSITE_PUBLISHED');
    assert.equal(saved.history[0].entity, `Version ${baseRevision + 1}`);
    tracker.auditLogIds.push(saved.history[0].id);

    const logs = await listAuditLogsInDb({ limit: 5 });
    assert.ok(logs.some((l) => l.id === saved.history[0].id));
  });

  it('generates atomic sequential branch-year booking references without slashes', async (t) => {
    const runId = newRunId();
    const tracker = makeTracker(runId);
    t.after(() => cleanupRun(tracker));

    const cat = await createCategoryInDb({
      id: `test-${runId}-cat-seq`,
      code: `T${runId}CS`,
      name: `Test Seq ${runId}`,
    });
    tracker.categoryIds.push(cat.id);

    const { item } = await createItemInDb({
      id: `test-${runId}-seq-item`,
      code: `T${runId}SI`,
      categoryId: cat.id,
      name: `Test Seq Item ${runId}`,
      unit: 'pcs',
      dailyRate: 50,
      hourlyRate: 15,
      stockByLocation: { 'loc-vja': 50, 'loc-gnt': 50, 'loc-hyd': 50 },
    });
    tracker.itemIds.push(item.id);

    const makeReq = (locId, suffix) => ({
      locationId: locId,
      rentalMode: 'FULL_DAY',
      fromDate: '2027-07-10',
      toDate: '2027-07-11',
      outboundMethod: 'PICKUP',
      returnMethod: 'CUSTOMER_RETURN',
      customerName: `Seq Guest ${suffix} ${runId}`,
      customerPhone: '9848033333',
      items: [{ itemId: item.id, quantity: 2 }],
    });

    const [vja1, vja2, gnt1] = await Promise.all([
      createBookingInDb(makeReq('loc-vja', 'V1')),
      createBookingInDb(makeReq('loc-vja', 'V2')),
      createBookingInDb(makeReq('loc-gnt', 'G1')),
    ]);
    tracker.bookingIds.push(vja1.id, vja2.id, gnt1.id);

    assert.match(vja1.bookingNumber, /^VJA-\d{4}-\d{4}$/);
    assert.match(vja2.bookingNumber, /^VJA-\d{4}-\d{4}$/);
    assert.match(gnt1.bookingNumber, /^GNT-\d{4}-\d{4}$/);
    assert.equal(vja1.bookingNumber.includes('/'), false);
    assert.equal(gnt1.bookingNumber.includes('/'), false);

    const seqs = [
      Number(vja1.bookingNumber.split('-')[2]),
      Number(vja2.bookingNumber.split('-')[2]),
    ].sort((a, b) => a - b);
    assert.equal(seqs[1] - seqs[0], 1, 'Concurrent branch bookings must receive consecutive sequence numbers');
  });
});

describe('postgres integration: staff authentication & account management', () => {
  it('creates staff users, enforces duplicate email/location rules, authenticates, rotates password, and never leaks password_hash', async (t) => {
    const runId = newRunId();
    const tracker = makeTracker(runId);
    t.after(() => cleanupRun(tracker));

    const email = `test-${runId}@mandap.example`;
    const initialPassword = `InitPass#${runId}`;
    const nextPassword = `NextPass#${runId}`;

    const created = await createStaffUserInDb(
      {
        email,
        name: `Test Manager ${runId}`,
        role: 'LOCATION_MANAGER',
        locationId: 'loc-vja',
        password: initialPassword,
      },
      { id: 'staff-test-sa', email: 'sa@test.example', name: `SeededActor ${runId}`, role: 'SUPER_ADMIN', locationId: null }
    );
    tracker.staffUserIds.push(created.id);
    assert.equal(created.email, email);
    assert.equal(created.role, 'LOCATION_MANAGER');
    assert.equal(created.locationId, 'loc-vja');
    assert.equal('password_hash' in created, false);
    assert.equal('passwordHash' in created, false);

    // Duplicate email (case-insensitive) -> 409 DUPLICATE_EMAIL
    await assert.rejects(
      () =>
        createStaffUserInDb({
          email: email.toUpperCase(),
          name: `Dup Manager ${runId}`,
          role: 'LOCATION_MANAGER',
          locationId: 'loc-gnt',
          password: initialPassword,
        }),
      (err) => err instanceof HttpError && err.status === 409 && err.code === 'DUPLICATE_EMAIL'
    );

    // Unknown branch -> 422 LOCATION_NOT_FOUND
    await assert.rejects(
      () =>
        createStaffUserInDb({
          email: `test-badloc-${runId}@mandap.example`,
          name: `Bad Loc ${runId}`,
          role: 'LOCATION_MANAGER',
          locationId: 'loc-does-not-exist',
          password: initialPassword,
        }),
      (err) => err instanceof HttpError && err.status === 422 && err.code === 'LOCATION_NOT_FOUND'
    );

    // List omits password_hash on every row
    const listed = await listStaffUsersInDb();
    assert.ok(listed.some((u) => u.id === created.id));
    for (const u of listed) {
      assert.equal('password_hash' in u, false);
      assert.equal('passwordHash' in u, false);
    }

    // Valid login succeeds and omits password_hash
    const session = await authenticateStaffInDb({ email: email.toUpperCase(), password: initialPassword });
    assert.equal(session.id, created.id);
    assert.equal(session.role, 'LOCATION_MANAGER');
    assert.equal('password_hash' in session, false);
    assert.equal('passwordHash' in session, false);

    // Wrong password -> generic 401 INVALID_CREDENTIALS
    await assert.rejects(
      () => authenticateStaffInDb({ email, password: 'WrongPassword123' }),
      (err) => err instanceof HttpError && err.status === 401 && err.code === 'INVALID_CREDENTIALS'
    );

    // Change password: wrong current fails, valid rotates
    await assert.rejects(
      () =>
        changeStaffPasswordInDb(created.id, {
          currentPassword: 'WrongCurrentPassword',
          newPassword: nextPassword,
        }),
      (err) => err instanceof HttpError && err.status === 401 && err.code === 'INVALID_CREDENTIALS'
    );
    const changed = await changeStaffPasswordInDb(created.id, {
      currentPassword: initialPassword,
      newPassword: nextPassword,
    });
    assert.equal(changed.ok, true);

    await assert.rejects(
      () => authenticateStaffInDb({ email, password: initialPassword }),
      (err) => err instanceof HttpError && err.status === 401 && err.code === 'INVALID_CREDENTIALS'
    );
    const reauthed = await authenticateStaffInDb({ email, password: nextPassword });
    assert.equal(reauthed.id, created.id);

    // Inactive account rejected with generic 401 INVALID_CREDENTIALS
    const inactiveEmail = `test-inactive-${runId}@mandap.example`;
    const inactive = await createStaffUserInDb({
      email: inactiveEmail,
      name: `Inactive ${runId}`,
      role: 'OPERATIONS_STAFF',
      locationId: 'loc-hyd',
      password: initialPassword,
      active: false,
    });
    tracker.staffUserIds.push(inactive.id);
    await assert.rejects(
      () => authenticateStaffInDb({ email: inactiveEmail, password: initialPassword }),
      (err) => err instanceof HttpError && err.status === 401 && err.code === 'INVALID_CREDENTIALS'
    );
  });
});
