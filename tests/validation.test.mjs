import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyInventoryAdjustment,
  availabilityCheckSchema,
  bookingTransitionSchema,
  businessSchema,
  createBookingSchema,
  createMaintenanceSchema,
  inventoryAdjustSchema,
  inventoryTransferSchema,
  profileSchema,
  updateMaintenanceStatusSchema,
  upsertCategorySchema,
  upsertItemSchema,
  upsertLocationSchema,
} from '../server/validation.ts';
import {
  ALLOWED_BOOKING_TRANSITIONS,
  BOOKING_ACTIONS,
  BOOKING_STATUSES,
  canTransitionBooking,
  getTransitionSpec,
} from '../server/availability.ts';

function makeValidProfile(overrides = {}) {
  return {
    name: 'Mandap & More',
    tagline: 'Tent House Rentals',
    logo: '',
    email: 'hello@mandapandmore.example',
    phone: '+91 866 248 9100',
    intro: 'Tent house rentals',
    heroTitle: 'Rent equipment',
    heroAccent: 'for any function.',
    heroBody: 'Choose shamianas, chairs, tables, lights and cooking vessels.',
    gallery: [
      { image: '/images/shamiana.webp', alt: 'Rows of chairs under a striped shamiana' },
      { image: '/images/air-cooler.svg', alt: 'Air cooler illustration' },
    ],
    aboutTitle: 'From a few chairs to a full shamiana',
    aboutBody: 'Rent just the items you need, in the quantities you need.',
    aboutPhoto: '/images/seating.webp',
    footer: 'Chairs, tables, shamianas and lighting for community events.',
    deliveryNote: 'Collect at the branch or request delivery.',
    estimateNote: 'Demo prices.',
    approvalNote: 'All bookings require branch approval.',
    deliveryFee: 700,
    collectionFee: 500,
    steps: [{ title: 'Choose branch', body: 'Pick Vijayawada, Guntur, or Hyderabad.' }],
    ...overrides,
  };
}

function makeLocations() {
  return [
    {
      id: 'loc-vja',
      code: 'VJA',
      name: 'Vijayawada',
      badge: 'Main Godown',
      city: 'Vijayawada',
      address: 'MG Road, Vijayawada',
      phone: '+91 866 248 9100',
      email: 'vja@mandap.example',
      hours: '07:00 AM - 09:00 PM',
      timeZone: 'Asia/Kolkata',
      supportsPickup: true,
      supportsDelivery: true,
      active: true,
    },
    {
      id: 'loc-gnt',
      code: 'GNT',
      name: 'Guntur',
      badge: 'Branch',
      city: 'Guntur',
      address: 'Brodipet, Guntur',
      phone: '+91 863 224 4520',
      email: 'gnt@mandap.example',
      hours: '08:00 AM - 08:30 PM',
      timeZone: 'Asia/Kolkata',
      supportsPickup: true,
      supportsDelivery: true,
      active: true,
    },
    {
      id: 'loc-hyd',
      code: 'HYD',
      name: 'Hyderabad',
      badge: 'Branch',
      city: 'Hyderabad',
      address: 'Madhapur, Hyderabad',
      phone: '+91 40 2311 7890',
      email: 'hyd@mandap.example',
      hours: '07:30 AM - 09:30 PM',
      timeZone: 'Asia/Kolkata',
      supportsPickup: true,
      supportsDelivery: true,
      active: true,
    },
  ];
}

function makeValidBusiness(overrides = {}) {
  const locations = makeLocations();
  const categories = [
    {
      id: 'cat-chairs',
      code: 'CHR',
      name: 'Chairs',
      shortDesc: 'Event chairs',
      image: '/images/seating.webp',
      active: true,
    },
  ];
  const items = [
    {
      id: 'item-chair',
      code: 'CHR-01',
      categoryId: 'cat-chairs',
      name: 'Plastic Chair',
      shortDesc: 'Sturdy seating',
      description: 'Moulded chair',
      image: '/images/chair-plastic.webp',
      unit: 'pcs',
      dailyRate: 12,
      hourlyRate: 4,
      material: 'Moulded Plastic',
      active: true,
    },
  ];
  const inventory = locations.flatMap((l) =>
    items.map((i) => ({
      locationId: l.id,
      itemId: i.id,
      onHandQty: 100,
      maintenanceQty: 5,
      adminBlockQty: 5,
    }))
  );
  return {
    revision: 0,
    profile: makeValidProfile(),
    locations,
    categories,
    items,
    inventory,
    ...overrides,
  };
}

