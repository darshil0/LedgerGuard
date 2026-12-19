import type { GroundingSource, MarketQuote } from './types.ts';
import { sanitizeText } from './validation.ts';

export function roundHalfEven(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return value;
  const factor = Math.pow(10, decimals);
  const scaled = value * factor;
  const floor = Math.floor(scaled);
  const diff = scaled - floor;
  const epsilon = 1e-10;

  let rounded: number;
  if (Math.abs(diff - 0.5) < epsilon) {
    rounded = floor % 2 === 0 ? floor : floor + 1;
  } else {
    rounded = Math.round(scaled);
  }
  const res = rounded / factor;
  return Object.is(res, -0) ? 0 : res;
}

export function computeSpreadBps(priceA: number, priceB: number): number | null {
  if (!Number.isFinite(priceA) || !Number.isFinite(priceB) || priceA <= 0 || priceB <= 0) {
    return null;
  }
  const mid = (priceA + priceB) / 2;
  const bps = (Math.abs(priceA - priceB) / mid) * 10_000;
  return roundHalfEven(bps, 2);
}

export function formatQuoteValue(quote: Pick<MarketQuote, 'price' | 'decimals' | 'unitPrefix' | 'unitSuffix'>): string {
  const rounded = roundHalfEven(quote.price, quote.decimals);
  const formatted = rounded.toLocaleString('en-US', {
    minimumFractionDigits: quote.decimals,
    maximumFractionDigits: quote.decimals,
  });
  return `${quote.unitPrefix ?? ''}${formatted}${quote.unitSuffix ?? ''}`;
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username || parsed.password) {
      return false;
    }
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeGroundingSources(
  rawChunks: Array<{ web?: { uri?: string; title?: string } }> | undefined
): GroundingSource[] {
  if (!Array.isArray(rawChunks)) return [];
  const seen = new Set<string>();
  const results: GroundingSource[] = [];

  for (const chunk of rawChunks) {
    const uri = chunk?.web?.uri?.trim();
    const title = typeof chunk?.web?.title === 'string' ? sanitizeText(chunk.web.title) : '';
    if (!uri || !isSafeHttpUrl(uri) || seen.has(uri)) {
      continue;
    }
    seen.add(uri);
    results.push({
      uri,
      title: title || new URL(uri).hostname,
    });
  }

  return results;
}
