import { test } from 'vitest';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import http from 'node:http';
import {
  buildSecurityHeaders,
  createApp,
  isSameOriginRequest,
  resolveBindHost,
  sanitizeErrorForLog,
  shouldRefuseViteMiddleware,
} from '../server.ts';
import { createHmac } from 'node:crypto';
import {
  AuthConfigError,
  buildAuthConfigFromPassword,
  createSessionToken,
  generateSetupToken,
  inspectSessionToken,
  readAuthConfig,
  readAuthConfigAsync,
  SESSION_TTL_MS,
  SLIDING_REFRESH_THRESHOLD_MS,
} from './auth.ts';
import { LoginBackoffTracker, SlidingWindowRateLimiter } from './rateLimit.ts';
import { parseVitestCoverageSummary } from './coverageData.ts';

test('buildSecurityHeaders enforces strict CSP, nosniff, referrer, cross-domain, and permissions policies', () => {
  const prodHeaders = buildSecurityHeaders(true);
  assert.equal(prodHeaders['X-Content-Type-Options'], 'nosniff');
  assert.equal(prodHeaders['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.equal(
    prodHeaders['Permissions-Policy'],
    'camera=(), microphone=(), geolocation=(), payment=()'
  );
  assert.equal(prodHeaders['X-Permitted-Cross-Domain-Policies'], 'none');
  assert.equal(prodHeaders['Cross-Origin-Resource-Policy'], 'cross-origin');
  assert.ok(prodHeaders['Content-Security-Policy'].includes("default-src 'self'"));
  assert.ok(prodHeaders['Content-Security-Policy'].includes("script-src 'self'"));
  assert.ok(prodHeaders['Content-Security-Policy'].includes("object-src 'none'"));
  assert.equal(prodHeaders['Cross-Origin-Opener-Policy'], 'same-origin');
  // Ensure we do not block iframe preview embedding
  assert.equal(prodHeaders['X-Frame-Options'], undefined);
});

test('sanitizeErrorForLog redacts query keys, tokens, secrets, JSON fields, and header forms', () => {
  const raw =
    'Fetch failed for https://generativelanguage.googleapis.com/v1?key=AIzaSecret123&token=tok999 with Authorization: Bearer eyJhbGciOi.secret.sig Proxy-Authorization: Basic dXNlcjpwYXNz X-Auth-Token: xtok-777 {"api_key":"secret-json-key","password":"secret-pw","refresh_token":"rt-999","clientSecret":"cs-888","x-goog-api-key":"AIzaJsonGoogKey"} X-Api-Key: hdrSecret99 X-Goog-Api-Key: AIzaGoogHdr99';
  const redacted = sanitizeErrorForLog(raw);
  assert.ok(!redacted.includes('AIzaSecret123'));
  assert.ok(!redacted.includes('AIzaJsonGoogKey'));
  assert.ok(!redacted.includes('AIzaGoogHdr99'));
  assert.ok(!redacted.includes('tok999'));
  assert.ok(!redacted.includes('eyJhbGciOi.secret.sig'));
  assert.ok(!redacted.includes('dXNlcjpwYXNz'));
  assert.ok(!redacted.includes('xtok-777'));
  assert.ok(!redacted.includes('secret-json-key'));
  assert.ok(!redacted.includes('secret-pw'));
  assert.ok(!redacted.includes('rt-999'));
  assert.ok(!redacted.includes('cs-888'));
  assert.ok(!redacted.includes('hdrSecret99'));
  assert.ok(redacted.includes('key=[REDACTED]'));
  assert.ok(redacted.includes('token=[REDACTED]'));
  assert.ok(redacted.includes('Bearer [REDACTED]'));
});

test('isSameOriginRequest blocks cross-site fetches and mismatched origins', () => {
  assert.equal(
    isSameOriginRequest({ headers: { host: 'localhost:3000' } }),
    false
  );
  assert.equal(
    isSameOriginRequest({ headers: { host: 'localhost:3000', origin: 'http://localhost:3000' } }),
    true
  );
  assert.equal(
    isSameOriginRequest({
      headers: {
        host: 'internal:3000',
        'x-forwarded-host': 'app.preview.example',
        origin: 'https://app.preview.example',
      },
    }),
    false
  );
  assert.equal(
    isSameOriginRequest({ headers: { host: 'localhost:3000', origin: 'https://evil.example' } }),
    false
  );
  assert.equal(
    isSameOriginRequest({
      headers: {
        host: 'localhost:3000',
        origin: 'http://localhost:3000',
        'sec-fetch-site': 'cross-site',
      },
    }),
    false
  );
  assert.equal(
    isSameOriginRequest({ headers: { host: 'localhost:3000', origin: 'not-a-valid-url' } }),
    false
  );
});

test('SlidingWindowRateLimiter enforces maxRequests and recovers after window elapses', () => {
  const limiter = new SlidingWindowRateLimiter(1000, 2);
  const t0 = 10_000;

  assert.equal(limiter.check('1.2.3.4', t0).allowed, true);
  assert.equal(limiter.check('1.2.3.4', t0 + 100).allowed, true);
  const blocked = limiter.check('1.2.3.4', t0 + 200);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSeconds >= 1);

  const recovered = limiter.check('1.2.3.4', t0 + 1200);
  assert.equal(recovered.allowed, true);
});

