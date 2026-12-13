import { GoogleGenAI, Type } from '@google/genai';
import type { GenerateContentResponse, Part } from '@google/genai';
import { computeReportStatus, runStaticFinancialChecks } from '../src/lib/qaEngine.ts';
import type {
  CheckStatus,
  CheckSuiteId,
  GroundingSource,
  LiveMarketSnapshot,
  QaAnalysisRequest,
  QaAssertion,
  QaReport,
  SeverityLevel,
} from '../src/lib/types.ts';
import { formatQuoteValue } from '../src/lib/marketUtils.ts';
import { summarizeSnapshotForPrompt } from './marketData.ts';

const MODEL_NAME = 'gemini-4-hydrogen';

const SUITE_LABELS: Record<CheckSuiteId, string> = {
  precision: 'Monetary precision, tick rounding, and decimal safety',
  guardrails: 'Order confirmation, idempotency keys, and destructive action guardrails',
  compliance: 'Regulatory disclosures, fees, slippage, and settlement cutoffs',
  accessibility: 'WCAG AA contrast, tabular-nums, keyboard navigation, and non-color state labels',
  'edge-cases': 'Zero/negative boundaries, NaN guards, stale quotes, and insufficient balance states',
};

const VALID_SUITES = new Set<CheckSuiteId>([
  'precision',
  'guardrails',
  'compliance',
  'accessibility',
  'edge-cases',
]);

const VALID_STATUSES = new Set<CheckStatus>(['passed', 'warning', 'failed']);
const VALID_SEVERITIES = new Set<SeverityLevel>(['critical', 'high', 'medium', 'low']);

export class GeminiConfigError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 503) {
    super(message);
    this.name = 'GeminiConfigError';
    this.statusCode = statusCode;
  }
}

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

