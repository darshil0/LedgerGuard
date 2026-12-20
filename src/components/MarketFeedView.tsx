import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { readJsonResponse } from '../lib/api.ts';
import { formatQuoteValue, isSafeHttpUrl } from '../lib/marketUtils.ts';
import type {
  CheckSuiteId,
  EnvironmentType,
  GeminiIntelligenceBrief,
  IntelligenceFocus,
  LiveMarketSnapshot,
  ScreenCategory,
} from '../lib/types.ts';
import { formatUtcShort, SeverityText } from './StatusIndicator.tsx';

export interface QaRunnerPrefill {
  screenName: string;
  category: ScreenCategory;
  targetRoute: string;
  environment?: EnvironmentType;
  suites: CheckSuiteId[];
  specification: string;
  parentReportId?: string;
}

interface MarketFeedViewProps {
  snapshot: LiveMarketSnapshot | null;
  isLoadingSnapshot: boolean;
  snapshotError: string | null;
  geminiConfigured: boolean | null;
  onRefreshSnapshot: (force?: boolean) => void;
  onCancelSnapshot?: () => void;
  onLaunchQaWithContext: (prefill: QaRunnerPrefill) => void;
}

const FOCUS_OPTIONS: Array<{ id: IntelligenceFocus; label: string; description: string }> = [
  {
    id: 'all',
    label: 'All Financial Markets',
    description: 'Equities, FX, Treasury yields & spot crypto',
  },
  {
    id: 'order-execution',
    label: 'Order Execution & Slippage',
    description: 'Tick precision, depth & spot-vs-index spreads',
  },
  {
    id: 'fx-margin',
    label: 'FX Margin & Pip Precision',
    description: 'Major currency crosses & liquidation buffers',
  },
  {
    id: 'treasury-rates',
    label: 'Treasury & Settlement Rates',
    description: 'Yield formatting & banking settlement windows',
  },
];

