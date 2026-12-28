import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVE_COMMITMENT_STATUSES,
  calculateBookingPricing,
  computeAvailabilityWindow,
  computeItemAvailability,
  normalizeBookingWindow,
  normalizeWindowFromIso,
} from '../server/availability.ts';

function makeInventory(onHandQty = 100, maintenanceQty = 0, adminBlockQty = 0) {
  return [
    { locationId: 'loc-vja', itemId: 'item-chair', onHandQty, maintenanceQty, adminBlockQty },
    { locationId: 'loc-gnt', itemId: 'item-chair', onHandQty: 80, maintenanceQty: 0, adminBlockQty: 0 },
    { locationId: 'loc-hyd', itemId: 'item-chair', onHandQty: 120, maintenanceQty: 0, adminBlockQty: 0 },
    { locationId: 'loc-vja', itemId: 'item-cooler', onHandQty: 10, maintenanceQty: 2, adminBlockQty: 1 },
  ];
}

function makeBooking(overrides) {
  return {
    id: 'bk-test',
    locationId: 'loc-vja',
    status: 'CONFIRMED',
    startAt: '2026-12-24T00:00:00+05:30',
    endAt: '2026-12-25T00:00:00+05:30',
    items: [{ itemId: 'item-chair', quantity: 20 }],
    ...overrides,
  };
}

describe('availability: normalizeBookingWindow (Asia/Kolkata)', () => {
  it('normalizes inclusive FULL_DAY 24 Dec to 26 Dec as [24 Dec 00:00+05:30, 27 Dec 00:00+05:30) = 3 days', () => {
    const win = normalizeBookingWindow('FULL_DAY', '2026-12-24', undefined, '2026-12-26', undefined);
    assert.equal(win.durationUnits, 3);
    assert.equal(win.label, '3 days');
    assert.equal(win.startAt, new Date('2026-12-24T00:00:00+05:30').toISOString());
    assert.equal(win.endAt, new Date('2026-12-27T00:00:00+05:30').toISOString());
    assert.equal(win.displayFrom, '24 Dec 2026');
    assert.equal(win.displayTo, '26 Dec 2026');
  });

  it('normalizes single-day FULL_DAY and year-boundary FULL_DAY windows', () => {
    const oneDay = normalizeBookingWindow('FULL_DAY', '2026-12-24', undefined, '2026-12-24', undefined);
    assert.equal(oneDay.durationUnits, 1);
    assert.equal(oneDay.label, '1 day');
    assert.equal(oneDay.endAt, new Date('2026-12-25T00:00:00+05:30').toISOString());

    const yearEnd = normalizeBookingWindow('FULL_DAY', '2026-12-31', undefined, '2027-01-01', undefined);
    assert.equal(yearEnd.durationUnits, 2);
    assert.equal(yearEnd.endAt, new Date('2027-01-02T00:00:00+05:30').toISOString());
  });

  it('rounds TIMED duration up to whole hours and uses explicit +05:30 offset', () => {
    const exactHour = normalizeBookingWindow('TIMED', '2026-12-25', '10:00', '2026-12-25', '11:00');
    assert.equal(exactHour.durationUnits, 1);
    assert.equal(exactHour.label, '1 hour');

    const fractional = normalizeBookingWindow('TIMED', '2026-12-25', '10:00', '2026-12-25', '11:30');
    assert.equal(fractional.durationUnits, 2);
    assert.equal(fractional.label, '2 hours');
    assert.equal(fractional.startAt, new Date('2026-12-25T10:00:00+05:30').toISOString());
    assert.equal(fractional.endAt, new Date('2026-12-25T11:30:00+05:30').toISOString());
  });

  it('rejects invalid calendar dates and inverted windows', () => {
    assert.throws(() =>
      normalizeBookingWindow('FULL_DAY', '2026-02-30', undefined, '2026-03-01', undefined)
    );
    assert.throws(() =>
      normalizeBookingWindow('FULL_DAY', '2026-12-26', undefined, '2026-12-24', undefined)
    );
    assert.throws(() =>
      normalizeBookingWindow('TIMED', '2026-12-25', '14:00', '2026-12-25', '14:00')
    );
    assert.throws(() =>
      normalizeWindowFromIso('TIMED', '2026-12-25T14:00:00+05:30', '2026-12-25T12:00:00+05:30')
    );
  });
});

