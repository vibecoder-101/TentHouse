import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';
import type { Business } from './src/business';
import { INITIAL_CATEGORIES, INITIAL_INVENTORY, INITIAL_ITEMS, LOCATIONS } from './src/data/mockData';
import { closePool } from './server/db.ts';
import {
  handleWebApiRequest,
  isPostgresMode,
  publicData,
  readFileBusiness,
} from './server/httpHandler.ts';
import { getPublicBusinessFromDb } from './server/repository.ts';

const defaults: Business = {
  revision: 0,
  locations: LOCATIONS,
  categories: INITIAL_CATEGORIES,
  items: INITIAL_ITEMS,
  inventory: INITIAL_INVENTORY,
  profile: {
    name: 'Mandap & More',
    tagline: 'Tent House Rentals',
    logo: '',
    email: 'hello@mandapandmore.example',
    phone: '+91 866 248 9100',
    intro: 'Tent house rentals',
    heroTitle: 'Rent equipment',
    heroAccent: 'for any function.',
    heroBody:
      'Choose shamianas, chairs, tables, lights and cooking vessels. Rent by the hour or by the day.',
    gallery: [
      {
        image: '/images/shamiana.webp',
        alt: 'Rows of chairs and folding tables under a striped shamiana',
      },
      {
        image: '/images/mandapam.webp',
        alt: 'Flower-decorated mandapam at the end of an aisle lined with chairs',
      },
      {
        image: '/images/aisle-seating.webp',
        alt: 'Covered chairs with navy sashes set in rows on a lawn',
      },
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
      {
        title: 'Choose your branch and dates',
        body: 'Rent by the day or by the hour. Full-day rentals include the end date.',
      },
      {
        title: 'Build your rental list',
        body: 'Add the quantities you need and check the estimate for your dates.',
      },
      {
        title: 'Arrange pickup or delivery',
        body: 'Choose from the services available at your branch and tell us how you’ll return the items.',
      },
      {
        title: 'Wait for branch approval',
        body: 'The team reviews your request and confirms availability or proposes changes.',
      },
    ],
  },
};

function isLocalRequest(req: IncomingMessage): boolean {
  return (
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '') &&
    /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host || '')
  );
}

function isSecureNodeRequest(req: IncomingMessage): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return Boolean((req.socket as { encrypted?: boolean }).encrypted);
}

function toWebRequest(req: IncomingMessage): Request {
  const host = req.headers.host || 'localhost';
  const proto = isSecureNodeRequest(req) ? 'https' : 'http';
  const fullUrl = new URL(req.url || '/', `${proto}://${host}`).toString();
  const method = (req.method || 'GET').toUpperCase();

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const entry of value) headers.append(key, entry);
    } else {
      headers.set(key, value);
    }
  }

  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return new Request(fullUrl, { method, headers });
  }

  const bodyStream = new ReadableStream<Uint8Array>({
    start(controller) {
      req.on('data', (chunk: Buffer | string) => {
        const bytes =
          typeof chunk === 'string'
            ? new TextEncoder().encode(chunk)
            : new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
        controller.enqueue(bytes);
      });
      req.on('end', () => {
        controller.close();
      });
      req.on('error', (err) => {
        controller.error(err);
      });
    },
  });

  return new Request(fullUrl, {
    method,
    headers,
    body: bodyStream,
    // @ts-expect-error Node.js undici requires duplex: 'half' for streamed request bodies.
    duplex: 'half',
  });
}

async function sendWebResponse(response: Response, res: ServerResponse): Promise<void> {
  const setCookies = response.headers.getSetCookie();
  const outgoingHeaders: Record<string, string | string[]> = {};
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() === 'set-cookie') return;
    outgoingHeaders[key] = value;
  });
  if (setCookies.length > 0) {
    outgoingHeaders['Set-Cookie'] = setCookies;
  }

  res.writeHead(response.status, outgoingHeaders);
  const body = Buffer.from(await response.arrayBuffer());
  res.end(body);
}

const api: Connect.NextHandleFunction = async (req, res, next) => {
  const rawUrl = req.url || '/';
  const pathname = rawUrl.split('?')[0];
  if (pathname !== '/business.json' && !pathname.startsWith('/api/')) {
    return next();
  }

  try {
    const webRequest = toWebRequest(req);
    const webResponse = await handleWebApiRequest(webRequest, {
      isLocal: isLocalRequest(req),
      isSecure: isSecureNodeRequest(req),
      defaultBusiness: defaults,
    });
    await sendWebResponse(webResponse, res);
  } catch (error) {
    console.error('[vite-api]', req.method, pathname, error);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    }
    res.end(
      JSON.stringify({
        error: 'Unable to read or save business data. Check the server log.',
        code: 'INTERNAL_ERROR',
      })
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
        snapshot = publicData(readFileBusiness(defaults));
      } finally {
        if (isBuildCommand) {
          await closePool();
        }
      }
    } else {
      snapshot = publicData(readFileBusiness(defaults));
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
