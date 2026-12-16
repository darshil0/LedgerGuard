import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '@google/genai';
import type { Response } from 'express';
import { sendGeminiErrorResponse } from './geminiErrors.ts';
import {
  GeminiConfigError,
  GeminiResponseFormatError,
  getGeminiErrorStatus,
} from './geminiQa.ts';
import {
  fetchLiveMarketSnapshot,
  resetMarketSnapshotCache,
  summarizeSnapshotForPrompt,
} from './marketData.ts';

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

    assert.ok(summarizeSnapshotForPrompt(snapshot).includes('Cross-Venue Spreads'));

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
