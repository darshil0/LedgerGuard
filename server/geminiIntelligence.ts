import { GoogleGenAI } from '@google/genai';
import type { GenerateContentResponse } from '@google/genai';
import { formatQuoteValue, sanitizeGroundingSources } from '../src/lib/marketUtils.ts';
import { sanitizeText } from '../src/lib/validation.ts';
import type {
  GeminiIntelligenceBrief,
  GroundingSource,
  IntelligenceFocus,
  LiveMarketSnapshot,
  ScreenCategory,
  SeverityLevel,
} from '../src/lib/types.ts';
import {
  GeminiConfigError,
  GeminiResponseFormatError,
  getGeminiErrorStatus,
  isGeminiConfigured,
} from './geminiQa.ts';
import { summarizeSnapshotForPrompt } from './marketData.ts';

const MODEL_NAME = process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen';
const GEMINI_REQUEST_TIMEOUT_MS = 45_000;

const FOCUS_PROMPTS: Record<IntelligenceFocus, string> = {
  all: 'Major US equity indices, FX volatility (EUR/USD, USD/JPY), Treasury rates, and crypto spot markets, and their immediate QA implications for brokerage, margin, and settlement screens.',
  'order-execution': 'Current US equity and crypto order-book liquidity, tick-size/sub-penny sensitivity, and slippage risks affecting order tickets right now.',
  'fx-margin': 'Current FX market movements (EUR/USD, GBP/USD, USD/JPY, USD/CHF) and cross-currency pip/margin calculation risks for margin liquidation screens.',
  'treasury-rates': 'Current US Treasury rates, Fed settlement/ACH banking windows, and fixed-income yield display precision risks.',
};

const VALID_DOMAINS = new Set<ScreenCategory>([
  'Order Execution',
  'Portfolio & PnL',
  'Ledger & Settlement',
  'Margin & Risk',
  'KYC & Compliance',
]);

const VALID_SEVERITIES = new Set<SeverityLevel>(['critical', 'high', 'medium', 'low']);

interface RawIntelligencePayload {
  headline?: string;
  marketSummary?: string;
  qaWatchlist?: Array<{
    title?: string;
    domain?: string;
    severity?: string;
    detail?: string;
  }>;
}

function tryParseJsonBrief(rawText: string): RawIntelligencePayload | null {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  try {
    return JSON.parse(cleaned) as RawIntelligencePayload;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as RawIntelligencePayload;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function collectSnapshotSources(snapshot: LiveMarketSnapshot): GroundingSource[] {
  const seen = new Set<string>();
  const out: GroundingSource[] = [];
  for (const q of snapshot.quotes) {
    if (!seen.has(q.sourceUrl)) {
      seen.add(q.sourceUrl);
      out.push({ title: q.sourceName, uri: q.sourceUrl });
    }
  }
  return out;
}

async function withTransientRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const status = getGeminiErrorStatus(error);
      const isRetryable = status === 500 || status === 502 || status === 503 || status === 504;
      if (!isRetryable || attempt === maxRetries) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 450 * Math.pow(2, attempt)));
    }
  }
  throw lastError;
}