function makeValidBooking(overrides = {}) {
  return {
    locationId: 'loc-vja',
    rentalMode: 'FULL_DAY',
    fromDate: '2026-12-24',
    toDate: '2026-12-26',
    outboundMethod: 'PICKUP',
    returnMethod: 'CUSTOMER_RETURN',
    customerName: 'Ananya Reddy',
    customerPhone: '+91 98480 22341',
    customerEmail: 'ananya@example.test',
    items: [{ itemId: 'item-chair', quantity: 50 }],
    ...overrides,
  };
}

describe('validation: profileSchema', () => {
  it('accepts valid profile with SVG asset, HTTPS URL, and base64 webp/png/jpeg data URIs', () => {
    const res = profileSchema.safeParse(
      makeValidProfile({
        logo: 'data:image/webp;base64,UklGRh4AAABXRUJQ',
        aboutPhoto: 'https://cdn.example.com/tent-house/photo.jpg',
        gallery: [
          { image: '/images/carpet-rolls.svg', alt: 'Carpet rolls' },
          { image: 'data:image/png;base64,iVBORw0KGgo=', alt: 'PNG sample' },
          { image: 'data:image/jpeg;base64,/9j/4AAQ', alt: 'JPEG sample' },
          { image: 'https://images.example.com/mandap.webp', alt: 'HTTPS sample' },
        ],
      })
    );
    assert.equal(res.success, true);
  });

  it('rejects empty or whitespace-only name', () => {
    assert.equal(profileSchema.safeParse(makeValidProfile({ name: '' })).success, false);
    assert.equal(profileSchema.safeParse(makeValidProfile({ name: '   ' })).success, false);
  });

  it('rejects invalid email address', () => {
    assert.equal(profileSchema.safeParse(makeValidProfile({ email: 'not-an-email' })).success, false);
    assert.equal(profileSchema.safeParse(makeValidProfile({ email: '' })).success, false);
  });

  it('rejects empty gallery and empty steps, and enforces max 12', () => {
    assert.equal(profileSchema.safeParse(makeValidProfile({ gallery: [] })).success, false);
    assert.equal(profileSchema.safeParse(makeValidProfile({ steps: [] })).success, false);
    const tooManyGallery = Array.from({ length: 13 }, (_, i) => ({
      image: '/images/shamiana.webp',
      alt: `Photo ${i}`,
    }));
    assert.equal(profileSchema.safeParse(makeValidProfile({ gallery: tooManyGallery })).success, false);
    const tooManySteps = Array.from({ length: 13 }, (_, i) => ({
      title: `Step ${i}`,
      body: 'Details',
    }));
    assert.equal(profileSchema.safeParse(makeValidProfile({ steps: tooManySteps })).success, false);
  });

  it('rejects unsafe, insecure, unsupported, or oversized image URIs', () => {
    const badImages = [
      'javascript:alert(1)',
      'http://insecure.example/chair.jpg',
      'data:image/svg+xml;base64,PHN2Zz4=',
      'data:image/gif;base64,R0lGODlh',
      'data:image/webp;base64,' + 'A'.repeat(2_000_000),
      '/images/../.env',
      'ftp://example.com/a.png',
    ];
    for (const img of badImages) {
      const res = profileSchema.safeParse(makeValidProfile({ aboutPhoto: img }));
      assert.equal(res.success, false, `Expected image to be rejected: ${img.slice(0, 40)}`);
    }
  });

  it('rejects negative or fractional delivery and collection fees', () => {
    assert.equal(profileSchema.safeParse(makeValidProfile({ deliveryFee: -1 })).success, false);
    assert.equal(profileSchema.safeParse(makeValidProfile({ collectionFee: -50 })).success, false);
    assert.equal(profileSchema.safeParse(makeValidProfile({ deliveryFee: 100.5 })).success, false);
  });
});

