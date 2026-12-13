import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSecurityHeaders } from '../server.ts';

test('buildSecurityHeaders enforces strict CSP, nosniff, referrer, and permissions policies', () => {
  const prodHeaders = buildSecurityHeaders(true);
  assert.equal(prodHeaders['X-Content-Type-Options'], 'nosniff');
  assert.equal(prodHeaders['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.equal(
    prodHeaders['Permissions-Policy'],
    'camera=(), microphone=(), geolocation=(), payment=()'
  );
  assert.ok(prodHeaders['Content-Security-Policy'].includes("default-src 'self'"));
  assert.ok(prodHeaders['Content-Security-Policy'].includes("script-src 'self'"));
  assert.ok(prodHeaders['Content-Security-Policy'].includes("object-src 'none'"));
  // Ensure we do not block iframe preview embedding
  assert.equal(prodHeaders['X-Frame-Options'], undefined);
});
