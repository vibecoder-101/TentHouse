import type { Connect, Plugin } from 'vite';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import type { Business } from './src/business';
import { INITIAL_CATEGORIES, INITIAL_INVENTORY, INITIAL_ITEMS, LOCATIONS } from './src/data/mockData';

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

const text = z.string().trim().min(1).max(4000);
const image = z.string().max(2_000_000).regex(/^(?:https:\/\/[^\s]+|\/images\/[\w.-]+|data:image\/(?:webp|png|jpeg);base64,[a-zA-Z0-9+/=]+)$/);
const optionalImage = image.or(z.literal(''));
const quantity = z.number().int().nonnegative().max(100000000);
const entry = { id: text, name: text, code: text, active: z.boolean() };
const category = { ...entry, image: optionalImage, shortDesc: z.string() };
const schema = z.object({
  revision: quantity,
  history: z.array(z.object({
    id: text, timestamp: text, actor: text, role: text, locationId: text, action: text, entity: text, details: text,
  })).optional(),
  profile: z.object({
    name: text, tagline: text, logo: optionalImage, email: z.email(), phone: text,
    intro: text, heroTitle: text, heroAccent: text, heroBody: text,
    gallery: z.array(z.object({ image, alt: text })).min(1).max(12),
    aboutTitle: text, aboutBody: text, aboutPhoto: image, footer: text,
    deliveryNote: text, estimateNote: text, approvalNote: text,
    deliveryFee: quantity, collectionFee: quantity,
    steps: z.array(z.object({ title: text, body: text })).min(1).max(12),
  }),
  locations: z.array(z.object({ ...entry, badge: text, city: text, phone: text, email: z.email(),
    hours: text, address: text, timeZone: text, supportsPickup: z.boolean(), supportsDelivery: z.boolean(),
  }).refine(l => l.supportsPickup || l.supportsDelivery, 'Select pickup or delivery.'))
    .refine(rows => rows.some(l => l.active), 'Keep at least one branch active.'),
  categories: z.array(z.object(category)),
  items: z.array(z.object({ ...category, categoryId: text, description: z.string(), material: z.string(),
    popular: z.boolean().optional(), unit: z.enum(['pcs','units','sets','sqft']), dailyRate: quantity, hourlyRate: quantity })),
  inventory: z.array(z.object({ locationId: text, itemId: text, onHandQty: quantity, maintenanceQty: quantity, adminBlockQty: quantity })),
}).superRefine((data, ctx) => {
  const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
  for (const rows of [data.categories, data.items, data.locations]) {
    if (new Set(rows.map(r => r.id)).size !== rows.length || new Set(rows.map(r => r.code.toUpperCase())).size !== rows.length)
      fail('Use unique codes for branches, categories and items.');
  }
  if (data.items.some(i => !data.categories.some(c => c.id === i.categoryId))) fail('Select a valid category.');
  for (const row of data.inventory) {
    if (row.maintenanceQty + row.adminBlockQty > row.onHandQty) {
      const branch = data.locations.find(l => l.id === row.locationId);
      const item = data.items.find(i => i.id === row.itemId);
      fail([branch?.name, item?.name, 'Maintenance and blocked quantities exceed stock on hand.'].join(' / '));
      break;
    }
  }
  const keys = new Set(data.inventory.map(r => JSON.stringify([r.locationId, r.itemId])));
  if (data.inventory.length !== data.locations.length * data.items.length ||
      data.locations.some(l => data.items.some(i => !keys.has(JSON.stringify([l.id, i.id])))))
    fail('Every item needs one stock record for each branch.');
});

function publicData(data: Business) {
  const locations = data.locations.filter(l => l.active);
  const categories = data.categories.filter(c => c.active);
  const items = data.items.filter(i => i.active && categories.some(c => c.id === i.categoryId));
  const inventory = data.inventory.filter(r => items.some(i => i.id === r.itemId) && locations.some(l => l.id === r.locationId));
  return { revision: data.revision, profile: data.profile, locations, categories, items, inventory };
}

const directory = resolve(process.env.BUSINESS_DATA_DIR || '.business-data');
const file = join(directory, 'store.json');
function readBusiness() {
  return existsSync(file) ? schema.parse(JSON.parse(readFileSync(file, 'utf8'))) : schema.parse(defaults);
}

const api: Connect.NextHandleFunction = async (req, res, next) => {
  const path = req.url?.split('?')[0];
  if (path !== '/business.json' && path !== '/api/business' && path !== '/api/business/manage') return next();
  const manage = path.endsWith('/manage');
  const send = (status: number, value: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(value));
  };
  // This demo runs directly on the owner's computer. Never expose writes on a LAN.
  const canManage = ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '') &&
      /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host || '');
  if (manage && (!canManage ||
      (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host && req.headers.origin !== 'https://' + req.headers.host)))
    return send(403, { error: 'Open the staff portal on the server computer using localhost.' });
  try {
    if (req.method === 'GET') {
      const data = readBusiness();
      return send(200, manage ? data : { ...publicData(data), canManage });
    }
    if (!manage || req.method !== 'PUT') return send(405, { error: 'Method unavailable.' });
    if (req.headers['content-type'] !== 'application/json') return send(415, { error: 'Expected JSON.' });
    let body = '';
    req.setEncoding('utf8');
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 16_000_000) return send(413, { error: 'Website data exceeds 16 MB. Use smaller photos or HTTPS links.' });
    }
    let input;
    try { input = JSON.parse(body); } catch { return send(400, { error: 'Invalid JSON.' }); }
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return send(422, { error: [issue.path.join(' / '), issue.message].filter(Boolean).join(' - ') });
    }
    const data = parsed.data;
    const previous = readBusiness();
    if (previous.revision !== data.revision) return send(409, { error: 'Someone else published changes. Reload before editing again.' });
    data.revision++;
    const sections = (['profile','categories','items','locations','inventory'] as const)
      .filter(key => JSON.stringify(previous[key]) !== JSON.stringify(data[key]));
    data.history = [{
      id: 'publish-' + data.revision, timestamp: new Date().toLocaleString('en-IN', {timeZone: 'Asia/Kolkata'}),
      actor: 'Staff portal', role: 'SUPER_ADMIN', locationId: 'ALL',
      action: 'WEBSITE_PUBLISHED', entity: 'Version ' + data.revision,
      details: 'Updated ' + (sections.join(', ') || 'website'),
    }, ...(previous.history || [])].slice(0,100);
    mkdirSync(directory, { recursive: true });
    writeFileSync(file + '.tmp', JSON.stringify(data));
    renameSync(file + '.tmp', file);
    send(200, data);
  } catch (error) {
    console.error(error);
    send(500, { error: 'Unable to read or save business data. Check the server log.' });
  }
};

export const businessServer: Plugin = {
  name: 'business-data',
  // Static hosts serve the public snapshot. Dev and preview serve live data at the same URL.
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'business.json', source: JSON.stringify(publicData(readBusiness())) });
  },
  configureServer(server) { server.middlewares.use(api); },
  configurePreviewServer(server) { server.middlewares.use(api); },
};
