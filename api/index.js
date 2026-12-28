// server/httpHandler.ts
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

// server/auth.ts
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
var STAFF_ROLES = [
  "SUPER_ADMIN",
  "LOCATION_MANAGER",
  "OPERATIONS_STAFF",
  "MAINTENANCE_STAFF"
];
var SESSION_COOKIE_NAME = "mandap_staff_session";
var SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
var SCRYPT_KEY_LENGTH = 64;
var SCRYPT_SALT_BYTES = 16;
var HEX_PATTERN = /^[0-9a-f]+$/i;
var ephemeralDevSecret = null;
function createAuthNotConfiguredError(message) {
  const err = new Error(message);
  err.code = "AUTH_NOT_CONFIGURED";
  return err;
}
function isStaffRole(value) {
  return typeof value === "string" && STAFF_ROLES.includes(value);
}
function hashPassword(password) {
  if (typeof password !== "string" || password.length < 8) {
    throw new Error("Password must be at least 8 characters long.");
  }
  const salt = randomBytes(SCRYPT_SALT_BYTES);
  const derived = scryptSync(password, salt, SCRYPT_KEY_LENGTH);
  return `scrypt:${salt.toString("hex")}:${derived.toString("hex")}`;
}
function verifyPassword(password, storedHash) {
  if (typeof password !== "string" || typeof storedHash !== "string" || password.length === 0) {
    return false;
  }
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const [, saltHex, hashHex] = parts;
  if (saltHex.length === 0 || saltHex.length % 2 !== 0 || hashHex.length === 0 || hashHex.length % 2 !== 0 || !HEX_PATTERN.test(saltHex) || !HEX_PATTERN.test(hashHex)) {
    return false;
  }
  try {
    const salt = Buffer.from(saltHex, "hex");
    const expected = Buffer.from(hashHex, "hex");
    if (salt.length === 0 || expected.length === 0) {
      return false;
    }
    const actual = scryptSync(password, salt, expected.length);
    if (actual.length !== expected.length) {
      return false;
    }
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
function getSessionSecret() {
  const configured = process.env.ADMIN_SESSION_SECRET;
  const isProduction = Boolean(process.env.VERCEL) || process.env.NODE_ENV === "production";
  if (typeof configured === "string" && configured.length >= 32) {
    return configured;
  }
  if (isProduction) {
    throw createAuthNotConfiguredError(
      "ADMIN_SESSION_SECRET must be set to at least 32 characters in production."
    );
  }
  if (!ephemeralDevSecret) {
    ephemeralDevSecret = randomBytes(32).toString("hex");
  }
  return ephemeralDevSecret;
}
function signSession(user, ttlSeconds = SESSION_TTL_SECONDS) {
  const payload = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    locationId: user.locationId,
    exp: Math.floor(Date.now() / 1e3) + ttlSeconds
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signatureB64 = createHmac("sha256", getSessionSecret()).update(payloadB64).digest("base64url");
  return `${payloadB64}.${signatureB64}`;
}
function verifySession(token) {
  if (!token || typeof token !== "string") {
    return null;
  }
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return null;
  }
  const [payloadB64, signatureB64] = parts;
  let secret;
  try {
    secret = getSessionSecret();
  } catch {
    return null;
  }
  try {
    const expectedSig = createHmac("sha256", secret).update(payloadB64).digest();
    const providedSig = Buffer.from(signatureB64, "base64url");
    if (providedSig.length !== expectedSig.length || !timingSafeEqual(providedSig, expectedSig)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object") {
      return null;
    }
    const p = parsed;
    if (typeof p.id !== "string" || typeof p.email !== "string" || typeof p.name !== "string" || !isStaffRole(p.role) || !(p.locationId === null || typeof p.locationId === "string") || typeof p.exp !== "number" || !Number.isFinite(p.exp) || p.exp <= Math.floor(Date.now() / 1e3)) {
      return null;
    }
    return {
      id: p.id,
      email: p.email,
      name: p.name,
      role: p.role,
      locationId: p.locationId
    };
  } catch {
    return null;
  }
}
function parseCookies(cookieHeader) {
  const result = {};
  if (!cookieHeader || typeof cookieHeader !== "string") {
    return result;
  }
  for (const segment of cookieHeader.split(";")) {
    const eqIndex = segment.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const key = segment.slice(0, eqIndex).trim();
    if (!key) {
      continue;
    }
    const rawValue = segment.slice(eqIndex + 1).trim();
    try {
      result[key] = decodeURIComponent(rawValue);
    } catch {
      result[key] = rawValue;
    }
  }
  return result;
}
function readSessionFromCookieHeader(cookieHeader) {
  const cookies = parseCookies(cookieHeader);
  return verifySession(cookies[SESSION_COOKIE_NAME]);
}
function formatSessionCookie(token, opts) {
  const maxAge = Math.max(0, Math.floor(opts.maxAge ?? SESSION_TTL_SECONDS));
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${opts.secure ? "; Secure" : ""}`;
}
function formatClearSessionCookie(secure) {
  return `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure ? "; Secure" : ""}`;
}
function canAccessLocation(user, locationId) {
  return user.role === "SUPER_ADMIN" || user.locationId === null || user.locationId === locationId;
}

// server/availability.ts
var BUSINESS_TIME_ZONE = "Asia/Kolkata";
var BUSINESS_UTC_OFFSET = "+05:30";
var ITEM_UNITS = ["pcs", "sets", "units", "sqft"];
var RENTAL_MODES = ["FULL_DAY", "TIMED"];
var OUTBOUND_METHODS = ["PICKUP", "DELIVERY"];
var RETURN_METHODS = ["CUSTOMER_RETURN", "SHOP_COLLECTION"];
var ISSUE_TYPES = [
  "FRAME_DAMAGE",
  "FABRIC_STAIN",
  "CLEANING",
  "MISSING_PART"
];
var MAINTENANCE_STATUSES = ["OPEN", "IN_REPAIR", "COMPLETED"];
var BOOKING_ACTIONS = [
  "approve",
  "reject",
  "revise",
  "accept_offer",
  "decline_offer",
  "cancel",
  "confirm",
  "handover",
  "return_initiate",
  "complete"
];
var ACTIVE_COMMITMENT_STATUSES = /* @__PURE__ */ new Set([
  "PENDING_APPROVAL",
  "AWAITING_CUSTOMER_ACCEPTANCE",
  "APPROVED",
  "CONFIRMED",
  "IN_PROGRESS",
  "RETURN_PENDING"
]);
var ALLOWED_BOOKING_TRANSITIONS = {
  approve: {
    action: "approve",
    from: ["PENDING_APPROVAL"],
    to: "APPROVED",
    requiresReason: false,
    label: "Approved by branch"
  },
  reject: {
    action: "reject",
    from: ["PENDING_APPROVAL", "AWAITING_CUSTOMER_ACCEPTANCE"],
    to: "REJECTED",
    requiresReason: true,
    label: "Rejected by branch"
  },
  revise: {
    action: "revise",
    from: ["PENDING_APPROVAL", "AWAITING_CUSTOMER_ACCEPTANCE"],
    to: "AWAITING_CUSTOMER_ACCEPTANCE",
    requiresReason: true,
    label: "Revised offer sent by branch"
  },
  accept_offer: {
    action: "accept_offer",
    from: ["AWAITING_CUSTOMER_ACCEPTANCE"],
    to: "APPROVED",
    requiresReason: false,
    label: "Customer accepted revised offer"
  },
  decline_offer: {
    action: "decline_offer",
    from: ["AWAITING_CUSTOMER_ACCEPTANCE"],
    to: "CANCELLED",
    requiresReason: false,
    label: "Customer declined revised offer"
  },
  cancel: {
    action: "cancel",
    from: ["PENDING_APPROVAL", "AWAITING_CUSTOMER_ACCEPTANCE", "APPROVED", "CONFIRMED"],
    to: "CANCELLED",
    requiresReason: false,
    label: "Booking cancelled"
  },
  confirm: {
    action: "confirm",
    from: ["APPROVED"],
    to: "CONFIRMED",
    requiresReason: false,
    label: "Booking confirmed",
    paymentStatus: "PAID",
    fulfilmentStatus: "PREPARING"
  },
  handover: {
    action: "handover",
    from: ["CONFIRMED"],
    to: "IN_PROGRESS",
    requiresReason: false,
    label: "Items handed over",
    fulfilmentStatus: "IN_RENTAL"
  },
  return_initiate: {
    action: "return_initiate",
    from: ["IN_PROGRESS"],
    to: "RETURN_PENDING",
    requiresReason: false,
    label: "Return initiated",
    fulfilmentStatus: "RETURN_REQUESTED"
  },
  complete: {
    action: "complete",
    from: ["IN_PROGRESS", "RETURN_PENDING"],
    to: "COMPLETED",
    requiresReason: false,
    label: "Returned and inspected",
    fulfilmentStatus: "COMPLETED"
  }
};
function getTransitionSpec(fromStatus, action) {
  if (!Object.prototype.hasOwnProperty.call(ALLOWED_BOOKING_TRANSITIONS, action)) {
    return null;
  }
  const spec = ALLOWED_BOOKING_TRANSITIONS[action];
  return spec.from.includes(fromStatus) ? spec : null;
}
var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
var TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
function isValidCalendarDate(dateStr) {
  const match = DATE_RE.exec(dateStr);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}
function addCalendarDays(dateStr, days) {
  const match = DATE_RE.exec(dateStr);
  if (!match) throw new Error(`Invalid date: ${dateStr}`);
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  const y = String(d.getUTCFullYear()).padStart(4, "0");
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function formatDisplayDateTime(ms, rentalMode) {
  const d = new Date(ms);
  const datePart = d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: BUSINESS_TIME_ZONE
  });
  if (rentalMode === "FULL_DAY") return datePart;
  const timePart = d.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: BUSINESS_TIME_ZONE
  });
  return `${datePart}, ${timePart}`;
}
function normalizeBookingWindow(rentalMode, fromDate, fromTime, toDate, toTime) {
  if (!isValidCalendarDate(fromDate) || !isValidCalendarDate(toDate)) {
    throw new Error("Choose valid rental start and end dates (YYYY-MM-DD).");
  }
  if (rentalMode === "FULL_DAY") {
    if (toDate < fromDate) {
      throw new Error("End date must be on or after the start date.");
    }
    const startIso2 = `${fromDate}T00:00:00${BUSINESS_UTC_OFFSET}`;
    const exclusiveEndDate = addCalendarDays(toDate, 1);
    const endIso2 = `${exclusiveEndDate}T00:00:00${BUSINESS_UTC_OFFSET}`;
    const startMs2 = Date.parse(startIso2);
    const endMs2 = Date.parse(endIso2);
    const days = Math.max(1, Math.round((endMs2 - startMs2) / 864e5));
    const displayToMs = Date.parse(`${toDate}T00:00:00${BUSINESS_UTC_OFFSET}`);
    return {
      startAt: new Date(startMs2).toISOString(),
      endAt: new Date(endMs2).toISOString(),
      startMs: startMs2,
      endMs: endMs2,
      durationUnits: days,
      label: days === 1 ? "1 day" : `${days} days`,
      displayFrom: formatDisplayDateTime(startMs2, "FULL_DAY"),
      displayTo: formatDisplayDateTime(displayToMs, "FULL_DAY")
    };
  }
  const effectiveFromTime = fromTime && fromTime.trim() ? fromTime.trim() : "10:00";
  const effectiveToTime = toTime && toTime.trim() ? toTime.trim() : "18:00";
  if (!TIME_RE.test(effectiveFromTime) || !TIME_RE.test(effectiveToTime)) {
    throw new Error("Choose valid rental start and end times (HH:mm).");
  }
  const startIso = `${fromDate}T${effectiveFromTime}:00${BUSINESS_UTC_OFFSET}`;
  const endIso = `${toDate}T${effectiveToTime}:00${BUSINESS_UTC_OFFSET}`;
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    throw new Error("End date and time must be after the start date and time.");
  }
  const hours = Math.max(1, Math.ceil((endMs - startMs) / 36e5));
  return {
    startAt: new Date(startMs).toISOString(),
    endAt: new Date(endMs).toISOString(),
    startMs,
    endMs,
    durationUnits: hours,
    label: hours === 1 ? "1 hour" : `${hours} hours`,
    displayFrom: formatDisplayDateTime(startMs, "TIMED"),
    displayTo: formatDisplayDateTime(endMs, "TIMED")
  };
}
function normalizeWindowFromIso(rentalMode, startAt, endAt) {
  const startMs = startAt instanceof Date ? startAt.getTime() : Date.parse(startAt);
  const endMs = endAt instanceof Date ? endAt.getTime() : Date.parse(endAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    throw new Error("End timestamp must be after the start timestamp.");
  }
  if (rentalMode === "FULL_DAY") {
    const days = Math.max(1, Math.ceil((endMs - startMs) / 864e5));
    const displayEndMs = endMs - 1 >= startMs ? endMs - 1 : startMs;
    return {
      startAt: new Date(startMs).toISOString(),
      endAt: new Date(endMs).toISOString(),
      startMs,
      endMs,
      durationUnits: days,
      label: days === 1 ? "1 day" : `${days} days`,
      displayFrom: formatDisplayDateTime(startMs, "FULL_DAY"),
      displayTo: formatDisplayDateTime(displayEndMs, "FULL_DAY")
    };
  }
  const hours = Math.max(1, Math.ceil((endMs - startMs) / 36e5));
  return {
    startAt: new Date(startMs).toISOString(),
    endAt: new Date(endMs).toISOString(),
    startMs,
    endMs,
    durationUnits: hours,
    label: hours === 1 ? "1 hour" : `${hours} hours`,
    displayFrom: formatDisplayDateTime(startMs, "TIMED"),
    displayTo: formatDisplayDateTime(endMs, "TIMED")
  };
}
function computeItemAvailability(locationId, itemId, inventory, bookings, startMs, endMs, excludeBookingId) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    throw new Error("Invalid availability window: endAt must be after startAt.");
  }
  const rec = inventory.find(
    (row) => row.locationId === locationId && row.itemId === itemId
  );
  if (!rec) {
    return { onHand: 0, maintenance: 0, adminBlocked: 0, peakReserved: 0, available: 0 };
  }
  const blocked = rec.maintenanceQty + rec.adminBlockQty;
  let initialCommitted = blocked;
  const events = [];
  for (const booking of bookings) {
    if (excludeBookingId && booking.id === excludeBookingId) continue;
    if (booking.locationId !== locationId) continue;
    if (!ACTIVE_COMMITMENT_STATUSES.has(booking.status)) continue;
    const bStart = booking.startAt instanceof Date ? booking.startAt.getTime() : Date.parse(booking.startAt);
    const bEnd = booking.endAt instanceof Date ? booking.endAt.getTime() : Date.parse(booking.endAt);
    if (!Number.isFinite(bStart) || !Number.isFinite(bEnd)) continue;
    if (bEnd <= startMs || bStart >= endMs) continue;
    let qty = 0;
    for (const line of booking.items) {
      if (line.itemId === itemId && line.quantity > 0) {
        qty += line.quantity;
      }
    }
    if (qty <= 0) continue;
    if (bStart <= startMs) {
      initialCommitted += qty;
    } else {
      events.push({ at: bStart, delta: +qty, order: 1 });
    }
    if (bEnd < endMs) {
      events.push({ at: bEnd, delta: -qty, order: 0 });
    }
  }
  events.sort((a, b) => a.at - b.at || a.order - b.order);
  let running = initialCommitted;
  let peak = initialCommitted;
  for (const ev of events) {
    running += ev.delta;
    if (running > peak) peak = running;
  }
  const peakReserved = Math.max(0, peak - blocked);
  const available = Math.max(0, rec.onHandQty - peak);
  return {
    onHand: rec.onHandQty,
    maintenance: rec.maintenanceQty,
    adminBlocked: rec.adminBlockQty,
    peakReserved,
    available
  };
}
function computeAvailabilityWindow(input) {
  const startMs = input.startAt instanceof Date ? input.startAt.getTime() : Date.parse(input.startAt);
  const endMs = input.endAt instanceof Date ? input.endAt.getTime() : Date.parse(input.endAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    throw new Error("Invalid availability window: endAt must be after startAt.");
  }
  const items = input.requestedItems.map((reqItem) => {
    const avail = computeItemAvailability(
      input.locationId,
      reqItem.itemId,
      input.inventory,
      input.bookings,
      startMs,
      endMs,
      input.excludeBookingId
    );
    const requestedQty = reqItem.quantity;
    const needed = requestedQty ?? 0;
    const sufficient = requestedQty === void 0 ? avail.available > 0 : avail.available >= needed;
    const shortfall = requestedQty === void 0 ? 0 : Math.max(0, needed - avail.available);
    return {
      itemId: reqItem.itemId,
      ...requestedQty !== void 0 ? { requestedQty } : {},
      ...avail,
      sufficient,
      shortfall
    };
  });
  return {
    locationId: input.locationId,
    startAt: new Date(startMs).toISOString(),
    endAt: new Date(endMs).toISOString(),
    items,
    allAvailable: items.every((entry) => entry.sufficient)
  };
}
function calculateBookingPricing(input) {
  if (!Number.isInteger(input.durationUnits) || input.durationUnits < 1) {
    throw new Error("Duration units must be a positive integer.");
  }
  const items = input.items.map((line) => {
    const unitRateSnapshot = input.rentalMode === "FULL_DAY" ? line.dailyRate : line.hourlyRate;
    const lineTotalSnapshot = unitRateSnapshot * line.quantity * input.durationUnits;
    return {
      itemId: line.itemId,
      quantity: line.quantity,
      unitRateSnapshot,
      lineTotalSnapshot
    };
  });
  const subtotal = items.reduce((sum, line) => sum + line.lineTotalSnapshot, 0);
  const deliveryFee = (input.outboundMethod === "DELIVERY" ? input.deliveryFeeRate : 0) + (input.returnMethod === "SHOP_COLLECTION" ? input.collectionFeeRate : 0);
  return {
    items,
    subtotal,
    deliveryFee,
    estimatedTotal: subtotal + deliveryFee
  };
}

// server/db.ts
import dotenv from "dotenv";
import pg from "pg";
var { Pool: PgPool } = pg;
if (process.env.DATABASE_URL === void 0) {
  dotenv.config({ quiet: true });
}
var poolInstance = null;
function isLocalDatabaseHost(connectionString) {
  try {
    const { hostname } = new URL(connectionString);
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "";
  } catch {
    return false;
  }
}
function hasDatabase() {
  const url = process.env.DATABASE_URL;
  return typeof url === "string" && url.trim().length > 0;
}
function getPool() {
  if (poolInstance) {
    return poolInstance;
  }
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured.");
  }
  const isLocal = isLocalDatabaseHost(connectionString);
  const created = new PgPool({
    connectionString,
    max: process.env.VERCEL ? 5 : 10,
    idleTimeoutMillis: 3e4,
    connectionTimeoutMillis: 1e4,
    ssl: isLocal ? false : { rejectUnauthorized: false }
  });
  created.on("error", (err) => {
    console.error("[db] unexpected idle client error:", err.message);
  });
  poolInstance = created;
  return created;
}
async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
    }
    throw error;
  } finally {
    client.release();
  }
}

// server/repository.ts
import { randomUUID } from "node:crypto";

// server/validation.ts
import { z } from "zod";
var SAFE_IMAGE_REGEX = /^(?:https:\/\/[^\s]+|\/images\/[\w.-]+|data:image\/(?:webp|png|jpeg);base64,[a-zA-Z0-9+/=]+)$/;
var DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
var TIME_REGEX = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
var PHONE_ALLOWED_REGEX = /^[+()\d\s.-]+$/;
var ID_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/;
var textSchema = z.string().trim().min(1).max(4e3);
var optionalTextSchema = z.string().trim().max(4e3).optional();
var safeIdSchema = z.string().trim().min(1).max(120).regex(ID_REGEX, "ID may only contain letters, numbers, dashes, underscores, dots, and colons.");
var imageSchema = z.string().max(2e6).regex(
  SAFE_IMAGE_REGEX,
  "Use an https:// URL, /images/... asset, or base64 webp/png/jpeg data URI."
);
var optionalImageSchema = imageSchema.or(z.literal(""));
var nonNegativeIntSchema = z.number().int().nonnegative().max(1e8);
var positiveIntSchema = z.number().int().positive().max(1e8);
var signedIntDeltaSchema = z.number().int().min(-1e8).max(1e8);
var phoneSchema = z.string().trim().min(7, "Enter a valid phone number.").max(30, "Phone number is too long.").regex(PHONE_ALLOWED_REGEX, "Phone number contains invalid characters.").refine((val) => {
  const digits = val.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15;
}, "Enter a phone number with 10 to 15 digits.");
var baseEntry = {
  id: textSchema,
  name: textSchema,
  code: textSchema,
  active: z.boolean()
};
var auditLogSchema = z.object({
  id: textSchema,
  timestamp: textSchema,
  actor: textSchema,
  role: textSchema,
  locationId: textSchema,
  action: textSchema,
  entity: textSchema,
  details: textSchema
});
var profileSchema = z.object({
  name: textSchema,
  tagline: textSchema,
  logo: optionalImageSchema,
  email: z.email(),
  phone: textSchema,
  intro: textSchema,
  heroTitle: textSchema,
  heroAccent: textSchema,
  heroBody: textSchema,
  gallery: z.array(z.object({ image: imageSchema, alt: textSchema })).min(1).max(12),
  aboutTitle: textSchema,
  aboutBody: textSchema,
  aboutPhoto: imageSchema,
  footer: textSchema,
  deliveryNote: textSchema,
  estimateNote: textSchema,
  approvalNote: textSchema,
  deliveryFee: nonNegativeIntSchema,
  collectionFee: nonNegativeIntSchema,
  steps: z.array(z.object({ title: textSchema, body: textSchema })).min(1).max(12)
});
var locationSchema = z.object({
  ...baseEntry,
  badge: textSchema,
  city: textSchema,
  phone: textSchema,
  email: z.email(),
  hours: textSchema,
  address: textSchema,
  timeZone: textSchema,
  supportsPickup: z.boolean(),
  supportsDelivery: z.boolean()
}).refine((l) => l.supportsPickup || l.supportsDelivery, "Select pickup or delivery.");
var categorySchema = z.object({
  ...baseEntry,
  image: optionalImageSchema,
  shortDesc: z.string()
});
var itemSchema = z.object({
  ...baseEntry,
  image: optionalImageSchema,
  shortDesc: z.string(),
  categoryId: textSchema,
  description: z.string(),
  material: z.string(),
  popular: z.boolean().optional(),
  unit: z.enum(ITEM_UNITS),
  dailyRate: nonNegativeIntSchema,
  hourlyRate: nonNegativeIntSchema
});
var inventoryRecordSchema = z.object({
  locationId: textSchema,
  itemId: textSchema,
  onHandQty: nonNegativeIntSchema,
  maintenanceQty: nonNegativeIntSchema,
  adminBlockQty: nonNegativeIntSchema
});
var businessSchema = z.object({
  revision: nonNegativeIntSchema,
  history: z.array(auditLogSchema).optional(),
  profile: profileSchema,
  locations: z.array(locationSchema).refine((rows) => rows.some((l) => l.active), "Keep at least one branch active."),
  categories: z.array(categorySchema),
  items: z.array(itemSchema),
  inventory: z.array(inventoryRecordSchema)
}).superRefine((data, ctx) => {
  const fail = (message, path) => ctx.addIssue({ code: "custom", message, ...path ? { path } : {} });
  for (const [key, rows] of [
    ["categories", data.categories],
    ["items", data.items],
    ["locations", data.locations]
  ]) {
    if (new Set(rows.map((r) => r.id)).size !== rows.length || new Set(rows.map((r) => r.code.toUpperCase())).size !== rows.length) {
      fail("Use unique IDs and codes for branches, categories and items.", [key]);
    }
  }
  const categoryIds = new Set(data.categories.map((c) => c.id));
  if (data.items.some((i) => !categoryIds.has(i.categoryId))) {
    fail("Select a valid category.", ["items"]);
  }
  for (let idx = 0; idx < data.inventory.length; idx++) {
    const row = data.inventory[idx];
    if (row.maintenanceQty + row.adminBlockQty > row.onHandQty) {
      const branch = data.locations.find((l) => l.id === row.locationId);
      const item = data.items.find((i) => i.id === row.itemId);
      fail(
        [
          branch?.name,
          item?.name,
          "Maintenance and blocked quantities exceed stock on hand."
        ].filter(Boolean).join(" / "),
        ["inventory", idx]
      );
      break;
    }
  }
  const keys = new Set(data.inventory.map((r) => JSON.stringify([r.locationId, r.itemId])));
  if (data.inventory.length !== data.locations.length * data.items.length || data.locations.some(
    (l) => data.items.some((i) => !keys.has(JSON.stringify([l.id, i.id])))
  )) {
    fail("Every item needs one stock record for each branch.", ["inventory"]);
  }
});
var upsertLocationSchema = z.object({
  id: safeIdSchema.optional(),
  code: textSchema.max(32),
  name: textSchema.max(200),
  badge: textSchema.max(100).default("Branch"),
  city: textSchema.max(120),
  phone: textSchema.max(40),
  email: z.email(),
  hours: textSchema.max(200),
  address: textSchema.max(500),
  timeZone: textSchema.max(80).default("Asia/Kolkata"),
  supportsPickup: z.boolean().default(true),
  supportsDelivery: z.boolean().default(true),
  active: z.boolean().default(true),
  sortOrder: nonNegativeIntSchema.optional()
}).refine((l) => l.supportsPickup || l.supportsDelivery, "Select pickup or delivery.");
var upsertCategorySchema = z.object({
  id: safeIdSchema.optional(),
  code: textSchema.max(32),
  name: textSchema.max(200),
  shortDesc: z.string().max(1e3).default(""),
  image: optionalImageSchema.default(""),
  active: z.boolean().default(true),
  sortOrder: nonNegativeIntSchema.optional()
});
var stockByLocationEntrySchema = z.union([
  nonNegativeIntSchema,
  z.object({
    onHandQty: nonNegativeIntSchema,
    maintenanceQty: nonNegativeIntSchema.default(0),
    adminBlockQty: nonNegativeIntSchema.default(0)
  }).refine(
    (s) => s.maintenanceQty + s.adminBlockQty <= s.onHandQty,
    "Maintenance and blocked quantities exceed stock on hand."
  )
]);
var upsertItemSchema = z.object({
  id: safeIdSchema.optional(),
  code: textSchema.max(32),
  categoryId: textSchema,
  name: textSchema.max(200),
  shortDesc: z.string().max(1e3).default(""),
  description: z.string().max(4e3).default(""),
  material: z.string().max(400).default(""),
  image: optionalImageSchema.default(""),
  unit: z.enum(ITEM_UNITS),
  dailyRate: nonNegativeIntSchema,
  hourlyRate: nonNegativeIntSchema,
  popular: z.boolean().optional(),
  active: z.boolean().default(true),
  sortOrder: nonNegativeIntSchema.optional(),
  stockByLocation: z.record(z.string().min(1), stockByLocationEntrySchema).optional()
});
var requestedItemLineSchema = z.object({
  itemId: textSchema,
  quantity: positiveIntSchema
});
function validateUniqueItems(items, ctx) {
  const seen = /* @__PURE__ */ new Set();
  for (let i = 0; i < items.length; i++) {
    if (seen.has(items[i].itemId)) {
      ctx.addIssue({
        code: "custom",
        path: ["items", i, "itemId"],
        message: "Duplicate items are not allowed in the same request."
      });
      return;
    }
    seen.add(items[i].itemId);
  }
}
function validateBookingWindowInput(data, ctx) {
  const hasIso = Boolean(data.startAt && data.endAt);
  const hasDates = Boolean(data.fromDate && data.toDate);
  if (!hasIso && !hasDates) {
    ctx.addIssue({
      code: "custom",
      message: "Provide either startAt/endAt or fromDate/toDate."
    });
    return;
  }
  try {
    if (hasIso) {
      normalizeWindowFromIso(data.rentalMode, data.startAt, data.endAt);
    } else {
      normalizeBookingWindow(
        data.rentalMode,
        data.fromDate,
        data.fromTime,
        data.toDate,
        data.toTime
      );
    }
  } catch (err) {
    ctx.addIssue({
      code: "custom",
      message: err instanceof Error ? err.message : "Invalid rental window."
    });
  }
}
var windowFields = {
  rentalMode: z.enum(RENTAL_MODES),
  fromDate: z.string().regex(DATE_REGEX, "Use YYYY-MM-DD date format.").optional(),
  fromTime: z.string().regex(TIME_REGEX, "Use HH:mm time format.").optional(),
  toDate: z.string().regex(DATE_REGEX, "Use YYYY-MM-DD date format.").optional(),
  toTime: z.string().regex(TIME_REGEX, "Use HH:mm time format.").optional(),
  startAt: z.iso.datetime({ offset: true }).optional(),
  endAt: z.iso.datetime({ offset: true }).optional()
};
var availabilityCheckSchema = z.object({
  locationId: textSchema,
  ...windowFields,
  items: z.array(requestedItemLineSchema).min(1, "Select at least one item.").max(200),
  excludeBookingId: textSchema.optional()
}).superRefine((data, ctx) => {
  validateUniqueItems(data.items, ctx);
  validateBookingWindowInput(data, ctx);
});
var createBookingSchema = z.object({
  locationId: textSchema,
  ...windowFields,
  outboundMethod: z.enum(OUTBOUND_METHODS),
  returnMethod: z.enum(RETURN_METHODS),
  deliveryAddress: z.string().trim().max(1e3).optional(),
  customerName: textSchema.max(200),
  customerPhone: phoneSchema,
  customerEmail: z.email().or(z.literal("")).optional(),
  customerNote: optionalTextSchema,
  items: z.array(requestedItemLineSchema).min(1, "Select at least one item.").max(200),
  idempotencyKey: z.string().trim().min(1).max(128).optional()
}).superRefine((data, ctx) => {
  validateUniqueItems(data.items, ctx);
  validateBookingWindowInput(data, ctx);
  if (data.outboundMethod === "DELIVERY" && !data.deliveryAddress?.trim()) {
    ctx.addIssue({
      code: "custom",
      path: ["deliveryAddress"],
      message: "Delivery address is required when venue delivery is selected."
    });
  }
});
var bookingTransitionSchema = z.object({
  action: z.enum(BOOKING_ACTIONS),
  reason: z.string().trim().max(2e3).optional(),
  note: z.string().trim().max(2e3).optional(),
  actor: z.string().trim().min(1).max(200).optional(),
  items: z.array(requestedItemLineSchema).min(1).max(200).optional()
}).superRefine((data, ctx) => {
  if ((data.action === "reject" || data.action === "revise") && !data.reason?.trim()) {
    ctx.addIssue({
      code: "custom",
      path: ["reason"],
      message: data.action === "reject" ? "A reason is required to reject a booking." : "A reason is required to revise a booking offer."
    });
  }
  if (data.items) {
    if (data.action !== "revise") {
      ctx.addIssue({
        code: "custom",
        path: ["items"],
        message: "Updated items can only be supplied with the revise action."
      });
    } else {
      validateUniqueItems(data.items, ctx);
    }
  }
});
var inventoryAdjustSchema = z.object({
  locationId: textSchema,
  itemId: textSchema,
  onHandQty: nonNegativeIntSchema.optional(),
  maintenanceQty: nonNegativeIntSchema.optional(),
  adminBlockQty: nonNegativeIntSchema.optional(),
  onHandDelta: signedIntDeltaSchema.optional(),
  maintenanceDelta: signedIntDeltaSchema.optional(),
  adminBlockDelta: signedIntDeltaSchema.optional(),
  reason: textSchema.max(500),
  actor: z.string().trim().min(1).max(200).optional()
}).superRefine((data, ctx) => {
  const hasAny = data.onHandQty !== void 0 || data.maintenanceQty !== void 0 || data.adminBlockQty !== void 0 || data.onHandDelta !== void 0 || data.maintenanceDelta !== void 0 || data.adminBlockDelta !== void 0;
  if (!hasAny) {
    ctx.addIssue({
      code: "custom",
      message: "Provide at least one stock quantity or delta to adjust."
    });
  }
  if (data.onHandQty !== void 0 && data.onHandDelta !== void 0) {
    ctx.addIssue({
      code: "custom",
      message: "Specify either onHandQty or onHandDelta, not both."
    });
  }
  if (data.maintenanceQty !== void 0 && data.maintenanceDelta !== void 0) {
    ctx.addIssue({
      code: "custom",
      message: "Specify either maintenanceQty or maintenanceDelta, not both."
    });
  }
  if (data.adminBlockQty !== void 0 && data.adminBlockDelta !== void 0) {
    ctx.addIssue({
      code: "custom",
      message: "Specify either adminBlockQty or adminBlockDelta, not both."
    });
  }
});
function applyInventoryAdjustment(current, input) {
  const nextOnHand = input.onHandQty !== void 0 ? input.onHandQty : current.onHandQty + (input.onHandDelta ?? 0);
  const nextMaintenance = input.maintenanceQty !== void 0 ? input.maintenanceQty : current.maintenanceQty + (input.maintenanceDelta ?? 0);
  const nextAdminBlock = input.adminBlockQty !== void 0 ? input.adminBlockQty : current.adminBlockQty + (input.adminBlockDelta ?? 0);
  if (nextOnHand < 0 || nextMaintenance < 0 || nextAdminBlock < 0) {
    return { ok: false, error: "Stock quantities cannot be negative." };
  }
  if (nextMaintenance + nextAdminBlock > nextOnHand) {
    return {
      ok: false,
      error: "Maintenance and blocked quantities exceed stock on hand."
    };
  }
  return {
    ok: true,
    next: {
      onHandQty: nextOnHand,
      maintenanceQty: nextMaintenance,
      adminBlockQty: nextAdminBlock
    },
    deltas: {
      onHandDelta: nextOnHand - current.onHandQty,
      maintenanceDelta: nextMaintenance - current.maintenanceQty,
      adminBlockDelta: nextAdminBlock - current.adminBlockQty
    }
  };
}
var inventoryTransferSchema = z.object({
  fromLocationId: textSchema,
  toLocationId: textSchema,
  itemId: textSchema,
  quantity: positiveIntSchema,
  reason: textSchema.max(500),
  actor: z.string().trim().min(1).max(200).optional()
}).refine(
  (data) => data.fromLocationId !== data.toLocationId,
  "Source and destination branches must be different."
);
var createMaintenanceSchema = z.object({
  locationId: textSchema,
  itemId: textSchema,
  quantity: positiveIntSchema,
  issueType: z.enum(ISSUE_TYPES),
  description: textSchema.max(2e3),
  reportedBy: textSchema.max(200),
  expectedCompletion: textSchema.max(100)
});
var updateMaintenanceStatusSchema = z.object({
  status: z.enum(MAINTENANCE_STATUSES),
  releaseBlock: z.boolean().optional(),
  actor: z.string().trim().min(1).max(200).optional()
});
var STAFF_ROLES2 = [
  "SUPER_ADMIN",
  "LOCATION_MANAGER",
  "OPERATIONS_STAFF",
  "MAINTENANCE_STAFF"
];
var loginSchema = z.object({
  email: z.email("Enter a valid email address.").transform((val) => val.trim().toLowerCase()),
  password: z.string().min(1, "Enter your password.").max(256)
});
var changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password.").max(256),
  newPassword: z.string().min(8, "New password must be at least 8 characters long.").max(256, "New password is too long.")
});
var createStaffUserSchema = z.object({
  email: z.email("Enter a valid email address.").transform((val) => val.trim().toLowerCase()),
  name: textSchema.max(200),
  role: z.enum(STAFF_ROLES2),
  locationId: safeIdSchema.nullable().optional(),
  password: z.string().min(8, "Password must be at least 8 characters long.").max(256, "Password is too long."),
  active: z.boolean().default(true)
}).superRefine((data, ctx) => {
  if (data.role !== "SUPER_ADMIN" && !data.locationId) {
    ctx.addIssue({
      code: "custom",
      path: ["locationId"],
      message: "Assign a branch for non-Super Admin staff accounts."
    });
  }
});
function formatZodIssue(error) {
  const issue = error.issues[0];
  if (!issue) return "Validation failed.";
  const path = issue.path.join(" / ");
  return [path, issue.message].filter(Boolean).join(" - ");
}

// server/repository.ts
var HttpError = class extends Error {
  status;
  code;
  details;
  constructor(status, code, message, details) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
};
function asPgError(err) {
  if (typeof err === "object" && err !== null && "code" in err) {
    return err;
  }
  return null;
}
function makeId(prefix) {
  return `${prefix}-${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}
function slugPart(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24) || "item";
}
function nowIstLabel(date = /* @__PURE__ */ new Date()) {
  return formatDisplayDateTime(date.getTime(), "TIMED");
}
function toIsoString(val) {
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}
var ACTION_AUDIT_MAP = {
  approve: "BOOKING_APPROVED",
  reject: "BOOKING_REJECTED",
  revise: "BOOKING_REVISED",
  accept_offer: "BOOKING_OFFER_ACCEPTED",
  decline_offer: "BOOKING_OFFER_DECLINED",
  cancel: "BOOKING_CANCELLED",
  confirm: "BOOKING_CONFIRMED",
  handover: "BOOKING_HANDED_OVER",
  return_initiate: "BOOKING_RETURN_INITIATED",
  complete: "BOOKING_COMPLETED"
};
function mapLocationRow(row) {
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
    active: Boolean(row.active)
  };
}
function mapCategoryRow(row) {
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    shortDesc: String(row.short_desc ?? ""),
    image: String(row.image ?? ""),
    active: Boolean(row.active)
  };
}
function mapItemRow(row) {
  return {
    id: String(row.id),
    code: String(row.code),
    categoryId: String(row.category_id),
    name: String(row.name),
    shortDesc: String(row.short_desc ?? ""),
    description: String(row.description ?? ""),
    image: String(row.image ?? ""),
    unit: String(row.unit),
    dailyRate: Number(row.daily_rate),
    hourlyRate: Number(row.hourly_rate),
    material: String(row.material ?? ""),
    ...row.popular ? { popular: true } : {},
    active: Boolean(row.active)
  };
}
function mapInventoryRow(row) {
  return {
    locationId: String(row.location_id),
    itemId: String(row.item_id),
    onHandQty: Number(row.on_hand_qty),
    maintenanceQty: Number(row.maintenance_qty),
    adminBlockQty: Number(row.admin_block_qty)
  };
}
function mapAuditRow(row) {
  return {
    id: String(row.id),
    timestamp: String(row.timestamp),
    actor: String(row.actor),
    role: String(row.role),
    locationId: String(row.location_id),
    action: String(row.action),
    entity: String(row.entity),
    details: String(row.details)
  };
}
function mapMaintenanceRow(row) {
  return {
    id: String(row.id),
    locationId: String(row.location_id),
    itemId: String(row.item_id),
    quantity: Number(row.quantity),
    issueType: String(row.issue_type),
    description: String(row.description ?? ""),
    status: String(row.status),
    reportedBy: String(row.reported_by),
    expectedCompletion: String(row.expected_completion),
    createdAt: nowIstLabel(row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at)))
  };
}
async function appendAuditLog(client, entry) {
  const id = makeId("aud");
  const timestamp = nowIstLabel();
  await client.query(
    `INSERT INTO public.audit_logs (id, timestamp, actor, role, location_id, action, entity, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [id, timestamp, entry.actor, entry.role, entry.locationId, entry.action, entry.entity, entry.details]
  );
  return { id, timestamp, ...entry };
}
async function appendMovement(client, entry) {
  if (entry.qtyDelta === 0) return;
  await client.query(
    `INSERT INTO public.inventory_movements
       (id, location_id, item_id, movement_type, qty_delta, reason, reference_type, reference_id, actor)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      makeId("mov"),
      entry.locationId,
      entry.itemId,
      entry.movementType,
      entry.qtyDelta,
      entry.reason,
      entry.referenceType ?? null,
      entry.referenceId ?? null,
      entry.actor ?? "Staff portal"
    ]
  );
}
async function readBusinessFromClient(client, includeManage) {
  const metaRes = await client.query(`SELECT revision FROM public.app_meta WHERE key = 'business'`);
  const profileRes = await client.query(`SELECT data FROM public.site_profile WHERE id = 'default'`);
  const locRes = await client.query(`SELECT * FROM public.locations ORDER BY sort_order ASC, name ASC`);
  const catRes = await client.query(`SELECT * FROM public.rental_categories ORDER BY sort_order ASC, name ASC`);
  const itemRes = await client.query(`SELECT * FROM public.rental_items ORDER BY sort_order ASC, name ASC`);
  const invRes = await client.query(`SELECT * FROM public.location_inventory ORDER BY location_id ASC, item_id ASC`);
  const histRes = includeManage ? await client.query(`SELECT * FROM public.audit_logs ORDER BY created_at DESC LIMIT 100`) : { rows: [] };
  if (!profileRes.rows[0]) {
    throw new HttpError(500, "PROFILE_MISSING", "Site profile has not been initialized in database.");
  }
  const revision = metaRes.rows[0] ? Number(metaRes.rows[0].revision) : 0;
  const profile = profileRes.rows[0].data;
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
      history: histRes.rows.map(mapAuditRow)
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
async function getPublicBusinessFromDb() {
  const client = await getPool().connect();
  try {
    return await readBusinessFromClient(client, false);
  } finally {
    client.release();
  }
}
async function getManageBusinessFromDb() {
  const client = await getPool().connect();
  try {
    return await readBusinessFromClient(client, true);
  } finally {
    client.release();
  }
}
async function getDbHealth() {
  const pool = getPool();
  const [timeRes, metaRes] = await Promise.all([
    pool.query(`SELECT now() AS db_time`),
    pool.query(`SELECT revision FROM public.app_meta WHERE key = 'business'`)
  ]);
  const dbTime = timeRes.rows[0]?.db_time;
  return {
    revision: metaRes.rows[0] ? Number(metaRes.rows[0].revision) : 0,
    dbTime: dbTime instanceof Date ? dbTime.toISOString() : String(dbTime)
  };
}
async function publishBusinessToDb(rawDraft) {
  const parsed = businessSchema.safeParse(rawDraft);
  if (!parsed.success) {
    throw new HttpError(422, "VALIDATION_ERROR", formatZodIssue(parsed.error));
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
          "REVISION_CONFLICT",
          "Someone else published changes. Reload before editing again."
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
      const prevInvMap = /* @__PURE__ */ new Map();
      for (const r of prevFullRes[3].rows) {
        prevInvMap.set(`${r.location_id}::${r.item_id}`, {
          onHand: Number(r.on_hand_qty),
          maint: Number(r.maintenance_qty),
          block: Number(r.admin_block_qty)
        });
      }
      const prevProfile = prevFullRes[4].rows[0]?.data ?? previous.profile;
      const nextLocIds = new Set(data.locations.map((l) => l.id));
      const nextCatIds = new Set(data.categories.map((c) => c.id));
      const nextItemIds = new Set(data.items.map((i) => i.id));
      const removedLocIds = [...prevLocIds].filter((id) => !nextLocIds.has(id));
      const removedCatIds = [...prevCatIds].filter((id) => !nextCatIds.has(id));
      const removedItemIds = [...prevItemIds].filter((id) => !nextItemIds.has(id));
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
            "LOCATION_IN_USE",
            "Cannot delete a branch that has bookings, maintenance tasks, or stock history. Deactivate it instead."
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
            "ITEM_IN_USE",
            "Cannot delete an item that has bookings, maintenance tasks, or stock history. Deactivate it instead."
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
            "CATEGORY_IN_USE",
            "Cannot delete a category that still has items assigned to it. Deactivate it instead."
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
            loc.id,
            loc.code,
            loc.name,
            loc.badge,
            loc.city,
            loc.address,
            loc.phone,
            loc.email,
            loc.hours,
            loc.timeZone,
            loc.supportsPickup,
            loc.supportsDelivery,
            loc.active,
            i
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
            item.id,
            item.code,
            item.categoryId,
            item.name,
            item.shortDesc,
            item.description,
            item.image,
            item.unit,
            item.dailyRate,
            item.hourlyRate,
            item.material,
            Boolean(item.popular),
            item.active,
            i
          ]
        );
      }
      let inventoryChanged = 0;
      for (const inv of data.inventory) {
        const prev = prevInvMap.get(`${inv.locationId}::${inv.itemId}`);
        const changed = !prev || prev.onHand !== inv.onHandQty || prev.maint !== inv.maintenanceQty || prev.block !== inv.adminBlockQty;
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
            movementType: prev ? "PUBLISH_ADJUSTMENT" : "OPENING_STOCK",
            qtyDelta: onHandDelta,
            reason: `Website publish v${nextRevision}`,
            referenceType: "PUBLISH",
            referenceId: `publish-${nextRevision}`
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
          removedItemIds
        ]);
      }
      if (removedCatIds.length > 0) {
        await client.query(`DELETE FROM public.rental_categories WHERE id = ANY($1::text[])`, [
          removedCatIds
        ]);
      }
      if (removedLocIds.length > 0) {
        await client.query(`DELETE FROM public.locations WHERE id = ANY($1::text[])`, [
          removedLocIds
        ]);
      }
      await client.query(
        `UPDATE public.app_meta SET revision = $1, updated_at = now() WHERE key = 'business'`,
        [nextRevision]
      );
      const sections = [];
      if (JSON.stringify(prevProfile) !== JSON.stringify(data.profile)) sections.push("profile");
      const addedCats = data.categories.filter((c) => !prevCatIds.has(c.id)).length;
      const addedItems = data.items.filter((i) => !prevItemIds.has(i.id)).length;
      const addedLocs = data.locations.filter((l) => !prevLocIds.has(l.id)).length;
      if (addedCats > 0 || removedCatIds.length > 0 || JSON.stringify(prevFullRes[1].rows.map(mapCategoryRow).sort((a, b) => a.id.localeCompare(b.id))) !== JSON.stringify([...data.categories].sort((a, b) => a.id.localeCompare(b.id)))) {
        sections.push(
          addedCats > 0 ? `categories (+${addedCats})` : "categories"
        );
      }
      if (addedItems > 0 || removedItemIds.length > 0 || JSON.stringify(prevFullRes[2].rows.map(mapItemRow).sort((a, b) => a.id.localeCompare(b.id))) !== JSON.stringify([...data.items].sort((a, b) => a.id.localeCompare(b.id)))) {
        sections.push(addedItems > 0 ? `items (+${addedItems})` : "items");
      }
      if (addedLocs > 0 || removedLocIds.length > 0 || JSON.stringify(prevFullRes[0].rows.map(mapLocationRow).sort((a, b) => a.id.localeCompare(b.id))) !== JSON.stringify([...data.locations].sort((a, b) => a.id.localeCompare(b.id)))) {
        sections.push(addedLocs > 0 ? `locations (+${addedLocs})` : "locations");
      }
      if (inventoryChanged > 0) sections.push(`inventory (${inventoryChanged} updated)`);
      await appendAuditLog(client, {
        actor: "Staff portal",
        role: "SUPER_ADMIN",
        locationId: "ALL",
        action: "WEBSITE_PUBLISHED",
        entity: `Version ${nextRevision}`,
        details: `Updated ${sections.join(", ") || "website"}`
      });
      return await readBusinessFromClient(client, true);
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const pgErr = asPgError(err);
    if (pgErr?.code === "23505") {
      throw new HttpError(409, "DUPLICATE_CODE", "A duplicate ID or code already exists.");
    }
    if (pgErr?.code === "23503") {
      throw new HttpError(422, "REFERENCE_CONFLICT", "Referenced record does not exist or is in use.");
    }
    if (pgErr?.code === "23514") {
      throw new HttpError(422, "CONSTRAINT_VIOLATION", "One or more values violate database rules.");
    }
    throw err;
  }
}
async function createLocationInDb(rawInput) {
  const parsed = upsertLocationSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, "VALIDATION_ERROR", formatZodIssue(parsed.error));
  }
  const input = parsed.data;
  const id = input.id ?? `loc-${slugPart(input.code)}-${randomUUID().slice(0, 6)}`;
  try {
    return await withTransaction(async (client) => {
      const sortOrder = input.sortOrder ?? Number(
        (await client.query(`SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM public.locations`)).rows[0].next
      );
      const res = await client.query(
        `INSERT INTO public.locations
           (id, code, name, badge, city, address, phone, email, hours, time_zone, supports_pickup, supports_delivery, active, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         RETURNING *`,
        [
          id,
          input.code,
          input.name,
          input.badge,
          input.city,
          input.address,
          input.phone,
          input.email,
          input.hours,
          input.timeZone,
          input.supportsPickup,
          input.supportsDelivery,
          input.active,
          sortOrder
        ]
      );
      const location = mapLocationRow(res.rows[0]);
      const itemsRes = await client.query(`SELECT id FROM public.rental_items ORDER BY sort_order ASC, name ASC`);
      const inventory = [];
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
        actor: "Staff portal",
        role: "SUPER_ADMIN",
        locationId: id,
        action: "LOCATION_CREATED",
        entity: `${location.name} (${location.code})`,
        details: `Added branch ${location.name} in ${location.city}.`
      });
      return { location, inventory };
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const pgErr = asPgError(err);
    if (pgErr?.code === "23505") {
      throw new HttpError(409, "DUPLICATE_CODE", `A branch with ID or code "${input.code}" already exists.`);
    }
    throw err;
  }
}
async function createCategoryInDb(rawInput) {
  const parsed = upsertCategorySchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, "VALIDATION_ERROR", formatZodIssue(parsed.error));
  }
  const input = parsed.data;
  const id = input.id ?? `cat-${slugPart(input.name)}-${randomUUID().slice(0, 6)}`;
  try {
    return await withTransaction(async (client) => {
      const sortOrder = input.sortOrder ?? Number(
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
        actor: "Staff portal",
        role: "SUPER_ADMIN",
        locationId: "ALL",
        action: "CATEGORY_CREATED",
        entity: `${category.name} (${category.code})`,
        details: `Added category ${category.name}.`
      });
      return category;
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const pgErr = asPgError(err);
    if (pgErr?.code === "23505") {
      throw new HttpError(409, "DUPLICATE_CODE", `A category with ID or code "${input.code}" already exists.`);
    }
    throw err;
  }
}
async function createItemInDb(rawInput) {
  const parsed = upsertItemSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, "VALIDATION_ERROR", formatZodIssue(parsed.error));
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
        throw new HttpError(422, "CATEGORY_NOT_FOUND", "Select a valid category.");
      }
      const sortOrder = input.sortOrder ?? Number(
        (await client.query(`SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM public.rental_items`)).rows[0].next
      );
      const res = await client.query(
        `INSERT INTO public.rental_items
           (id, code, category_id, name, short_desc, description, image, unit, daily_rate, hourly_rate, material, popular, active, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         RETURNING *`,
        [
          id,
          input.code,
          input.categoryId,
          input.name,
          input.shortDesc,
          input.description,
          input.image,
          input.unit,
          input.dailyRate,
          input.hourlyRate,
          input.material,
          Boolean(input.popular),
          input.active,
          sortOrder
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
            throw new HttpError(422, "LOCATION_NOT_FOUND", `Unknown branch ID: ${locId}`);
          }
        }
      }
      const inventory = [];
      const summaryParts = [];
      for (const locRow of locsRes.rows) {
        const locationId = String(locRow.id);
        const locName = String(locRow.name);
        const rawStock = input.stockByLocation?.[locationId];
        const onHandQty = typeof rawStock === "number" ? rawStock : rawStock?.onHandQty ?? 0;
        const maintenanceQty = typeof rawStock === "number" ? 0 : rawStock?.maintenanceQty ?? 0;
        const adminBlockQty = typeof rawStock === "number" ? 0 : rawStock?.adminBlockQty ?? 0;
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
            movementType: "OPENING_STOCK",
            qtyDelta: onHandQty,
            reason: `Opening stock for ${item.name}`,
            referenceType: "ITEM",
            referenceId: id
          });
        }
        inventory.push({ locationId, itemId: id, onHandQty, maintenanceQty, adminBlockQty });
        summaryParts.push(`${locName}: ${onHandQty}`);
      }
      await appendAuditLog(client, {
        actor: "Staff portal",
        role: "SUPER_ADMIN",
        locationId: "ALL",
        action: "ITEM_CREATED",
        entity: `${item.name} (${item.code})`,
        details: `Added item (${item.unit}, \u20B9${item.dailyRate}/day). Stock \u2014 ${summaryParts.join(", ")}.`
      });
      return { item, inventory };
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const pgErr = asPgError(err);
    if (pgErr?.code === "23505") {
      throw new HttpError(409, "DUPLICATE_CODE", `An item with ID or code "${input.code}" already exists.`);
    }
    if (pgErr?.code === "23514") {
      throw new HttpError(422, "CONSTRAINT_VIOLATION", "One or more item values violate database rules.");
    }
    throw err;
  }
}
async function updateBranchStockInDb(rawInput) {
  const parsed = inventoryAdjustSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, "VALIDATION_ERROR", formatZodIssue(parsed.error));
  }
  const input = parsed.data;
  const actor = input.actor ?? "Staff portal";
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
      throw new HttpError(404, "INVENTORY_NOT_FOUND", "Inventory record not found for that branch and item.");
    }
    const current = {
      onHandQty: Number(row.on_hand_qty),
      maintenanceQty: Number(row.maintenance_qty),
      adminBlockQty: Number(row.admin_block_qty)
    };
    const adjusted = applyInventoryAdjustment(current, input);
    if (!adjusted.ok) {
      throw new HttpError(422, "INVALID_STOCK_LEVEL", adjusted.error);
    }
    const { next, deltas } = adjusted;
    const anyChanged = deltas.onHandDelta !== 0 || deltas.maintenanceDelta !== 0 || deltas.adminBlockDelta !== 0;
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
          movementType: "STOCK_ADJUSTED",
          qtyDelta: deltas.onHandDelta,
          reason: input.reason,
          referenceType: "ADJUSTMENT",
          actor
        });
      }
      if (deltas.maintenanceDelta !== 0) {
        await appendMovement(client, {
          locationId: input.locationId,
          itemId: input.itemId,
          movementType: "MAINTENANCE_ADJUSTED",
          qtyDelta: deltas.maintenanceDelta,
          reason: input.reason,
          referenceType: "ADJUSTMENT",
          actor
        });
      }
      if (deltas.adminBlockDelta !== 0) {
        await appendMovement(client, {
          locationId: input.locationId,
          itemId: input.itemId,
          movementType: "ADMIN_BLOCK_ADJUSTED",
          qtyDelta: deltas.adminBlockDelta,
          reason: input.reason,
          referenceType: "ADJUSTMENT",
          actor
        });
      }
      await appendAuditLog(client, {
        actor,
        role: "LOCATION_MANAGER",
        locationId: input.locationId,
        action: "STOCK_ADJUSTED",
        entity: `${row.item_name} @ ${row.location_name}`,
        details: `${input.reason} (onHand ${current.onHandQty}\u2192${next.onHandQty}, maint ${current.maintenanceQty}\u2192${next.maintenanceQty}, block ${current.adminBlockQty}\u2192${next.adminBlockQty})`
      });
    }
    return {
      locationId: input.locationId,
      itemId: input.itemId,
      ...next,
      available: next.onHandQty - next.maintenanceQty - next.adminBlockQty,
      version: nextVersion
    };
  });
}
async function transferStockInDb(rawInput) {
  const parsed = inventoryTransferSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, "VALIDATION_ERROR", formatZodIssue(parsed.error));
  }
  const input = parsed.data;
  const actor = input.actor ?? "Staff portal";
  const transferId = makeId("xfr");
  return withTransaction(async (client) => {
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
      throw new HttpError(404, "INVENTORY_NOT_FOUND", "Item inventory record missing at source or destination branch.");
    }
    const srcOnHand = Number(src.on_hand_qty);
    const srcMaint = Number(src.maintenance_qty);
    const srcBlock = Number(src.admin_block_qty);
    const srcUnblocked = srcOnHand - srcMaint - srcBlock;
    if (srcUnblocked < input.quantity) {
      throw new HttpError(
        409,
        "INSUFFICIENT_STOCK",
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
      movementType: "TRANSFER_OUT",
      qtyDelta: -input.quantity,
      reason: `${input.reason} (to ${dst.location_name})`,
      referenceType: "TRANSFER",
      referenceId: transferId,
      actor
    });
    await appendMovement(client, {
      locationId: input.toLocationId,
      itemId: input.itemId,
      movementType: "TRANSFER_IN",
      qtyDelta: input.quantity,
      reason: `${input.reason} (from ${src.location_name})`,
      referenceType: "TRANSFER",
      referenceId: transferId,
      actor
    });
    await appendAuditLog(client, {
      actor,
      role: "SUPER_ADMIN",
      locationId: input.fromLocationId,
      action: "STOCK_TRANSFERRED",
      entity: String(src.item_name),
      details: `Transferred ${input.quantity} from ${src.location_name} (${srcOnHand}\u2192${nextSrcOnHand}) to ${dst.location_name} (${dst.on_hand_qty}\u2192${nextDstOnHand}). Reason: ${input.reason}`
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
        available: nextSrcOnHand - srcMaint - srcBlock
      },
      to: {
        locationId: input.toLocationId,
        itemId: input.itemId,
        onHandQty: nextDstOnHand,
        maintenanceQty: Number(dst.maintenance_qty),
        adminBlockQty: Number(dst.admin_block_qty),
        available: nextDstOnHand - Number(dst.maintenance_qty) - Number(dst.admin_block_qty)
      }
    };
  });
}
async function fetchOverlappingActiveBookings(client, locationId, startAt, endAt) {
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
  const byBooking = /* @__PURE__ */ new Map();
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
        items: []
      };
      byBooking.set(id, entry);
    }
    entry.items.push({ itemId: String(row.item_id), quantity: Number(row.quantity) });
  }
  return [...byBooking.values()];
}
async function checkAvailabilityInDb(rawInput) {
  const parsed = availabilityCheckSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, "VALIDATION_ERROR", formatZodIssue(parsed.error));
  }
  const input = parsed.data;
  const win = input.startAt && input.endAt ? normalizeWindowFromIso(input.rentalMode, input.startAt, input.endAt) : normalizeBookingWindow(
    input.rentalMode,
    input.fromDate,
    input.fromTime,
    input.toDate,
    input.toTime
  );
  const client = await getPool().connect();
  try {
    const locCheck = await client.query(`SELECT id FROM public.locations WHERE id = $1`, [
      input.locationId
    ]);
    if (locCheck.rows.length === 0) {
      throw new HttpError(404, "LOCATION_NOT_FOUND", "Branch not found.");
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
      excludeBookingId: input.excludeBookingId
    });
    return {
      ...result,
      durationUnits: win.durationUnits,
      label: win.label,
      displayFrom: win.displayFrom,
      displayTo: win.displayTo
    };
  } finally {
    client.release();
  }
}
async function hydrateBookings(client, bookingRows) {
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
  const itemsByBk = /* @__PURE__ */ new Map();
  for (const r of itemsRes.rows) {
    const bkId = String(r.booking_id);
    const list = itemsByBk.get(bkId) ?? [];
    list.push({
      itemId: String(r.item_id),
      quantity: Number(r.quantity),
      unitRateSnapshot: Number(r.unit_rate_snapshot),
      lineTotalSnapshot: Number(r.line_total_snapshot)
    });
    itemsByBk.set(bkId, list);
  }
  const histByBk = /* @__PURE__ */ new Map();
  for (const r of histRes.rows) {
    const bkId = String(r.booking_id);
    const list = histByBk.get(bkId) ?? [];
    list.push({
      id: String(r.id),
      label: String(r.label),
      timestamp: nowIstLabel(r.created_at instanceof Date ? r.created_at : new Date(String(r.created_at))),
      actor: String(r.actor),
      ...r.note ? { note: String(r.note) } : {}
    });
    histByBk.set(bkId, list);
  }
  return bookingRows.map((row) => {
    const id = String(row.id);
    return {
      id,
      bookingNumber: String(row.booking_number),
      customerName: String(row.customer_name),
      customerEmail: String(row.customer_email ?? ""),
      customerPhone: String(row.customer_phone),
      locationId: String(row.location_id),
      rentalMode: String(row.rental_mode),
      startAt: toIsoString(row.start_at),
      endAt: toIsoString(row.end_at),
      displayFrom: String(row.display_from),
      displayTo: String(row.display_to),
      status: String(row.status),
      paymentStatus: String(row.payment_status),
      fulfilmentStatus: String(row.fulfilment_status),
      outboundMethod: String(row.outbound_method),
      returnMethod: String(row.return_method),
      ...row.delivery_address ? { deliveryAddress: String(row.delivery_address) } : {},
      items: itemsByBk.get(id) ?? [],
      subtotal: Number(row.subtotal),
      deliveryFee: Number(row.delivery_fee),
      estimatedTotal: Number(row.estimated_total),
      ...row.approval_due_at ? { approvalDueAt: String(row.approval_due_at) } : {},
      ...row.customer_note ? { customerNote: String(row.customer_note) } : {},
      ...row.admin_note ? { adminNote: String(row.admin_note) } : {},
      ...row.revised_reason ? { revisedReason: String(row.revised_reason) } : {},
      ...row.reject_reason ? { rejectReason: String(row.reject_reason) } : {},
      createdAt: nowIstLabel(row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at))),
      timeline: histByBk.get(id) ?? []
    };
  });
}
async function createBookingInDb(rawInput, idempotencyKeyHeader) {
  const parsed = createBookingSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, "VALIDATION_ERROR", formatZodIssue(parsed.error));
  }
  const input = parsed.data;
  const idempotencyKey = idempotencyKeyHeader?.trim() || input.idempotencyKey || null;
  if (idempotencyKey && idempotencyKey.length > 128) {
    throw new HttpError(422, "VALIDATION_ERROR", "Idempotency key must be 128 characters or fewer.");
  }
  const win = input.startAt && input.endAt ? normalizeWindowFromIso(input.rentalMode, input.startAt, input.endAt) : normalizeBookingWindow(
    input.rentalMode,
    input.fromDate,
    input.fromTime,
    input.toDate,
    input.toTime
  );
  try {
    return await withTransaction(async (client) => {
      if (idempotencyKey) {
        await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [idempotencyKey]);
        const existingRes = await client.query(
          `SELECT * FROM public.bookings WHERE idempotency_key = $1`,
          [idempotencyKey]
        );
        if (existingRes.rows[0]) {
          const [hydrated2] = await hydrateBookings(client, existingRes.rows);
          return hydrated2;
        }
      }
      const locRes = await client.query(`SELECT * FROM public.locations WHERE id = $1`, [input.locationId]);
      const profileRes = await client.query(`SELECT data FROM public.site_profile WHERE id = 'default'`);
      const locRow = locRes.rows[0];
      if (!locRow) {
        throw new HttpError(404, "LOCATION_NOT_FOUND", "Selected branch was not found.");
      }
      if (!locRow.active) {
        throw new HttpError(422, "LOCATION_INACTIVE", "Selected branch is currently inactive.");
      }
      if (input.outboundMethod === "DELIVERY" && !locRow.supports_delivery) {
        throw new HttpError(422, "DELIVERY_UNAVAILABLE", "This branch does not offer venue delivery.");
      }
      if (input.outboundMethod === "PICKUP" && !locRow.supports_pickup) {
        throw new HttpError(422, "PICKUP_UNAVAILABLE", "This branch does not offer customer pickup.");
      }
      const profile = profileRes.rows[0]?.data ?? {
        name: "Mandap & More",
        deliveryFee: 0,
        collectionFee: 0
      };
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
      const itemById = /* @__PURE__ */ new Map();
      for (const r of itemRowsRes.rows) itemById.set(String(r.id), r);
      for (const itemId of sortedItemIds) {
        const itemRow = itemById.get(itemId);
        if (!itemRow) {
          throw new HttpError(422, "ITEM_NOT_FOUND", `Rental item not found: ${itemId}`);
        }
        if (!itemRow.active) {
          throw new HttpError(422, "ITEM_INACTIVE", `Item "${itemRow.name}" is currently unavailable.`);
        }
      }
      const invByItem = new Set(invLockRes.rows.map((r) => String(r.item_id)));
      for (const itemId of sortedItemIds) {
        if (!invByItem.has(itemId)) {
          const itemName = String(itemById.get(itemId)?.name ?? itemId);
          throw new HttpError(
            409,
            "INSUFFICIENT_AVAILABILITY",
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
        requestedItems: input.items
      });
      if (!availability.allAvailable) {
        const shortages = availability.items.filter((entry) => !entry.sufficient).map((entry) => ({
          ...entry,
          name: String(itemById.get(entry.itemId)?.name ?? entry.itemId)
        }));
        throw new HttpError(
          409,
          "INSUFFICIENT_AVAILABILITY",
          "One or more requested items do not have enough stock for your dates.",
          { items: shortages }
        );
      }
      const pricing = calculateBookingPricing({
        rentalMode: input.rentalMode,
        durationUnits: win.durationUnits,
        items: input.items.map((line) => {
          const itemRow = itemById.get(line.itemId);
          return {
            itemId: line.itemId,
            quantity: line.quantity,
            dailyRate: Number(itemRow.daily_rate),
            hourlyRate: Number(itemRow.hourly_rate),
            unit: String(itemRow.unit)
          };
        }),
        outboundMethod: input.outboundMethod,
        returnMethod: input.returnMethod,
        deliveryFeeRate: 0,
        collectionFeeRate: 0
      });
      const bookingId = makeId("bk");
      const locCode = String(locRow.code || "MM").toUpperCase().replace(/[^A-Z0-9]/g, "") || "MM";
      const istYear = Number(
        new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone: "Asia/Kolkata" }).format(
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
      const bookingNumber = `${locCode}-${istYear}-${String(seq).padStart(4, "0")}`;
      const approvalDueAt = nowIstLabel(new Date(Date.now() + 864e5));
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
          input.customerEmail ?? "",
          input.customerPhone,
          input.rentalMode,
          win.startAt,
          win.endAt,
          win.displayFrom,
          win.displayTo,
          input.outboundMethod,
          input.returnMethod,
          input.outboundMethod === "DELIVERY" ? input.deliveryAddress.trim() : null,
          pricing.subtotal,
          pricing.deliveryFee,
          pricing.estimatedTotal,
          approvalDueAt,
          input.customerNote ?? null,
          idempotencyKey
        ]
      );
      for (const line of pricing.items) {
        await client.query(
          `INSERT INTO public.booking_items
             (id, booking_id, item_id, quantity, unit_rate_snapshot, line_total_snapshot)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [
            makeId("bki"),
            bookingId,
            line.itemId,
            line.quantity,
            line.unitRateSnapshot,
            line.lineTotalSnapshot
          ]
        );
      }
      await client.query(
        `INSERT INTO public.booking_status_history (id, booking_id, from_status, to_status, actor, label, note)
         VALUES ($1,$2,NULL,'PENDING_APPROVAL',$3,'Booking request submitted',$4)`,
        [
          makeId("bsh"),
          bookingId,
          input.customerName,
          "Temporary multi-item hold created pending branch approval."
        ]
      );
      const itemSummary = pricing.items.map((line) => `${line.quantity} ${itemById.get(line.itemId)?.name ?? line.itemId}`).join(", ");
      await appendAuditLog(client, {
        actor: input.customerName,
        role: "CUSTOMER",
        locationId: input.locationId,
        action: "BOOKING_REQUESTED",
        entity: bookingNumber,
        details: `Held ${itemSummary} (${win.displayFrom} \u2013 ${win.displayTo}). Total \u20B9${pricing.estimatedTotal}.`
      });
      const [hydrated] = await hydrateBookings(client, insertRes.rows);
      return hydrated;
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const pgErr = asPgError(err);
    if (pgErr?.code === "23505" && idempotencyKey) {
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
    if (pgErr?.code === "23514") {
      throw new HttpError(422, "CONSTRAINT_VIOLATION", "Booking violates database constraints.");
    }
    throw err;
  }
}
async function listBookingsInDb(filters) {
  const conditions = [];
  const params = [];
  if (filters?.locationId && filters.locationId !== "ALL") {
    params.push(filters.locationId);
    conditions.push(`location_id = $${params.length}`);
  }
  if (filters?.status && filters.status !== "ALL") {
    params.push(filters.status);
    conditions.push(`status = $${params.length}`);
  }
  if (filters?.bookingNumber?.trim()) {
    params.push(filters.bookingNumber.trim());
    conditions.push(`upper(booking_number) = upper($${params.length})`);
  }
  if (filters?.phone?.trim()) {
    const digits = filters.phone.replace(/\D/g, "");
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
  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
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
async function getBookingByIdInDb(id) {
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
async function transitionBookingInDb(bookingId, rawInput) {
  const parsed = bookingTransitionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, "VALIDATION_ERROR", formatZodIssue(parsed.error));
  }
  const input = parsed.data;
  return withTransaction(async (client) => {
    const lockRes = await client.query(
      `SELECT * FROM public.bookings WHERE id = $1 FOR UPDATE`,
      [bookingId]
    );
    const row = lockRes.rows[0];
    if (!row) {
      throw new HttpError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    const fromStatus = String(row.status);
    const spec = getTransitionSpec(fromStatus, input.action);
    if (!spec) {
      throw new HttpError(
        409,
        "INVALID_TRANSITION",
        `Cannot perform "${input.action}" when booking status is "${fromStatus}".`
      );
    }
    const isCustomerAction = input.action === "accept_offer" || input.action === "decline_offer";
    const actor = input.actor ?? (isCustomerAction ? String(row.customer_name) : "Staff portal");
    const locationId = String(row.location_id);
    let nextSubtotal = Number(row.subtotal);
    let nextDeliveryFee = Number(row.delivery_fee);
    let nextEstimatedTotal = Number(row.estimated_total);
    if (input.action === "revise" && input.items) {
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
      const itemById = /* @__PURE__ */ new Map();
      for (const r of itemRowsRes.rows) itemById.set(String(r.id), r);
      for (const itemId of sortedItemIds) {
        if (!itemById.has(itemId)) {
          throw new HttpError(422, "ITEM_NOT_FOUND", `Rental item not found: ${itemId}`);
        }
      }
      const startAtIso = toIsoString(row.start_at);
      const endAtIso = toIsoString(row.end_at);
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
        excludeBookingId: bookingId
      });
      if (!availability.allAvailable) {
        const shortages = availability.items.filter((entry) => !entry.sufficient).map((entry) => ({
          ...entry,
          name: String(itemById.get(entry.itemId)?.name ?? entry.itemId)
        }));
        throw new HttpError(
          409,
          "INSUFFICIENT_AVAILABILITY",
          "Revised quantities exceed available stock for the booking dates.",
          { items: shortages }
        );
      }
      const rentalMode = String(row.rental_mode);
      const win = normalizeWindowFromIso(rentalMode, startAtIso, endAtIso);
      const profile = profileRes.rows[0]?.data ?? {
        deliveryFee: 0,
        collectionFee: 0
      };
      const pricing = calculateBookingPricing({
        rentalMode,
        durationUnits: win.durationUnits,
        items: input.items.map((line) => {
          const itemRow = itemById.get(line.itemId);
          return {
            itemId: line.itemId,
            quantity: line.quantity,
            dailyRate: Number(itemRow.daily_rate),
            hourlyRate: Number(itemRow.hourly_rate)
          };
        }),
        outboundMethod: String(row.outbound_method),
        returnMethod: String(row.return_method),
        deliveryFeeRate: 0,
        collectionFeeRate: 0
      });
      await client.query(`DELETE FROM public.booking_items WHERE booking_id = $1`, [bookingId]);
      for (const line of pricing.items) {
        await client.query(
          `INSERT INTO public.booking_items
             (id, booking_id, item_id, quantity, unit_rate_snapshot, line_total_snapshot)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [
            makeId("bki"),
            bookingId,
            line.itemId,
            line.quantity,
            line.unitRateSnapshot,
            line.lineTotalSnapshot
          ]
        );
      }
      nextSubtotal = pricing.subtotal;
      nextDeliveryFee = pricing.deliveryFee;
      nextEstimatedTotal = pricing.estimatedTotal;
    }
    const nextPayment = spec.paymentStatus ?? String(row.payment_status);
    const nextFulfilment = spec.fulfilmentStatus ?? String(row.fulfilment_status);
    const nextRejectReason = input.action === "reject" ? input.reason ?? null : row.reject_reason;
    const nextRevisedReason = input.action === "revise" ? input.reason ?? null : row.revised_reason;
    const nextAdminNote = !isCustomerAction && input.note ? input.note : row.admin_note;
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
        nextAdminNote
      ]
    );
    const historyNote = input.reason || input.note || null;
    await client.query(
      `INSERT INTO public.booking_status_history
         (id, booking_id, from_status, to_status, actor, label, note)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [makeId("bsh"), bookingId, fromStatus, spec.to, actor, spec.label, historyNote]
    );
    await appendAuditLog(client, {
      actor,
      role: isCustomerAction ? "CUSTOMER" : "LOCATION_MANAGER",
      locationId,
      action: ACTION_AUDIT_MAP[input.action],
      entity: String(row.booking_number),
      details: `${spec.label} (${fromStatus} \u2192 ${spec.to})${historyNote ? `. ${historyNote}` : ""}`
    });
    const [hydrated] = await hydrateBookings(client, updatedRes.rows);
    return hydrated;
  });
}
async function listMaintenanceInDb(locationId) {
  const client = await getPool().connect();
  try {
    const res = locationId && locationId !== "ALL" ? await client.query(
      `SELECT * FROM public.maintenance_tasks WHERE location_id = $1 ORDER BY created_at DESC`,
      [locationId]
    ) : await client.query(`SELECT * FROM public.maintenance_tasks ORDER BY created_at DESC`);
    return res.rows.map(mapMaintenanceRow);
  } finally {
    client.release();
  }
}
async function createMaintenanceInDb(rawInput) {
  const parsed = createMaintenanceSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, "VALIDATION_ERROR", formatZodIssue(parsed.error));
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
      throw new HttpError(404, "INVENTORY_NOT_FOUND", "Inventory record not found for that branch and item.");
    }
    const onHand = Number(inv.on_hand_qty);
    const maint = Number(inv.maintenance_qty);
    const block = Number(inv.admin_block_qty);
    const unblocked = onHand - maint - block;
    if (unblocked < input.quantity) {
      throw new HttpError(
        409,
        "INSUFFICIENT_STOCK",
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
    const taskId = makeId("mnt");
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
        input.expectedCompletion
      ]
    );
    await appendMovement(client, {
      locationId: input.locationId,
      itemId: input.itemId,
      movementType: "MAINTENANCE_BLOCK",
      qtyDelta: -input.quantity,
      reason: `${input.issueType}: ${input.description}`,
      referenceType: "MAINTENANCE",
      referenceId: taskId,
      actor: input.reportedBy
    });
    await appendAuditLog(client, {
      actor: input.reportedBy,
      role: "OPERATIONS_STAFF",
      locationId: input.locationId,
      action: "MAINTENANCE_CREATED",
      entity: taskId.toUpperCase(),
      details: `Blocked ${input.quantity} ${inv.item_name} at ${inv.location_name} (${input.issueType}).`
    });
    return {
      task: mapMaintenanceRow(taskRes.rows[0]),
      inventory: {
        locationId: input.locationId,
        itemId: input.itemId,
        onHandQty: onHand,
        maintenanceQty: nextMaint,
        adminBlockQty: block,
        available: onHand - nextMaint - block
      }
    };
  });
}
async function updateMaintenanceInDb(id, rawInput) {
  const parsed = updateMaintenanceStatusSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, "VALIDATION_ERROR", formatZodIssue(parsed.error));
  }
  const input = parsed.data;
  const actor = input.actor ?? "Staff portal";
  return withTransaction(async (client) => {
    const taskLock = await client.query(
      `SELECT * FROM public.maintenance_tasks WHERE id = $1 FOR UPDATE`,
      [id]
    );
    const existing = taskLock.rows[0];
    if (!existing) {
      throw new HttpError(404, "MAINTENANCE_NOT_FOUND", "Maintenance task not found.");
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
    const shouldRelease = prevStatus !== "COMPLETED" && input.status === "COMPLETED" && input.releaseBlock !== false;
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
          movementType: "MAINTENANCE_RELEASE",
          qtyDelta: released,
          reason: `Completed maintenance task ${id}`,
          referenceType: "MAINTENANCE",
          referenceId: id,
          actor
        });
      }
    }
    const updatedRes = await client.query(
      `UPDATE public.maintenance_tasks SET status = $2, updated_at = now() WHERE id = $1 RETURNING *`,
      [id, input.status]
    );
    await appendAuditLog(client, {
      actor,
      role: "OPERATIONS_STAFF",
      locationId,
      action: input.status === "COMPLETED" ? "MAINTENANCE_COMPLETED" : "MAINTENANCE_UPDATED",
      entity: id.toUpperCase(),
      details: `${inv.item_name} @ ${inv.location_name}: ${prevStatus} \u2192 ${input.status}${shouldRelease ? " (maintenance block released)" : ""}`
    });
    return {
      task: mapMaintenanceRow(updatedRes.rows[0]),
      inventory: {
        locationId,
        itemId,
        onHandQty: onHand,
        maintenanceQty: maint,
        adminBlockQty: block,
        available: onHand - maint - block
      }
    };
  });
}
async function listAuditLogsInDb(filters) {
  const limit = Math.min(Math.max(1, Math.floor(filters?.limit ?? 200)), 500);
  const client = await getPool().connect();
  try {
    const res = filters?.locationId && filters.locationId !== "ALL" ? await client.query(
      `SELECT * FROM public.audit_logs WHERE location_id = $1 OR location_id = 'ALL' ORDER BY created_at DESC LIMIT $2`,
      [filters.locationId, limit]
    ) : await client.query(
      `SELECT * FROM public.audit_logs ORDER BY created_at DESC LIMIT $1`,
      [limit]
    );
    return res.rows.map(mapAuditRow);
  } finally {
    client.release();
  }
}
async function getMaintenanceByIdInDb(id) {
  const client = await getPool().connect();
  try {
    const res = await client.query(`SELECT * FROM public.maintenance_tasks WHERE id = $1`, [id]);
    return res.rows[0] ? mapMaintenanceRow(res.rows[0]) : null;
  } finally {
    client.release();
  }
}
function mapStaffUserRow(row) {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    role: String(row.role),
    locationId: row.location_id ? String(row.location_id) : null,
    active: Boolean(row.active),
    lastLoginAt: row.last_login_at ? nowIstLabel(
      row.last_login_at instanceof Date ? row.last_login_at : new Date(String(row.last_login_at))
    ) : null,
    createdAt: nowIstLabel(
      row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at))
    )
  };
}
async function authenticateStaffInDb(rawInput) {
  const parsed = loginSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, "VALIDATION_ERROR", formatZodIssue(parsed.error));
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
      throw new HttpError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
    }
    await client.query(
      `UPDATE public.staff_users SET last_login_at = now(), updated_at = now() WHERE id = $1`,
      [row.id]
    );
    const user = {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: String(row.role),
      locationId: row.location_id ? String(row.location_id) : null
    };
    await appendAuditLog(client, {
      actor: user.name,
      role: user.role,
      locationId: user.locationId ?? "ALL",
      action: "STAFF_LOGIN",
      entity: user.email,
      details: "Signed in to staff portal."
    });
    return user;
  });
}
async function changeStaffPasswordInDb(staffId, rawInput) {
  const parsed = changePasswordSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, "VALIDATION_ERROR", formatZodIssue(parsed.error));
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
      throw new HttpError(401, "AUTH_REQUIRED", "Staff account is unavailable.");
    }
    if (!verifyPassword(input.currentPassword, String(row.password_hash))) {
      throw new HttpError(401, "INVALID_CREDENTIALS", "Current password is incorrect.");
    }
    const nextHash = hashPassword(input.newPassword);
    await client.query(
      `UPDATE public.staff_users SET password_hash = $2, updated_at = now() WHERE id = $1`,
      [staffId, nextHash]
    );
    await appendAuditLog(client, {
      actor: String(row.name),
      role: String(row.role),
      locationId: row.location_id ? String(row.location_id) : "ALL",
      action: "STAFF_PASSWORD_CHANGED",
      entity: String(row.email),
      details: "Updated staff account password."
    });
    return { ok: true };
  });
}
async function listStaffUsersInDb() {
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
async function createStaffUserInDb(rawInput, actorUser) {
  const parsed = createStaffUserSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new HttpError(422, "VALIDATION_ERROR", formatZodIssue(parsed.error));
  }
  const input = parsed.data;
  const locationId = input.role === "SUPER_ADMIN" ? input.locationId ?? null : input.locationId ?? null;
  try {
    return await withTransaction(async (client) => {
      if (locationId) {
        const locRes = await client.query(`SELECT id FROM public.locations WHERE id = $1`, [
          locationId
        ]);
        if (locRes.rows.length === 0) {
          throw new HttpError(422, "LOCATION_NOT_FOUND", "Selected branch was not found.");
        }
      }
      const dupRes = await client.query(
        `SELECT id FROM public.staff_users WHERE lower(email) = lower($1)`,
        [input.email]
      );
      if (dupRes.rows.length > 0) {
        throw new HttpError(409, "DUPLICATE_EMAIL", "A staff account with this email already exists.");
      }
      const id = makeId("staff");
      const passwordHash = hashPassword(input.password);
      const insertRes = await client.query(
        `INSERT INTO public.staff_users (id, email, name, role, location_id, password_hash, active)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, email, name, role, location_id, active, last_login_at, created_at`,
        [id, input.email, input.name, input.role, locationId, passwordHash, input.active]
      );
      await appendAuditLog(client, {
        actor: actorUser?.name ?? "Staff portal",
        role: actorUser?.role ?? "SUPER_ADMIN",
        locationId: locationId ?? "ALL",
        action: "STAFF_CREATED",
        entity: input.email,
        details: `Created ${input.role} account for ${input.name}${locationId ? ` (${locationId})` : ""}.`
      });
      return mapStaffUserRow(insertRes.rows[0]);
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const pgErr = asPgError(err);
    if (pgErr?.code === "23505") {
      throw new HttpError(409, "DUPLICATE_EMAIL", "A staff account with this email already exists.");
    }
    if (pgErr?.code === "23503") {
      throw new HttpError(422, "LOCATION_NOT_FOUND", "Selected branch was not found.");
    }
    throw err;
  }
}

// server/httpHandler.ts
function publicData(data) {
  const locations = data.locations.filter((l) => l.active);
  const categories = data.categories.filter((c) => c.active);
  const items = data.items.filter((i) => i.active && categories.some((c) => c.id === i.categoryId));
  const inventory = data.inventory.filter(
    (r) => items.some((i) => i.id === r.itemId) && locations.some((l) => l.id === r.locationId)
  );
  return { revision: data.revision, profile: data.profile, locations, categories, items, inventory };
}
function getFileStorePaths() {
  const directory = resolve(process.env.BUSINESS_DATA_DIR || ".business-data");
  return { directory, file: join(directory, "store.json") };
}
function readFileBusiness(defaultBusiness) {
  const { file } = getFileStorePaths();
  if (existsSync(file)) {
    return businessSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  }
  if (defaultBusiness) {
    return businessSchema.parse(defaultBusiness);
  }
  throw new HttpError(
    503,
    "DATABASE_REQUIRED",
    "DATABASE_URL is not configured and no local business store file exists."
  );
}
function isPostgresMode() {
  return !process.env.BUSINESS_DATA_DIR && hasDatabase();
}
var CUSTOMER_ALLOWED_ACTIONS = /* @__PURE__ */ new Set(["accept_offer", "decline_offer", "cancel"]);
var STATE_CHANGING_METHODS = /* @__PURE__ */ new Set(["POST", "PUT", "PATCH", "DELETE"]);
function jsonResponse(status, value, storage, extraHeaders) {
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Storage-Mode": storage,
    ...extraHeaders
  });
  return new Response(JSON.stringify(value), { status, headers });
}
function getEffectiveHost(request, parsedUrl) {
  const forwarded = request.headers.get("x-forwarded-host");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return request.headers.get("host") || parsedUrl.host;
}
function getIsSecure(request, ctx) {
  if (ctx?.isSecure !== void 0) {
    return ctx.isSecure;
  }
  const proto = request.headers.get("x-forwarded-proto");
  if (proto) {
    return proto.split(",")[0].trim().toLowerCase() === "https";
  }
  return request.url.startsWith("https://") || Boolean(process.env.VERCEL);
}
function checkSameOrigin(request, effectiveHost) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  return origin === `http://${effectiveHost}` || origin === `https://${effectiveHost}`;
}
function requireSameOrigin(request, effectiveHost) {
  if (!checkSameOrigin(request, effectiveHost)) {
    throw new HttpError(403, "FORBIDDEN", "Cross-origin request denied.");
  }
}
function requirePostgres(storage) {
  if (storage !== "postgres") {
    throw new HttpError(
      503,
      "DATABASE_REQUIRED",
      "This endpoint requires PostgreSQL (DATABASE_URL)."
    );
  }
}
function requireAuth(storage, session) {
  requirePostgres(storage);
  if (!session) {
    throw new HttpError(401, "AUTH_REQUIRED", "Please sign in to access the staff portal.");
  }
  return session;
}
function requireSuperAdmin(storage, session) {
  const user = requireAuth(storage, session);
  if (user.role !== "SUPER_ADMIN") {
    throw new HttpError(403, "FORBIDDEN", "Only Super Admin can perform this action.");
  }
  return user;
}
function requireLocationAccess(user, locationId) {
  if (!canAccessLocation(user, locationId)) {
    throw new HttpError(403, "FORBIDDEN", "You do not have access to this branch.");
  }
}
function decodeSegment(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    throw new HttpError(400, "INVALID_PATH", "Invalid URL encoding.");
  }
}
async function readJsonBody(request, maxBytes) {
  const contentType = (request.headers.get("content-type") || "").toLowerCase();
  if (!contentType.startsWith("application/json")) {
    throw new HttpError(415, "UNSUPPORTED_MEDIA_TYPE", "Expected JSON.");
  }
  const contentLength = request.headers.get("content-length");
  if (contentLength) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new HttpError(
        413,
        "PAYLOAD_TOO_LARGE",
        maxBytes >= 45e5 ? "Website data exceeds upload limit. Use smaller photos or HTTPS links." : "Request payload is too large."
      );
    }
  }
  let totalBytes = 0;
  const chunks = [];
  if (request.body) {
    const reader = request.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        try {
          await reader.cancel();
        } catch {
        }
        throw new HttpError(
          413,
          "PAYLOAD_TOO_LARGE",
          maxBytes >= 45e5 ? "Website data exceeds upload limit. Use smaller photos or HTTPS links." : "Request payload is too large."
        );
      }
      chunks.push(value);
    }
  }
  const buffer = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const text = new TextDecoder("utf-8").decode(buffer);
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "INVALID_JSON", "Invalid JSON.");
  }
}
async function handleWebApiRequest(request, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const storage = isPostgresMode() ? "postgres" : "file";
  const effectiveHost = getEffectiveHost(request, url);
  const isSecure = getIsSecure(request, ctx);
  const isLocal = Boolean(ctx?.isLocal);
  const manageUploadLimit = process.env.VERCEL ? 45e5 : 16e6;
  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Cache-Control": "no-store",
        "X-Storage-Mode": storage,
        Allow: "GET, POST, PUT, PATCH, DELETE, OPTIONS"
      }
    });
  }
  const session = storage === "postgres" ? readSessionFromCookieHeader(request.headers.get("cookie")) : null;
  const canManage = storage === "postgres" ? Boolean(session) : isLocal;
  try {
    if (STATE_CHANGING_METHODS.has(method)) {
      requireSameOrigin(request, effectiveHost);
    }
    if (path === "/api/health") {
      if (method !== "GET") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
      if (storage === "postgres") {
        const health = await getDbHealth();
        return jsonResponse(200, { ok: true, storage, ...health }, storage);
      }
      const data = readFileBusiness(ctx?.defaultBusiness);
      return jsonResponse(200, { ok: true, storage, revision: data.revision }, storage);
    }
    if (path === "/api/auth/me") {
      if (method !== "GET") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
      return jsonResponse(
        200,
        {
          authenticated: Boolean(session),
          user: session,
          storage,
          authRequired: storage === "postgres"
        },
        storage
      );
    }
    if (path === "/api/auth/login") {
      if (method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
      requirePostgres(storage);
      const input = await readJsonBody(request, 1e5);
      const user = await authenticateStaffInDb(input);
      let token;
      try {
        token = signSession(user);
      } catch (err) {
        if (typeof err === "object" && err !== null && "code" in err && err.code === "AUTH_NOT_CONFIGURED") {
          throw new HttpError(
            503,
            "AUTH_NOT_CONFIGURED",
            "Staff authentication secret is not configured on the server."
          );
        }
        throw err;
      }
      return jsonResponse(200, { user }, storage, {
        "Set-Cookie": formatSessionCookie(token, { secure: isSecure })
      });
    }
    if (path === "/api/auth/logout") {
      if (method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
      return jsonResponse(200, { ok: true }, storage, {
        "Set-Cookie": formatClearSessionCookie(isSecure)
      });
    }
    if (path === "/api/auth/change-password") {
      if (method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
      const user = requireAuth(storage, session);
      const input = await readJsonBody(request, 1e5);
      const result = await changeStaffPasswordInDb(user.id, input);
      return jsonResponse(200, result, storage);
    }
    if (path === "/api/staff") {
      const admin = requireSuperAdmin(storage, session);
      if (method === "GET") {
        const users = await listStaffUsersInDb();
        return jsonResponse(200, { users }, storage);
      }
      if (method === "POST") {
        const input = await readJsonBody(request, 1e5);
        const user = await createStaffUserInDb(input, admin);
        return jsonResponse(201, { user }, storage);
      }
      throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
    }
    if (path === "/business.json" || path === "/api/business") {
      if (method !== "GET") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
      const data = storage === "postgres" ? await getPublicBusinessFromDb() : publicData(readFileBusiness(ctx?.defaultBusiness));
      if (path === "/business.json") {
        if (storage === "file") {
          return jsonResponse(200, { ...data, canManage }, storage);
        }
        return jsonResponse(
          200,
          { ...data, canManage, authRequired: true, user: session },
          storage
        );
      }
      return jsonResponse(
        200,
        { ...data, canManage, storage, authRequired: storage === "postgres", user: session },
        storage
      );
    }
    if (path === "/api/business/manage") {
      if (storage === "postgres") {
        if (method === "GET") {
          requireAuth(storage, session);
          const data2 = await getManageBusinessFromDb();
          return jsonResponse(200, { ...data2, storage }, storage);
        }
        if (method === "PUT") {
          requireSuperAdmin(storage, session);
          const input2 = await readJsonBody(request, manageUploadLimit);
          const saved = await publishBusinessToDb(input2);
          return jsonResponse(200, { ...saved, storage }, storage);
        }
        throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
      }
      if (!isLocal) {
        throw new HttpError(
          403,
          "FORBIDDEN",
          "Open the staff portal on the server computer using localhost."
        );
      }
      if (method === "GET") {
        return jsonResponse(200, { ...readFileBusiness(ctx?.defaultBusiness), storage }, storage);
      }
      if (method !== "PUT") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
      const input = await readJsonBody(request, manageUploadLimit);
      const parsed = businessSchema.safeParse(input);
      if (!parsed.success) {
        throw new HttpError(422, "VALIDATION_ERROR", formatZodIssue(parsed.error));
      }
      const data = parsed.data;
      const previous = readFileBusiness(ctx?.defaultBusiness);
      if (previous.revision !== data.revision) {
        throw new HttpError(
          409,
          "REVISION_CONFLICT",
          "Someone else published changes. Reload before editing again."
        );
      }
      data.revision++;
      const sections = ["profile", "categories", "items", "locations", "inventory"].filter(
        (key) => JSON.stringify(previous[key]) !== JSON.stringify(data[key])
      );
      data.history = [
        {
          id: "publish-" + data.revision,
          timestamp: formatDisplayDateTime(Date.now(), "TIMED"),
          actor: "Staff portal",
          role: "SUPER_ADMIN",
          locationId: "ALL",
          action: "WEBSITE_PUBLISHED",
          entity: "Version " + data.revision,
          details: "Updated " + (sections.join(", ") || "website")
        },
        ...previous.history || []
      ].slice(0, 100);
      const { directory, file } = getFileStorePaths();
      mkdirSync(directory, { recursive: true });
      writeFileSync(file + ".tmp", JSON.stringify(data));
      renameSync(file + ".tmp", file);
      return jsonResponse(200, { ...data, storage }, storage);
    }
    if (path === "/api/categories") {
      if (method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
      requireSuperAdmin(storage, session);
      const input = await readJsonBody(request, 1e6);
      const category = await createCategoryInDb(input);
      return jsonResponse(201, { category }, storage);
    }
    if (path === "/api/items") {
      if (method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
      requireSuperAdmin(storage, session);
      const input = await readJsonBody(request, 25e5);
      const created = await createItemInDb(input);
      return jsonResponse(201, created, storage);
    }
    if (path === "/api/locations") {
      if (method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
      requireSuperAdmin(storage, session);
      const input = await readJsonBody(request, 1e6);
      const created = await createLocationInDb(input);
      return jsonResponse(201, created, storage);
    }
    if (path === "/api/availability/check") {
      if (method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
      const input = await readJsonBody(request, 1e6);
      if (storage === "postgres") {
        const result2 = await checkAvailabilityInDb(input);
        return jsonResponse(200, result2, storage);
      }
      const parsed = availabilityCheckSchema.safeParse(input);
      if (!parsed.success) {
        throw new HttpError(422, "VALIDATION_ERROR", formatZodIssue(parsed.error));
      }
      const reqData = parsed.data;
      const win = reqData.startAt && reqData.endAt ? normalizeWindowFromIso(reqData.rentalMode, reqData.startAt, reqData.endAt) : normalizeBookingWindow(
        reqData.rentalMode,
        reqData.fromDate,
        reqData.fromTime,
        reqData.toDate,
        reqData.toTime
      );
      const store = readFileBusiness(ctx?.defaultBusiness);
      if (!store.locations.some((l) => l.id === reqData.locationId)) {
        throw new HttpError(404, "LOCATION_NOT_FOUND", "Branch not found.");
      }
      const result = computeAvailabilityWindow({
        locationId: reqData.locationId,
        startAt: win.startAt,
        endAt: win.endAt,
        inventory: store.inventory,
        bookings: [],
        requestedItems: reqData.items,
        excludeBookingId: reqData.excludeBookingId
      });
      return jsonResponse(
        200,
        {
          ...result,
          durationUnits: win.durationUnits,
          label: win.label,
          displayFrom: win.displayFrom,
          displayTo: win.displayTo
        },
        storage
      );
    }
    if (path === "/api/bookings") {
      if (method === "GET") {
        requirePostgres(storage);
        const bookingNumber = url.searchParams.get("bookingNumber")?.trim() || void 0;
        const phone = url.searchParams.get("phone")?.trim() || void 0;
        const requestedLocation = url.searchParams.get("locationId")?.trim() || void 0;
        if (!session) {
          if (!bookingNumber) {
            throw new HttpError(
              401,
              "AUTH_REQUIRED",
              "Provide a booking reference number or sign in to view bookings."
            );
          }
          const bookings2 = await listBookingsInDb({ bookingNumber, phone });
          return jsonResponse(200, { bookings: bookings2 }, storage);
        }
        let effectiveLocation = requestedLocation;
        if (session.role !== "SUPER_ADMIN" && session.locationId) {
          if (requestedLocation && requestedLocation !== "ALL" && requestedLocation !== session.locationId) {
            throw new HttpError(403, "FORBIDDEN", "You do not have access to this branch.");
          }
          effectiveLocation = session.locationId;
        }
        const bookings = await listBookingsInDb({
          locationId: effectiveLocation,
          status: url.searchParams.get("status") || void 0,
          search: url.searchParams.get("search") || void 0,
          bookingNumber,
          phone
        });
        return jsonResponse(200, { bookings }, storage);
      }
      if (method === "POST") {
        requirePostgres(storage);
        const input = await readJsonBody(request, 1e6);
        const idempotencyKey = request.headers.get("idempotency-key") || void 0;
        const booking = await createBookingInDb(input, idempotencyKey);
        return jsonResponse(201, { booking }, storage);
      }
      throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
    }
    const bookingTransitionMatch = /^\/api\/bookings\/([^/]+)\/transition$/.exec(path);
    if (bookingTransitionMatch) {
      if (method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
      requirePostgres(storage);
      const id = decodeSegment(bookingTransitionMatch[1]);
      const input = await readJsonBody(request, 1e6);
      const action = typeof input === "object" && input !== null && "action" in input ? String(input.action) : "";
      if (!CUSTOMER_ALLOWED_ACTIONS.has(action)) {
        const user = requireAuth(storage, session);
        const existing = await getBookingByIdInDb(id);
        if (!existing) throw new HttpError(404, "BOOKING_NOT_FOUND", "Booking not found.");
        requireLocationAccess(user, existing.locationId);
      } else if (session) {
        const existing = await getBookingByIdInDb(id);
        if (!existing) throw new HttpError(404, "BOOKING_NOT_FOUND", "Booking not found.");
        requireLocationAccess(session, existing.locationId);
      } else if (action === "cancel") {
        const existing = await getBookingByIdInDb(id);
        if (!existing) throw new HttpError(404, "BOOKING_NOT_FOUND", "Booking not found.");
        if (existing.status === "CONFIRMED") {
          throw new HttpError(
            403,
            "FORBIDDEN",
            "Confirmed bookings cannot be cancelled online. Please contact your branch to modify or cancel."
          );
        }
      }
      const booking = await transitionBookingInDb(id, input);
      return jsonResponse(200, { booking }, storage);
    }
    const bookingByIdMatch = /^\/api\/bookings\/([^/]+)$/.exec(path);
    if (bookingByIdMatch) {
      if (method !== "GET") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
      const user = requireAuth(storage, session);
      const id = decodeSegment(bookingByIdMatch[1]);
      const booking = await getBookingByIdInDb(id);
      if (!booking) throw new HttpError(404, "BOOKING_NOT_FOUND", "Booking not found.");
      requireLocationAccess(user, booking.locationId);
      return jsonResponse(200, { booking }, storage);
    }
    if (path === "/api/inventory/adjust") {
      if (method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
      const user = requireAuth(storage, session);
      const input = await readJsonBody(request, 1e6);
      const parsed = inventoryAdjustSchema.safeParse(input);
      if (!parsed.success) {
        throw new HttpError(422, "VALIDATION_ERROR", formatZodIssue(parsed.error));
      }
      requireLocationAccess(user, parsed.data.locationId);
      const inventory = await updateBranchStockInDb({
        ...parsed.data,
        actor: parsed.data.actor ?? user.name
      });
      return jsonResponse(200, { inventory }, storage);
    }
    if (path === "/api/inventory/transfer") {
      if (method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
      const user = requireAuth(storage, session);
      const input = await readJsonBody(request, 1e6);
      const parsed = inventoryTransferSchema.safeParse(input);
      if (!parsed.success) {
        throw new HttpError(422, "VALIDATION_ERROR", formatZodIssue(parsed.error));
      }
      requireLocationAccess(user, parsed.data.fromLocationId);
      const transfer = await transferStockInDb({
        ...parsed.data,
        actor: parsed.data.actor ?? user.name
      });
      return jsonResponse(200, transfer, storage);
    }
    if (path === "/api/maintenance") {
      const user = requireAuth(storage, session);
      if (method === "GET") {
        const requestedLocation = url.searchParams.get("locationId")?.trim() || void 0;
        let effectiveLocation = requestedLocation;
        if (user.role !== "SUPER_ADMIN" && user.locationId) {
          if (requestedLocation && requestedLocation !== "ALL" && requestedLocation !== user.locationId) {
            throw new HttpError(403, "FORBIDDEN", "You do not have access to this branch.");
          }
          effectiveLocation = user.locationId;
        }
        const tasks = await listMaintenanceInDb(effectiveLocation);
        return jsonResponse(200, { tasks }, storage);
      }
      if (method === "POST") {
        const input = await readJsonBody(request, 1e6);
        const parsed = createMaintenanceSchema.safeParse(input);
        if (!parsed.success) {
          throw new HttpError(422, "VALIDATION_ERROR", formatZodIssue(parsed.error));
        }
        requireLocationAccess(user, parsed.data.locationId);
        const created = await createMaintenanceInDb(parsed.data);
        return jsonResponse(201, created, storage);
      }
      throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
    }
    const maintenanceByIdMatch = /^\/api\/maintenance\/([^/]+)$/.exec(path);
    if (maintenanceByIdMatch) {
      if (method !== "PATCH") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
      const user = requireAuth(storage, session);
      const id = decodeSegment(maintenanceByIdMatch[1]);
      const existing = await getMaintenanceByIdInDb(id);
      if (!existing) throw new HttpError(404, "MAINTENANCE_NOT_FOUND", "Maintenance task not found.");
      requireLocationAccess(user, existing.locationId);
      const input = await readJsonBody(request, 1e6);
      const updated = await updateMaintenanceInDb(id, input);
      return jsonResponse(200, updated, storage);
    }
    if (path === "/api/audit-logs") {
      if (method !== "GET") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method unavailable.");
      if (storage === "postgres") {
        const user = requireAuth(storage, session);
        const requestedLocation = url.searchParams.get("locationId")?.trim() || void 0;
        let effectiveLocation = requestedLocation;
        if (user.role !== "SUPER_ADMIN" && user.locationId) {
          if (requestedLocation && requestedLocation !== "ALL" && requestedLocation !== user.locationId) {
            throw new HttpError(403, "FORBIDDEN", "You do not have access to this branch.");
          }
          effectiveLocation = user.locationId;
        }
        const limitParam = url.searchParams.get("limit");
        const limit = limitParam ? Number(limitParam) : void 0;
        const logs = await listAuditLogsInDb({
          locationId: effectiveLocation,
          limit: Number.isFinite(limit) ? limit : void 0
        });
        return jsonResponse(200, { logs }, storage);
      }
      if (!isLocal) {
        throw new HttpError(
          403,
          "FORBIDDEN",
          "Open the staff portal on the server computer using localhost."
        );
      }
      const data = readFileBusiness(ctx?.defaultBusiness);
      return jsonResponse(200, { logs: data.history || [] }, storage);
    }
    throw new HttpError(404, "NOT_FOUND", "API endpoint not found.");
  } catch (error) {
    if (error instanceof HttpError) {
      return jsonResponse(
        error.status,
        {
          error: error.message,
          code: error.code,
          ...error.details !== void 0 ? { details: error.details } : {}
        },
        storage
      );
    }
    console.error("[api]", method, path, error);
    return jsonResponse(
      500,
      {
        error: "Unable to read or save business data. Check the server log.",
        code: "INTERNAL_ERROR"
      },
      storage
    );
  }
}

// server/vercelEntry.ts
function isSecureRequest(request) {
  const proto = request.headers.get("x-forwarded-proto");
  if (proto) {
    return proto.split(",")[0].trim().toLowerCase() === "https";
  }
  if (request.url.startsWith("https://")) {
    return true;
  }
  return Boolean(process.env.VERCEL);
}
async function handler(request) {
  try {
    return await handleWebApiRequest(request, {
      isLocal: false,
      isSecure: isSecureRequest(request)
    });
  } catch (error) {
    console.error("[vercel-api] unhandled error:", error);
    return new Response(
      JSON.stringify({
        error: "Unable to process request right now. Check server logs.",
        code: "INTERNAL_ERROR"
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store"
        }
      }
    );
  }
}
var GET = handler;
var POST = handler;
var PUT = handler;
var PATCH = handler;
var DELETE = handler;
var OPTIONS = handler;
export {
  DELETE,
  GET,
  OPTIONS,
  PATCH,
  POST,
  PUT
};
