import type { GenerateContentResponse } from '@google/genai';
import { formatQuoteValue, isSafeHttpUrl, sanitizeGroundingSources } from '../src/lib/marketUtils.ts';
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
  extractGeminiResponseText,
  getAiClient,
  getGeminiErrorStatus,
  getGeminiModelName,
  withGeminiRetry,
} from './geminiClient.ts';
import { summarizeSnapshotForPrompt } from './marketData.ts';

const FOCUS_PROMPTS: Record<IntelligenceFocus, string> = {
  all: 'Major US equity indices, FX volatility (EUR/USD, USD/JPY), U.S. Treasury average debt interest rates, and crypto spot vs. aggregated index prices, with immediate QA implications for brokerage, margin, and settlement screens.',
  'order-execution': 'Current US equity and crypto order-book liquidity, tick-size/sub-penny sensitivity, and slippage risks affecting order tickets right now.',
  'fx-margin': 'Current FX market movements (EUR/USD, GBP/USD, USD/JPY, USD/CHF) and cross-currency pip/margin calculation risks for margin liquidation screens.',
  'treasury-rates': 'Current U.S. Treasury monthly average interest rates on outstanding debt, Fed settlement/ACH banking windows, and fixed-income yield display precision risks.',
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

function isPlainJsonObject(value: unknown): value is RawIntelligencePayload {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function tryParseJsonBrief(rawText: string): RawIntelligencePayload | null {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  try {
    const parsed: unknown = JSON.parse(cleaned);
    return isPlainJsonObject(parsed) ? parsed : null;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        const parsed: unknown = JSON.parse(cleaned.slice(start, end + 1));
        return isPlainJsonObject(parsed) ? parsed : null;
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
    if (isSafeHttpUrl(q.sourceUrl) && !seen.has(q.sourceUrl)) {
      seen.add(q.sourceUrl);
      out.push({ title: q.sourceName, uri: q.sourceUrl });
    }
  }
  return out;
}

export async function generateGeminiIntelligence(
  focus: IntelligenceFocus,
  snapshot: LiveMarketSnapshot,
  signal?: AbortSignal
): Promise<GeminiIntelligenceBrief> {
  const modelName = getGeminiModelName();
  const ai = getAiClient();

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
    response = await withGeminiRetry(
      (attemptSignal) =>
        ai.models.generateContent({
          model: modelName,
          contents: `${promptBase}\nUse Google Search to incorporate current real-time market session context alongside the live API data.`,
          config: {
            abortSignal: attemptSignal,
            systemInstruction:
              'You are a principal financial QA intelligence analyst. Ground all commentary in the provided live market API data and Google Search results. Return concise, accurate JSON.',
            tools: [{ googleSearch: {} }],
          },
        }),
      { externalSignal: signal }
    );
  } catch (err) {
    if (
      err instanceof Error &&
      (err.name === 'AbortError' || err.name === 'TimeoutError')
    ) {
      throw err;
    }
    const status = getGeminiErrorStatus(err);
    const msg = err instanceof Error ? err.message : String(err);
    const isSearchToolUnsupportedOrQuota =
      status === 429 ||
      status === 400 ||
      msg.includes('RESOURCE_EXHAUSTED') ||
      ((status === undefined || status === 403 || status === 404) && msg.includes('googleSearch'));

    if (!isSearchToolUnsupportedOrQuota) {
      throw err;
    }

    // Fallback when Search Grounding quota or tool access is unavailable on this API key:
    // Still use live Gemini inference strictly grounded on the real-time fetched API snapshot.
    usedGoogleSearch = false;
    response = await withGeminiRetry(
      (attemptSignal) =>
        ai.models.generateContent({
          model: modelName,
          contents: promptBase,
          config: {
            abortSignal: attemptSignal,
            systemInstruction:
              'You are a principal financial QA intelligence analyst. Ground all commentary strictly in the provided live market API quotes and spreads. Return concise JSON only.',
            responseMimeType: 'application/json',
          },
        }),
      { externalSignal: signal, retry429: true }
    );
  }

  const rawText = extractGeminiResponseText(response, 'Gemini Intelligence');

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
  if (parsed && (typeof parsed.headline === 'string' || typeof parsed.marketSummary === 'string')) {
    const asText = (value: unknown): string => (typeof value === 'string' ? value : '');
    const watchlist = Array.isArray(parsed.qaWatchlist)
      ? parsed.qaWatchlist
          .filter((item): item is NonNullable<typeof item> => Boolean(item) && typeof item === 'object')
          .slice(0, 4)
          .map((item) => {
            const rawDomain = typeof item.domain === 'string' ? item.domain.trim() : '';
            const rawSeverity = typeof item.severity === 'string' ? item.severity.trim().toLowerCase() : '';
            return {
              title: (sanitizeText(asText(item.title)) || 'Live market precision check').slice(0, 120),
              domain: VALID_DOMAINS.has(rawDomain as ScreenCategory)
                ? (rawDomain as ScreenCategory)
                : 'Order Execution',
              severity: VALID_SEVERITIES.has(rawSeverity as SeverityLevel)
                ? (rawSeverity as SeverityLevel)
                : 'medium',
              detail: (sanitizeText(asText(item.detail)) || 'Verify screen precision against live quote feed.').slice(0, 320),
            };
          })
      : [];

    return {
      generatedAt: new Date().toISOString(),
      focus,
      modelUsed: modelName,
      headline: (sanitizeText(asText(parsed.headline)) || 'Live Financial Market & QA Risk Brief').slice(0, 140),
      marketSummary: (sanitizeText(asText(parsed.marketSummary)) || sanitizeText(rawText)).slice(0, 900),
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
    modelUsed: modelName,
    headline: 'Real-Time Market & Financial QA Intelligence Brief',
    marketSummary: `${sanitizeText(rawText).slice(0, 750)}${refNote}`,
    qaWatchlist: [],
    groundingSources,
    searchQueries,
  };
}