export function MarketFeedView({
  snapshot,
  isLoadingSnapshot,
  snapshotError,
  geminiConfigured,
  onRefreshSnapshot,
  onCancelSnapshot,
  onLaunchQaWithContext,
}: MarketFeedViewProps) {
  const [focus, setFocus] = useState<IntelligenceFocus>('all');
  const [brief, setBrief] = useState<GeminiIntelligenceBrief | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);
  const intelligenceControllerRef = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      intelligenceControllerRef.current?.abort('unmounted');
      intelligenceControllerRef.current = null;
    },
    []
  );

  async function handleGenerateIntelligence() {
    intelligenceControllerRef.current?.abort('superseded');
    const controller = new AbortController();
    intelligenceControllerRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort('timeout'), 45_000);

    setIsGenerating(true);
    setBriefError(null);

    try {
      const response = await fetch('/api/market/intelligence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ focus, refresh: false }),
        signal: controller.signal,
      });

      const body = await readJsonResponse<{
        brief?: GeminiIntelligenceBrief;
        snapshot?: LiveMarketSnapshot;
        error?: string;
      }>(response);

      if (intelligenceControllerRef.current !== controller) return;
      if (!response.ok || !body.brief) {
        setBriefError(body.error ?? 'Unable to generate Gemini intelligence brief.');
        return;
      }

      setBrief(body.brief);
    } catch (error) {
      if (intelligenceControllerRef.current === controller) {
        setBriefError(
          controller.signal.aborted
            ? controller.signal.reason === 'timeout'
              ? 'Gemini intelligence request timed out.'
              : 'Gemini intelligence request was cancelled.'
            : error instanceof Error
              ? error.message
              : 'Network error while contacting Gemini intelligence service.'
        );
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (intelligenceControllerRef.current === controller) {
        intelligenceControllerRef.current = null;
        setIsGenerating(false);
      }
    }
  }

  function handleCancelIntelligence() {
    intelligenceControllerRef.current?.abort('user');
  }

  function handleAuditFromLiveData() {
    const primaryQuotes = snapshot?.quotes.slice(0, 6) ?? [];
    const quoteText = primaryQuotes
      .map((q) => `${q.symbol} = ${formatQuoteValue(q)} (${q.sourceName})`)
      .join('; ');
    const spreadText =
      snapshot?.spreads
        .map((s) => `${s.symbol} spread ${s.spreadBps.toFixed(2)} bps`)
        .join('; ') ?? '';

    onLaunchQaWithContext({
      screenName: 'Live Market Execution & Margin Ticket',
      category: 'Order Execution',
      targetRoute: '/trade/live-execution-ticket',
      suites: ['precision', 'guardrails', 'edge-cases'],
      specification: [
        `Screen under audit: Live Market Execution & Margin Ticket captured at ${snapshot?.fetchedAt ?? new Date().toISOString()}.`,
        quoteText ? `Attached Market Reference Snapshot: ${quoteText}.` : '',
        spreadText ? `Measured Spot vs. Index Divergence: ${spreadText}.` : '',
        'Audit objectives: inspect ticket price quantization, quote-age handling during volatility spikes, and order execution confirmation behavior.',
      ]
        .filter(Boolean)
        .join('\n\n'),
    });
  }

  function handleAuditWatchlistItem(item: GeminiIntelligenceBrief['qaWatchlist'][number]) {
    onLaunchQaWithContext({
      screenName: item.title.slice(0, 72),
      category: item.domain,
      targetRoute: '/qa/market-watchlist-check',
      suites: ['precision', 'guardrails', 'compliance'],
      specification: [
        `Live Gemini Intelligence Watchlist Risk (${item.severity.toUpperCase()}): ${item.title}`,
        `Context: ${item.detail}`,
        brief?.marketSummary ? `Session Summary: ${brief.marketSummary}` : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
    });
  }

  const liveSourceCount = snapshot?.sources.filter((s) => s.status === 'live').length ?? 0;

  return (
    <div className="space-y-6">
      {/* Top Feed Status & Actions Bar */}
      <section
        aria-label="Live market feed health"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Real-Time Market Feeds &amp; Gemini Intelligence
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {snapshot
                ? snapshot.stale
                  ? `Showing cached snapshot (${snapshot.staleAgeSeconds ?? 0}s old, captured ${formatUtcShort(snapshot.fetchedAt)}) while upstream feeds recover`
                  : `${liveSourceCount} of ${snapshot.sources.length} verified upstream feeds live · Captured ${formatUtcShort(snapshot.fetchedAt)}`
                : 'Connecting to Coinbase Spot, CoinGecko, ECB FX Reference, and U.S. Treasury Fiscal Data...'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {isLoadingSnapshot && onCancelSnapshot && (
              <button
                type="button"
                onClick={onCancelSnapshot}
                className="min-h-10 sm:min-h-9 inline-flex items-center px-3 py-2 text-xs font-medium rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              onClick={() => onRefreshSnapshot(true)}
              disabled={isLoadingSnapshot}
              className="min-h-10 sm:min-h-9 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isLoadingSnapshot ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{isLoadingSnapshot ? 'Refreshing...' : 'Refresh Feeds'}</span>
            </button>

            <button
              type="button"
              onClick={handleAuditFromLiveData}
              disabled={!snapshot || snapshot.quotes.length === 0}
              className="min-h-10 sm:min-h-9 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
            >
              <span>Test Order Ticket with Live Rates</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {snapshotError && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{snapshotError}</span>
          </div>
        )}

        {snapshot && (
          <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-0 lg:divide-x lg:divide-slate-200 dark:lg:divide-slate-800">
            {snapshot.sources.map((src, idx) => (
              <div
                key={src.id}
                className={`min-w-0 ${idx > 0 ? 'lg:pl-5' : ''} ${idx < snapshot.sources.length - 1 ? 'lg:pr-5' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                    {src.name}
                  </span>
                  {src.status === 'live' ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
                      <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                      <span>Live</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-700 dark:text-rose-400 shrink-0">
                      <XCircle className="w-3 h-3" aria-hidden="true" />
                      <span>Unavailable</span>
                    </span>
                  )}
                </div>
                <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 truncate">
                  {src.status === 'live'
                    ? `Latency ${src.latencyMs} ms`
                    : src.error ?? 'Upstream timeout'}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Main Split: Live Quotes & Cross-Venue Spreads */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <section
          aria-labelledby="live-quotes-heading"
          className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2
                id="live-quotes-heading"
                className="text-sm font-semibold text-slate-900 dark:text-white"
              >
                Market Reference Quotes
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Live crypto spot (Coinbase &amp; CoinGecko), daily ECB FX reference rates, and avg. interest rate on outstanding Treasury debt (monthly)
              </p>
            </div>
            {snapshot && (
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                {snapshot.quotes.length} instruments
              </span>
            )}
          </div>

          {isLoadingSnapshot && !snapshot ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>Fetching live market rates...</span>
            </div>
          ) : !snapshot || snapshot.quotes.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No live quotes available right now. Click Refresh Feeds to retry.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4">Instrument</th>
                    <th className="py-2.5 px-4">Class</th>
                    <th className="py-2.5 px-4 text-right">Price / Ref Rate</th>
                    <th className="py-2.5 px-4 text-right">24h Change</th>
                    <th className="py-2.5 px-4">Source</th>
                    <th className="py-2.5 px-4 text-right">As Of</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {snapshot.quotes.map((quote) => {
                    const hasChange =
                      typeof quote.change24hPct === 'number' &&
                      Number.isFinite(quote.change24hPct);
                    const isUp = (quote.change24hPct ?? 0) >= 0;
                    const safeSource = isSafeHttpUrl(quote.sourceUrl);
                    return (
                      <tr
                        key={quote.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                          {quote.symbol}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {quote.assetClass}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {formatQuoteValue(quote)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                          {hasChange ? (
                            <span
                              className={
                                isUp
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-700 dark:text-rose-400'
                              }
                            >
                              {isUp ? '+' : ''}
                              {quote.change24hPct!.toFixed(2)}%
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          {safeSource ? (
                            <a
                              href={quote.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline underline-offset-4"
                            >
                              <span>{quote.sourceName}</span>
                              <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                            </a>
                          ) : (
                            <span className="text-slate-600 dark:text-slate-300">
                              {quote.sourceName}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {formatUtcShort(quote.asOf)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Spot vs. Index Spread Monitor */}
        <section
          aria-labelledby="spread-monitor-heading"
          className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-5 space-y-4"
        >
          <div>
            <h2
              id="spread-monitor-heading"
              className="text-sm font-semibold text-slate-900 dark:text-white"
            >
              Spot vs. Index Spread Monitor
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Live price divergence between Coinbase Spot and CoinGecko reference feeds
            </p>
          </div>

          {!snapshot || snapshot.spreads.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
              Spread comparison requires both Coinbase and CoinGecko live quotes.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {snapshot.spreads.map((spread) => {
                const elevated = spread.spreadBps >= 25;
                return (
                  <div key={spread.symbol} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                        {spread.symbol}
                      </span>
                      <span
                        className={`font-mono text-xs font-semibold tabular-nums ${
                          elevated
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {spread.spreadBps.toFixed(2)} bps
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      <span>
                        {spread.primarySource}: ${spread.primaryPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                      <span>
                        {spread.secondarySource}: ${spread.secondaryPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800/80 leading-relaxed">
            Use spot-vs-index basis drift to verify stale-quote locks and price-band slippage alerts
            in order execution tickets.
          </p>
        </section>
      </div>

      {/* Gemini Search-Grounded Intelligence Panel */}
      <section
        aria-labelledby="gemini-intelligence-heading"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-5 space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-500" aria-hidden="true" />
              <h2
                id="gemini-intelligence-heading"
                className="text-sm font-semibold text-slate-900 dark:text-white"
              >
                Gemini Real-Time Market &amp; QA Intelligence
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Synthesizes live API quotes with Google Search grounding to surface current trading
              session risks and screen assertions.
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {isGenerating && (
              <button
                type="button"
                onClick={handleCancelIntelligence}
                className="min-h-10 sm:min-h-9 inline-flex items-center px-3 py-2 text-xs font-medium rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              onClick={handleGenerateIntelligence}
              disabled={isGenerating}
              aria-busy={isGenerating}
              className="min-h-10 sm:min-h-9 inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>Synthesizing Live Intelligence...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Generate Intelligence Brief</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Focus Selector */}
        <div
          role="radiogroup"
          aria-label="Intelligence focus area"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5"
        >
          {FOCUS_OPTIONS.map((opt) => {
            const active = focus === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setFocus(opt.id)}
                className={`text-left px-3.5 py-2.5 rounded-lg border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 ${
                  active
                    ? 'border-blue-500/80 bg-blue-50/70 dark:bg-blue-950/30 text-slate-900 dark:text-white'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <p className="text-xs font-semibold">{opt.label}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {opt.description}
                </p>
              </button>
            );
          })}
        </div>

        {geminiConfigured === false && !briefError && (
          <div
            role="status"
            className="rounded-lg border border-amber-300 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/30 p-3.5 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Configure <span className="font-mono">GEMINI_API_KEY</span> in your server environment
              to generate live search-grounded market intelligence briefs.
            </span>
          </div>
        )}

        {briefError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3.5 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{briefError}</span>
          </div>
        )}

        {brief && (
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-5">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {brief.headline}
                </h3>
                <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  {brief.modelUsed} · {formatUtcShort(brief.generatedAt)}
                </span>
              </div>
              <p className="mt-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {brief.marketSummary}
              </p>
            </div>

            {brief.qaWatchlist.length > 0 && (
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80 space-y-3">
                <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                  Real-Time QA Watchlist Assertions
                </h4>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
                  {brief.qaWatchlist.map((item, idx) => (
                    <div
                      key={`${item.title}-${idx}`}
                      className="py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-slate-900 dark:text-white">
                            {item.title}
                          </span>
                          <span className="text-xs text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {item.domain}
                          </span>
                          <span className="text-xs text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <SeverityText severity={item.severity} />
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {item.detail}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleAuditWatchlistItem(item)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-blue-600 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer self-start focus-visible:outline-2 focus-visible:outline-blue-500"
                      >
                        Run QA Check
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(brief.groundingSources.length > 0 || brief.searchQueries.length > 0) && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-2 text-xs">
                {brief.searchQueries.length > 0 && (
                  <p className="text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Search queries:{' '}
                    </span>
                    <span className="font-mono text-[11px]">
                      {brief.searchQueries.join(' · ')}
                    </span>
                  </p>
                )}

                {brief.groundingSources.filter((src) => isSafeHttpUrl(src.uri)).length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Verified Grounding Sources:
                    </span>
                    {brief.groundingSources
                      .filter((src) => isSafeHttpUrl(src.uri))
                      .map((src) => (
                        <a
                          key={src.uri}
                          href={src.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline underline-offset-4"
                        >
                          <span>{src.title}</span>
                          <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                        </a>
                      ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
