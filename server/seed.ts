import { pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import { hashPassword } from './auth.ts';
import { closePool, hasDatabase, withTransaction } from './db.ts';

if (process.env.ADMIN_SEED_EMAIL === undefined || process.env.ADMIN_SEED_PASSWORD === undefined) {
  dotenv.config({ quiet: true });
}

// Self-contained seed data aligned with businessServer.ts defaults.profile and
// src/data/mockData.ts so `node server/seed.ts` runs directly under Node 26
// without extensionless src/ imports.

const DEFAULT_PROFILE = {
  name: 'Mandap & More',
  tagline: 'Tent House Rentals',
  logo: '',
  email: 'hello@mandapandmore.example',
  phone: '+91 866 248 9100',
  intro: 'Tent house rentals',
  heroTitle: 'Rent equipment',
  heroAccent: 'for any function.',
  heroBody: 'Choose shamianas, chairs, tables, lights and cooking vessels. Rent by the hour or by the day.',
  gallery: [
    { image: '/images/shamiana.webp', alt: 'Rows of chairs and folding tables under a striped shamiana' },
    { image: '/images/mandapam.webp', alt: 'Flower-decorated mandapam at the end of an aisle lined with chairs' },
    { image: '/images/aisle-seating.webp', alt: 'Covered chairs with navy sashes set in rows on a lawn' },
  ],
  aboutTitle: 'From a few chairs to a full shamiana',
  aboutBody:
    'Need extra seating for a housewarming, tables for a community lunch or a stage for a school programme? Rent just the items you need, in the quantities you need. Choose your nearest branch to check rates and availability.',
  aboutPhoto: '/images/seating.webp',
  footer:
    'Chairs, tables, shamianas, cooking vessels and lighting for family functions, meetings, school programmes and community events.',
  deliveryNote: 'Collect your rentals at the branch or request delivery to your venue.',
  estimateNote: 'Item rental estimate only. Delivery and collection charges (if needed) are confirmed separately by the branch based on distance.',
  approvalNote: 'All bookings require branch approval prior to confirmation.',
  deliveryFee: 0,
  collectionFee: 0,
  steps: [
    { title: 'Choose your branch and dates', body: 'Rent by the day or by the hour. Full-day rentals include the end date.' },
    { title: 'Build your rental list', body: 'Add the quantities you need and check the estimate for your dates.' },
    { title: 'Arrange pickup or delivery', body: 'Choose from the services available at your branch and tell us how you’ll return the items.' },
    { title: 'Wait for branch approval', body: 'The team reviews your request and confirms availability or proposes changes.' },
  ],
};

const SEED_LOCATIONS = [
  {
    id: 'loc-vja',
    code: 'VJA',
    name: 'Vijayawada',
    badge: 'Main Godown',
    address: '40-1-125, MG Road, Near Benz Circle, Vijayawada, AP 520010',
    city: 'Vijayawada',
    phone: '+91 866 248 9100',
    email: 'vijayawada@mandapandmore.example',
    hours: 'Mon – Sun · 07:00 AM – 09:00 PM',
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
    address: '12/4, Brodipet Main Road, Opposite Town Hall, Guntur, AP 522002',
    city: 'Guntur',
    phone: '+91 863 224 4520',
    email: 'guntur@mandapandmore.example',
    hours: 'Mon – Sun · 08:00 AM – 08:30 PM',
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
    address: 'Plot 28, Madhapur Main Road, Jubilee Enclave, Hyderabad, TS 500081',
    city: 'Hyderabad',
    phone: '+91 40 2311 7890',
    email: 'hyderabad@mandapandmore.example',
    hours: 'Mon – Sun · 07:30 AM – 09:30 PM',
    timeZone: 'Asia/Kolkata',
    supportsPickup: true,
    supportsDelivery: true,
    active: true,
  },
];

const SEED_CATEGORIES = [
  { id: 'cat-tents', code: 'TNT', name: 'Tent & Shamiana', shortDesc: 'Waterproof shamianas, side curtains & green mats.', image: '/images/shamiana.webp', active: true },
  { id: 'cat-chairs', code: 'CHR', name: 'Chairs & Seating', shortDesc: 'Plastic, VIP cushion & banquet function chairs.', image: '/images/seating.webp', active: true },
  { id: 'cat-tables', code: 'TBL', name: 'Tables & Dining', shortDesc: 'Buffet counters, round tables & dining benches.', image: '/images/dining.webp', active: true },
  { id: 'cat-catering', code: 'CTR', name: 'Cooking & Serving', shortDesc: 'Biryani degchis, steel plates & gas burner stoves.', image: '/images/vessels.webp', active: true },
  { id: 'cat-lighting', code: 'LGT', name: 'Lights, Coolers & Power', shortDesc: 'LED serial lights, air coolers & diesel generators.', image: '/images/cat-lighting.jpg', active: true },
  { id: 'cat-stage', code: 'STG', name: 'Stage Equipment', shortDesc: 'Stage platforms, sofa sets and mandapam frames.', image: '/images/platform.webp', active: true },
];

const SEED_ITEMS = [
  {
    id: 'item-shamiana', popular: true, code: 'TNT-01', categoryId: 'cat-tents', name: 'Waterproof Shamiana',
    shortDesc: 'Tarpaulin / cloth roof pandal for outdoor functions.',
    description: 'Waterproof shamiana with a cloth ceiling and bamboo or iron supports for outdoor gatherings.',
    image: '/images/shamiana.webp', unit: 'sqft', dailyRate: 12, hourlyRate: 3, material: 'Waterproof Tarpaulin & Iron Pipe', active: true,
  },
  {
    id: 'item-side-curtain', popular: false, code: 'TNT-02', categoryId: 'cat-tents', name: 'Side Curtains & Jhalar',
    shortDesc: 'Decorative pandal sidewalls & scalloped ceiling cloth.',
    description: 'Freshly washed white, cream, and festive colour side curtains with jhalar border to finish shamiana walls neatly.',
    image: '/images/cat-tents.jpg', unit: 'pcs', dailyRate: 60, hourlyRate: 15, material: 'Heavy Satin / Cotton Blend', active: true,
  },
  {
    id: 'item-green-mat', popular: false, code: 'TNT-03', categoryId: 'cat-tents', name: 'Green Mat / Red Carpet',
    shortDesc: 'Roll flooring for indoor halls and outdoor tents.',
    description: 'Clean green artificial grass mat or bright red runner carpet rolls for guest seating areas and stage walkways.',
    image: '/images/carpet-rolls.svg', unit: 'sqft', dailyRate: 4, hourlyRate: 1, material: 'Woven Synthetic Mat', active: true,
  },
  {
    id: 'item-plastic-chair', popular: true, code: 'CHR-01', categoryId: 'cat-chairs', name: 'Plastic Chair',
    shortDesc: 'Sturdy white/brown event seating for large crowds.',
    description: 'Heavy-duty moulded plastic chairs for meetings, outdoor functions and group meals.',
    image: '/images/chair-plastic.webp', unit: 'pcs', dailyRate: 12, hourlyRate: 4, material: 'Moulded Plastic', active: true,
  },
  {
    id: 'item-vip-chair', popular: false, code: 'CHR-02', categoryId: 'cat-chairs', name: 'VIP Armchair',
    shortDesc: 'Wide comfortable seating for elders & guests.',
    description: 'Wide armrests and a supportive backrest for long programmes and meetings.',
    image: '/images/chair-premium.webp', unit: 'pcs', dailyRate: 30, hourlyRate: 10, material: 'Textured Resin / Cushion', active: true,
  },
  {
    id: 'item-banquet-chair', popular: false, code: 'CHR-03', categoryId: 'cat-chairs', name: 'Banquet Chair',
    shortDesc: 'Gold-finish frame with a cushioned seat.',
    description: 'Steel banquet chair with a polished gold finish and a padded velvet seat.',
    image: '/images/chair-banquet.webp', unit: 'pcs', dailyRate: 45, hourlyRate: 15, material: 'Steel Frame & Velvet', active: true,
  },
  {
    id: 'item-buffet-table', popular: false, code: 'TBL-01', categoryId: 'cat-tables', name: 'Buffet Counter Table',
    shortDesc: 'Long 8 ft catering table with clean cloth frill.',
    description: 'Sturdy rectangular iron folding table fitted with fresh white cloth and pleated frill skirting for food counters.',
    image: '/images/cat-catering.jpg', unit: 'units', dailyRate: 250, hourlyRate: 70, material: 'Iron Frame & Cloth Frill', active: true,
  },
  {
    id: 'item-round-table', popular: false, code: 'TBL-02', categoryId: 'cat-tables', name: 'Round Table with Cloth',
    shortDesc: 'Seats 6–8 guests for dining or discussions.',
    description: 'Foldable round banquet table dressed in clean floor-length tablecloth for comfortable group dining.',
    image: '/images/cat-tables.jpg', unit: 'units', dailyRate: 320, hourlyRate: 90, material: 'Wood Top, Steel & Linen', active: true,
  },
  {
    id: 'item-dining-bench', popular: true, code: 'TBL-03', categoryId: 'cat-tables', name: 'Dining Table & Bench',
    shortDesc: 'Traditional bhojanam table set for leaf dining.',
    description: 'Steel dining table with two long benches for group meals at schools, offices and community halls.',
    image: '/images/dining.webp', unit: 'sets', dailyRate: 180, hourlyRate: 50, material: 'Heavy Gauge Steel', active: true,
  },
  {
    id: 'item-biryani-degchi', popular: true, code: 'CTR-01', categoryId: 'cat-catering', name: 'Biryani Degchi & Big Vessels',
    shortDesc: 'Heavy aluminum/steel cooking pots with lids.',
    description: 'Sanitized large-capacity biryani degchis, sambar vessels, and serving ladles suited for 100 to 500+ guest feasts.',
    image: '/images/vessels.webp', unit: 'sets', dailyRate: 450, hourlyRate: 120, material: 'Heavy Aluminum / Stainless Steel', active: true,
  },
  {
    id: 'item-steel-plates', popular: false, code: 'CTR-02', categoryId: 'cat-catering', name: 'Steel Plates & Glasses Set',
    shortDesc: 'Set of 50 dining plates, glasses & serving spoons.',
    description: 'Clean stainless steel compartment plates, water tumblers, and serving spoons bundled in convenient sets of 50.',
    image: '/images/plates.webp', unit: 'sets', dailyRate: 280, hourlyRate: 80, material: 'Stainless Steel', active: true,
  },
  {
    id: 'item-gas-burner', popular: false, code: 'CTR-03', categoryId: 'cat-catering', name: 'Commercial Gas Burner Stove',
    shortDesc: 'High-pressure bhatti stove for bulk cooking.',
    description: 'Sturdy single/double high-flame iron burner stand built for large cooking vessels and fast bulk cooking.',
    image: '/images/gas-burner.svg', unit: 'units', dailyRate: 300, hourlyRate: 80, material: 'Cast Iron & Steel', active: true,
  },
  {
    id: 'item-serial-lights', popular: false, code: 'LGT-01', categoryId: 'cat-lighting', name: 'LED Serial & Focus Lights',
    shortDesc: 'Festive house serial sets & bright LED floodlights.',
    description: 'Bright warm-white/multicolour LED serial rice lights bundled with heavy focus floodlights for pandals and home exteriors.',
    image: '/images/cat-lighting.jpg', unit: 'sets', dailyRate: 650, hourlyRate: 180, material: 'Weatherproof LED', active: true,
  },
  {
    id: 'item-air-cooler', popular: false, code: 'LGT-02', categoryId: 'cat-lighting', name: 'Desert Air Cooler / Pedestal Fan',
    shortDesc: 'High-airflow cooling for summer tents & halls.',
    description: 'Commercial jumbo desert cooler or heavy pedestal fan to keep outdoor shamianas and dining areas cool in AP/TS heat.',
    image: '/images/air-cooler.svg', unit: 'units', dailyRate: 550, hourlyRate: 140, material: 'Heavy Metal Body', active: true,
  },
  {
    id: 'item-generator', popular: false, code: 'LGT-03', categoryId: 'cat-lighting', name: 'Silent Diesel Generator',
    shortDesc: 'Uninterrupted backup power for lights & sound.',
    description: 'Reliable silent canopy diesel generator (15–25 kVA) to power lights, coolers, fans, and audio without interruption.',
    image: '/images/generator.svg', unit: 'units', dailyRate: 3500, hourlyRate: 650, material: 'Acoustic Canopy Genset', active: true,
  },
  {
    id: 'item-mandapam', popular: false, code: 'STG-01', categoryId: 'cat-stage', name: 'Pelli Mandapam Frame',
    shortDesc: 'Traditional wedding mandapam structure with drapes.',
    description: 'Mandapam frame with carved pillars, iron trusses and fabric drapes.',
    image: '/images/mandapam-frame.webp', unit: 'units', dailyRate: 6500, hourlyRate: 1200, material: 'Iron Truss & Silk Drapes', active: true,
  },
  {
    id: 'item-wedding-sofa', popular: false, code: 'STG-02', categoryId: 'cat-stage', name: 'Stage Sofa Set',
    shortDesc: 'Royal carved 3-seater stage sofa with 2 side chairs.',
    description: 'Cream-and-gold velvet stage sofa with two matching side chairs.',
    image: '/images/stage-sofa.svg', unit: 'sets', dailyRate: 2200, hourlyRate: 500, material: 'Carved Frame & Velvet', active: true,
  },
  {
    id: 'item-stage-platform', popular: false, code: 'STG-03', categoryId: 'cat-stage', name: 'Stage Platform',
    shortDesc: 'Modular wooden/iron stage raised 2.5 ft with carpet.',
    description: 'Solid interlocking stage platform sheets covered with red carpet and side skirting for speeches, school functions and cultural programmes.',
    image: '/images/platform.webp', unit: 'sqft', dailyRate: 25, hourlyRate: 6, material: 'Ply Deck & Steel Frame', active: true,
  },
];

const SEED_INVENTORY = SEED_ITEMS.flatMap((item) => {
  const baseQty =
    item.unit === 'sqft'
      ? 3000
      : item.unit === 'pcs'
      ? 150
      : item.unit === 'sets'
      ? 25
      : 16;

  return [
    {
      locationId: 'loc-vja',
      itemId: item.id,
      onHandQty: baseQty,
      maintenanceQty: item.unit === 'sqft' ? 100 : item.id === 'item-plastic-chair' ? 8 : 1,
      adminBlockQty: item.id === 'item-vip-chair' ? 4 : 0,
    },
    {
      locationId: 'loc-gnt',
      itemId: item.id,
      onHandQty: Math.round(baseQty * 0.75),
      maintenanceQty: 0,
      adminBlockQty: 0,
    },
    {
      locationId: 'loc-hyd',
      itemId: item.id,
      onHandQty: Math.round(baseQty * 1.4),
      maintenanceQty: item.unit === 'sqft' ? 150 : 2,
      adminBlockQty: item.id === 'item-banquet-chair' ? 6 : 0,
    },
  ];
});

const SEED_BOOKINGS = [
  {
    id: 'bk-1041',
    bookingNumber: 'MM-2026-1041',
    customerName: 'Ananya Reddy',
    customerEmail: 'ananya.reddy@example.test',
    customerPhone: '+91 98480 22341',
    locationId: 'loc-vja',
    rentalMode: 'FULL_DAY',
    startAt: '2026-12-24T00:00:00+05:30',
    endAt: '2026-12-27T00:00:00+05:30',
    displayFrom: '24 Dec 2026',
    displayTo: '26 Dec 2026',
    status: 'PENDING_APPROVAL',
    paymentStatus: 'NOT_DUE',
    fulfilmentStatus: 'NOT_READY',
    outboundMethod: 'DELIVERY',
    returnMethod: 'SHOP_COLLECTION',
    deliveryAddress: 'Sri Lakshmi Kalyana Mandapam, Kanuru, Vijayawada',
    items: [
      { itemId: 'item-shamiana', quantity: 1200, unitRateSnapshot: 12, lineTotalSnapshot: 43200 },
      { itemId: 'item-banquet-chair', quantity: 60, unitRateSnapshot: 45, lineTotalSnapshot: 8100 },
      { itemId: 'item-mandapam', quantity: 1, unitRateSnapshot: 6500, lineTotalSnapshot: 19500 },
    ],
    subtotal: 70800,
    deliveryFee: 2500,
    estimatedTotal: 73300,
    approvalDueAt: '23 Dec 2026, 02:00 PM',
    customerNote: 'Please complete shamiana & mandapam setup by 6:00 AM before muhurtham.',
    adminNote: null,
    revisedReason: null,
    rejectReason: null,
    createdAt: '2026-12-22T16:15:00+05:30',
    history: [
      {
        id: 't1',
        fromStatus: null,
        toStatus: 'PENDING_APPROVAL',
        label: 'Booking request submitted',
        actor: 'Ananya Reddy',
        note: 'Temporary multi-item hold created pending branch approval.',
        createdAt: '2026-12-22T16:15:00+05:30',
      },
    ],
  },
  {
    id: 'bk-1039',
    bookingNumber: 'MM-2026-1039',
    customerName: 'Karthik Varma',
    customerEmail: 'karthik.v@example.test',
    customerPhone: '+91 90001 55210',
    locationId: 'loc-vja',
    rentalMode: 'TIMED',
    startAt: '2026-12-25T10:00:00+05:30',
    endAt: '2026-12-25T18:00:00+05:30',
    displayFrom: '25 Dec 2026, 10:00 AM',
    displayTo: '25 Dec 2026, 06:00 PM',
    status: 'AWAITING_CUSTOMER_ACCEPTANCE',
    paymentStatus: 'NOT_DUE',
    fulfilmentStatus: 'NOT_READY',
    outboundMethod: 'PICKUP',
    returnMethod: 'CUSTOMER_RETURN',
    deliveryAddress: null,
    items: [
      { itemId: 'item-biryani-degchi', quantity: 6, unitRateSnapshot: 120, lineTotalSnapshot: 5760 },
      { itemId: 'item-air-cooler', quantity: 4, unitRateSnapshot: 140, lineTotalSnapshot: 4480 },
    ],
    subtotal: 10240,
    deliveryFee: 0,
    estimatedTotal: 10240,
    approvalDueAt: null,
    customerNote: null,
    adminNote: null,
    revisedReason: 'Adjusted Air Coolers from 6 to 4 based on afternoon turnaround stock at Vijayawada godown.',
    rejectReason: null,
    createdAt: '2026-12-21T11:20:00+05:30',
    history: [
      {
        id: 't2',
        fromStatus: null,
        toStatus: 'PENDING_APPROVAL',
        label: 'Booking request submitted',
        actor: 'Karthik Varma',
        note: null,
        createdAt: '2026-12-21T11:20:00+05:30',
      },
      {
        id: 't3',
        fromStatus: 'PENDING_APPROVAL',
        toStatus: 'AWAITING_CUSTOMER_ACCEPTANCE',
        label: 'Revised offer sent by admin',
        actor: 'Vijayawada Manager',
        note: 'Air Coolers adjusted from 6 to 4 units.',
        createdAt: '2026-12-21T14:45:00+05:30',
      },
    ],
  },
  {
    id: 'bk-1034',
    bookingNumber: 'MM-2026-1034',
    customerName: 'Priya Nair',
    customerEmail: 'priya.nair@example.test',
    customerPhone: '+91 94401 77822',
    locationId: 'loc-vja',
    rentalMode: 'FULL_DAY',
    startAt: '2026-12-24T00:00:00+05:30',
    endAt: '2026-12-26T00:00:00+05:30',
    displayFrom: '24 Dec 2026',
    displayTo: '25 Dec 2026',
    status: 'CONFIRMED',
    paymentStatus: 'PAID',
    fulfilmentStatus: 'PREPARING',
    outboundMethod: 'DELIVERY',
    returnMethod: 'CUSTOMER_RETURN',
    deliveryAddress: 'Greenwood Function Hall, Auto Nagar, Vijayawada',
    items: [
      { itemId: 'item-wedding-sofa', quantity: 1, unitRateSnapshot: 2200, lineTotalSnapshot: 4400 },
      { itemId: 'item-serial-lights', quantity: 4, unitRateSnapshot: 650, lineTotalSnapshot: 5200 },
    ],
    subtotal: 9600,
    deliveryFee: 1200,
    estimatedTotal: 10800,
    approvalDueAt: null,
    customerNote: null,
    adminNote: null,
    revisedReason: null,
    rejectReason: null,
    createdAt: '2026-12-19T09:05:00+05:30',
    history: [
      {
        id: 't4',
        fromStatus: null,
        toStatus: 'PENDING_APPROVAL',
        label: 'Booking request submitted',
        actor: 'Priya Nair',
        note: null,
        createdAt: '2026-12-19T09:05:00+05:30',
      },
      {
        id: 't5',
        fromStatus: 'PENDING_APPROVAL',
        toStatus: 'APPROVED',
        label: 'Approved by admin',
        actor: 'Vijayawada Manager',
        note: null,
        createdAt: '2026-12-19T10:12:00+05:30',
      },
      {
        id: 't6',
        fromStatus: 'APPROVED',
        toStatus: 'CONFIRMED',
        label: 'Payment recorded & confirmed',
        actor: 'System',
        note: null,
        createdAt: '2026-12-19T11:30:00+05:30',
      },
    ],
  },
  {
    id: 'bk-1028',
    bookingNumber: 'MM-2026-1028',
    customerName: 'Rohan Kulkarni',
    customerEmail: 'rohan.k@example.test',
    customerPhone: '+91 98661 33490',
    locationId: 'loc-gnt',
    rentalMode: 'FULL_DAY',
    startAt: '2026-12-26T00:00:00+05:30',
    endAt: '2026-12-28T00:00:00+05:30',
    displayFrom: '26 Dec 2026',
    displayTo: '27 Dec 2026',
    status: 'PENDING_APPROVAL',
    paymentStatus: 'NOT_DUE',
    fulfilmentStatus: 'NOT_READY',
    outboundMethod: 'DELIVERY',
    returnMethod: 'SHOP_COLLECTION',
    deliveryAddress: 'SVK Gardens, Lakshmipuram, Guntur',
    items: [
      { itemId: 'item-generator', quantity: 1, unitRateSnapshot: 3500, lineTotalSnapshot: 7000 },
      { itemId: 'item-plastic-chair', quantity: 80, unitRateSnapshot: 12, lineTotalSnapshot: 1920 },
    ],
    subtotal: 8920,
    deliveryFee: 1100,
    estimatedTotal: 10020,
    approvalDueAt: '23 Dec 2026, 06:00 PM',
    customerNote: null,
    adminNote: null,
    revisedReason: null,
    rejectReason: null,
    createdAt: '2026-12-22T12:40:00+05:30',
    history: [
      {
        id: 't7',
        fromStatus: null,
        toStatus: 'PENDING_APPROVAL',
        label: 'Booking request submitted',
        actor: 'Rohan Kulkarni',
        note: null,
        createdAt: '2026-12-22T12:40:00+05:30',
      },
    ],
  },
  {
    id: 'bk-1015',
    bookingNumber: 'MM-2026-1015',
    customerName: 'Meera Deshmukh',
    customerEmail: 'meera.d@example.test',
    customerPhone: '+91 91002 66401',
    locationId: 'loc-hyd',
    rentalMode: 'FULL_DAY',
    startAt: '2026-12-10T00:00:00+05:30',
    endAt: '2026-12-12T00:00:00+05:30',
    displayFrom: '10 Dec 2026',
    displayTo: '11 Dec 2026',
    status: 'COMPLETED',
    paymentStatus: 'PAID',
    fulfilmentStatus: 'COMPLETED',
    outboundMethod: 'PICKUP',
    returnMethod: 'CUSTOMER_RETURN',
    deliveryAddress: null,
    items: [
      { itemId: 'item-steel-plates', quantity: 5, unitRateSnapshot: 280, lineTotalSnapshot: 2800 },
      { itemId: 'item-gas-burner', quantity: 3, unitRateSnapshot: 300, lineTotalSnapshot: 1800 },
    ],
    subtotal: 4600,
    deliveryFee: 0,
    estimatedTotal: 4600,
    approvalDueAt: null,
    customerNote: null,
    adminNote: null,
    revisedReason: null,
    rejectReason: null,
    createdAt: '2026-12-05T15:20:00+05:30',
    history: [
      {
        id: 't8',
        fromStatus: null,
        toStatus: 'PENDING_APPROVAL',
        label: 'Booking request submitted',
        actor: 'Meera Deshmukh',
        note: null,
        createdAt: '2026-12-05T15:20:00+05:30',
      },
      {
        id: 't9',
        fromStatus: 'PENDING_APPROVAL',
        toStatus: 'APPROVED',
        label: 'Approved & confirmed',
        actor: 'Hyderabad Manager',
        note: null,
        createdAt: '2026-12-05T16:05:00+05:30',
      },
      {
        id: 't10',
        fromStatus: 'CONFIRMED',
        toStatus: 'IN_PROGRESS',
        label: 'Handed over',
        actor: 'Ops Staff',
        note: null,
        createdAt: '2026-12-10T08:30:00+05:30',
      },
      {
        id: 't11',
        fromStatus: 'RETURN_PENDING',
        toStatus: 'COMPLETED',
        label: 'Returned & inspected (all good)',
        actor: 'Ops Staff',
        note: null,
        createdAt: '2026-12-12T10:15:00+05:30',
      },
    ],
  },
];

const SEED_MAINTENANCE = [
  {
    id: 'mnt-01',
    locationId: 'loc-vja',
    itemId: 'item-plastic-chair',
    quantity: 8,
    issueType: 'FRAME_DAMAGE',
    description: 'Cracked rear legs separated after marriage dinner return count.',
    status: 'IN_REPAIR',
    reportedBy: 'Ops Staff (VJA)',
    expectedCompletion: '26 Dec 2026',
    createdAt: '2026-12-20T09:00:00+05:30',
  },
  {
    id: 'mnt-02',
    locationId: 'loc-vja',
    itemId: 'item-shamiana',
    quantity: 100,
    issueType: 'FABRIC_STAIN',
    description: 'Tarpaulin seam patching & waterproofing wash before next week.',
    status: 'OPEN',
    reportedBy: 'Vijayawada Manager',
    expectedCompletion: '24 Dec 2026',
    createdAt: '2026-12-21T09:00:00+05:30',
  },
  {
    id: 'mnt-03',
    locationId: 'loc-hyd',
    itemId: 'item-air-cooler',
    quantity: 2,
    issueType: 'MISSING_PART',
    description: 'Replacement honeycomb cooling pads & pump motors.',
    status: 'IN_REPAIR',
    reportedBy: 'Maintenance Staff (HYD)',
    expectedCompletion: '28 Dec 2026',
    createdAt: '2026-12-19T09:00:00+05:30',
  },
];

const SEED_AUDIT_LOGS = [
  {
    id: 'aud-1',
    timestamp: '22 Dec 2026, 04:15 PM',
    actor: 'Ananya Reddy',
    role: 'CUSTOMER',
    locationId: 'loc-vja',
    action: 'BOOKING_REQUESTED',
    entity: 'MM-2026-1041',
    details: 'Held 1200 sq.ft. Shamiana, 60 Banquet Chairs & 1 Pelli Mandapam Frame.',
    createdAt: '2026-12-22T16:15:00+05:30',
  },
  {
    id: 'aud-2',
    timestamp: '21 Dec 2026, 02:45 PM',
    actor: 'manager-vja@example.test',
    role: 'LOCATION_MANAGER',
    locationId: 'loc-vja',
    action: 'BOOKING_REVISED',
    entity: 'MM-2026-1039',
    details: 'Adjusted Air Coolers from 6 → 4 units for afternoon event.',
    createdAt: '2026-12-21T14:45:00+05:30',
  },
  {
    id: 'aud-3',
    timestamp: '20 Dec 2026, 05:10 PM',
    actor: 'ops-vja@example.test',
    role: 'OPERATIONS_STAFF',
    locationId: 'loc-vja',
    action: 'MAINTENANCE_BLOCK_CREATED',
    entity: 'MNT-01',
    details: 'Blocked 8 Plastic Chairs at Vijayawada godown for leg damage.',
    createdAt: '2026-12-20T17:10:00+05:30',
  },
  {
    id: 'aud-4',
    timestamp: '19 Dec 2026, 10:12 AM',
    actor: 'manager-vja@example.test',
    role: 'LOCATION_MANAGER',
    locationId: 'loc-vja',
    action: 'BOOKING_APPROVED',
    entity: 'MM-2026-1034',
    details: 'Approved Bride & Groom Sofa Set & 4 LED Serial Light sets.',
    createdAt: '2026-12-19T10:12:00+05:30',
  },
];

export async function seedDatabase(): Promise<void> {
  if (!hasDatabase()) {
    throw new Error('DATABASE_URL is not configured. Cannot run seed.');
  }

  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO public.app_meta (key, revision) VALUES ('business', 0) ON CONFLICT (key) DO NOTHING`,
    );

    await client.query(
      `INSERT INTO public.site_profile (id, revision, data) VALUES ('default', 0, $1::jsonb) ON CONFLICT (id) DO NOTHING`,
      [JSON.stringify(DEFAULT_PROFILE)],
    );

    for (let i = 0; i < SEED_LOCATIONS.length; i++) {
      const loc = SEED_LOCATIONS[i];
      await client.query(
        `INSERT INTO public.locations (
           id, code, name, badge, city, address, phone, email, hours,
           time_zone, supports_pickup, supports_delivery, active, sort_order
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         ON CONFLICT (id) DO NOTHING`,
        [
          loc.id, loc.code, loc.name, loc.badge, loc.city, loc.address, loc.phone, loc.email,
          loc.hours, loc.timeZone, loc.supportsPickup, loc.supportsDelivery, loc.active, i,
        ],
      );
    }

    for (let i = 0; i < SEED_CATEGORIES.length; i++) {
      const cat = SEED_CATEGORIES[i];
      await client.query(
        `INSERT INTO public.rental_categories (id, code, name, short_desc, image, active, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (id) DO NOTHING`,
        [cat.id, cat.code, cat.name, cat.shortDesc, cat.image, cat.active, i],
      );
    }

    for (let i = 0; i < SEED_ITEMS.length; i++) {
      const item = SEED_ITEMS[i];
      await client.query(
        `INSERT INTO public.rental_items (
           id, code, category_id, name, short_desc, description, image,
           unit, daily_rate, hourly_rate, material, popular, active, sort_order
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         ON CONFLICT (id) DO NOTHING`,
        [
          item.id, item.code, item.categoryId, item.name, item.shortDesc, item.description, item.image,
          item.unit, item.dailyRate, item.hourlyRate, item.material, item.popular, item.active, i,
        ],
      );
    }

    for (const inv of SEED_INVENTORY) {
      const res = await client.query(
        `INSERT INTO public.location_inventory (location_id, item_id, on_hand_qty, maintenance_qty, admin_block_qty)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (location_id, item_id) DO NOTHING
         RETURNING location_id`,
        [inv.locationId, inv.itemId, inv.onHandQty, inv.maintenanceQty, inv.adminBlockQty],
      );
      if (res.rowCount === 1 && inv.onHandQty > 0) {
        await client.query(
          `INSERT INTO public.inventory_movements (
             id, location_id, item_id, movement_type, qty_delta, reason, reference_type, reference_id, actor
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
           ON CONFLICT (id) DO NOTHING`,
          [
            `mov-seed-${inv.locationId}-${inv.itemId}`,
            inv.locationId,
            inv.itemId,
            'OPENING_BALANCE',
            inv.onHandQty,
            'Initial opening stock seed',
            'SEED',
            '0001',
            'System',
          ],
        );
      }
    }

    for (const b of SEED_BOOKINGS) {
      const inserted = await client.query(
        `INSERT INTO public.bookings (
           id, booking_number, location_id, customer_name, customer_email, customer_phone,
           rental_mode, start_at, end_at, display_from, display_to,
           status, payment_status, fulfilment_status, outbound_method, return_method,
           delivery_address, subtotal, delivery_fee, estimated_total,
           approval_due_at, customer_note, admin_note, revised_reason, reject_reason,
           created_at, updated_at
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$26
         )
         ON CONFLICT (id) DO NOTHING
         RETURNING id`,
        [
          b.id, b.bookingNumber, b.locationId, b.customerName, b.customerEmail, b.customerPhone,
          b.rentalMode, b.startAt, b.endAt, b.displayFrom, b.displayTo,
          b.status, b.paymentStatus, b.fulfilmentStatus, b.outboundMethod, b.returnMethod,
          b.deliveryAddress, b.subtotal, b.deliveryFee, b.estimatedTotal,
          b.approvalDueAt, b.customerNote, b.adminNote, b.revisedReason, b.rejectReason,
          b.createdAt,
        ],
      );
      if (inserted.rowCount === 1) {
        for (const item of b.items) {
          await client.query(
            `INSERT INTO public.booking_items (id, booking_id, item_id, quantity, unit_rate_snapshot, line_total_snapshot)
             VALUES ($1,$2,$3,$4,$5,$6)
             ON CONFLICT (id) DO NOTHING`,
            [`bi-${b.id}-${item.itemId}`, b.id, item.itemId, item.quantity, item.unitRateSnapshot, item.lineTotalSnapshot],
          );
        }
        for (const h of b.history) {
          await client.query(
            `INSERT INTO public.booking_status_history (id, booking_id, from_status, to_status, actor, label, note, created_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
             ON CONFLICT (id) DO NOTHING`,
            [h.id, b.id, h.fromStatus, h.toStatus, h.actor, h.label, h.note, h.createdAt],
          );
        }
      }
    }

    for (const m of SEED_MAINTENANCE) {
      await client.query(
        `INSERT INTO public.maintenance_tasks (
           id, location_id, item_id, quantity, issue_type, description, status,
           reported_by, expected_completion, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)
         ON CONFLICT (id) DO NOTHING`,
        [
          m.id, m.locationId, m.itemId, m.quantity, m.issueType, m.description, m.status,
          m.reportedBy, m.expectedCompletion, m.createdAt,
        ],
      );
    }

    for (const a of SEED_AUDIT_LOGS) {
      await client.query(
        `INSERT INTO public.audit_logs (id, timestamp, actor, role, location_id, action, entity, details, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (id) DO NOTHING`,
        [a.id, a.timestamp, a.actor, a.role, a.locationId, a.action, a.entity, a.details, a.createdAt],
      );
    }

    const seedEmail = process.env.ADMIN_SEED_EMAIL?.trim().toLowerCase();
    const seedPassword = process.env.ADMIN_SEED_PASSWORD;
    if (seedEmail && seedPassword) {
      const existing = await client.query(
        `SELECT id FROM public.staff_users WHERE id = 'staff-super-admin' OR lower(email) = lower($1) LIMIT 1`,
        [seedEmail],
      );
      if (existing.rowCount === 0) {
        const passwordHash = hashPassword(seedPassword);
        await client.query(
          `INSERT INTO public.staff_users (id, email, name, role, location_id, password_hash, active)
           VALUES ('staff-super-admin', $1, 'Super Admin', 'SUPER_ADMIN', NULL, $2, true)
           ON CONFLICT (id) DO NOTHING`,
          [seedEmail, passwordHash],
        );
      }
    }
  });
}

const isMain =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  try {
    await seedDatabase();
    console.log('Seed completed (idempotent).');
  } catch (err) {
    console.error('Seed failed:', err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}