describe('validation: locations', () => {
  it('rejects case-insensitive duplicate location codes', () => {
    const biz = makeValidBusiness();
    biz.locations[1].code = 'vja';
    assert.equal(businessSchema.safeParse(biz).success, false);
  });

  it('rejects location with neither pickup nor delivery enabled', () => {
    const biz = makeValidBusiness();
    biz.locations[0].supportsPickup = false;
    biz.locations[0].supportsDelivery = false;
    assert.equal(businessSchema.safeParse(biz).success, false);
  });

  it('accepts pickup-only and delivery-only locations', () => {
    const biz = makeValidBusiness();
    biz.locations[0].supportsPickup = true;
    biz.locations[0].supportsDelivery = false;
    biz.locations[1].supportsPickup = false;
    biz.locations[1].supportsDelivery = true;
    assert.equal(businessSchema.safeParse(biz).success, true);
  });

  it('rejects zero active locations', () => {
    const biz = makeValidBusiness();
    for (const loc of biz.locations) loc.active = false;
    assert.equal(businessSchema.safeParse(biz).success, false);
  });

  it('rejects missing required fields and invalid email in upsertLocationSchema', () => {
    const base = {
      code: 'VSK',
      name: 'Visakhapatnam',
      city: 'Visakhapatnam',
      phone: '+91 891 255 1234',
      email: 'vsk@mandap.example',
      hours: '08:00 AM - 08:00 PM',
      address: 'Beach Road, Vizag',
    };
    assert.equal(upsertLocationSchema.safeParse(base).success, true);
    assert.equal(upsertLocationSchema.safeParse({ ...base, city: '' }).success, false);
    assert.equal(upsertLocationSchema.safeParse({ ...base, email: 'bad' }).success, false);
    assert.equal(
      upsertLocationSchema.safeParse({ ...base, supportsPickup: false, supportsDelivery: false }).success,
      false
    );
  });
});

describe('validation: categories, items, and multi-entry matrices', () => {
  it('accepts 6 categories and 12 items across all units and 3 branches', () => {
    const units = ['pcs', 'sets', 'units', 'sqft'];
    const locations = makeLocations();
    const categories = Array.from({ length: 6 }, (_, i) => ({
      id: `cat-m-${i + 1}`,
      code: `CM${i + 1}`,
      name: `Category ${i + 1}`,
      shortDesc: `Desc ${i + 1}`,
      image: '/images/air-cooler.svg',
      active: true,
    }));
    const items = Array.from({ length: 12 }, (_, i) => ({
      id: `item-m-${i + 1}`,
      code: `IM-${String(i + 1).padStart(2, '0')}`,
      categoryId: categories[i % categories.length].id,
      name: `Item ${i + 1}`,
      shortDesc: `Short ${i + 1}`,
      description: `Detailed ${i + 1}`,
      image: '/images/carpet-rolls.svg',
      unit: units[i % units.length],
      dailyRate: 10 + i * 25,
      hourlyRate: 2 + i * 5,
      material: 'Steel',
      popular: i < 2,
      active: true,
    }));
    const inventory = locations.flatMap((l) =>
      items.map((item) => ({
        locationId: l.id,
        itemId: item.id,
        onHandQty: 50,
        maintenanceQty: 2,
        adminBlockQty: 3,
      }))
    );
    const res = businessSchema.safeParse(
      makeValidBusiness({ locations, categories, items, inventory })
    );
    assert.equal(res.success, true);
  });

  it('rejects duplicate category codes and duplicate item codes (case-insensitive)', () => {
    const biz = makeValidBusiness();
    biz.categories.push({
      id: 'cat-2',
      code: 'chr',
      name: 'Duplicate Code',
      shortDesc: '',
      image: '',
      active: true,
    });
    assert.equal(businessSchema.safeParse(biz).success, false);

    const biz2 = makeValidBusiness();
    biz2.items.push({
      ...biz2.items[0],
      id: 'item-2',
      code: 'chr-01',
    });
    for (const loc of biz2.locations) {
      biz2.inventory.push({
        locationId: loc.id,
        itemId: 'item-2',
        onHandQty: 10,
        maintenanceQty: 0,
        adminBlockQty: 0,
      });
    }
    assert.equal(businessSchema.safeParse(biz2).success, false);
  });

  it('rejects invalid unit, negative rates, floating-point rates, and non-existent categoryId', () => {
    const baseItem = {
      code: 'NEW-01',
      categoryId: 'cat-chairs',
      name: 'New Item',
      unit: 'pcs',
      dailyRate: 100,
      hourlyRate: 25,
    };
    assert.equal(upsertItemSchema.safeParse({ ...baseItem, unit: 'boxes' }).success, false);
    assert.equal(upsertItemSchema.safeParse({ ...baseItem, dailyRate: -1 }).success, false);
    assert.equal(upsertItemSchema.safeParse({ ...baseItem, hourlyRate: -1 }).success, false);
    assert.equal(upsertItemSchema.safeParse({ ...baseItem, dailyRate: 12.5 }).success, false);
    assert.equal(upsertItemSchema.safeParse({ ...baseItem, hourlyRate: 3.7 }).success, false);

    const biz = makeValidBusiness();
    biz.items[0].categoryId = 'cat-does-not-exist';
    assert.equal(businessSchema.safeParse(biz).success, false);
  });

  it('validates upsertCategorySchema and upsertItemSchema stockByLocation constraints', () => {
    assert.equal(
      upsertCategorySchema.safeParse({ id: 'cat_ok-1', code: 'DEC', name: 'Decor' }).success,
      true
    );
    assert.equal(
      upsertCategorySchema.safeParse({ id: 'bad id/1', code: 'DEC', name: 'Decor' }).success,
      false
    );
    assert.equal(
      upsertItemSchema.safeParse({
        code: 'DEC-01',
        categoryId: 'cat_ok-1',
        name: 'Brass Lamp',
        unit: 'sets',
        dailyRate: 200,
        hourlyRate: 50,
        stockByLocation: {
          'loc-vja': 12,
          'loc-gnt': { onHandQty: 10, maintenanceQty: 2, adminBlockQty: 8 },
        },
      }).success,
      true
    );
    assert.equal(
      upsertItemSchema.safeParse({
        code: 'DEC-02',
        categoryId: 'cat_ok-1',
        name: 'Brass Lamp 2',
        unit: 'sets',
        dailyRate: 200,
        hourlyRate: 50,
        stockByLocation: {
          'loc-vja': { onHandQty: 10, maintenanceQty: 6, adminBlockQty: 5 },
        },
      }).success,
      false
    );
  });
});

