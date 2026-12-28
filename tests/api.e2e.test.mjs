import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'vite';
import { closePool, getPool, hasDatabase } from '../server/db.ts';

assert.equal(hasDatabase(), true, 'DATABASE_URL must be configured in .env for API E2E tests');

async function startViteServer() {
  const server = await createServer({
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    logLevel: 'error',
  });
  await server.listen();
  return { server, baseUrl: server.resolvedUrls.local[0].replace(/\/$/, '') };
}

async function cleanupE2E(tracker) {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const pattern = `%${tracker.runId}%`;
    await client.query(
      `DELETE FROM public.audit_logs
       WHERE id = ANY($1::text[])
          OR actor LIKE $2
          OR entity LIKE $2
          OR details LIKE $2`,
      [tracker.auditLogIds, pattern]
    );

    if (tracker.bookingIds.length > 0) {
      await client.query(
        `DELETE FROM public.booking_status_history WHERE booking_id = ANY($1::text[])`,
        [tracker.bookingIds]
      );
      await client.query(
        `DELETE FROM public.booking_items WHERE booking_id = ANY($1::text[])`,
        [tracker.bookingIds]
      );
      await client.query(`DELETE FROM public.bookings WHERE id = ANY($1::text[])`, [
        tracker.bookingIds,
      ]);
    }

    await client.query(
      `DELETE FROM public.inventory_movements
       WHERE item_id = ANY($1::text[])
          OR reference_id = ANY($2::text[])
          OR reason LIKE $3
          OR actor LIKE $3`,
      [tracker.itemIds, tracker.maintenanceIds, pattern]
    );

    if (tracker.maintenanceIds.length > 0 || tracker.itemIds.length > 0) {
      await client.query(
        `DELETE FROM public.maintenance_tasks
         WHERE id = ANY($1::text[]) OR item_id = ANY($2::text[])`,
        [tracker.maintenanceIds, tracker.itemIds]
      );
    }

    if (tracker.itemIds.length > 0) {
      await client.query(`DELETE FROM public.location_inventory WHERE item_id = ANY($1::text[])`, [
        tracker.itemIds,
      ]);
      await client.query(`DELETE FROM public.rental_items WHERE id = ANY($1::text[])`, [
        tracker.itemIds,
      ]);
    }

    if (tracker.categoryIds.length > 0) {
      await client.query(`DELETE FROM public.rental_categories WHERE id = ANY($1::text[])`, [
        tracker.categoryIds,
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

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

after(async () => {
  await closePool();
});

describe('api e2e: live Vite server backed by Supabase Postgres', () => {
  it('exercises full REST lifecycle, error codes, and persistence across server restarts', async (t) => {
    const prevDataDir = process.env.BUSINESS_DATA_DIR;
    delete process.env.BUSINESS_DATA_DIR;

    const runId = randomUUID().replace(/-/g, '').slice(0, 6);
    const tracker = {
      runId,
      categoryIds: [],
      itemIds: [],
      bookingIds: [],
      maintenanceIds: [],
      auditLogIds: [],
      restoreProfile: undefined,
      restoreRevision: undefined,
    };

    let { server, baseUrl } = await startViteServer();
    t.after(async () => {
      await server?.close().catch(() => {});
      await cleanupE2E(tracker);
      if (prevDataDir !== undefined) process.env.BUSINESS_DATA_DIR = prevDataDir;
    });

    const req = async (path, init = {}) => {
      const res = await fetch(`${baseUrl}${path}`, init);
      const body = await res.json();
      return { res, body };
    };
    const jsonPost = (path, payload, method = 'POST', extraHeaders = {}) =>
      req(path, {
        method,
        headers: { 'Content-Type': 'application/json', ...extraHeaders },
        body: JSON.stringify(payload),
      });

    // 1. Health & public business endpoints
    const health = await req('/api/health');
    assert.equal(health.res.status, 200);
    assert.equal(health.body.ok, true);
    assert.equal(health.body.storage, 'postgres');
    assert.equal(health.res.headers.get('x-storage-mode'), 'postgres');

    const bizJson = await req('/business.json');
    assert.equal(bizJson.res.status, 200);
    assert.equal(bizJson.body.canManage, true);
    assert.ok(bizJson.body.locations.some((l) => l.id === 'loc-vja'));
    assert.ok(bizJson.body.locations.some((l) => l.id === 'loc-gnt'));
    assert.ok(bizJson.body.locations.some((l) => l.id === 'loc-hyd'));

    const manage = await req('/api/business/manage');
    assert.equal(manage.res.status, 200);
    assert.equal(manage.body.storage, 'postgres');

    // 2. Security & error status codes (400, 403, 404, 422, 409)
    const badJson = await req('/api/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad json',
    });
    assert.equal(badJson.res.status, 400);
    assert.equal(badJson.body.code, 'INVALID_JSON');

    const csrf = await jsonPost(
      '/api/categories',
      { code: `T${runId}X`, name: 'Evil' },
      'POST',
      { Origin: 'https://evil.example' }
    );
    assert.equal(csrf.res.status, 403);

    const notFound = await req('/api/bookings/bk-does-not-exist');
    assert.equal(notFound.res.status, 404);
    assert.equal(notFound.body.code, 'BOOKING_NOT_FOUND');

    const badSchema = await jsonPost('/api/bookings', {
      locationId: 'loc-vja',
      rentalMode: 'FULL_DAY',
      fromDate: '2027-07-01',
      toDate: '2027-07-02',
      outboundMethod: 'DELIVERY',
      returnMethod: 'CUSTOMER_RETURN',
      customerName: 'No Addr',
      customerPhone: '9848011111',
      items: [],
    });
    assert.equal(badSchema.res.status, 422);
    assert.equal(badSchema.body.code, 'VALIDATION_ERROR');

    // Stale revision on PUT /api/business/manage -> 409
    const staleDraft = structuredClone(manage.body);
    delete staleDraft.storage;
    staleDraft.revision = manage.body.revision === 0 ? 999 : manage.body.revision - 1;
    const stalePut = await jsonPost('/api/business/manage', staleDraft, 'PUT');
    assert.equal(stalePut.res.status, 409);
    assert.equal(stalePut.body.code, 'REVISION_CONFLICT');

    // 3. Create category & item via REST API
    const catRes = await jsonPost('/api/categories', {
      id: `test-${runId}-e2e-cat`,
      code: `T${runId}EC`,
      name: `E2E Category ${runId}`,
      shortDesc: `API E2E ${runId}`,
    });
    assert.equal(catRes.res.status, 201);
    tracker.categoryIds.push(catRes.body.category.id);

    const itemRes = await jsonPost('/api/items', {
      id: `test-${runId}-e2e-item`,
      code: `T${runId}EI`,
      categoryId: catRes.body.category.id,
      name: `E2E Chairs ${runId}`,
      unit: 'pcs',
      dailyRate: 30,
      hourlyRate: 10,
      stockByLocation: { 'loc-vja': 20, 'loc-gnt': 10, 'loc-hyd': 15 },
    });
    assert.equal(itemRes.res.status, 201);
    assert.equal(itemRes.body.inventory.length, 3);
    tracker.itemIds.push(itemRes.body.item.id);
    const itemId = itemRes.body.item.id;

    // 4. Adjust & transfer stock across branches
    const adjRes = await jsonPost('/api/inventory/adjust', {
      locationId: 'loc-vja',
      itemId,
      onHandDelta: 5,
      reason: `E2E restock ${runId}`,
      actor: `e2e-${runId}`,
    });
    assert.equal(adjRes.res.status, 200);
    assert.equal(adjRes.body.inventory.onHandQty, 25);

    const xfrRes = await jsonPost('/api/inventory/transfer', {
      fromLocationId: 'loc-vja',
      toLocationId: 'loc-gnt',
      itemId,
      quantity: 5,
      reason: `E2E transfer ${runId}`,
      actor: `e2e-${runId}`,
    });
    assert.equal(xfrRes.res.status, 200);
    assert.equal(xfrRes.body.from.onHandQty, 20);
    assert.equal(xfrRes.body.to.onHandQty, 15);

    // 5. Availability check & booking creation + insufficient stock 409
    const availRes = await jsonPost('/api/availability/check', {
      locationId: 'loc-vja',
      rentalMode: 'FULL_DAY',
      fromDate: '2027-08-10',
      toDate: '2027-08-11',
      items: [{ itemId, quantity: 12 }],
    });
    assert.equal(availRes.res.status, 200);
    assert.equal(availRes.body.allAvailable, true);
    assert.equal(availRes.body.items[0].available, 20);

    const bkRes = await jsonPost(
      '/api/bookings',
      {
        locationId: 'loc-vja',
        rentalMode: 'FULL_DAY',
        fromDate: '2027-08-10',
        toDate: '2027-08-11',
        outboundMethod: 'PICKUP',
        returnMethod: 'CUSTOMER_RETURN',
        customerName: `E2E Guest ${runId}`,
        customerPhone: '9848055566',
        items: [{ itemId, quantity: 12 }],
      },
      'POST',
      { 'Idempotency-Key': `e2e-idem-${runId}` }
    );
    assert.equal(bkRes.res.status, 201);
    tracker.bookingIds.push(bkRes.body.booking.id);
    const bkId = bkRes.body.booking.id;

    // Requesting 10 more (only 8 left) -> 409 INSUFFICIENT_AVAILABILITY
    const overBk = await jsonPost('/api/bookings', {
      locationId: 'loc-vja',
      rentalMode: 'FULL_DAY',
      fromDate: '2027-08-10',
      toDate: '2027-08-11',
      outboundMethod: 'PICKUP',
      returnMethod: 'CUSTOMER_RETURN',
      customerName: `E2E Over ${runId}`,
      customerPhone: '9848055577',
      items: [{ itemId, quantity: 10 }],
    });
    assert.equal(overBk.res.status, 409);
    assert.equal(overBk.body.code, 'INSUFFICIENT_AVAILABILITY');

    // Approve booking via transition API
    const approveRes = await jsonPost(`/api/bookings/${bkId}/transition`, {
      action: 'approve',
      actor: `e2e-${runId}`,
    });
    assert.equal(approveRes.res.status, 200);
    assert.equal(approveRes.body.booking.status, 'APPROVED');

    // 6. Maintenance create & complete
    const mntCreate = await jsonPost('/api/maintenance', {
      locationId: 'loc-hyd',
      itemId,
      quantity: 3,
      issueType: 'FRAME_DAMAGE',
      description: `E2E bent leg ${runId}`,
      reportedBy: `e2e-${runId}`,
      expectedCompletion: '2027-08-20',
    });
    assert.equal(mntCreate.res.status, 201);
    assert.equal(mntCreate.body.inventory.maintenanceQty, 3);
    tracker.maintenanceIds.push(mntCreate.body.task.id);

    const mntPatch = await jsonPost(
      `/api/maintenance/${mntCreate.body.task.id}`,
      { status: 'COMPLETED', actor: `e2e-${runId}` },
      'PATCH'
    );
    assert.equal(mntPatch.res.status, 200);
    assert.equal(mntPatch.body.inventory.maintenanceQty, 0);

    // 7. RESTART the Vite server mid-test to prove 100% Supabase Postgres persistence
    await server.close();
    ({ server, baseUrl } = await startViteServer());

    const afterBiz = await req('/api/business');
    assert.equal(afterBiz.res.status, 200);
    assert.equal(afterBiz.body.storage, 'postgres');
    assert.ok(afterBiz.body.categories.some((c) => c.id === catRes.body.category.id));
    assert.ok(afterBiz.body.items.some((i) => i.id === itemId));
    assert.equal(
      afterBiz.body.inventory.find((r) => r.locationId === 'loc-vja' && r.itemId === itemId)
        .onHandQty,
      20
    );
    assert.equal(
      afterBiz.body.inventory.find((r) => r.locationId === 'loc-gnt' && r.itemId === itemId)
        .onHandQty,
      15
    );
    assert.equal(
      afterBiz.body.inventory.find((r) => r.locationId === 'loc-hyd' && r.itemId === itemId)
        .maintenanceQty,
      0
    );

    const afterBk = await req(`/api/bookings/${bkId}`);
    assert.equal(afterBk.res.status, 200);
    assert.equal(afterBk.body.booking.status, 'APPROVED');

    const auditRes = await req('/api/audit-logs?limit=50');
    assert.equal(auditRes.res.status, 200);
    assert.ok(auditRes.body.logs.some((l) => l.action === 'CATEGORY_CREATED' && l.entity.includes(runId)));
    assert.ok(auditRes.body.logs.some((l) => l.action === 'ITEM_CREATED' && l.entity.includes(runId)));
    assert.ok(auditRes.body.logs.some((l) => l.action === 'STOCK_TRANSFERRED' && l.details.includes(runId)));
    assert.ok(auditRes.body.logs.some((l) => l.action === 'BOOKING_APPROVED' && l.actor.includes(runId)));
    assert.ok(auditRes.body.logs.some((l) => l.action === 'MAINTENANCE_COMPLETED' && l.actor.includes(runId)));
  });
});