test('createApp enforces auth, cross-origin, non-JSON, invalid schema, oversized, and rate-limited guards', async () => {
  const testPassword = 'test-workspace-password-16chars';
  const authConfig = buildAuthConfigFromPassword(
    testPassword,
    'test-session-secret-that-is-at-least-32-chars-long',
    'env'
  );
  const app = createApp({ authConfig });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // 0. Unauthenticated protected route returns 401
    const unauthHealthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(unauthHealthRes.status, 401);

    // 0b. Wrong password returns 401
    const badLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        Origin: baseUrl,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ password: 'wrong-password-attempt' }),
    });
    assert.equal(badLoginRes.status, 401);

    // 0c. Valid login issues HttpOnly session cookie
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        Origin: baseUrl,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ password: testPassword }),
    });
    assert.equal(loginRes.status, 200);
    const rawSetCookie = loginRes.headers.get('set-cookie');
    assert.ok(rawSetCookie && rawSetCookie.includes('ledgerguard_session='));
    const sessionCookie = rawSetCookie.split(';')[0];

    // 1. Authenticated health check includes security headers, CORP same-origin on /api, and no-store
    const healthRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Cookie: sessionCookie },
    });
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('cache-control'), 'no-store');
    assert.equal(healthRes.headers.get('x-permitted-cross-domain-policies'), 'none');
    assert.equal(healthRes.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.equal(healthRes.headers.get('cross-origin-opener-policy'), 'same-origin');

    // 2. Cross-origin POST blocked with 403
    const crossOriginRes = await fetch(`${baseUrl}/api/market/intelligence`, {
      method: 'POST',
      headers: {
        Cookie: sessionCookie,
        Origin: 'https://evil.example',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ focus: 'all' }),
    });
    assert.equal(crossOriginRes.status, 403);

    // 3. Non-JSON POST (e.g., text/plain CSRF form) blocked with 415
    const nonJsonRes = await fetch(`${baseUrl}/api/qa/analyze`, {
      method: 'POST',
      headers: {
        Cookie: sessionCookie,
        Origin: baseUrl,
        'Content-Type': 'text/plain',
      },
      body: 'not json',
    });
    assert.equal(nonJsonRes.status, 415);

    // 4. Invalid intelligence focus returns 400
    const badFocusRes = await fetch(`${baseUrl}/api/market/intelligence`, {
      method: 'POST',
      headers: {
        Cookie: sessionCookie,
        Origin: baseUrl,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ focus: 'arbitrary-prompt-override' }),
    });
    assert.equal(badFocusRes.status, 400);

    // 5. Oversized payload on /api/market/intelligence (>32kb) returns 413
    const oversizedRes = await fetch(`${baseUrl}/api/market/intelligence`, {
      method: 'POST',
      headers: {
        Cookie: sessionCookie,
        Origin: baseUrl,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ focus: 'all', pad: 'a'.repeat(40_000) }),
    });
    assert.equal(oversizedRes.status, 413);

    // 6. Rate limiter triggers 429 after 15 requests on AI endpoints (2 already sent above; 403/415 rejected before limiter)
    let got429 = false;
    let retryAfterHeader: string | null = null;
    for (let i = 0; i < 15; i += 1) {
      const res = await fetch(`${baseUrl}/api/qa/analyze`, {
        method: 'POST',
        headers: {
          Cookie: sessionCookie,
          Origin: baseUrl,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ screenName: 'x' }),
      });
      if (res.status === 429) {
        got429 = true;
        retryAfterHeader = res.headers.get('retry-after');
        break;
      }
    }
    assert.equal(got429, true);
    assert.ok(retryAfterHeader && Number(retryAfterHeader) >= 1);

    // 7. Logout revokes session jti so replaying the old cookie returns 401
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: {
        Cookie: sessionCookie,
        Origin: baseUrl,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    assert.equal(logoutRes.status, 200);

    const replayAfterLogout = await fetch(`${baseUrl}/api/health`, {
      headers: { Cookie: sessionCookie },
    });
    assert.equal(replayAfterLogout.status, 401);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});