describe('validation: inventory matrix and adjustments', () => {
  it('rejects missing branch x item cell', () => {
    const biz = makeValidBusiness();
    biz.inventory.pop();
    assert.equal(businessSchema.safeParse(biz).success, false);
  });

  it('rejects extra duplicate cell (both length+1 and swap-duplicate)', () => {
    const biz1 = makeValidBusiness();
    biz1.inventory.push({ ...biz1.inventory[0] });
    assert.equal(businessSchema.safeParse(biz1).success, false);

    const biz2 = makeValidBusiness();
    biz2.inventory[2] = { ...biz2.inventory[0] };
    assert.equal(businessSchema.safeParse(biz2).success, false);
  });

  it('rejects negative inventory quantities and maintenance + adminBlock > onHand', () => {
    for (const field of ['onHandQty', 'maintenanceQty', 'adminBlockQty']) {
      const biz = makeValidBusiness();
      biz.inventory[0][field] = -1;
      assert.equal(businessSchema.safeParse(biz).success, false);
    }

    const overflow = makeValidBusiness();
    overflow.inventory[0].onHandQty = 10;
    overflow.inventory[0].maintenanceQty = 6;
    overflow.inventory[0].adminBlockQty = 5;
    assert.equal(businessSchema.safeParse(overflow).success, false);

    const exactBoundary = makeValidBusiness();
    exactBoundary.inventory[0].onHandQty = 10;
    exactBoundary.inventory[0].maintenanceQty = 6;
    exactBoundary.inventory[0].adminBlockQty = 4;
    assert.equal(businessSchema.safeParse(exactBoundary).success, true);
  });

  it('validates inventoryAdjustSchema and applyInventoryAdjustment math', () => {
    assert.equal(
      inventoryAdjustSchema.safeParse({
        locationId: 'loc-vja',
        itemId: 'item-chair',
        reason: 'Nothing specified',
      }).success,
      false
    );
    assert.equal(
      inventoryAdjustSchema.safeParse({
        locationId: 'loc-vja',
        itemId: 'item-chair',
        onHandQty: 50,
        onHandDelta: 10,
        reason: 'Ambiguous',
      }).success,
      false
    );

    const parsed = inventoryAdjustSchema.parse({
      locationId: 'loc-vja',
      itemId: 'item-chair',
      onHandDelta: -5,
      maintenanceDelta: 2,
      reason: 'Damaged return count',
    });
    const ok = applyInventoryAdjustment(
      { onHandQty: 20, maintenanceQty: 2, adminBlockQty: 3 },
      parsed
    );
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.deepEqual(ok.next, { onHandQty: 15, maintenanceQty: 4, adminBlockQty: 3 });
      assert.deepEqual(ok.deltas, { onHandDelta: -5, maintenanceDelta: 2, adminBlockDelta: 0 });
    }

    const neg = applyInventoryAdjustment(
      { onHandQty: 3, maintenanceQty: 0, adminBlockQty: 0 },
      inventoryAdjustSchema.parse({
        locationId: 'loc-vja',
        itemId: 'item-chair',
        onHandDelta: -4,
        reason: 'Shrinkage',
      })
    );
    assert.equal(neg.ok, false);

    const over = applyInventoryAdjustment(
      { onHandQty: 10, maintenanceQty: 4, adminBlockQty: 4 },
      inventoryAdjustSchema.parse({
        locationId: 'loc-vja',
        itemId: 'item-chair',
        maintenanceDelta: 3,
        reason: 'More repairs',
      })
    );
    assert.equal(over.ok, false);
  });
});

