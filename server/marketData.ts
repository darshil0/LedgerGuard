import { computeSpreadBps, roundHalfEven } from '../src/lib/marketUtils.ts';
import type {
  CrossSourceSpread,
  LiveMarketSnapshot,
  MarketFeedSourceStatus,
  MarketQuote,
} from '../src/lib/types.ts';

const CACHE_TTL_MS = 15_000;
export const MIN_FORCE_REFRESH_INTERVAL_MS = 30_000;
const STALE_WHILE_ERROR_MS = 300_000;
const MAX_COINGECKO_SPREAD_AGE_MS = 300_000;
export const MAX_UPSTREAM_JSON_BYTES = 262_144; // 256 KB response cap

type SourceGroupId = 'coinbase' | 'coingecko' | 'ecb-fx' | 'us-treasury';

let cachedSnapshot: { data: LiveMarketSnapshot; fetchedAtMs: number; expiresAt: number } | null = null;
let cachedQuotesBySource: Partial<Record<SourceGroupId, { quotes: MarketQuote[]; fetchedAtMs: number }>> = {};
let inFlightSnapshotPromise: Promise<LiveMarketSnapshot> | null = null;

export function resetMarketSnapshotCache(): void {
  cachedSnapshot = null;
  cachedQuotesBySource = {};
  inFlightSnapshotPromise = null;
}

export function normalizeIsoAsOf(raw: unknown, fallbackIso: string): string {
  if (typeof raw !== 'string') return fallbackIso;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F<>]/g, '').trim();
  if (!cleaned || cleaned.length > 40) return fallbackIso;
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) {
    const ms = Date.parse(`${cleaned}T00:00:00.000Z`);
    return Number.isFinite(ms) ? `${cleaned}T00:00:00.000Z` : fallbackIso;
  }
  const ms = Date.parse(cleaned);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : fallbackIso;
}

async function readBoundedText(res: Response, maxBytes: number): Promise<string> {
  const rawLength = res.headers.get('content-length');
  if (rawLength !== null) {
    const parsedLength = Number(rawLength);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      throw new Error(`Upstream JSON response exceeded ${maxBytes} byte cap.`);
    }
  }

  if (!res.body) {
    const text = await res.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new Error(`Upstream JSON response exceeded ${maxBytes} byte cap.`);
    }
    return text;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error(`Upstream JSON response exceeded ${maxBytes} byte cap.`);
    }
    chunks.push(value);
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8').decode(combined);
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 5500): Promise<{ data: T; latencyMs: number }> {
  const started = Date.now();
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'LedgerGuard-QA/1.0',
    },
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }

  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new Error('Upstream response was not JSON');
  }

  const rawText = await readBoundedText(res, MAX_UPSTREAM_JSON_BYTES);
  const data = JSON.parse(rawText) as T;
  return { data, latencyMs: Math.max(1, Date.now() - started) };
}

interface CoinbaseSpotResponse {
  data?: { amount?: string; base?: string; currency?: string };
}

interface CoinGeckoResponse {
  [id: string]: {
    usd?: number;
    usd_24h_change?: number;
    last_updated_at?: number;
  };
}

interface FrankfurterResponse {
  date?: string;
  rates?: Record<string, number>;
}

interface TreasuryResponse {
  data?: Array<{
    record_date?: string;
    security_desc?: string;
    avg_interest_rate_amt?: string;
  }>;
}

export async function fetchLiveMarketSnapshot(forceRefresh = false): Promise<LiveMarketSnapshot> {
  const now = Date.now();
  if (cachedSnapshot) {
    const withinNormalTtl = !forceRefresh && now < cachedSnapshot.expiresAt;
    const withinForceCooldown =
      forceRefresh && now - cachedSnapshot.fetchedAtMs < MIN_FORCE_REFRESH_INTERVAL_MS;
    if (withinNormalTtl || withinForceCooldown) {
      if (cachedSnapshot.data.stale) {
        return {
          ...cachedSnapshot.data,
          staleAgeSeconds: Math.max(0, Math.round((now - cachedSnapshot.fetchedAtMs) / 1000)),
        };
      }
      return cachedSnapshot.data;
    }
  }

  if (inFlightSnapshotPromise) {
    return inFlightSnapshotPromise;
  }

  inFlightSnapshotPromise = collectLiveMarketSnapshot();
  try {
    return await inFlightSnapshotPromise;
  } finally {
    inFlightSnapshotPromise = null;
  }
}