describe('availability: half-open [start, end) event sweep', () => {
  it('treats touching boundaries as non-conflicting (14:00 end vs 14:00 start)', () => {
    const inv = makeInventory(10);
    const bookings = [
      makeBooking({
        id: 'bk-morning',
        startAt: '2026-12-25T10:00:00+05:30',
        endAt: '2026-12-25T14:00:00+05:30',
        items: [{ itemId: 'item-chair', quantity: 10 }],
      }),
    ];
    const startMs = Date.parse('2026-12-25T14:00:00+05:30');
    const endMs = Date.parse('2026-12-25T18:00:00+05:30');
    const afternoon = computeItemAvailability('loc-vja', 'item-chair', inv, bookings, startMs, endMs);
    assert.equal(afternoon.peakReserved, 0);
    assert.equal(afternoon.available, 10);

    // 1-minute overlap DOES conflict.
    const overlapping = computeItemAvailability(
      'loc-vja',
      'item-chair',
      inv,
      bookings,
      Date.parse('2026-12-25T13:59:00+05:30'),
      endMs
    );
    assert.equal(overlapping.peakReserved, 10);
    assert.equal(overlapping.available, 0);
  });

  it('FULL_DAY booking 24-26 Dec does not conflict with 27 Dec booking', () => {
    const inv = makeInventory(50);
    const first = normalizeBookingWindow('FULL_DAY', '2026-12-24', undefined, '2026-12-26', undefined);
    const nextDay = normalizeBookingWindow('FULL_DAY', '2026-12-27', undefined, '2026-12-28', undefined);
    const sameLastDay = normalizeBookingWindow('FULL_DAY', '2026-12-26', undefined, '2026-12-27', undefined);

    const bookings = [
      makeBooking({
        id: 'bk-24-26',
        startAt: first.startAt,
        endAt: first.endAt,
        items: [{ itemId: 'item-chair', quantity: 50 }],
      }),
    ];

    const resNext = computeItemAvailability(
      'loc-vja',
      'item-chair',
      inv,
      bookings,
      nextDay.startMs,
      nextDay.endMs
    );
    assert.equal(resNext.available, 50);
    assert.equal(resNext.peakReserved, 0);

    const resOverlap = computeItemAvailability(
      'loc-vja',
      'item-chair',
      inv,
      bookings,
      sameLastDay.startMs,
      sameLastDay.endMs
    );
    assert.equal(resOverlap.available, 0);
    assert.equal(resOverlap.peakReserved, 50);
  });

  it('computes exact peak concurrency for overlapping + sequential bookings (50, not 75)', () => {
    const inv = makeInventory(100);
    const bookings = [
      // A: day 1-3 (qty 20) -> [Jan 1, Jan 4)
      makeBooking({
        id: 'bk-a',
        startAt: '2027-01-01T00:00:00+05:30',
        endAt: '2027-01-04T00:00:00+05:30',
        items: [{ itemId: 'item-chair', quantity: 20 }],
      }),
      // B: day 2-4 (qty 30) -> [Jan 2, Jan 5)
      makeBooking({
        id: 'bk-b',
        startAt: '2027-01-02T00:00:00+05:30',
        endAt: '2027-01-05T00:00:00+05:30',
        items: [{ itemId: 'item-chair', quantity: 30 }],
      }),
      // C: day 4-5 (qty 25) -> [Jan 4, Jan 6) — starts exactly when A ends!
      makeBooking({
        id: 'bk-c',
        startAt: '2027-01-04T00:00:00+05:30',
        endAt: '2027-01-06T00:00:00+05:30',
        items: [{ itemId: 'item-chair', quantity: 25 }],
      }),
    ];
    // Actually on Jan 4, A (20) ends and C (25) starts while B (30) is still active -> B+C = 55.
    // Let's also verify exact case A: [1,3) qty 20, B: [2,4) qty 30, C: [4,5) qty 25 -> peak = 50 (not 75)!
    const exactCase = [
      makeBooking({
        id: 'a',
        startAt: '2027-01-01T00:00:00+05:30',
        endAt: '2027-01-03T00:00:00+05:30',
        items: [{ itemId: 'item-chair', quantity: 20 }],
      }),
      makeBooking({
        id: 'b',
        startAt: '2027-01-02T00:00:00+05:30',
        endAt: '2027-01-04T00:00:00+05:30',
        items: [{ itemId: 'item-chair', quantity: 30 }],
      }),
      makeBooking({
        id: 'c',
        startAt: '2027-01-04T00:00:00+05:30',
        endAt: '2027-01-05T00:00:00+05:30',
        items: [{ itemId: 'item-chair', quantity: 25 }],
      }),
    ];
    const qStart = Date.parse('2027-01-01T00:00:00+05:30');
    const qEnd = Date.parse('2027-01-05T00:00:00+05:30');

    const resExact = computeItemAvailability('loc-vja', 'item-chair', inv, exactCase, qStart, qEnd);
    assert.equal(resExact.peakReserved, 50);
    assert.equal(resExact.available, 50);

    // Same-timestamp release-before-start check: in `bookings`, Jan 4 has A(-20) then C(+25) -> 30+25=55, NOT 75.
    const resOverlap = computeItemAvailability(
      'loc-vja',
      'item-chair',
      inv,
      bookings,
      Date.parse('2027-01-01T00:00:00+05:30'),
      Date.parse('2027-01-06T00:00:00+05:30')
    );
    assert.equal(resOverlap.peakReserved, 55);
    assert.equal(resOverlap.available, 45);
  });

  it('initializes commitments already active before window.start and releases them mid-window', () => {
    const inv = makeInventory(100);
    const bookings = [
      // Started well before window, ends mid-window
      makeBooking({
        id: 'bk-prior',
        startAt: '2026-12-20T00:00:00+05:30',
        endAt: '2026-12-25T12:00:00+05:30',
        items: [{ itemId: 'item-chair', quantity: 40 }],
      }),
      // Starts after prior ends -> release must process before start
      makeBooking({
        id: 'bk-after',
        startAt: '2026-12-25T12:00:00+05:30',
        endAt: '2026-12-27T00:00:00+05:30',
        items: [{ itemId: 'item-chair', quantity: 35 }],
      }),
    ];
    const res = computeItemAvailability(
      'loc-vja',
      'item-chair',
      inv,
      bookings,
      Date.parse('2026-12-24T00:00:00+05:30'),
      Date.parse('2026-12-28T00:00:00+05:30')
    );
    assert.equal(res.peakReserved, 40);
    assert.equal(res.available, 60);
  });

  it('blocks stock ONLY for the 6 active commitment statuses, never terminal statuses', () => {
    const inv = makeInventory(100);
    const startMs = Date.parse('2026-12-24T00:00:00+05:30');
    const endMs = Date.parse('2026-12-26T00:00:00+05:30');

    const activeStatuses = [
      'PENDING_APPROVAL',
      'AWAITING_CUSTOMER_ACCEPTANCE',
      'APPROVED',
      'CONFIRMED',
      'IN_PROGRESS',
      'RETURN_PENDING',
    ];
    const terminalStatuses = ['COMPLETED', 'REJECTED', 'CANCELLED', 'EXPIRED'];

    assert.equal(ACTIVE_COMMITMENT_STATUSES.size, 6);
    for (const status of activeStatuses) {
      const res = computeItemAvailability(
        'loc-vja',
        'item-chair',
        inv,
        [makeBooking({ status, items: [{ itemId: 'item-chair', quantity: 15 }] })],
        startMs,
        endMs
      );
      assert.equal(res.peakReserved, 15, `Active status ${status} must reserve stock`);
      assert.equal(res.available, 85);
    }

    for (const status of terminalStatuses) {
      const res = computeItemAvailability(
        'loc-vja',
        'item-chair',
        inv,
        [makeBooking({ status, items: [{ itemId: 'item-chair', quantity: 15 }] })],
        startMs,
        endMs
      );
      assert.equal(res.peakReserved, 0, `Terminal status ${status} must NOT reserve stock`);
      assert.equal(res.available, 100);
    }
  });

  it('isolates stock strictly per location', () => {
    const inv = makeInventory(100);
    const startMs = Date.parse('2026-12-24T00:00:00+05:30');
    const endMs = Date.parse('2026-12-26T00:00:00+05:30');
    const bookings = [
      makeBooking({
        id: 'bk-vja-only',
        locationId: 'loc-vja',
        items: [{ itemId: 'item-chair', quantity: 90 }],
      }),
    ];

    assert.equal(computeItemAvailability('loc-vja', 'item-chair', inv, bookings, startMs, endMs).available, 10);
    assert.equal(computeItemAvailability('loc-gnt', 'item-chair', inv, bookings, startMs, endMs).available, 80);
    assert.equal(computeItemAvailability('loc-hyd', 'item-chair', inv, bookings, startMs, endMs).available, 120);
    assert.equal(computeItemAvailability('loc-unknown', 'item-chair', inv, bookings, startMs, endMs).onHand, 0);
  });

  it('deducts maintenance and admin blocks alongside bookings and supports excludeBookingId', () => {
    const inv = makeInventory(100, 12, 8);
    const startMs = Date.parse('2026-12-24T00:00:00+05:30');
    const endMs = Date.parse('2026-12-26T00:00:00+05:30');
    const bookings = [
      makeBooking({ id: 'bk-1', items: [{ itemId: 'item-chair', quantity: 30 }] }),
    ];

    const withBooking = computeItemAvailability('loc-vja', 'item-chair', inv, bookings, startMs, endMs);
    assert.equal(withBooking.onHand, 100);
    assert.equal(withBooking.maintenance, 12);
    assert.equal(withBooking.adminBlocked, 8);
    assert.equal(withBooking.peakReserved, 30);
    assert.equal(withBooking.available, 50);

    const excluded = computeItemAvailability('loc-vja', 'item-chair', inv, bookings, startMs, endMs, 'bk-1');
    assert.equal(excluded.peakReserved, 0);
    assert.equal(excluded.available, 80);
  });

  it('computeAvailabilityWindow reports per-item sufficient/shortfall and allAvailable', () => {
    const inv = makeInventory(50, 5, 5);
    const bookings = [
      makeBooking({ id: 'bk-1', items: [{ itemId: 'item-chair', quantity: 25 }] }),
    ];
    const windowRes = computeAvailabilityWindow({
      locationId: 'loc-vja',
      startAt: '2026-12-24T00:00:00+05:30',
      endAt: '2026-12-26T00:00:00+05:30',
      inventory: inv,
      bookings,
      requestedItems: [
        { itemId: 'item-chair', quantity: 20 }, // only 15 available -> shortfall 5
        { itemId: 'item-cooler', quantity: 7 }, // 10 - 2 - 1 = 7 available -> sufficient
      ],
    });
    assert.equal(windowRes.allAvailable, false);
    assert.equal(windowRes.items[0].available, 15);
    assert.equal(windowRes.items[0].sufficient, false);
    assert.equal(windowRes.items[0].shortfall, 5);
    assert.equal(windowRes.items[1].available, 7);
    assert.equal(windowRes.items[1].sufficient, true);
    assert.equal(windowRes.items[1].shortfall, 0);
  });
});

