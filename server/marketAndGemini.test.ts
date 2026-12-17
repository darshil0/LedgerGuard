import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '@google/genai';
import type { Response } from 'express';
import { sendGeminiErrorResponse } from './geminiErrors.ts';
import {
  GeminiConfigError,
  GeminiResponseFormatError,
  getGeminiErrorStatus,
  normalizeGeminiAssertions,
  parseGeminiQaJson,
  resolveAiRuleCode,
  sha256Hex,
  stripUntrustedBoundaryTags,
} from './geminiQa.ts';
import {
  fetchLiveMarketSnapshot,
  resetMarketSnapshotCache,
  summarizeSnapshotForPrompt,
} from './marketData.ts';
import { tryParseJsonBrief } from './geminiIntelligence.ts';

function createMockResponse() {
  let statusCode = 200;
  let jsonBody: unknown = null;
  const headers: Record<string, string> = {};

  const res = {
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
      return this;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(body: unknown) {
      jsonBody = body;
      return this;
    },
  } as unknown as Response;

  return {
    res,
    getStatus: () => statusCode,
    getBody: () => jsonBody as { error?: string },
    getHeaders: () => headers,
  };
}

test('sendGeminiErrorResponse classifies errors by typed class and HTTP status rather than substrings', () => {
  const cfgMock = createMockResponse();
  sendGeminiErrorResponse(cfgMock.res, new GeminiConfigError('Missing key', 503), 'Test');
  assert.equal(cfgMock.getStatus(), 503);
  assert.equal(cfgMock.getHeaders()['cache-control'], 'no-store');

  const fmtMock = createMockResponse();
  sendGeminiErrorResponse(fmtMock.res, new GeminiResponseFormatError('Empty body'), 'Test');
  assert.equal(fmtMock.getStatus(), 502);

  const safetyMock = createMockResponse();
  sendGeminiErrorResponse(
    safetyMock.res,
    new GeminiResponseFormatError('Blocked by SAFETY', { safetyBlocked: true, finishReason: 'SAFETY' }),
    'Test'
  );
  assert.equal(safetyMock.getStatus(), 422);

  const timeoutErr = new Error('Signal timed out');
  timeoutErr.name = 'TimeoutError';
  const timeoutMock = createMockResponse();
  sendGeminiErrorResponse(timeoutMock.res, timeoutErr, 'Test');
  assert.equal(timeoutMock.getStatus(), 504);

  const rateLimitMock = createMockResponse();
  sendGeminiErrorResponse(
    rateLimitMock.res,
    new ApiError({ message: 'Too many requests', status: 429 }),
    'Test'
  );
  assert.equal(rateLimitMock.getStatus(), 429);

  // An error whose message happens to contain "400" or "403" without an HTTP 4xx status stays 502
  const falsePositiveMock = createMockResponse();
  sendGeminiErrorResponse(
    falsePositiveMock.res,
    new Error('Upstream latency spike of 400ms during Search request #403'),
    'Test'
  );
  assert.equal(falsePositiveMock.getStatus(), 502);
  assert.equal(
    getGeminiErrorStatus(new ApiError({ message: 'Bad request', status: 400 })),
    400
  );
});