test('readAuthConfig fails closed on invalid password/secret and /api/auth/setup requires setupToken', async () => {
  const prevPass = process.env.LEDGERGUARD_ACCESS_PASSWORD;
  const prevSecret = process.env.LEDGERGUARD_SESSION_SECRET;
  try {
    process.env.LEDGERGUARD_ACCESS_PASSWORD = 'too-short';
    delete process.env.LEDGERGUARD_SESSION_SECRET;
    assert.throws(() => readAuthConfig(), AuthConfigError);

    process.env.LEDGERGUARD_ACCESS_PASSWORD = 'valid-long-password-16chars';
    process.env.LEDGERGUARD_SESSION_SECRET = 'short-secret';
    assert.throws(() => readAuthConfig(), AuthConfigError);
    // Whitespace-only env vars must also fail closed rather than falling back to setup mode
    process.env.LEDGERGUARD_ACCESS_PASSWORD = '                    ';
    delete process.env.LEDGERGUARD_SESSION_SECRET;
    assert.throws(() => readAuthConfig(), AuthConfigError);
    await assert.rejects(() => readAuthConfigAsync(), AuthConfigError);

    delete process.env.LEDGERGUARD_ACCESS_PASSWORD;
    process.env.LEDGERGUARD_SESSION_SECRET = '                                ';
    assert.throws(() => readAuthConfig(), AuthConfigError);
    await assert.rejects(() => readAuthConfigAsync(), AuthConfigError);
  } finally {
    if (prevPass === undefined) delete process.env.LEDGERGUARD_ACCESS_PASSWORD;
    else process.env.LEDGERGUARD_ACCESS_PASSWORD = prevPass;
    if (prevSecret === undefined) delete process.env.LEDGERGUARD_SESSION_SECRET;
    else process.env.LEDGERGUARD_SESSION_SECRET = prevSecret;
  }

  const setupToken = 'one-time-setup-token-xyz123';
  const app = createApp({ authConfig: null, setupToken });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // /api/auth/session does not advertise needsSetup field (S1)
    const sessionRes = await fetch(`${baseUrl}/api/auth/session`);
    assert.equal(sessionRes.status, 200);
    const sessionBody = (await sessionRes.json()) as Record<string, unknown>;
    assert.equal(sessionBody.configured, false);
    assert.equal(sessionBody.authenticated, false);
    assert.equal('needsSetup' in sessionBody, false);

    // Missing or wrong setupToken returns 403
    const rejectedSetup = await fetch(`${baseUrl}/api/auth/setup`, {
      method: 'POST',
      headers: { Origin: baseUrl, 'Content-Type': 'application/json' },
      body: JSON.stringify({ setupToken: 'wrong-token', password: 'initial-workspace-password-16chars' }),
    });
    assert.equal(rejectedSetup.status, 403);

    // Valid setupToken succeeds and prevents subsequent claims (409)
    const acceptedSetup = await fetch(`${baseUrl}/api/auth/setup`, {
      method: 'POST',
      headers: { Origin: baseUrl, 'Content-Type': 'application/json' },
      body: JSON.stringify({ setupToken, password: 'initial-workspace-password-16chars' }),
    });
    assert.equal(acceptedSetup.status, 200);

    const repeatSetup = await fetch(`${baseUrl}/api/auth/setup`, {
      method: 'POST',
      headers: { Origin: baseUrl, 'Content-Type': 'application/json' },
      body: JSON.stringify({ setupToken, password: 'another-workspace-password-16chars' }),
    });
    assert.equal(repeatSetup.status, 409);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});