function getAiClient(): GoogleGenAI {
  if (!isGeminiConfigured()) {
    throw new GeminiConfigError(
      'GEMINI_API_KEY is not configured. Add your key in Settings > Secrets to run live Gemini QA checks.',
      503
    );
  }

  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const msg = error instanceof Error ? error.message : String(error);
      const isNonRetryable =
        msg.includes('API_KEY_INVALID') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('400') ||
        msg.includes('403') ||
        msg.includes('404');

      if (isNonRetryable || attempt === maxRetries) {
        throw error;
      }

      const delayMs = 400 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

interface RawGeminiQaResponse {
  summary?: string;
  assertions?: Array<{
    ruleCode?: string;
    title?: string;
    suite?: string;
    status?: string;
    severity?: string;
    expected?: string;
    actual?: string;
    remediation?: string;
  }>;
}

function normalizeGeminiAssertions(
  raw: RawGeminiQaResponse,
  requestedSuites: CheckSuiteId[]
): QaAssertion[] {
  const items = Array.isArray(raw.assertions) ? raw.assertions : [];
  const fallbackSuite = requestedSuites[0] ?? 'precision';

  return items.slice(0, 8).map((item, idx) => {
    const suite = VALID_SUITES.has(item.suite as CheckSuiteId)
      ? (item.suite as CheckSuiteId)
      : fallbackSuite;
    const status = VALID_STATUSES.has(item.status as CheckStatus)
      ? (item.status as CheckStatus)
      : 'warning';
    const severity = VALID_SEVERITIES.has(item.severity as SeverityLevel)
      ? (item.severity as SeverityLevel)
      : 'medium';

    return {
      id: `ai-${Date.now()}-${idx + 1}`,
      ruleCode: (item.ruleCode || `FIN-AI-${100 + idx}`).slice(0, 24),
      title: (item.title || 'Financial screen verification').slice(0, 140),
      suite,
      status,
      severity,
      expected: (item.expected || 'Expected invariant satisfied.').slice(0, 400),
      actual: (item.actual || 'Observed behavior from specification.').slice(0, 400),
      remediation: (item.remediation || 'Review and add unit test coverage.').slice(0, 400),
    };
  });
}

export async function analyzeFinancialScreen(
  req: QaAnalysisRequest,
  liveSnapshot?: LiveMarketSnapshot | null
): Promise<QaReport> {
  const startedAt = Date.now();
  const ai = getAiClient();

  const selectedSuiteGuide = req.suites
    .map((s) => `- ${s}: ${SUITE_LABELS[s]}`)
    .join('\n');

  const liveMarketPromptBlock =
    liveSnapshot && liveSnapshot.quotes.length > 0
      ? `\nLive Market Reference Context:\n${summarizeSnapshotForPrompt(liveSnapshot)}`
      : null;

  const promptText = [
    `Analyze the following financial/trading application screen for QA defects, logic risks, and compliance gaps.`,
    `Screen Name: ${req.screenName}`,
    `Category: ${req.category}`,
    `Environment: ${req.environment}`,
    req.targetRoute ? `Target Route: ${req.targetRoute}` : null,
    `Selected QA Suites:\n${selectedSuiteGuide}`,
    liveMarketPromptBlock,
    `\nScreen Specification / Code / State:\n${req.specification}`,
    `\nReturn 4 to 6 concrete, non-redundant QA assertions tailored to this screen and the selected suites.`,
  ]
    .filter(Boolean)
    .join('\n');

  const parts: Part[] = [];
  if (req.screenshotBase64 && req.screenshotMimeType) {
    parts.push({
      inlineData: {
        mimeType: req.screenshotMimeType,
        data: req.screenshotBase64,
      },
    });
  }
  parts.push({ text: promptText });

  const response: GenerateContentResponse = await withRetry(() =>
    ai.models.generateContent({
      model: MODEL_NAME,
      contents: { parts },
      config: {
        systemInstruction:
          'You are a principal QA engineer specializing in institutional trading terminals, brokerage order tickets, settlement ledgers, and financial compliance. Be precise, concrete, and strictly grounded in the submitted screen specification, live market context (if provided), and screenshot (if provided). Return structured JSON only.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: {
              type: Type.STRING,
              description: 'Concise 1-2 sentence executive QA verdict.',
            },
            assertions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  ruleCode: { type: Type.STRING },
                  title: { type: Type.STRING },
                  suite: {
                    type: Type.STRING,
                    description: 'One of: precision, guardrails, compliance, accessibility, edge-cases',
                  },
                  status: {
                    type: Type.STRING,
                    description: 'One of: passed, warning, failed',
                  },
                  severity: {
                    type: Type.STRING,
                    description: 'One of: critical, high, medium, low',
                  },
                  expected: { type: Type.STRING },
                  actual: { type: Type.STRING },
                  remediation: { type: Type.STRING },
                },
              },
            },
          },
        },
      },
    })
  );

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Gemini QA model returned an empty response.');
  }

  const normalizedJsonText = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  let parsed: RawGeminiQaResponse = {};
  try {
    parsed = JSON.parse(normalizedJsonText) as RawGeminiQaResponse;
  } catch {
    throw new Error('Received malformed JSON response from Gemini QA model.');
  }

  const staticAssertions = runStaticFinancialChecks(req);
  const aiAssertions = normalizeGeminiAssertions(parsed, req.suites);

  const seenRules = new Set<string>();
  const combinedAssertions: QaAssertion[] = [];
  for (const item of [...staticAssertions, ...aiAssertions]) {
    const key = `${item.ruleCode}:${item.title.toLowerCase()}`;
    if (!seenRules.has(key)) {
      seenRules.add(key);
      combinedAssertions.push(item);
    }
  }

  const counts = computeReportStatus(combinedAssertions);
  const durationMs = Math.max(1, Date.now() - startedAt);

  let marketContextSummary: string | undefined;
  let groundingSources: GroundingSource[] | undefined;

  if (liveSnapshot && liveSnapshot.quotes.length > 0) {
    const sampleQuotes = liveSnapshot.quotes
      .filter((q) => ['BTC-USD', 'EUR/USD', 'USD/JPY', 'US Treasury Bills'].includes(q.symbol))
      .slice(0, 4)
      .map((q) => `${q.symbol} ${formatQuoteValue(q)}`);
    marketContextSummary =
      sampleQuotes.length > 0 ? sampleQuotes.join(' · ') : `${liveSnapshot.quotes.length} live quotes attached`;

    const uniqueSources = new Map<string, GroundingSource>();
    for (const q of liveSnapshot.quotes) {
      if (!uniqueSources.has(q.sourceUrl)) {
        uniqueSources.set(q.sourceUrl, { title: q.sourceName, uri: q.sourceUrl });
      }
    }
    groundingSources = Array.from(uniqueSources.values());
  }

  return {
    id: `rpt-ai-${Date.now()}`,
    screenName: req.screenName,
    category: req.category,
    targetRoute: req.targetRoute,
    environment: req.environment,
    executedAt: new Date().toISOString(),
    durationMs,
    modelUsed: MODEL_NAME,
    status: counts.status,
    passCount: counts.passCount,
    warningCount: counts.warningCount,
    failCount: counts.failCount,
    summary:
      (parsed.summary && parsed.summary.trim()) ||
      `Completed ${combinedAssertions.length} checks across ${req.suites.length} QA suites.`,
    suitesRun: req.suites,
    assertions: combinedAssertions,
    source: 'gemini',
    liveMarketFetchedAt: liveSnapshot?.fetchedAt,
    marketContextSummary,
    groundingSources,
  };
}