describe('validation: bookings and availabilityCheckSchema', () => {
  it('accepts valid PICKUP booking without deliveryAddress', () => {
    const res = createBookingSchema.safeParse(makeValidBooking({ deliveryAddress: undefined }));
    assert.equal(res.success, true);
  });

  it('accepts single-day FULL_DAY booking (fromDate === toDate)', () => {
    const res = createBookingSchema.safeParse(
      makeValidBooking({ fromDate: '2026-12-24', toDate: '2026-12-24' })
    );
    assert.equal(res.success, true);
  });

  it('rejects empty items and duplicate itemId', () => {
    assert.equal(createBookingSchema.safeParse(makeValidBooking({ items: [] })).success, false);
    assert.equal(
      createBookingSchema.safeParse(
        makeValidBooking({
          items: [
            { itemId: 'item-chair', quantity: 10 },
            { itemId: 'item-chair', quantity: 5 },
          ],
        })
      ).success,
      false
    );
  });

  it('rejects non-positive or fractional quantities', () => {
    for (const qty of [0, -5, 1.5]) {
      const res = createBookingSchema.safeParse(
        makeValidBooking({ items: [{ itemId: 'item-chair', quantity: qty }] })
      );
      assert.equal(res.success, false, `Expected qty ${qty} to fail`);
    }
  });

  it('rejects end <= start for TIMED and end < start for FULL_DAY, plus invalid dates', () => {
    assert.equal(
      createBookingSchema.safeParse(
        makeValidBooking({ fromDate: '2026-12-26', toDate: '2026-12-24' })
      ).success,
      false
    );
    assert.equal(
      createBookingSchema.safeParse(
        makeValidBooking({
          rentalMode: 'TIMED',
          fromDate: '2026-12-24',
          fromTime: '14:00',
          toDate: '2026-12-24',
          toTime: '14:00',
        })
      ).success,
      false
    );
    assert.equal(
      createBookingSchema.safeParse(
        makeValidBooking({
          rentalMode: 'TIMED',
          fromDate: '2026-12-24',
          fromTime: '16:00',
          toDate: '2026-12-24',
          toTime: '12:00',
        })
      ).success,
      false
    );
    assert.equal(
      createBookingSchema.safeParse(
        makeValidBooking({ fromDate: '2026-02-30', toDate: '2026-03-01' })
      ).success,
      false
    );
    assert.equal(
      createBookingSchema.safeParse(
        makeValidBooking({ fromDate: undefined, toDate: undefined })
      ).success,
      false
    );
  });

  it('requires deliveryAddress when outboundMethod is DELIVERY', () => {
    assert.equal(
      createBookingSchema.safeParse(
        makeValidBooking({ outboundMethod: 'DELIVERY', deliveryAddress: undefined })
      ).success,
      false
    );
    assert.equal(
      createBookingSchema.safeParse(
        makeValidBooking({ outboundMethod: 'DELIVERY', deliveryAddress: '   ' })
      ).success,
      false
    );
    assert.equal(
      createBookingSchema.safeParse(
        makeValidBooking({ outboundMethod: 'DELIVERY', deliveryAddress: 'Kanuru, Vijayawada' })
      ).success,
      true
    );
  });

  it('validates phone numbers, email, and enum fields', () => {
    for (const badPhone of ['123', 'abcdefghij', '98480<script>', '123456789012345678']) {
      assert.equal(
        createBookingSchema.safeParse(makeValidBooking({ customerPhone: badPhone })).success,
        false,
        `Expected phone ${badPhone} to fail`
      );
    }
    for (const goodPhone of ['9848022341', '+91 98480 22341', '(0866) 248-9100']) {
      assert.equal(
        createBookingSchema.safeParse(makeValidBooking({ customerPhone: goodPhone })).success,
        true,
        `Expected phone ${goodPhone} to pass`
      );
    }
    assert.equal(
      createBookingSchema.safeParse(makeValidBooking({ customerEmail: 'bad-email' })).success,
      false
    );
    assert.equal(
      createBookingSchema.safeParse(makeValidBooking({ customerEmail: '' })).success,
      true
    );
    assert.equal(
      createBookingSchema.safeParse(makeValidBooking({ rentalMode: 'WEEKLY' })).success,
      false
    );
    assert.equal(
      createBookingSchema.safeParse(makeValidBooking({ outboundMethod: 'COURIER' })).success,
      false
    );
    assert.equal(
      createBookingSchema.safeParse(makeValidBooking({ returnMethod: 'MAIL' })).success,
      false
    );
  });

  it('validates availabilityCheckSchema with ISO window and rejects duplicate items', () => {
    assert.equal(
      availabilityCheckSchema.safeParse({
        locationId: 'loc-vja',
        rentalMode: 'TIMED',
        startAt: '2026-12-25T10:00:00+05:30',
        endAt: '2026-12-25T14:00:00+05:30',
        items: [{ itemId: 'item-chair', quantity: 20 }],
      }).success,
      true
    );
    assert.equal(
      availabilityCheckSchema.safeParse({
        locationId: 'loc-vja',
        rentalMode: 'TIMED',
        startAt: '2026-12-25T14:00:00+05:30',
        endAt: '2026-12-25T10:00:00+05:30',
        items: [{ itemId: 'item-chair', quantity: 20 }],
      }).success,
      false
    );
    assert.equal(
      availabilityCheckSchema.safeParse({
        locationId: 'loc-vja',
        rentalMode: 'FULL_DAY',
        fromDate: '2026-12-25',
        toDate: '2026-12-26',
        items: [
          { itemId: 'item-chair', quantity: 10 },
          { itemId: 'item-chair', quantity: 20 },
        ],
      }).success,
      false
    );
  });
});