test('SlidingWindowRateLimiter enforces 10,000-bucket hard cap and prunes stale entries', () => {
  const limiter = new SlidingWindowRateLimiter(1000, 5);
  const t0 = 100_000;

  // Insert 10,050 active distinct keys within the current window
  for (let i = 0; i < 10_050; i += 1) {
    assert.equal(limiter.check(`ip-${i}`, t0).allowed, true);
  }

  // Oldest keys (ip-0..ip-49) were evicted by the 10,000 cap; newest key still tracked
  const buckets = (limiter as unknown as { buckets: Map<string, unknown> }).buckets;
  assert.ok(buckets.size <= 10_000);
  assert.equal(buckets.has('ip-0'), false);
  assert.equal(buckets.has('ip-10049'), true);

  // After window elapses, stale keys are pruned cleanly
  limiter.check('ip-fresh', t0 + 2000);
  assert.equal(buckets.size, 1);
});

test('Cross-origin auth requests do not consume auth rate limiters and whitespace passwords fail setup', async () => {
  const setupToken = 'one-time-setup-token-abc987';
  const app = createApp({ authConfig: null, setupToken });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // Flood cross-origin POSTs (> 40 global auth limit); all must return 403 without exhausting rate limiters
    for (let i = 0; i < 45; i += 1) {
      const evilRes = await fetch(`${baseUrl}/api/auth/setup`, {
        method: 'POST',
        headers: { Origin: 'https://attacker.example', 'Content-Type': 'application/json' },
        body: JSON.stringify({ setupToken: 'bad', password: '                ' }),
      });
      assert.equal(evilRes.status, 403);
    }

    // Legitimate same-origin setup still gets processed (not 429) and rejects whitespace-only password with 400
    const whitespaceRes = await fetch(`${baseUrl}/api/auth/setup`, {
      method: 'POST',
      headers: { Origin: baseUrl, 'Content-Type': 'application/json' },
      body: JSON.stringify({ setupToken, password: '                    ' }),
    });
    assert.equal(whitespaceRes.status, 400);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});

