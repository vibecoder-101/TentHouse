import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  SESSION_COOKIE_NAME,
  canAccessLocation,
  formatClearSessionCookie,
  formatSessionCookie,
  getSessionSecret,
  hashPassword,
  parseCookies,
  readSessionFromCookieHeader,
  signSession,
  verifyPassword,
  verifySession,
} from '../server/auth.ts';

function withEnv(overrides, fn) {
  const prev = {};
  for (const key of Object.keys(overrides)) {
    prev[key] = process.env[key];
    if (overrides[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = overrides[key];
    }
  }
  try {
    return fn();
  } finally {
    for (const key of Object.keys(overrides)) {
      if (prev[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prev[key];
      }
    }
  }
}

const sampleSuperAdmin = {
  id: 'staff-sa',
  email: 'sa@mandap.example',
  name: 'Super Admin',
  role: 'SUPER_ADMIN',
  locationId: null,
};

const sampleVjaManager = {
  id: 'staff-vja',
  email: 'vja@mandap.example',
  name: 'VJA Manager',
  role: 'LOCATION_MANAGER',
  locationId: 'loc-vja',
};

describe('auth: password hashing and verification', () => {
  it('generates unique salted scrypt hashes and rejects passwords under 8 chars', () => {
    const h1 = hashPassword('StrongPass#2026');
    const h2 = hashPassword('StrongPass#2026');
    assert.match(h1, /^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/);
    assert.match(h2, /^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/);
    assert.notEqual(h1, h2, 'Each hash must use a fresh random salt');
    assert.throws(() => hashPassword('short7'));
    assert.throws(() => hashPassword(''));
  });

  it('verifies matching password and rejects wrong or malformed hashes', () => {
    const stored = hashPassword('CorrectHorseBattery99');
    assert.equal(verifyPassword('CorrectHorseBattery99', stored), true);
    assert.equal(verifyPassword('WrongPassword99', stored), false);
    assert.equal(verifyPassword('', stored), false);
    assert.equal(verifyPassword('CorrectHorseBattery99', ''), false);
    assert.equal(verifyPassword('CorrectHorseBattery99', 'sha256:aa:bb'), false);
    assert.equal(verifyPassword('CorrectHorseBattery99', 'scrypt:onlytwo'), false);
    assert.equal(verifyPassword('CorrectHorseBattery99', 'scrypt:zzzz:1234'), false);
    assert.equal(verifyPassword('CorrectHorseBattery99', 'scrypt:abc:1234'), false);
  });
});

describe('auth: session secret policy', () => {
  it('throws AUTH_NOT_CONFIGURED in production or VERCEL when missing or < 32 chars', () => {
    for (const env of [
      { NODE_ENV: 'production', VERCEL: undefined, ADMIN_SESSION_SECRET: undefined },
      { NODE_ENV: 'production', VERCEL: undefined, ADMIN_SESSION_SECRET: 'too-short-secret' },
      { NODE_ENV: 'development', VERCEL: '1', ADMIN_SESSION_SECRET: undefined },
      { NODE_ENV: 'development', VERCEL: '1', ADMIN_SESSION_SECRET: 'x'.repeat(31) },
    ]) {
      withEnv(env, () => {
        assert.throws(
          () => getSessionSecret(),
          (err) => err && err.code === 'AUTH_NOT_CONFIGURED'
        );
      });
    }
  });

  it('returns configured secret when >= 32 chars and ephemeral secret in dev/test', () => {
    const longSecret = 'a'.repeat(40);
    withEnv({ NODE_ENV: 'production', VERCEL: '1', ADMIN_SESSION_SECRET: longSecret }, () => {
      assert.equal(getSessionSecret(), longSecret);
    });
    withEnv({ NODE_ENV: 'test', VERCEL: undefined, ADMIN_SESSION_SECRET: undefined }, () => {
      const s1 = getSessionSecret();
      const s2 = getSessionSecret();
      assert.ok(s1.length >= 32);
      assert.equal(s1, s2, 'Ephemeral dev secret stays stable within process');
    });
  });
});

describe('auth: session signing and verification', () => {
  const testSecret = 'test-session-secret-must-be-at-least-32-chars-long!';

  it('signs and verifies valid session token without leaking exp', () => {
    withEnv({ ADMIN_SESSION_SECRET: testSecret }, () => {
      const token = signSession(sampleSuperAdmin, 3600);
      const verified = verifySession(token);
      assert.deepEqual(verified, sampleSuperAdmin);
      assert.equal('exp' in verified, false);
    });
  });

  it('rejects tampered payload, tampered signature, expired token, and bad role', () => {
    withEnv({ ADMIN_SESSION_SECRET: testSecret }, () => {
      const token = signSession(sampleVjaManager, 3600);
      const [payloadB64, sigB64] = token.split('.');

      // Tampered payload
      const forgedPayload = Buffer.from(
        JSON.stringify({
          ...sampleVjaManager,
          role: 'SUPER_ADMIN',
          exp: Math.floor(Date.now() / 1000) + 3600,
        }),
        'utf8'
      ).toString('base64url');
      assert.equal(verifySession(`${forgedPayload}.${sigB64}`), null);

      // Tampered signature
      assert.equal(verifySession(`${payloadB64}.${sigB64.slice(0, -1)}X`), null);

      // Malformed tokens
      assert.equal(verifySession(null), null);
      assert.equal(verifySession(undefined), null);
      assert.equal(verifySession('not-a-token'), null);

      // Expired token
      const expired = signSession(sampleSuperAdmin, -10);
      assert.equal(verifySession(expired), null);

      // Unknown role even with valid signature
      const badRolePayload = Buffer.from(
        JSON.stringify({
          ...sampleSuperAdmin,
          role: 'ROOT_HACKER',
          exp: Math.floor(Date.now() / 1000) + 3600,
        }),
        'utf8'
      ).toString('base64url');
      const badRoleSig = createHmac('sha256', testSecret).update(badRolePayload).digest('base64url');
      assert.equal(verifySession(`${badRolePayload}.${badRoleSig}`), null);
    });
  });

  it('returns null from verifySession when secret is unconfigured in production', () => {
    const token = withEnv({ ADMIN_SESSION_SECRET: testSecret }, () =>
      signSession(sampleSuperAdmin, 3600)
    );
    withEnv({ NODE_ENV: 'production', VERCEL: '1', ADMIN_SESSION_SECRET: undefined }, () => {
      assert.equal(verifySession(token), null);
    });
  });
});

describe('auth: cookies and location access', () => {
  const testSecret = 'cookie-test-secret-must-be-at-least-32-chars-long!';

  it('parses cookies and reads session from Cookie header', () => {
    assert.deepEqual(parseCookies(undefined), {});
    assert.deepEqual(parseCookies('foo=bar; theme=ivory'), { foo: 'bar', theme: 'ivory' });

    withEnv({ ADMIN_SESSION_SECRET: testSecret }, () => {
      const token = signSession(sampleVjaManager, 3600);
      const header = `other=1; ${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; tail=2`;
      assert.deepEqual(readSessionFromCookieHeader(header), sampleVjaManager);
      assert.equal(readSessionFromCookieHeader('other=1'), null);
    });
  });

  it('formats HttpOnly SameSite=Lax cookies with optional Secure flag and clear cookie', () => {
    const insecure = formatSessionCookie('tok.sig', { secure: false, maxAge: 120 });
    assert.ok(insecure.startsWith(`${SESSION_COOKIE_NAME}=tok.sig;`));
    assert.match(insecure, /HttpOnly/);
    assert.match(insecure, /SameSite=Lax/);
    assert.match(insecure, /Path=\//);
    assert.match(insecure, /Max-Age=120/);
    assert.equal(insecure.includes('Secure'), false);

    const secure = formatSessionCookie('tok.sig', { secure: true });
    assert.match(secure, /; Secure$/);

    const cleared = formatClearSessionCookie(true);
    assert.match(cleared, /Max-Age=0/);
    assert.match(cleared, /HttpOnly/);
    assert.match(cleared, /SameSite=Lax/);
    assert.match(cleared, /; Secure$/);
  });

  it('enforces canAccessLocation across roles and assigned branches', () => {
    assert.equal(canAccessLocation(sampleSuperAdmin, 'loc-vja'), true);
    assert.equal(canAccessLocation(sampleSuperAdmin, 'loc-gnt'), true);
    assert.equal(canAccessLocation(sampleSuperAdmin, 'loc-hyd'), true);

    assert.equal(canAccessLocation(sampleVjaManager, 'loc-vja'), true);
    assert.equal(canAccessLocation(sampleVjaManager, 'loc-gnt'), false);
    assert.equal(canAccessLocation(sampleVjaManager, 'loc-hyd'), false);

    const globalOps = {
      id: 'staff-ops',
      email: 'ops@mandap.example',
      name: 'Global Ops',
      role: 'OPERATIONS_STAFF',
      locationId: null,
    };
    assert.equal(canAccessLocation(globalOps, 'loc-hyd'), true);
  });
});