describe('validation: transfers and maintenance', () => {
  it('rejects same source/destination branch and qty <= 0 in inventoryTransferSchema', () => {
    const base = {
      fromLocationId: 'loc-vja',
      toLocationId: 'loc-gnt',
      itemId: 'item-chair',
      quantity: 20,
      reason: 'Festival demand at Guntur',
    };
    assert.equal(inventoryTransferSchema.safeParse(base).success, true);
    assert.equal(
      inventoryTransferSchema.safeParse({ ...base, toLocationId: 'loc-vja' }).success,
      false
    );
    for (const qty of [0, -10, 2.5]) {
      assert.equal(
        inventoryTransferSchema.safeParse({ ...base, quantity: qty }).success,
        false
      );
    }
    assert.equal(inventoryTransferSchema.safeParse({ ...base, reason: '  ' }).success, false);
  });

  it('rejects qty <= 0 and unknown issueType in maintenance schemas', () => {
    const base = {
      locationId: 'loc-vja',
      itemId: 'item-chair',
      quantity: 4,
      issueType: 'FRAME_DAMAGE',
      description: 'Cracked rear legs',
      reportedBy: 'Ops Staff',
      expectedCompletion: '2026-12-30',
    };
    for (const issueType of ['FRAME_DAMAGE', 'FABRIC_STAIN', 'CLEANING', 'MISSING_PART']) {
      assert.equal(createMaintenanceSchema.safeParse({ ...base, issueType }).success, true);
    }
    assert.equal(
      createMaintenanceSchema.safeParse({ ...base, issueType: 'RUST' }).success,
      false
    );
    for (const qty of [0, -2, 1.2]) {
      assert.equal(createMaintenanceSchema.safeParse({ ...base, quantity: qty }).success, false);
    }
    assert.equal(updateMaintenanceStatusSchema.safeParse({ status: 'OPEN' }).success, true);
    assert.equal(updateMaintenanceStatusSchema.safeParse({ status: 'IN_REPAIR' }).success, true);
    assert.equal(
      updateMaintenanceStatusSchema.safeParse({ status: 'COMPLETED', releaseBlock: true }).success,
      true
    );
    assert.equal(updateMaintenanceStatusSchema.safeParse({ status: 'CLOSED' }).success, false);
  });
});