test('Concurrent POST /api/auth/setup requests serialize cleanly with one 200 and one 409', async () => {
  const setupToken = 'concurrent-setup-token-12345';
  const app = createApp({ authConfig: null, setupToken });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const [resA, resB] = await Promise.all([
      fetch(`${baseUrl}/api/auth/setup`, {
        method: 'POST',
        headers: { Origin: baseUrl, 'Content-Type': 'application/json' },
        body: JSON.stringify({ setupToken, password: 'concurrent-password-A-16ch' }),
      }),
      fetch(`${baseUrl}/api/auth/setup`, {
        method: 'POST',
        headers: { Origin: baseUrl, 'Content-Type': 'application/json' },
        body: JSON.stringify({ setupToken, password: 'concurrent-password-B-16ch' }),
      }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});

test('S1/S3: resolveBindHost binds 127.0.0.1 until configured, and Vite middleware refuses when dist exists without --dev', () => {
  assert.equal(resolveBindHost(null), '127.0.0.1');
  const configured = buildAuthConfigFromPassword(
    'configured-password-16chars',
    'configured-session-secret-at-least-32-chars',
    'env'
  );
  assert.equal(resolveBindHost(configured), '0.0.0.0');

  assert.equal(
    shouldRefuseViteMiddleware({ isProduction: false, hasDevFlag: false, distIndexExists: true }),
    true
  );
  assert.equal(
    shouldRefuseViteMiddleware({ isProduction: false, hasDevFlag: true, distIndexExists: true }),
    false
  );
  assert.equal(
    shouldRefuseViteMiddleware({ isProduction: true, hasDevFlag: false, distIndexExists: true }),
    false
  );
  assert.equal(
    shouldRefuseViteMiddleware({ isProduction: false, hasDevFlag: false, distIndexExists: false }),
    false
  );
});

test('S4/S5: session tokens use 2h TTL with sliding refresh and LoginBackoffTracker escalates delays on repeated failures', async () => {
  assert.equal(SESSION_TTL_MS, 2 * 60 * 60 * 1000);
  const secret = 'session-secret-for-sliding-refresh-32chars';
  const authConfig = buildAuthConfigFromPassword('valid-password-16chars', secret, 'env');
  const defaultToken = createSessionToken(secret);
  const inspectedDefault = inspectSessionToken(defaultToken, secret);
  assert.equal(inspectedDefault.valid, true);
  assert.ok(inspectedDefault.exp && inspectedDefault.exp - Date.now() <= SESSION_TTL_MS + 1000);

  // Near-expiry token triggers sliding refresh Set-Cookie header
  const nearExpiryToken = createSessionToken(secret, SLIDING_REFRESH_THRESHOLD_MS - 60_000);
  const app = createApp({ authConfig });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const res = await fetch(`${baseUrl}/api/health`, {
      headers: { Cookie: `ledgerguard_session=${encodeURIComponent(nearExpiryToken)}` },
    });
    assert.equal(res.status, 200);
    const refreshedCookie = res.headers.get('set-cookie');
    assert.ok(refreshedCookie && refreshedCookie.includes('ledgerguard_session='));
    assert.ok(!refreshedCookie.includes(encodeURIComponent(nearExpiryToken)));
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }

  // Per-IP + global exponential backoff
  const tracker = new LoginBackoffTracker({ ipFreeAttempts: 2, globalFreeAttempts: 4, baseDelayMs: 1000 });
  const t0 = 50_000;
  tracker.recordFailure('10.0.0.1', t0);
  tracker.recordFailure('10.0.0.1', t0 + 10);
  assert.equal(tracker.check('10.0.0.1', t0 + 20).allowed, true);
  tracker.recordFailure('10.0.0.1', t0 + 30);
  const blocked = tracker.check('10.0.0.1', t0 + 40);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1);
  tracker.recordSuccess('10.0.0.1');
  assert.equal(tracker.check('10.0.0.1', t0 + 50).allowed, true);
});

test('hardened auth, logging, LRU rate limiter, backoff pruning, and spoofed X-Forwarded-Proto cookie gating', async () => {
  const prevSetupToken = process.env.LEDGERGUARD_SETUP_TOKEN;
  const prevPass = process.env.LEDGERGUARD_ACCESS_PASSWORD;
  const prevSecret = process.env.LEDGERGUARD_SESSION_SECRET;
  const prevTrustProxy = process.env.TRUST_PROXY_HOPS;

  try {
    // 1. Weak or placeholder LEDGERGUARD_SETUP_TOKEN fails closed
    process.env.LEDGERGUARD_SETUP_TOKEN = 'too-short';
    assert.throws(() => generateSetupToken(), AuthConfigError);
    process.env.LEDGERGUARD_SETUP_TOKEN = 'replace-with-a-random-setup-token-at-least-16-chars';
    assert.throws(() => generateSetupToken(), AuthConfigError);
    process.env.LEDGERGUARD_SETUP_TOKEN = 'valid-custom-setup-token-12345';
    assert.equal(generateSetupToken(), 'valid-custom-setup-token-12345');

    // 2. readAuthConfig preserves exact password whitespace (no silent trimming)
    const paddedPassword = '  padded-secret-pw-16  ';
    process.env.LEDGERGUARD_ACCESS_PASSWORD = paddedPassword;
    process.env.LEDGERGUARD_SESSION_SECRET = 'secret-value-for-whitespace-pw-check-32c';
    const paddedConfig = readAuthConfig();
    assert.ok(paddedConfig);

    // 3. inspectSessionToken rejects missing/non-finite iat and iat > exp
    const secret = 'session-secret-for-iat-checks-at-least-32c';
    const makeSignedToken = (payload: Record<string, unknown>) => {
      const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
      const sig = createHmac('sha256', secret).update(b64).digest('base64url');
      return `${b64}.${sig}`;
    };
    const futureExp = Date.now() + 60_000;
    assert.equal(inspectSessionToken(makeSignedToken({ exp: futureExp, jti: 'j1' }), secret).valid, false);
    assert.equal(inspectSessionToken(makeSignedToken({ iat: futureExp + 1000, exp: futureExp, jti: 'j2' }), secret).valid, false);
    assert.equal(inspectSessionToken(makeSignedToken({ iat: 'bad', exp: futureExp, jti: 'j3' }), secret).valid, false);

    // 4. Expanded log redaction
    const rawLog =
      'setup_token=st-secret-999 x-goog-api-key=AIzaUrlKey123456789012345 {"password":"abc\\"def\\"ghi","token":"tok\\"123"} Authorization: Negotiate YIIABCdefgh12345 sk_live_1234567890abcdef ghp_1234567890abcdefghij AKIAIOSFODNN7EXAMPLE';
    const cleanLog = sanitizeErrorForLog(rawLog);
    for (const leaked of [
      'st-secret-999',
      'AIzaUrlKey123456789012345',
      'abc\\"def\\"ghi',
      'tok\\"123',
      'YIIABCdefgh12345',
      'sk_live_1234567890abcdef',
      'ghp_1234567890abcdefghij',
      'AKIAIOSFODNN7EXAMPLE',
    ]) {
      assert.ok(!cleanLog.includes(leaked), `Expected secret redacted: ${leaked}`);
    }

    // 5. SlidingWindowRateLimiter refreshes key recency on hit (LRU eviction)
    const limiter = new SlidingWindowRateLimiter(10_000, 5);
    const t0 = 500_000;
    limiter.check('ip-hot', t0);
    for (let i = 1; i < 10_000; i += 1) {
      limiter.check(`ip-${i}`, t0);
    }
    // Re-touch ip-hot so it moves to the tail before eviction triggers
    limiter.check('ip-hot', t0 + 1);
    limiter.check('ip-new', t0 + 2);
    const buckets = (limiter as unknown as { buckets: Map<string, unknown> }).buckets;
    assert.equal(buckets.has('ip-hot'), true);
    assert.equal(buckets.has('ip-1'), false);

    // 6. LoginBackoffTracker prunes expired per-IP entry during check()
    const tracker = new LoginBackoffTracker({ ipFreeAttempts: 1, globalFreeAttempts: 100, baseDelayMs: 1000, resetWindowMs: 5000 });
    tracker.recordFailure('203.0.113.9', t0);
    const perIp = (tracker as unknown as { perIp: Map<string, unknown> }).perIp;
    assert.equal(perIp.has('203.0.113.9'), true);
    assert.equal(tracker.check('203.0.113.9', t0 + 6000).allowed, true);
    assert.equal(perIp.has('203.0.113.9'), false);

    // 7. Spoofed X-Forwarded-Proto: https with TRUST_PROXY_HOPS=0 does not set Secure cookie in non-production
    process.env.TRUST_PROXY_HOPS = '0';
    const app = createApp({ authConfig: paddedConfig });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const addr = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${addr.port}`;
      const trimmedFail = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { Origin: baseUrl, 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: paddedPassword.trim() }),
      });
      assert.equal(trimmedFail.status, 401);

      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          Origin: baseUrl,
          'Content-Type': 'application/json',
          'X-Forwarded-Proto': 'https',
        },
        body: JSON.stringify({ password: paddedPassword }),
      });
      assert.equal(loginRes.status, 200);
      const setCookie = loginRes.headers.get('set-cookie') ?? '';
      assert.ok(setCookie.includes('ledgerguard_session='));
      assert.equal(/;\s*Secure\b/i.test(setCookie), false);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
  } finally {
    if (prevSetupToken === undefined) delete process.env.LEDGERGUARD_SETUP_TOKEN;
    else process.env.LEDGERGUARD_SETUP_TOKEN = prevSetupToken;
    if (prevPass === undefined) delete process.env.LEDGERGUARD_ACCESS_PASSWORD;
    else process.env.LEDGERGUARD_ACCESS_PASSWORD = prevPass;
    if (prevSecret === undefined) delete process.env.LEDGERGUARD_SESSION_SECRET;
    else process.env.LEDGERGUARD_SESSION_SECRET = prevSecret;
    if (prevTrustProxy === undefined) delete process.env.TRUST_PROXY_HOPS;
    else process.env.TRUST_PROXY_HOPS = prevTrustProxy;
  }
});

test('parseVitestCoverageSummary parses valid summaries, rejects bad shapes, and GET /api/coverage requires auth', async () => {
  const invalid = parseVitestCoverageSummary(null, '/repo', '2026-04-01T12:00:00.000Z');
  assert.equal(invalid.source, 'unavailable');
  assert.equal(invalid.modules.length, 0);

  const empty = parseVitestCoverageSummary({ total: {} }, '/repo', '2026-04-01T12:00:00.000Z');
  assert.equal(empty.source, 'unavailable');

  const valid = parseVitestCoverageSummary(
    {
      total: { statements: { total: 100, covered: 95, pct: 95 } },
      '/repo/src/lib/qaEngine.ts': {
        statements: { total: 100, covered: 98, pct: 98 },
        branches: { total: 50, covered: 46, pct: 92 },
        functions: { total: 20, covered: 20, pct: 100 },
        lines: { total: 100, covered: 98, pct: 98 },
      },
      '/repo/src/lib/customHelper.ts': {
        statements: { total: 10, covered: 8 },
        branches: { total: 10, covered: 7 },
      },
    },
    '/repo',
    '2026-04-01T12:00:00.000Z'
  );
  assert.equal(valid.source, 'vitest');
  assert.equal(valid.modules.length, 2);
  const qaMod = valid.modules.find((m) => m.modulePath === 'src/lib/qaEngine.ts');
  assert.ok(qaMod);
  assert.equal(qaMod.domain, 'Order Execution');
  assert.equal(qaMod.branchCoverage, 92);
  assert.equal(qaMod.invariants.every((i) => i.covered), true);

  const customMod = valid.modules.find((m) => m.modulePath === 'src/lib/customHelper.ts');
  assert.ok(customMod);
  assert.equal(customMod.statementCoverage, 80);
  assert.equal(customMod.invariants[0].covered, false);

  const testPassword = 'coverage-test-password-16chars';
  const authConfig = buildAuthConfigFromPassword(
    testPassword,
    'coverage-test-session-secret-at-least-32-chars',
    'env'
  );
  const app = createApp({ authConfig });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const unauthRes = await fetch(`${baseUrl}/api/coverage`);
    assert.equal(unauthRes.status, 401);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { Origin: baseUrl, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: testPassword }),
    });
    assert.equal(loginRes.status, 200);
    const cookie = (loginRes.headers.get('set-cookie') ?? '').split(';')[0];

    const covRes = await fetch(`${baseUrl}/api/coverage`, {
      headers: { Cookie: cookie },
    });
    assert.equal(covRes.status, 200);
    assert.equal(covRes.headers.get('cache-control'), 'no-store');
    const body = (await covRes.json()) as { source: string; modules: unknown[] };
    assert.ok(body.source === 'vitest' || body.source === 'unavailable');
    assert.ok(Array.isArray(body.modules));
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});