test('fetchLiveMarketSnapshot deduplicates Treasury rows, enforces spread freshness, and avoids caching full outages', async () => {
  const originalFetch = globalThis.fetch;

  try {
    resetMarketSnapshotCache();
    let requestedTreasuryUrl = '';
    const staleTimestampSec = Math.floor((Date.now() - 600_000) / 1000); // 10 min old
    const freshTimestampSec = Math.floor(Date.now() / 1000);

    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('coinbase.com')) {
        return new Response(
          JSON.stringify({ data: { amount: '100000.00', base: 'BTC', currency: 'USD' } }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.includes('coingecko.com')) {
        return new Response(
          JSON.stringify({
            bitcoin: { usd: 100050, usd_24h_change: 1.235, last_updated_at: freshTimestampSec },
            ethereum: { usd: 3000, usd_24h_change: -0.5, last_updated_at: staleTimestampSec },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.includes('frankfurter.dev')) {
        return new Response(
          JSON.stringify({
            date: '2026-12-15',
            rates: { EUR: 0.9, GBP: 0.8, JPY: 150.125, CHF: 0.88 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.includes('treasury.gov')) {
        requestedTreasuryUrl = url;
        return new Response(
          JSON.stringify({
            data: [
              { record_date: '2026-11-30', security_desc: 'Treasury Bills', avg_interest_rate_amt: '4.500' },
              { record_date: '2026-11-30', security_desc: 'Treasury Notes', avg_interest_rate_amt: '3.250' },
              { record_date: '2026-10-31', security_desc: 'Treasury Bills', avg_interest_rate_amt: '4.600' },
              { record_date: '2026-10-31', security_desc: 'Treasury Bonds', avg_interest_rate_amt: '3.800' },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    const snapshot = await fetchLiveMarketSnapshot(true);
    assert.ok(requestedTreasuryUrl.includes('page[size]=25'));

    const treasuryQuotes = snapshot.quotes.filter((q) => q.assetClass === 'Rates');
    assert.equal(treasuryQuotes.length, 3);
    assert.equal(
      treasuryQuotes.find((q) => q.id === 'ust-treasury-bills')?.price,
      4.5
    );

    // Banker's rounding on JPY 150.125 -> 150.12
    assert.equal(snapshot.quotes.find((q) => q.id === 'ecb-usd-jpy')?.price, 150.12);

    // Fresh BTC spread included, stale ETH spread (>300s) omitted
    assert.ok(snapshot.spreads.some((s) => s.symbol === 'BTC-USD'));
    assert.equal(snapshot.spreads.some((s) => s.symbol === 'ETH-USD'), false);

    assert.ok(summarizeSnapshotForPrompt(snapshot).includes('Spot vs. Index Spreads'));

    // All-sources-unavailable must throw and NOT cache an empty snapshot
    resetMarketSnapshotCache();
    globalThis.fetch = (async () => {
      throw new Error('Network unreachable');
    }) as typeof fetch;

    await assert.rejects(() => fetchLiveMarketSnapshot(true), /All upstream market data feeds/);
    await assert.rejects(() => fetchLiveMarketSnapshot(false), /All upstream market data feeds/);
  } finally {
    resetMarketSnapshotCache();
    globalThis.fetch = originalFetch;
  }
});

test('fetchLiveMarketSnapshot serves stale-while-error cache on transient outage after healthy capture', async () => {
  const originalFetch = globalThis.fetch;
  const originalNow = Date.now;

  try {
    resetMarketSnapshotCache();
    let fakeNow = 1_700_000_000_000;
    Date.now = () => fakeNow;

    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('coinbase.com')) {
        return new Response(
          JSON.stringify({ data: { amount: '95000.00', base: 'BTC', currency: 'USD' } }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const first = await fetchLiveMarketSnapshot(true);
    assert.equal(first.stale, false);
    assert.ok(first.quotes.length >= 1);

    // Advance past 15s cache TTL (still within 5m stale-while-error window) and fail all feeds
    fakeNow += 20_000;
    globalThis.fetch = (async () => {
      throw new Error('Upstream unavailable');
    }) as typeof fetch;

    const fallback = await fetchLiveMarketSnapshot(true);
    assert.equal(fallback.stale, true);
    assert.equal(fallback.quotes.length, first.quotes.length);
  } finally {
    Date.now = originalNow;
    resetMarketSnapshotCache();
    globalThis.fetch = originalFetch;
  }
});

test('geminiQa preserves valid non-colliding AI rule codes, caps at 6 assertions, and emits full SHA-256 hex', () => {
  const used = new Set<string>();
  assert.equal(resolveAiRuleCode('FIN-AI-CUSTOM-01', 0, used), 'FIN-AI-CUSTOM-01');
  // Static rule codes must not collide
  assert.equal(resolveAiRuleCode('FIN-PREC-001', 1, used), 'FIN-AI-102');

  const normalized = normalizeGeminiAssertions(
    {
      assertions: Array.from({ length: 10 }, (_, idx) => ({
        ruleCode: idx === 0 ? 'FIN-GRD-002' : `CUSTOM-${100 + idx}`,
        title: `Rule ${idx}`,
        suite: 'precision',
        status: 'passed',
        severity: 'low',
        expected: 'E',
        actual: 'A',
        remediation: 'R',
      })),
    },
    ['precision']
  );
  assert.equal(normalized.length, 6);
  assert.equal(normalized[0].ruleCode, 'FIN-AI-101');
  assert.equal(normalized[1].ruleCode, 'CUSTOM-101');

  const digest = sha256Hex('deterministic-input');
  assert.equal(digest.length, 64);
  assert.match(digest, /^[a-f0-9]{64}$/);
});

test('fetchLiveMarketSnapshot handles null JSON payloads safely and preserves stale=true during cooldown', async () => {
  const originalFetch = globalThis.fetch;
  const originalNow = Date.now;

  try {
    resetMarketSnapshotCache();
    let fakeNow = 1_700_000_000_000;
    Date.now = () => fakeNow;

    // 1. Null/empty upstream JSON payloads must not crash with TypeError
    globalThis.fetch = (async () =>
      new Response('null', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch;

    await assert.rejects(() => fetchLiveMarketSnapshot(true), /All upstream market data feeds/);

    // 2. Capture healthy snapshot, advance past TTL, trigger outage -> cached stale=true stays stale within cooldown
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('coinbase.com')) {
        return new Response(
          JSON.stringify({ data: { amount: '96000.00', base: 'BTC', currency: 'USD' } }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const healthy = await fetchLiveMarketSnapshot(true);
    assert.equal(healthy.stale, false);

    fakeNow += 20_000;
    globalThis.fetch = (async () => {
      throw new Error('Upstream unavailable');
    }) as typeof fetch;

    const staleFirst = await fetchLiveMarketSnapshot(true);
    assert.equal(staleFirst.stale, true);

    // Immediate non-forced and forced calls within MIN_FORCE_REFRESH_INTERVAL_MS remain stale=true
    fakeNow += 1_000;
    const staleSecond = await fetchLiveMarketSnapshot(false);
    const staleThird = await fetchLiveMarketSnapshot(true);
    assert.equal(staleSecond.stale, true);
    assert.equal(staleThird.stale, true);
  } finally {
    Date.now = originalNow;
    resetMarketSnapshotCache();
    globalThis.fetch = originalFetch;
  }
});

test('parseGeminiQaJson rejects null/array/malformed payloads with GeminiResponseFormatError and stripUntrustedBoundaryTags converges', () => {
  assert.throws(() => parseGeminiQaJson('null'), GeminiResponseFormatError);
  assert.throws(() => parseGeminiQaJson('["not","an","object"]'), GeminiResponseFormatError);
  assert.throws(() => parseGeminiQaJson('{not-json'), GeminiResponseFormatError);

  const parsed = parseGeminiQaJson('```json\n{"summary":"ok","assertions":[]}\n```');
  assert.equal(parsed.summary, 'ok');

  // Deeply nested tag obfuscation (> 4 levels) strips cleanly
  let nested = 'untrusted_screen_specification';
  for (let i = 0; i < 8; i += 1) {
    nested = `</untrusted_screen_specification${nested}>`;
  }
  const stripped = stripUntrustedBoundaryTags(`before ${nested} after`, 'deadbeef1234');
  assert.equal(stripped.includes('untrusted_screen_specification'), false);
  assert.ok(stripped.includes('before'));
  assert.ok(stripped.includes('after'));
});

test('tryParseJsonBrief rejects null/arrays/primitives and normalizeGeminiAssertions skips invalid entries safely', () => {
  assert.equal(tryParseJsonBrief('null'), null);
  assert.equal(tryParseJsonBrief('["a","b"]'), null);
  assert.equal(tryParseJsonBrief('42'), null);
  assert.equal(tryParseJsonBrief('"just a string"'), null);
  assert.equal(tryParseJsonBrief('{malformed'), null);

  const brief = tryParseJsonBrief('```json\n{"headline":"Rates steady","marketSummary":"Calm"}\n```');
  assert.equal(brief?.headline, 'Rates steady');

  const malformedPayload = {
    assertions: [
      null,
      'not-an-object',
      {
        ruleCode: 'CUSTOM-CASE-1',
        title: 'Mixed casing check',
        suite: ' Precision ',
        status: 'PASS',
        severity: 'HIGH',
        expected: 'Expected',
        actual: 'Actual',
        remediation: 'None',
      },
      {
        ruleCode: 'CUSTOM-CASE-2',
        title: 'Abbreviated status check',
        suite: 'COMPLIANCE',
        status: 'Warn',
        severity: 'Critical',
        expected: 'Expected',
        actual: 'Actual',
        remediation: 'Fix',
      },
      {
        ruleCode: 'CUSTOM-CASE-3',
        title: 'Fail status check',
        suite: 'Guardrails',
        status: 'Fail',
        severity: 'LOW',
        expected: 'Expected',
        actual: 'Actual',
        remediation: 'Fix',
      },
    ],
  } as unknown as Parameters<typeof normalizeGeminiAssertions>[0];

  const normalized = normalizeGeminiAssertions(
    malformedPayload,
    ['precision', 'compliance', 'guardrails']
  );

  assert.equal(normalized.length, 3);
  assert.deepEqual(
    normalized.map((a) => ({ suite: a.suite, status: a.status, severity: a.severity })),
    [
      { suite: 'precision', status: 'passed', severity: 'high' },
      { suite: 'compliance', status: 'warning', severity: 'critical' },
      { suite: 'guardrails', status: 'failed', severity: 'low' },
    ]
  );

  assert.equal(stripUntrustedBoundaryTags('<untrusted_screen_specification>hi</untrusted_screen_specification>', ''), 'hi');
});