describe('validation: booking transitions & state machine matrix', () => {
  it('requires reason for reject and revise, and restricts items payload to revise', () => {
    assert.equal(bookingTransitionSchema.safeParse({ action: 'reject' }).success, false);
    assert.equal(bookingTransitionSchema.safeParse({ action: 'reject', reason: '  ' }).success, false);
    assert.equal(
      bookingTransitionSchema.safeParse({ action: 'reject', reason: 'Out of stock' }).success,
      true
    );
    assert.equal(bookingTransitionSchema.safeParse({ action: 'revise' }).success, false);
    assert.equal(
      bookingTransitionSchema.safeParse({
        action: 'revise',
        reason: 'Reduced chair count',
        items: [{ itemId: 'item-chair', quantity: 20 }],
      }).success,
      true
    );
    assert.equal(
      bookingTransitionSchema.safeParse({
        action: 'revise',
        reason: 'Dup items',
        items: [
          { itemId: 'item-chair', quantity: 10 },
          { itemId: 'item-chair', quantity: 20 },
        ],
      }).success,
      false
    );
    assert.equal(
      bookingTransitionSchema.safeParse({
        action: 'approve',
        items: [{ itemId: 'item-chair', quantity: 10 }],
      }).success,
      false
    );
    assert.equal(bookingTransitionSchema.safeParse({ action: 'delete' }).success, false);
  });

  it('matches ALLOWED_BOOKING_TRANSITIONS exhaustively for every status and action', () => {
    for (const action of BOOKING_ACTIONS) {
      const spec = ALLOWED_BOOKING_TRANSITIONS[action];
      for (const status of BOOKING_STATUSES) {
        const expected = spec.from.includes(status);
        assert.equal(
          canTransitionBooking(status, action),
          expected,
          `Transition ${status} --${action}--> should be ${expected}`
        );
        const found = getTransitionSpec(status, action);
        assert.equal(found ? found.to : null, expected ? spec.to : null);
      }
    }
  });

  it('rejects disallowed jumps and unknown actions', () => {
    assert.equal(canTransitionBooking('REJECTED', 'approve'), false);
    assert.equal(canTransitionBooking('COMPLETED', 'approve'), false);
    assert.equal(canTransitionBooking('COMPLETED', 'cancel'), false);
    assert.equal(canTransitionBooking('PENDING_APPROVAL', 'complete'), false);
    assert.equal(canTransitionBooking('PENDING_APPROVAL', 'confirm'), false);
    assert.equal(canTransitionBooking('PENDING_APPROVAL', 'handover'), false);
    assert.equal(canTransitionBooking('APPROVED', 'handover'), false);
    assert.equal(canTransitionBooking('CONFIRMED', 'complete'), false);
    assert.equal(canTransitionBooking('CANCELLED', 'confirm'), false);
    assert.equal(canTransitionBooking('EXPIRED', 'approve'), false);
    assert.equal(canTransitionBooking('IN_PROGRESS', 'cancel'), false);
    assert.equal(canTransitionBooking('PENDING_APPROVAL', 'nonexistent'), false);
  });
});
