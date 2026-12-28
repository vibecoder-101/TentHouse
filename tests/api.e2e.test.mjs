import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'vite';
import { GET as vercelGet, POST as vercelPost } from '../api/index.js';
import { closePool, getPool, hasDatabase } from '../server/db.ts';
import { createStaffUserInDb } from '../server/repository.ts';

assert.equal(hasDatabase(), true, 'DATABASE_URL must be configured in .env for API E2E tests');

async function startViteServer() {
  const server = await createServer({
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    logLevel: 'error',
  });
  await server.listen();
  return { server, baseUrl: server.resolvedUrls.local[0].replace(/\/$/, '') };
}

function extractSessionCookie(res) {
  const all = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  const raw = all.find((c) => c.startsWith('mandap_staff_session='));
  return raw ? { raw, pair: raw.split(';')[0] } : null;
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

    if (tracker.staffUserIds.length > 0) {
      await client.query(`DELETE FROM public.staff_users WHERE id = ANY($1::text[])`, [
        tracker.staffUserIds,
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
      for (const row of tracker.restoreBookingCounters) {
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

after(async () => {
  await closePool();
});

describe('api e2e: Vercel Web API handler (api/index.ts)', () => {
  it('handles real Web Request/Response objects directly without Node req/res', async () => {
    const prevDataDir = process.env.BUSINESS_DATA_DIR;
    delete process.env.BUSINESS_DATA_DIR;
    try {
      const healthRes = await vercelGet(new Request('https://example.vercel.app/api/health'));
      assert.equal(healthRes.status, 200);
      const health = await healthRes.json();
      assert.equal(health.ok, true);
      assert.equal(health.storage, 'postgres');

      const manageRes = await vercelGet(
        new Request('https://example.vercel.app/api/business/manage')
      );
      assert.equal(manageRes.status, 401);
      const manageErr = await manageRes.json();
      assert.equal(manageErr.code, 'AUTH_REQUIRED');

      const bookingsRes = await vercelGet(new Request('https://example.vercel.app/api/bookings'));
      assert.equal(bookingsRes.status, 401);

      const csrfRes = await vercelPost(
        new Request('https://example.vercel.app/api/auth/login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'https://evil.example',
          },
          body: JSON.stringify({ email: 'a@b.example', password: 'password123' }),
        })
      );
      assert.equal(csrfRes.status, 403);
    } finally {
      if (prevDataDir !== undefined) process.env.BUSINESS_DATA_DIR = prevDataDir;
    }
  });
});

describe('api e2e: live Vite server with Auth, RBAC, REST lifecycle, and restart persistence', () => {
  it('enforces 401/403 RBAC, rotates password, persists across restarts, and leaves zero test rows', async (t) => {
    const prevDataDir = process.env.BUSINESS_DATA_DIR;
    delete process.env.BUSINESS_DATA_DIR;

    const runId = randomUUID().replace(/-/g, '').slice(0, 6);
    const initialCounters = (
      await getPool().query(
        `SELECT location_code, year, last_number, updated_at FROM public.booking_counters`
      )
    ).rows;

    const tracker = {
      runId,
      categoryIds: [],
      itemIds: [],
      bookingIds: [],
      maintenanceIds: [],
      auditLogIds: [],
      staffUserIds: [],
      restoreProfile: undefined,
      restoreRevision: undefined,
      restoreBookingCounters: initialCounters,
    };

    const saEmail = `test-sa-${runId}@mandap.example`;
    const saPass = `SaPass#${runId}`;
    const mgrEmail = `test-mgr-${runId}@mandap.example`;
    const mgrPass = `MgrPass#${runId}`;
    const mgrNewPass = `MgrNew#${runId}`;

    // Create temporary SUPER_ADMIN so seeded admin credentials/history are never altered.
    const tempSa = await createStaffUserInDb(
      {
        email: saEmail,
        name: `E2E Super Admin ${runId}`,
        role: 'SUPER_ADMIN',
        locationId: null,
        password: saPass,
      },
      { id: 'test-bootstrap', email: saEmail, name: `Bootstrap ${runId}`, role: 'SUPER_ADMIN', locationId: null }
    );
    tracker.staffUserIds.push(tempSa.id);

    let { server, baseUrl } = await startViteServer();
    t.after(async () => {
      await server?.close().catch(() => {});
      await cleanupE2E(tracker);
      if (prevDataDir !== undefined) process.env.BUSINESS_DATA_DIR = prevDataDir;
    });

    const req = async (path, init = {}, cookie) => {
      const headers = new Headers(init.headers || {});
      if (cookie) headers.set('Cookie', cookie);
      const res = await fetch(`${baseUrl}${path}`, { ...init, headers });
      const body = await res.json();
      return { res, body };
    };
    const jsonReq = (path, payload, method = 'POST', cookie, extraHeaders = {}) =>
      req(
        path,
        {
          method,
          headers: { 'Content-Type': 'application/json', ...extraHeaders },
          body: JSON.stringify(payload),
        },
        cookie
      );

    // 1. Public health & catalog endpoints
    const health = await req('/api/health');
    assert.equal(health.res.status, 200);
    assert.equal(health.body.ok, true);
    assert.equal(health.body.storage, 'postgres');
    assert.equal(health.res.headers.get('x-storage-mode'), 'postgres');

    const bizJson = await req('/business.json');
    assert.equal(bizJson.res.status, 200);
    assert.equal(bizJson.body.canManage, false);
    assert.equal(bizJson.body.authRequired, true);
    assert.equal(bizJson.body.user, null);

    const meAnon = await req('/api/auth/me');
    assert.equal(meAnon.res.status, 200);
    assert.equal(meAnon.body.authenticated, false);
    assert.equal(meAnon.body.authRequired, true);

    // 2. Unauthenticated staff endpoints MUST return 401 AUTH_REQUIRED
    for (const [method, path, payload] of [
      ['GET', '/api/business/manage'],
      ['PUT', '/api/business/manage', {}],
      ['POST', '/api/categories', { code: `T${runId}U`, name: 'Unauth' }],
      ['POST', '/api/inventory/adjust', { locationId: 'loc-vja', itemId: 'item-plastic-chair', onHandDelta: 1, reason: 'No' }],
      ['GET', '/api/audit-logs'],
      ['GET', '/api/bookings'],
      ['GET', '/api/staff'],
      ['GET', '/api/maintenance'],
    ]) {
      const r = payload ? await jsonReq(path, payload, method) : await req(path, { method });
      assert.equal(r.res.status, 401, `Expected 401 for unauthenticated ${method} ${path}`);
      assert.equal(r.body.code, 'AUTH_REQUIRED');
    }

    // Bad login -> generic 401 INVALID_CREDENTIALS
    const badLogin = await jsonReq('/api/auth/login', { email: saEmail, password: 'WrongPassword1' });
    assert.equal(badLogin.res.status, 401);
    assert.equal(badLogin.body.code, 'INVALID_CREDENTIALS');
    assert.equal(badLogin.body.error, 'Invalid email or password.');

    // Foreign origin CSRF -> 403
    const csrf = await jsonReq(
      '/api/auth/login',
      { email: saEmail, password: saPass },
      'POST',
      undefined,
      { Origin: 'https://evil.example' }
    );
    assert.equal(csrf.res.status, 403);

    // 3. SUPER_ADMIN sign-in sets HttpOnly SameSite=Lax cookie
    const saLogin = await jsonReq('/api/auth/login', { email: saEmail, password: saPass });
    assert.equal(saLogin.res.status, 200);
    assert.equal(saLogin.body.user.role, 'SUPER_ADMIN');
    assert.equal('password_hash' in saLogin.body.user, false);
    const saCookieObj = extractSessionCookie(saLogin.res);
    assert.ok(saCookieObj, 'Expected Set-Cookie for mandap_staff_session');
    assert.match(saCookieObj.raw, /HttpOnly/i);
    assert.match(saCookieObj.raw, /SameSite=Lax/i);
    const saCookie = saCookieObj.pair;

    const meSa = await req('/api/auth/me', {}, saCookie);
    assert.equal(meSa.res.status, 200);
    assert.equal(meSa.body.authenticated, true);
    assert.equal(meSa.body.user.email, saEmail);

    const manage = await req('/api/business/manage', {}, saCookie);
    assert.equal(manage.res.status, 200);
    assert.equal(manage.body.storage, 'postgres');

    // Error status codes while authenticated (400, 404, 422, 409)
    const badJson = await req(
      '/api/categories',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad json' },
      saCookie
    );
    assert.equal(badJson.res.status, 400);
    assert.equal(badJson.body.code, 'INVALID_JSON');

    const notFound = await req('/api/bookings/bk-does-not-exist', {}, saCookie);
    assert.equal(notFound.res.status, 404);
    assert.equal(notFound.body.code, 'BOOKING_NOT_FOUND');

    const badSchema = await jsonReq('/api/bookings', {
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

    const staleDraft = structuredClone(manage.body);
    delete staleDraft.storage;
    staleDraft.revision = manage.body.revision === 0 ? 999 : manage.body.revision - 1;
    const stalePut = await jsonReq('/api/business/manage', staleDraft, 'PUT', saCookie);
    assert.equal(stalePut.res.status, 409);
    assert.equal(stalePut.body.code, 'REVISION_CONFLICT');

    // 4. SUPER_ADMIN creates category, item, adjusts, transfers, and creates VJA LOCATION_MANAGER
    const catRes = await jsonReq(
      '/api/categories',
      {
        id: `test-${runId}-e2e-cat`,
        code: `T${runId}EC`,
        name: `E2E Category ${runId}`,
        shortDesc: `API E2E ${runId}`,
      },
      'POST',
      saCookie
    );
    assert.equal(catRes.res.status, 201);
    tracker.categoryIds.push(catRes.body.category.id);

    const itemRes = await jsonReq(
      '/api/items',
      {
        id: `test-${runId}-e2e-item`,
        code: `T${runId}EI`,
        categoryId: catRes.body.category.id,
        name: `E2E Chairs ${runId}`,
        unit: 'pcs',
        dailyRate: 30,
        hourlyRate: 10,
        stockByLocation: { 'loc-vja': 20, 'loc-gnt': 10, 'loc-hyd': 15 },
      },
      'POST',
      saCookie
    );
    assert.equal(itemRes.res.status, 201);
    assert.equal(itemRes.body.inventory.length, 3);
    tracker.itemIds.push(itemRes.body.item.id);
    const itemId = itemRes.body.item.id;

    const mgrCreate = await jsonReq(
      '/api/staff',
      {
        email: mgrEmail,
        name: `VJA Manager ${runId}`,
        role: 'LOCATION_MANAGER',
        locationId: 'loc-vja',
        password: mgrPass,
      },
      'POST',
      saCookie
    );
    assert.equal(mgrCreate.res.status, 201);
    assert.equal('password_hash' in mgrCreate.body.user, false);
    tracker.staffUserIds.push(mgrCreate.body.user.id);

    const staffList = await req('/api/staff', {}, saCookie);
    assert.equal(staffList.res.status, 200);
    for (const u of staffList.body.users) {
      assert.equal('password_hash' in u, false);
      assert.equal('passwordHash' in u, false);
    }

    // 5. Public availability check, booking submission, and public bookingNumber lookup
    const availRes = await jsonReq('/api/availability/check', {
      locationId: 'loc-vja',
      rentalMode: 'FULL_DAY',
      fromDate: '2027-08-10',
      toDate: '2027-08-11',
      items: [{ itemId, quantity: 12 }],
    });
    assert.equal(availRes.res.status, 200);
    assert.equal(availRes.body.allAvailable, true);

    const bkRes = await jsonReq(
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
      undefined,
      { 'Idempotency-Key': `e2e-idem-${runId}` }
    );
    assert.equal(bkRes.res.status, 201);
    tracker.bookingIds.push(bkRes.body.booking.id);
    const bkId = bkRes.body.booking.id;
    const bkNumber = bkRes.body.booking.bookingNumber;
    assert.match(bkNumber, /^VJA-\d{4}-\d{4}$/);
    assert.equal(bkNumber.includes('/'), false);

    // Public lookup by exact bookingNumber returns ONLY matching booking
    const lookupOk = await req(`/api/bookings?bookingNumber=${encodeURIComponent(bkNumber.toLowerCase())}`);
    assert.equal(lookupOk.res.status, 200);
    assert.equal(lookupOk.body.bookings.length, 1);
    assert.equal(lookupOk.body.bookings[0].id, bkId);

    const lookupMiss = await req('/api/bookings?bookingNumber=MM-0000-NONEXIST');
    assert.equal(lookupMiss.res.status, 200);
    assert.equal(lookupMiss.body.bookings.length, 0);

    // Insufficient stock -> 409
    const overBk = await jsonReq('/api/bookings', {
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

    // 6. Branch-scoped RBAC checks as VJA LOCATION_MANAGER
    const mgrLogin = await jsonReq('/api/auth/login', { email: mgrEmail, password: mgrPass });
    assert.equal(mgrLogin.res.status, 200);
    const mgrCookie = extractSessionCookie(mgrLogin.res).pair;

    // Forbidden SUPER_ADMIN & cross-branch operations -> 403
    assert.equal(
      (await jsonReq('/api/business/manage', manage.body, 'PUT', mgrCookie)).res.status,
      403
    );
    assert.equal(
      (await jsonReq('/api/categories', { code: `T${runId}F`, name: 'Forbidden' }, 'POST', mgrCookie)).res.status,
      403
    );
    assert.equal(
      (
        await jsonReq(
          '/api/inventory/adjust',
          { locationId: 'loc-gnt', itemId, onHandDelta: 1, reason: `Cross-branch ${runId}` },
          'POST',
          mgrCookie
        )
      ).res.status,
      403
    );
    assert.equal(
      (
        await jsonReq(
          '/api/inventory/transfer',
          { fromLocationId: 'loc-gnt', toLocationId: 'loc-vja', itemId, quantity: 1, reason: `Cross-branch ${runId}` },
          'POST',
          mgrCookie
        )
      ).res.status,
      403
    );
    assert.equal((await req('/api/staff', {}, mgrCookie)).res.status, 403);

    // Allowed own-branch VJA adjust & transfer FROM VJA -> GNT -> 200
    const mgrAdj = await jsonReq(
      '/api/inventory/adjust',
      { locationId: 'loc-vja', itemId, onHandDelta: 5, reason: `E2E restock ${runId}`, actor: `e2e-${runId}` },
      'POST',
      mgrCookie
    );
    assert.equal(mgrAdj.res.status, 200);
    assert.equal(mgrAdj.body.inventory.onHandQty, 25);

    const mgrXfr = await jsonReq(
      '/api/inventory/transfer',
      { fromLocationId: 'loc-vja', toLocationId: 'loc-gnt', itemId, quantity: 5, reason: `E2E transfer ${runId}`, actor: `e2e-${runId}` },
      'POST',
      mgrCookie
    );
    assert.equal(mgrXfr.res.status, 200);
    assert.equal(mgrXfr.body.from.onHandQty, 20);
    assert.equal(mgrXfr.body.to.onHandQty, 15);

    // Change password -> logout -> old password fails -> new password works
    const pwRes = await jsonReq(
      '/api/auth/change-password',
      { currentPassword: mgrPass, newPassword: mgrNewPass },
      'POST',
      mgrCookie
    );
    assert.equal(pwRes.res.status, 200);
    assert.equal(pwRes.body.ok, true);

    const logoutRes = await jsonReq('/api/auth/logout', {}, 'POST', mgrCookie);
    assert.equal(logoutRes.res.status, 200);
    assert.match(extractSessionCookie(logoutRes.res).raw, /Max-Age=0/);

    assert.equal(
      (await jsonReq('/api/auth/login', { email: mgrEmail, password: mgrPass })).res.status,
      401
    );
    assert.equal(
      (await jsonReq('/api/auth/login', { email: mgrEmail, password: mgrNewPass })).res.status,
      200
    );

    // Approve booking & run maintenance as SUPER_ADMIN
    const approveRes = await jsonReq(
      `/api/bookings/${bkId}/transition`,
      { action: 'approve', actor: `e2e-${runId}` },
      'POST',
      saCookie
    );
    assert.equal(approveRes.res.status, 200);
    assert.equal(approveRes.body.booking.status, 'APPROVED');

    const mntCreate = await jsonReq(
      '/api/maintenance',
      {
        locationId: 'loc-hyd',
        itemId,
        quantity: 3,
        issueType: 'FRAME_DAMAGE',
        description: `E2E bent leg ${runId}`,
        reportedBy: `e2e-${runId}`,
        expectedCompletion: '2027-08-20',
      },
      'POST',
      saCookie
    );
    assert.equal(mntCreate.res.status, 201);
    tracker.maintenanceIds.push(mntCreate.body.task.id);

    const mntPatch = await jsonReq(
      `/api/maintenance/${mntCreate.body.task.id}`,
      { status: 'COMPLETED', actor: `e2e-${runId}` },
      'PATCH',
      saCookie
    );
    assert.equal(mntPatch.res.status, 200);
    assert.equal(mntPatch.body.inventory.maintenanceQty, 0);

    // 7. RESTART Vite server mid-test to prove 100% Supabase persistence & cookie continuity
    await server.close();
    ({ server, baseUrl } = await startViteServer());

    const afterBiz = await req('/api/business', {}, saCookie);
    assert.equal(afterBiz.res.status, 200);
    assert.equal(afterBiz.body.canManage, true);
    assert.ok(afterBiz.body.categories.some((c) => c.id === catRes.body.category.id));
    assert.equal(
      afterBiz.body.inventory.find((r) => r.locationId === 'loc-vja' && r.itemId === itemId).onHandQty,
      20
    );
    assert.equal(
      afterBiz.body.inventory.find((r) => r.locationId === 'loc-gnt' && r.itemId === itemId).onHandQty,
      15
    );

    const afterBk = await req(`/api/bookings/${bkId}`, {}, saCookie);
    assert.equal(afterBk.res.status, 200);
    assert.equal(afterBk.body.booking.status, 'APPROVED');

    // Confirm booking -> unauthenticated customer cancel must be rejected with 403
    const confirmRes = await jsonReq(
      `/api/bookings/${bkId}/transition`,
      { action: 'confirm', actor: `e2e-${runId}` },
      'POST',
      saCookie
    );
    assert.equal(confirmRes.res.status, 200);
    assert.equal(confirmRes.body.booking.status, 'CONFIRMED');

    const unauthCancelConfirmed = await jsonReq(
      `/api/bookings/${bkId}/transition`,
      { action: 'cancel', actor: 'Customer' },
      'POST'
    );
    assert.equal(unauthCancelConfirmed.res.status, 403);
    assert.equal(unauthCancelConfirmed.body.code, 'FORBIDDEN');

    // Signed-in branch manager for the owning branch CAN cancel with reason
    const staffCancelConfirmed = await jsonReq(
      `/api/bookings/${bkId}/transition`,
      { action: 'cancel', reason: `Event postponed ${runId}`, actor: `e2e-${runId}` },
      'POST',
      mgrCookie
    );
    assert.equal(staffCancelConfirmed.res.status, 200);
    assert.equal(staffCancelConfirmed.body.booking.status, 'CANCELLED');

    const auditRes = await req('/api/audit-logs?limit=100', {}, saCookie);
    assert.equal(auditRes.res.status, 200);
    assert.ok(auditRes.body.logs.some((l) => l.action === 'CATEGORY_CREATED' && l.entity.includes(runId)));
    assert.ok(auditRes.body.logs.some((l) => l.action === 'STAFF_CREATED' && l.entity.includes(runId)));
    assert.ok(auditRes.body.logs.some((l) => l.action === 'STAFF_LOGIN' && l.entity.includes(runId)));
    assert.ok(auditRes.body.logs.some((l) => l.action === 'STAFF_PASSWORD_CHANGED' && l.entity.includes(runId)));
    assert.ok(auditRes.body.logs.some((l) => l.action === 'BOOKING_APPROVED' && l.actor.includes(runId)));
    assert.ok(auditRes.body.logs.some((l) => l.action === 'MAINTENANCE_COMPLETED' && l.actor.includes(runId)));
  });
});
