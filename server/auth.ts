import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export type StaffRole =
  | 'SUPER_ADMIN'
  | 'LOCATION_MANAGER'
  | 'OPERATIONS_STAFF'
  | 'MAINTENANCE_STAFF';

export const STAFF_ROLES: readonly StaffRole[] = [
  'SUPER_ADMIN',
  'LOCATION_MANAGER',
  'OPERATIONS_STAFF',
  'MAINTENANCE_STAFF',
];

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
  locationId: string | null;
}

export interface SessionPayload extends SessionUser {
  exp: number;
}

export const SESSION_COOKIE_NAME = 'mandap_staff_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_SALT_BYTES = 16;
const HEX_PATTERN = /^[0-9a-f]+$/i;

let ephemeralDevSecret: string | null = null;

function createAuthNotConfiguredError(message: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = 'AUTH_NOT_CONFIGURED';
  return err;
}

function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === 'string' && (STAFF_ROLES as readonly string[]).includes(value);
}

export function hashPassword(password: string): string {
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }
  const salt = randomBytes(SCRYPT_SALT_BYTES);
  const derived = scryptSync(password, salt, SCRYPT_KEY_LENGTH);
  return `scrypt:${salt.toString('hex')}:${derived.toString('hex')}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (typeof password !== 'string' || typeof storedHash !== 'string' || password.length === 0) {
    return false;
  }
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, saltHex, hashHex] = parts;
  if (
    saltHex.length === 0 ||
    saltHex.length % 2 !== 0 ||
    hashHex.length === 0 ||
    hashHex.length % 2 !== 0 ||
    !HEX_PATTERN.test(saltHex) ||
    !HEX_PATTERN.test(hashHex)
  ) {
    return false;
  }
  try {
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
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

export function getSessionSecret(): string {
  const configured = process.env.ADMIN_SESSION_SECRET;
  const isProduction = Boolean(process.env.VERCEL) || process.env.NODE_ENV === 'production';

  if (typeof configured === 'string' && configured.length >= 32) {
    return configured;
  }
  if (isProduction) {
    throw createAuthNotConfiguredError(
      'ADMIN_SESSION_SECRET must be set to at least 32 characters in production.',
    );
  }
  if (!ephemeralDevSecret) {
    ephemeralDevSecret = randomBytes(32).toString('hex');
  }
  return ephemeralDevSecret;
}

export function signSession(user: SessionUser, ttlSeconds = SESSION_TTL_SECONDS): string {
  const payload: SessionPayload = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    locationId: user.locationId,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signatureB64 = createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${signatureB64}`;
}

export function verifySession(token: string | undefined | null): SessionUser | null {
  if (!token || typeof token !== 'string') {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return null;
  }
  const [payloadB64, signatureB64] = parts;
  let secret: string;
  try {
    secret = getSessionSecret();
  } catch {
    return null;
  }
  try {
    const expectedSig = createHmac('sha256', secret).update(payloadB64).digest();
    const providedSig = Buffer.from(signatureB64, 'base64url');
    if (providedSig.length !== expectedSig.length || !timingSafeEqual(providedSig, expectedSig)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    const p = parsed as Record<string, unknown>;
    if (
      typeof p.id !== 'string' ||
      typeof p.email !== 'string' ||
      typeof p.name !== 'string' ||
      !isStaffRole(p.role) ||
      !(p.locationId === null || typeof p.locationId === 'string') ||
      typeof p.exp !== 'number' ||
      !Number.isFinite(p.exp) ||
      p.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return {
      id: p.id,
      email: p.email,
      name: p.name,
      role: p.role,
      locationId: p.locationId,
    };
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader: string | null | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') {
    return result;
  }
  for (const segment of cookieHeader.split(';')) {
    const eqIndex = segment.indexOf('=');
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

export function readSessionFromCookieHeader(cookieHeader: string | null | undefined): SessionUser | null {
  const cookies = parseCookies(cookieHeader);
  return verifySession(cookies[SESSION_COOKIE_NAME]);
}

export function formatSessionCookie(
  token: string,
  opts: { secure: boolean; maxAge?: number },
): string {
  const maxAge = Math.max(0, Math.floor(opts.maxAge ?? SESSION_TTL_SECONDS));
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${opts.secure ? '; Secure' : ''}`;
}

export function formatClearSessionCookie(secure: boolean): string {
  return `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure ? '; Secure' : ''}`;
}

export function canAccessLocation(user: SessionUser, locationId: string): boolean {
  return user.role === 'SUPER_ADMIN' || user.locationId === null || user.locationId === locationId;
}
