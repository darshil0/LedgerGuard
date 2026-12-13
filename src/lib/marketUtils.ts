import type { GroundingSource, MarketQuote } from './types.ts';

export function computeSpreadBps(priceA: number, priceB: number): number | null {
  if (!Number.isFinite(priceA) || !Number.isFinite(priceB) || priceA <= 0 || priceB <= 0) {
    return null;
  }
  const mid = (priceA + priceB) / 2;
  const bps = (Math.abs(priceA - priceB) / mid) * 10_000;
  return Math.round(bps * 100) / 100;
}

export function formatQuoteValue(quote: Pick<MarketQuote, 'price' | 'decimals' | 'unitPrefix' | 'unitSuffix'>): string {
  const formatted = quote.price.toLocaleString('en-US', {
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
    const title = chunk?.web?.title?.trim();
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