async function collectLiveMarketSnapshot(): Promise<LiveMarketSnapshot> {
  const now = Date.now();
  const fetchedAt = new Date(now).toISOString();
  const quotes: MarketQuote[] = [];
  const sources: MarketFeedSourceStatus[] = [];
  const coinbasePrices: Record<string, number> = {};
  const coingeckoPrices: Record<string, { price: number; updatedAtMs: number }> = {};

  const [cbBtc, cbEth, cbSol, cgRes, fxRes, trRes] = await Promise.allSettled([
    fetchJsonWithTimeout<CoinbaseSpotResponse>('https://api.coinbase.com/v2/prices/BTC-USD/spot'),
    fetchJsonWithTimeout<CoinbaseSpotResponse>('https://api.coinbase.com/v2/prices/ETH-USD/spot'),
    fetchJsonWithTimeout<CoinbaseSpotResponse>('https://api.coinbase.com/v2/prices/SOL-USD/spot'),
    fetchJsonWithTimeout<CoinGeckoResponse>(
      'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true'
    ),
    fetchJsonWithTimeout<FrankfurterResponse>(
      'https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP,JPY,CHF'
    ),
    fetchJsonWithTimeout<TreasuryResponse>(
      'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/avg_interest_rates?sort=-record_date&page[size]=25'
    ),
  ]);

  let usedStaleSource = false;
  let oldestUsedFetchedAtMs = now;

  // 1. Coinbase Spot
  const cbPairs: Array<{ pair: string; res: PromiseSettledResult<{ data: CoinbaseSpotResponse; latencyMs: number }> }> = [
    { pair: 'BTC-USD', res: cbBtc },
    { pair: 'ETH-USD', res: cbEth },
    { pair: 'SOL-USD', res: cbSol },
  ];
  let cbLatency = 0;
  let cbError: string | undefined;
  const cbQuotes: MarketQuote[] = [];

  for (const item of cbPairs) {
    if (item.res.status === 'fulfilled') {
      const payload = item.res.value.data;
      const amount =
        payload && typeof payload === 'object' ? Number(payload.data?.amount) : Number.NaN;
      if (Number.isFinite(amount) && amount > 0) {
        cbLatency = Math.max(cbLatency, item.res.value.latencyMs);
        coinbasePrices[item.pair] = amount;
        cbQuotes.push({
          id: `cb-${item.pair.toLowerCase()}`,
          symbol: item.pair,
          assetClass: 'Crypto',
          price: amount,
          decimals: 2,
          unitPrefix: '$',
          sourceName: 'Coinbase Spot API',
          sourceUrl: 'https://www.coinbase.com/advanced-trade',
          asOf: fetchedAt,
        });
      }
    } else {
      cbError = item.res.reason instanceof Error ? item.res.reason.message : 'Request failed';
    }
  }

  if (cbQuotes.length > 0) {
    quotes.push(...cbQuotes);
    cachedQuotesBySource.coinbase = { quotes: cbQuotes, fetchedAtMs: now };
    sources.push({
      id: 'coinbase',
      name: 'Coinbase Spot API',
      status: 'live',
      latencyMs: cbLatency,
    });
  } else {
    const prevCb = cachedQuotesBySource.coinbase;
    if (prevCb && now - prevCb.fetchedAtMs <= STALE_WHILE_ERROR_MS) {
      usedStaleSource = true;
      oldestUsedFetchedAtMs = Math.min(oldestUsedFetchedAtMs, prevCb.fetchedAtMs);
      for (const q of prevCb.quotes) {
        quotes.push(q);
        coinbasePrices[q.symbol] = q.price;
      }
    }
    sources.push({
      id: 'coinbase',
      name: 'Coinbase Spot API',
      status: 'unavailable',
      latencyMs: 0,
      error: cbError ?? 'No quotes returned',
    });
  }

  // 2. CoinGecko Market Index API
  const cgQuotes: MarketQuote[] = [];
  if (cgRes.status === 'fulfilled' && cgRes.value.data && typeof cgRes.value.data === 'object') {
    const cgData = cgRes.value.data;
    const mapping: Array<{ id: string; symbol: string; decimals: number }> = [
      { id: 'bitcoin', symbol: 'BTC-USD', decimals: 2 },
      { id: 'ethereum', symbol: 'ETH-USD', decimals: 2 },
      { id: 'solana', symbol: 'SOL-USD', decimals: 2 },
    ];
    for (const entry of mapping) {
      const row = cgData[entry.id];
      if (row && typeof row === 'object' && typeof row.usd === 'number' && Number.isFinite(row.usd) && row.usd > 0) {
        const rawUpdatedAtMs =
          typeof row.last_updated_at === 'number' &&
          Number.isFinite(row.last_updated_at) &&
          row.last_updated_at > 0
            ? row.last_updated_at * 1000
            : now;
        const parsedDate = new Date(rawUpdatedAtMs);
        const updatedAtMs = Number.isFinite(parsedDate.getTime()) ? parsedDate.getTime() : now;
        coingeckoPrices[entry.symbol] = { price: row.usd, updatedAtMs };
        const ts = new Date(updatedAtMs).toISOString();
        cgQuotes.push({
          id: `cg-${entry.id}`,
          symbol: `${entry.symbol} (Index)`,
          assetClass: 'Crypto',
          price: row.usd,
          decimals: entry.decimals,
          unitPrefix: '$',
          change24hPct:
            typeof row.usd_24h_change === 'number' && Number.isFinite(row.usd_24h_change)
              ? roundHalfEven(row.usd_24h_change, 2)
              : null,
          sourceName: 'CoinGecko Aggregated Index',
          sourceUrl: 'https://www.coingecko.com/',
          asOf: ts,
        });
      }
    }
  }

  if (cgQuotes.length > 0 && cgRes.status === 'fulfilled') {
    quotes.push(...cgQuotes);
    cachedQuotesBySource.coingecko = { quotes: cgQuotes, fetchedAtMs: now };
    sources.push({
      id: 'coingecko',
      name: 'CoinGecko Market API (Index)',
      status: 'live',
      latencyMs: cgRes.value.latencyMs,
    });
  } else {
    const prevCg = cachedQuotesBySource.coingecko;
    if (prevCg && now - prevCg.fetchedAtMs <= STALE_WHILE_ERROR_MS) {
      usedStaleSource = true;
      oldestUsedFetchedAtMs = Math.min(oldestUsedFetchedAtMs, prevCg.fetchedAtMs);
      for (const q of prevCg.quotes) {
        quotes.push(q);
        const sym = q.symbol.replace(/\s*\(Index\)$/, '');
        const parsedTs = Date.parse(q.asOf);
        coingeckoPrices[sym] = {
          price: q.price,
          updatedAtMs: Number.isFinite(parsedTs) ? parsedTs : prevCg.fetchedAtMs,
        };
      }
    }
    sources.push({
      id: 'coingecko',
      name: 'CoinGecko Market API (Index)',
      status: 'unavailable',
      latencyMs: 0,
      error: cgRes.status === 'rejected' && cgRes.reason instanceof Error ? cgRes.reason.message : 'No quotes returned',
    });
  }

  // 3. Frankfurter / European Central Bank Daily FX Reference Rates
  const fxQuotes: MarketQuote[] = [];
  if (
    fxRes.status === 'fulfilled' &&
    fxRes.value.data &&
    typeof fxRes.value.data === 'object' &&
    fxRes.value.data.rates &&
    typeof fxRes.value.data.rates === 'object'
  ) {
    const rates = fxRes.value.data.rates;
    const fxDate = normalizeIsoAsOf(fxRes.value.data.date, fetchedAt);

    if (typeof rates.EUR === 'number' && Number.isFinite(rates.EUR) && rates.EUR > 0) {
      fxQuotes.push({
        id: 'ecb-eur-usd',
        symbol: 'EUR/USD',
        assetClass: 'FX',
        price: roundHalfEven(1 / rates.EUR, 4),
        decimals: 4,
        sourceName: 'ECB Daily Reference (Frankfurter)',
        sourceUrl: 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html',
        asOf: fxDate,
      });
    }
    if (typeof rates.GBP === 'number' && Number.isFinite(rates.GBP) && rates.GBP > 0) {
      fxQuotes.push({
        id: 'ecb-gbp-usd',
        symbol: 'GBP/USD',
        assetClass: 'FX',
        price: roundHalfEven(1 / rates.GBP, 4),
        decimals: 4,
        sourceName: 'ECB Daily Reference (Frankfurter)',
        sourceUrl: 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html',
        asOf: fxDate,
      });
    }
    if (typeof rates.JPY === 'number' && Number.isFinite(rates.JPY) && rates.JPY > 0) {
      fxQuotes.push({
        id: 'ecb-usd-jpy',
        symbol: 'USD/JPY',
        assetClass: 'FX',
        price: roundHalfEven(rates.JPY, 2),
        decimals: 2,
        sourceName: 'ECB Daily Reference (Frankfurter)',
        sourceUrl: 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html',
        asOf: fxDate,
      });
    }
    if (typeof rates.CHF === 'number' && Number.isFinite(rates.CHF) && rates.CHF > 0) {
      fxQuotes.push({
        id: 'ecb-usd-chf',
        symbol: 'USD/CHF',
        assetClass: 'FX',
        price: roundHalfEven(rates.CHF, 4),
        decimals: 4,
        sourceName: 'ECB Daily Reference (Frankfurter)',
        sourceUrl: 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html',
        asOf: fxDate,
      });
    }
  }

  if (fxQuotes.length > 0 && fxRes.status === 'fulfilled') {
    quotes.push(...fxQuotes);
    cachedQuotesBySource['ecb-fx'] = { quotes: fxQuotes, fetchedAtMs: now };
    sources.push({
      id: 'ecb-fx',
      name: 'ECB Daily FX Reference',
      status: 'live',
      latencyMs: fxRes.value.latencyMs,
    });
  } else {
    const prevFx = cachedQuotesBySource['ecb-fx'];
    if (prevFx && now - prevFx.fetchedAtMs <= STALE_WHILE_ERROR_MS) {
      usedStaleSource = true;
      oldestUsedFetchedAtMs = Math.min(oldestUsedFetchedAtMs, prevFx.fetchedAtMs);
      quotes.push(...prevFx.quotes);
    }
    sources.push({
      id: 'ecb-fx',
      name: 'ECB Daily FX Reference',
      status: 'unavailable',
      latencyMs: 0,
      error: fxRes.status === 'rejected' && fxRes.reason instanceof Error ? fxRes.reason.message : 'No rates returned',
    });
  }

  // 4. U.S. Department of the Treasury Fiscal Data (Avg. interest rate on outstanding Treasury debt, monthly)
  const trQuotes: MarketQuote[] = [];
  if (
    trRes.status === 'fulfilled' &&
    trRes.value.data &&
    typeof trRes.value.data === 'object' &&
    Array.isArray(trRes.value.data.data)
  ) {
    const rows = trRes.value.data.data;
    const wanted = new Set(['Treasury Bills', 'Treasury Notes', 'Treasury Bonds']);
    const seenSecurities = new Set<string>();

    for (const row of rows) {
      const desc = row.security_desc ?? '';
      if (!wanted.has(desc) || seenSecurities.has(desc)) {
        continue;
      }
      const rawRate = typeof row.avg_interest_rate_amt === 'string' ? row.avg_interest_rate_amt.trim() : '';
      const rate = rawRate !== '' ? Number(rawRate) : Number.NaN;
      if (Number.isFinite(rate) && rate >= 0) {
        seenSecurities.add(desc);
        trQuotes.push({
          id: `ust-${desc.toLowerCase().replace(/\s+/g, '-')}`,
          symbol: `US ${desc}`,
          assetClass: 'Rates',
          price: rate,
          decimals: 3,
          unitSuffix: '%',
          sourceName: 'Avg. interest rate on outstanding Treasury debt (monthly)',
          sourceUrl: 'https://fiscaldata.treasury.gov/datasets/average-interest-rates-treasury-securities/',
          asOf: normalizeIsoAsOf(row.record_date, fetchedAt),
        });
      }
    }
  }

  if (trQuotes.length > 0 && trRes.status === 'fulfilled') {
    quotes.push(...trQuotes);
    cachedQuotesBySource['us-treasury'] = { quotes: trQuotes, fetchedAtMs: now };
    sources.push({
      id: 'us-treasury',
      name: 'U.S. Treasury Avg. Debt Rates (Monthly)',
      status: 'live',
      latencyMs: trRes.value.latencyMs,
    });
  } else {
    const prevTr = cachedQuotesBySource['us-treasury'];
    if (prevTr && now - prevTr.fetchedAtMs <= STALE_WHILE_ERROR_MS) {
      usedStaleSource = true;
      oldestUsedFetchedAtMs = Math.min(oldestUsedFetchedAtMs, prevTr.fetchedAtMs);
      quotes.push(...prevTr.quotes);
    }
    sources.push({
      id: 'us-treasury',
      name: 'U.S. Treasury Avg. Debt Rates (Monthly)',
      status: 'unavailable',
      latencyMs: 0,
      error: trRes.status === 'rejected' && trRes.reason instanceof Error ? trRes.reason.message : 'No rates returned',
    });
  }

  if (quotes.length === 0) {
    if (cachedSnapshot && now - cachedSnapshot.fetchedAtMs <= STALE_WHILE_ERROR_MS) {
      const staleAgeSeconds = Math.max(0, Math.round((now - cachedSnapshot.fetchedAtMs) / 1000));
      const staleSnapshot: LiveMarketSnapshot = {
        ...cachedSnapshot.data,
        stale: true,
        staleAgeSeconds,
        sources,
      };
      cachedSnapshot = {
        data: staleSnapshot,
        fetchedAtMs: cachedSnapshot.fetchedAtMs,
        expiresAt: now + CACHE_TTL_MS,
      };
      return staleSnapshot;
    }
    throw new Error('All upstream market data feeds are currently unavailable.');
  }

  // Spot vs. Aggregated Index spreads (Coinbase vs CoinGecko) — only compare fresh quotes within MAX_COINGECKO_SPREAD_AGE_MS
  const spreads: CrossSourceSpread[] = [];
  for (const symbol of ['BTC-USD', 'ETH-USD', 'SOL-USD']) {
    const cb = coinbasePrices[symbol];
    const cg = coingeckoPrices[symbol];
    if (cb && cg && Math.abs(now - cg.updatedAtMs) <= MAX_COINGECKO_SPREAD_AGE_MS) {
      const bps = computeSpreadBps(cb, cg.price);
      if (bps !== null) {
        spreads.push({
          symbol,
          primarySource: 'Coinbase Spot',
          primaryPrice: cb,
          secondarySource: 'CoinGecko Index',
          secondaryPrice: cg.price,
          spreadBps: bps,
        });
      }
    }
  }

  const anyFreshSource = sources.some((s) => s.status === 'live');
  const isStaleSnapshot = usedStaleSource || !anyFreshSource;
  const staleAgeSeconds = isStaleSnapshot
    ? Math.max(0, Math.round((now - oldestUsedFetchedAtMs) / 1000))
    : undefined;

  const snapshot: LiveMarketSnapshot = {
    fetchedAt: anyFreshSource ? fetchedAt : cachedSnapshot?.data.fetchedAt ?? fetchedAt,
    stale: isStaleSnapshot,
    staleAgeSeconds,
    quotes,
    spreads,
    sources,
  };

  const snapshotFetchedMs = isStaleSnapshot
    ? oldestUsedFetchedAtMs
    : anyFreshSource
      ? now
      : cachedSnapshot?.fetchedAtMs ?? oldestUsedFetchedAtMs;
  cachedSnapshot = {
    data: snapshot,
    fetchedAtMs: snapshotFetchedMs,
    expiresAt: now + CACHE_TTL_MS,
  };

  return snapshot;
}

export function summarizeSnapshotForPrompt(snapshot: LiveMarketSnapshot): string {
  const quoteLines = snapshot.quotes
    .slice(0, 12)
    .map((q) => `- ${q.symbol}: ${q.unitPrefix ?? ''}${q.price}${q.unitSuffix ?? ''} (${q.sourceName}, as of ${q.asOf})`)
    .join('\n');

  const spreadLines = snapshot.spreads
    .map((s) => `- ${s.symbol} spot-vs-index divergence (${s.primarySource} vs ${s.secondarySource}): ${s.spreadBps} bps`)
    .join('\n');

  return [
    `Live Market Snapshot Captured At: ${snapshot.fetchedAt}${snapshot.stale ? ` (partial/stale cache, age ${snapshot.staleAgeSeconds ?? 0}s)` : ''}`,
    quoteLines || 'No live quotes captured.',
    spreadLines ? `\nSpot vs. Index Spreads (Cross-Source):\n${spreadLines}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