describe('availability: calculateBookingPricing', () => {
  const sampleItems = [
    { itemId: 'item-chair', quantity: 50, dailyRate: 12, hourlyRate: 4, unit: 'pcs' },
    { itemId: 'item-cooler', quantity: 2, dailyRate: 550, hourlyRate: 140, unit: 'units' },
  ];

  it('calculates FULL_DAY pricing with DELIVERY + SHOP_COLLECTION', () => {
    const res = calculateBookingPricing({
      rentalMode: 'FULL_DAY',
      durationUnits: 3,
      items: sampleItems,
      outboundMethod: 'DELIVERY',
      returnMethod: 'SHOP_COLLECTION',
      deliveryFeeRate: 700,
      collectionFeeRate: 500,
    });
    assert.equal(res.subtotal, 50 * 12 * 3 + 2 * 550 * 3); // 1800 + 3300 = 5100
    assert.equal(res.deliveryFee, 1200);
    assert.equal(res.estimatedTotal, 6300);
  });

  it('calculates TIMED pricing with PICKUP + CUSTOMER_RETURN (zero fees)', () => {
    const res = calculateBookingPricing({
      rentalMode: 'TIMED',
      durationUnits: 5,
      items: sampleItems,
      outboundMethod: 'PICKUP',
      returnMethod: 'CUSTOMER_RETURN',
      deliveryFeeRate: 700,
      collectionFeeRate: 500,
    });
    assert.equal(res.subtotal, 50 * 4 * 5 + 2 * 140 * 5); // 1000 + 1400 = 2400
    assert.equal(res.deliveryFee, 0);
    assert.equal(res.estimatedTotal, 2400);
  });

  it('applies delivery and collection fees independently', () => {
    const deliveryOnly = calculateBookingPricing({
      rentalMode: 'FULL_DAY',
      durationUnits: 1,
      items: sampleItems,
      outboundMethod: 'DELIVERY',
      returnMethod: 'CUSTOMER_RETURN',
      deliveryFeeRate: 700,
      collectionFeeRate: 500,
    });
    assert.equal(deliveryOnly.deliveryFee, 700);

    const collectionOnly = calculateBookingPricing({
      rentalMode: 'FULL_DAY',
      durationUnits: 1,
      items: sampleItems,
      outboundMethod: 'PICKUP',
      returnMethod: 'SHOP_COLLECTION',
      deliveryFeeRate: 700,
      collectionFeeRate: 500,
    });
    assert.equal(collectionOnly.deliveryFee, 500);
  });

  it('rejects invalid durationUnits', () => {
    for (const bad of [0, -2, 1.5]) {
      assert.throws(() =>
        calculateBookingPricing({
          rentalMode: 'FULL_DAY',
          durationUnits: bad,
          items: sampleItems,
          outboundMethod: 'PICKUP',
          returnMethod: 'CUSTOMER_RETURN',
          deliveryFeeRate: 700,
          collectionFeeRate: 500,
        })
      );
    }
  });
});
