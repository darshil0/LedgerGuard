import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  computeSpreadBps,
  formatQuoteValue,
  isSafeHttpUrl,
  sanitizeGroundingSources,
} from './marketUtils.ts';

test('computeSpreadBps calculates cross-venue divergence in basis points', () => {
  const bps = computeSpreadBps(100_000, 100_100);
  assert.ok(bps !== null);
  assert.ok(Math.abs(bps - 10) < 0.01);
  assert.equal(computeSpreadBps(0, 100), null);
  assert.equal(computeSpreadBps(-1, 100), null);
});

test('formatQuoteValue formats prices, decimals, prefixes, and suffixes cleanly', () => {
  assert.equal(
    formatQuoteValue({ price: 98425.5, decimals: 2, unitPrefix: '$' }),
    '$98,425.50'
  );
  assert.equal(
    formatQuoteValue({ price: 4.312, decimals: 3, unitSuffix: '%' }),
    '4.312%'
  );
});

test('sanitizeGroundingSources blocks non-http(s) URIs, embedded credentials, and deduplicates URLs', () => {
  const sources = sanitizeGroundingSources([
    { web: { uri: 'javascript:alert(1)', title: 'Evil' } },
    { web: { uri: 'https://user:secret@www.reuters.com/markets', title: 'Credentialed' } },
    { web: { uri: 'https://www.reuters.com/markets', title: 'Reuters Markets' } },
    { web: { uri: 'https://www.reuters.com/markets', title: 'Duplicate' } },
    { web: { uri: 'https://home.treasury.gov/', title: 'U.S. Treasury' } },
  ]);

  assert.equal(sources.length, 2);
  assert.equal(sources[0].uri, 'https://www.reuters.com/markets');
  assert.equal(sources[1].title, 'U.S. Treasury');
  assert.equal(isSafeHttpUrl('data:text/html,x'), false);
  assert.equal(isSafeHttpUrl('https://user:pass@example.com/feed'), false);
  assert.equal(isSafeHttpUrl('https://token@example.com/feed'), false);
});
