import { describe, expect, it } from 'vitest';
import {
  computeSpreadBps,
  formatQuoteValue,
  isSafeHttpUrl,
  roundHalfEven,
  sanitizeGroundingSources,
} from './marketUtils.ts';

describe('roundHalfEven', () => {
  it('returns non-finite numbers unchanged', () => {
    expect(Number.isNaN(roundHalfEven(Number.NaN, 2))).toBe(true);
    expect(roundHalfEven(Number.POSITIVE_INFINITY, 2)).toBe(Number.POSITIVE_INFINITY);
    expect(roundHalfEven(Number.NEGATIVE_INFINITY, 2)).toBe(Number.NEGATIVE_INFINITY);
  });

  it('applies banker rounding on exact halfway ties', () => {
    expect(roundHalfEven(0.125, 2)).toBe(0.12);
    expect(roundHalfEven(0.135, 2)).toBe(0.14);
    expect(roundHalfEven(2.5, 0)).toBe(2);
    expect(roundHalfEven(3.5, 0)).toBe(4);
    expect(roundHalfEven(0.5, 0)).toBe(0);
    expect(roundHalfEven(1.5, 0)).toBe(2);
  });

  it('rounds non-tie values normally and normalizes negative zero to positive zero', () => {
    expect(roundHalfEven(1.234, 2)).toBe(1.23);
    expect(roundHalfEven(1.236, 2)).toBe(1.24);
    expect(roundHalfEven(1.0055, 3)).toBe(1.006);
    expect(roundHalfEven(-1.5, 0)).toBe(-2);
    expect(roundHalfEven(-2.5, 0)).toBe(-2);
    const zeroResult = roundHalfEven(-0.001, 2);
    expect(Object.is(zeroResult, 0)).toBe(true);
    expect(Object.is(roundHalfEven(-0.5, 0), 0)).toBe(true);
  });
});

describe('computeSpreadBps', () => {
  it('returns null for non-finite or non-positive prices', () => {
    expect(computeSpreadBps(0, 100)).toBeNull();
    expect(computeSpreadBps(100, 0)).toBeNull();
    expect(computeSpreadBps(-10, 100)).toBeNull();
    expect(computeSpreadBps(100, -10)).toBeNull();
    expect(computeSpreadBps(Number.NaN, 100)).toBeNull();
    expect(computeSpreadBps(100, Number.POSITIVE_INFINITY)).toBeNull();
  });

  it('computes symmetric basis-point spread rounded half-to-even', () => {
    expect(computeSpreadBps(100, 100)).toBe(0);
    expect(computeSpreadBps(100, 100.5)).toBe(49.88);
    expect(computeSpreadBps(100.5, 100)).toBe(49.88);
    expect(computeSpreadBps(100_000, 100_100)).toBe(10);
    expect(computeSpreadBps(1.1, 1.1005)).toBe(4.54);
  });
});

describe('formatQuoteValue', () => {
  it('formats numeric values with banker rounding, locale grouping, prefixes, and suffixes', () => {
    expect(
      formatQuoteValue({ price: 98425.5, decimals: 2, unitPrefix: '$' })
    ).toBe('$98,425.50');
    expect(
      formatQuoteValue({ price: 4.3, decimals: 3, unitSuffix: '%' })
    ).toBe('4.300%');
    expect(
      formatQuoteValue({ price: 1.125, decimals: 2, unitPrefix: '$' })
    ).toBe('$1.12');
    expect(
      formatQuoteValue({ price: 150.135, decimals: 2 })
    ).toBe('150.14');
    expect(
      formatQuoteValue({ price: 12.5, decimals: 2, unitPrefix: '~', unitSuffix: ' bps' })
    ).toBe('~12.50 bps');
  });
});

describe('isSafeHttpUrl', () => {
  it('accepts clean http and https URLs', () => {
    expect(isSafeHttpUrl('https://www.reuters.com/markets')).toBe(true);
    expect(isSafeHttpUrl('http://localhost:3000/health')).toBe(true);
  });

  it('rejects unsafe schemes, invalid URLs, and embedded credentials', () => {
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeHttpUrl('ftp://files.example.com/rates.csv')).toBe(false);
    expect(isSafeHttpUrl('file:///etc/passwd')).toBe(false);
    expect(isSafeHttpUrl('/relative/path')).toBe(false);
    expect(isSafeHttpUrl('not a valid url')).toBe(false);
    expect(isSafeHttpUrl('https://user:pass@example.com/feed')).toBe(false);
    expect(isSafeHttpUrl('https://token@example.com/feed')).toBe(false);
    expect(isSafeHttpUrl('https://:secret@example.com/feed')).toBe(false);
  });
});

describe('sanitizeGroundingSources', () => {
  it('returns an empty array when input is undefined or invalid', () => {
    expect(sanitizeGroundingSources(undefined)).toEqual([]);
    expect(sanitizeGroundingSources([])).toEqual([]);
  });

  it('filters unsafe URIs, deduplicates URLs, trims fields, and falls back to hostname when title is missing', () => {
    const sources = sanitizeGroundingSources([
      {},
      { web: {} },
      { web: { uri: '   ', title: 'Blank URI' } },
      { web: { uri: 'javascript:alert(1)', title: 'XSS' } },
      { web: { uri: 'https://user:pw@evil.example/data', title: 'Creds' } },
      { web: { uri: ' https://www.ecb.europa.eu/stats ', title: '  ECB\u202E\u0007 FX Reference  ' } },
      { web: { uri: 'https://www.ecb.europa.eu/stats', title: 'Duplicate ECB' } },
      { web: { uri: 'https://fiscaldata.treasury.gov/datasets', title: '   ' } },
      { web: { uri: 'http://rates.example.org/yield' } },
    ]);

    expect(sources).toEqual([
      { uri: 'https://www.ecb.europa.eu/stats', title: 'ECB FX Reference' },
      { uri: 'https://fiscaldata.treasury.gov/datasets', title: 'fiscaldata.treasury.gov' },
      { uri: 'http://rates.example.org/yield', title: 'rates.example.org' },
    ]);
  });
});