export async function generateGeminiIntelligence(
  focus: IntelligenceFocus,
  snapshot: LiveMarketSnapshot
): Promise<GeminiIntelligenceBrief> {
  if (!isGeminiConfigured()) {
    throw new GeminiConfigError(
      'GEMINI_API_KEY is not configured. Add your key in Settings > Secrets to run live Gemini Intelligence.',
      503
    );
  }

  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      timeout: GEMINI_REQUEST_TIMEOUT_MS,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const snapshotContext = summarizeSnapshotForPrompt(snapshot);
  const promptBase = [
    `Focus Area: ${FOCUS_PROMPTS[focus]}`,
    `\nVerified Live API Market Data:\n${snapshotContext}`,
    `\nRespond ONLY with a valid JSON object matching this exact structure (no markdown commentary outside the JSON):`,
    `{`,
    `  "headline": "Concise 8-12 word market + financial QA readiness headline",`,
    `  "marketSummary": "2-3 sentence factual summary combining the live API quotes above with current trading and financial QA implications.",`,
    `  "qaWatchlist": [`,
    `    {`,
    `      "title": "Specific QA check or risk for trading/finance UI",`,
    `      "domain": "One of: Order Execution | Portfolio & PnL | Ledger & Settlement | Margin & Risk | KYC & Compliance",`,
    `      "severity": "One of: critical | high | medium | low",`,
    `      "detail": "1-2 sentences tying current market prices/spreads/rates to concrete UI verification."`,
    `    }`,
    `  ]`,
    `}`,
  ].join('\n');

  let response: GenerateContentResponse;
  let usedGoogleSearch = true;

  try {
    response = await withTransientRetry(() =>
      ai.models.generateContent({
        model: MODEL_NAME,
        contents: `${promptBase}\nUse Google Search to incorporate current real-time market session context alongside the live API data.`,
        config: {
          abortSignal: AbortSignal.timeout(GEMINI_REQUEST_TIMEOUT_MS),
          systemInstruction:
            'You are a principal financial QA intelligence analyst. Ground all commentary in the provided live market API data and Google Search results. Return concise, accurate JSON.',
          tools: [{ googleSearch: {} }],
        },
      })
    );
  } catch (err) {
    const status = getGeminiErrorStatus(err);
    const msg = err instanceof Error ? err.message : String(err);
    const isSearchToolUnsupportedOrQuota =
      status === 429 ||
      status === 400 ||
      msg.includes('RESOURCE_EXHAUSTED') ||
      msg.includes('googleSearch');

    if (!isSearchToolUnsupportedOrQuota) {
      throw err;
    }

    // Fallback when Search Grounding quota or tool access is unavailable on this API key:
    // Still use live Gemini inference strictly grounded on the real-time fetched API snapshot.
    usedGoogleSearch = false;
    response = await withTransientRetry(() =>
      ai.models.generateContent({
        model: MODEL_NAME,
        contents: promptBase,
        config: {
          abortSignal: AbortSignal.timeout(GEMINI_REQUEST_TIMEOUT_MS),
          systemInstruction:
            'You are a principal financial QA intelligence analyst. Ground all commentary strictly in the provided live market API quotes and spreads. Return concise JSON only.',
          responseMimeType: 'application/json',
        },
      })
    );
  }

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new GeminiResponseFormatError('Gemini Intelligence returned an empty response.');
  }

  const groundingMetadata = response.candidates?.[0]?.groundingMetadata;
  const searchSources = sanitizeGroundingSources(groundingMetadata?.groundingChunks);
  const feedSources = collectSnapshotSources(snapshot);
  const groundingSources = usedGoogleSearch && searchSources.length > 0
    ? searchSources
    : feedSources;

  const searchQueries = Array.isArray(groundingMetadata?.webSearchQueries)
    ? groundingMetadata.webSearchQueries
        .filter((q): q is string => typeof q === 'string')
        .map((q) => sanitizeText(q).slice(0, 120))
        .filter(Boolean)
        .slice(0, 8)
    : [];

  const parsed = tryParseJsonBrief(rawText);
  if (parsed && (parsed.headline || parsed.marketSummary)) {
    const watchlist = Array.isArray(parsed.qaWatchlist)
      ? parsed.qaWatchlist.slice(0, 4).map((item) => ({
          title: (sanitizeText(String(item.title || '')) || 'Live market precision check').slice(0, 120),
          domain: VALID_DOMAINS.has(item.domain as ScreenCategory)
            ? (item.domain as ScreenCategory)
            : 'Order Execution',
          severity: VALID_SEVERITIES.has(item.severity as SeverityLevel)
            ? (item.severity as SeverityLevel)
            : 'medium',
          detail: (sanitizeText(String(item.detail || '')) || 'Verify screen precision against live quote feed.').slice(0, 320),
        }))
      : [];

    return {
      generatedAt: new Date().toISOString(),
      focus,
      modelUsed: MODEL_NAME,
      headline: (sanitizeText(String(parsed.headline || '')) || 'Live Financial Market & QA Risk Brief').slice(0, 140),
      marketSummary: (sanitizeText(String(parsed.marketSummary || '')) || sanitizeText(rawText)).slice(0, 900),
      qaWatchlist: watchlist,
      groundingSources,
      searchQueries,
    };
  }

  const sampleQuote = snapshot.quotes[0];
  const refNote = sampleQuote
    ? ` Live reference: ${sampleQuote.symbol} at ${formatQuoteValue(sampleQuote)}.`
    : '';

  return {
    generatedAt: new Date().toISOString(),
    focus,
    modelUsed: MODEL_NAME,
    headline: 'Real-Time Market & Financial QA Intelligence Brief',
    marketSummary: `${sanitizeText(rawText).slice(0, 750)}${refNote}`,
    qaWatchlist: [],
    groundingSources,
    searchQueries,
  };
}
