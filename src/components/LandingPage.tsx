import { useState } from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { calculateCoverageStats } from '../lib/qaEngine.ts';
import { SAMPLE_COVERAGE_MODULES } from '../lib/sampleData.ts';
import type { QaReport } from '../lib/types.ts';
import { StatusIndicator } from './StatusIndicator.tsx';
import type { WorkspaceTab } from './WorkspaceShell.tsx';

interface LandingPageProps {
  reports: QaReport[];
  isDark: boolean;
  onToggleTheme: () => void;
  onEnterWorkspace: (tab?: WorkspaceTab, reportId?: string) => void;
}

const HERO_IMAGE_PATH = '/src/assets/images/hero_trading_qa_desk_1797174004272.jpg';

export function LandingPage({
  reports,
  isDark,
  onToggleTheme,
  onEnterWorkspace,
}: LandingPageProps) {
  const [imageError, setImageError] = useState(false);
  const coverageStats = calculateCoverageStats(SAMPLE_COVERAGE_MODULES);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#090D16] dark:text-slate-100">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="border-b border-slate-200 dark:border-slate-800/90 bg-white/85 dark:bg-[#090D16]/90 backdrop-blur-sm sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 rounded"
          >
            LedgerGuard
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            <a
              href="#capabilities"
              className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Capabilities
            </a>
            <button
              type="button"
              onClick={() => onEnterWorkspace('market')}
              className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Live Market
            </button>
            <a
              href="#sample-reports"
              className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Sample Audits
            </a>
            <a
              href="#coverage"
              className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Coverage
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => onEnterWorkspace('overview')}
              className="min-h-10 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
            >
              Open Workspace
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="scroll-mt-20">
        {/* Hero Section */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 pb-12 lg:pt-20 lg:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-medium text-blue-600 dark:text-blue-400 tracking-wide mb-3">
                Equities · FX · Options · Treasury Settlement
              </p>
              <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.1] text-balance">
                Verify trading and finance screens before release.
              </h1>
              <p className="mt-5 text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                LedgerGuard pairs deterministic financial math checks with server-side Gemini
                screen audits and live market feeds so engineering teams catch rounding drift,
                missing guardrails, and compliance gaps in one place.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => onEnterWorkspace('overview')}
                  className="min-h-11 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
                >
                  <span>Open Workspace</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
                <a
                  href="#sample-reports"
                  className="min-h-11 inline-flex items-center px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
                >
                  Inspect Sample Audits
                </a>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[260px] sm:min-h-[300px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900 relative">
                {!imageError ? (
                  <img
                    src={HERO_IMAGE_PATH}
                    alt="Dark-mode financial QA engineering workstation displaying candlestick charts and order book grids"
                    referrerPolicy="no-referrer"
                    onError={() => setImageError(true)}
                    className="w-full h-full lg:h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full min-h-[260px] flex flex-col items-center justify-center p-8 bg-gradient-to-br from-slate-900 via-[#0F1623] to-slate-950 text-slate-300">
                    <ShieldCheck className="w-10 h-10 text-blue-400 mb-3" aria-hidden="true" />
                    <p className="text-sm font-medium text-white">
                      Trading &amp; Settlement Screen Verification
                    </p>
                    <p className="text-xs text-slate-400 mt-1">
                      Precision rounding, order guardrails, and unit logic coverage
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 4-column benchmark strip below hero */}
          <div className="mt-12 grid grid-cols-2 lg:grid-cols-4 gap-6 pt-8 border-t border-slate-200 dark:border-slate-800">
            <div>
              <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {reports.length}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Financial screen audits in workspace
              </p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                5 Suites
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Precision, guardrails, compliance, a11y, stress
              </p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {coverageStats.totalTests} Tests
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Tracked domain logic invariants
              </p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                4 Live Feeds
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Coinbase, CoinGecko, ECB FX &amp; U.S. Treasury
              </p>
            </div>
          </div>
        </section>

        {/* Capabilities Bento Section (Asymmetric 7/5 + 5/7) */}
        <section
          id="capabilities"
          className="scroll-mt-20 border-t border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0C111C]"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16">
            <div className="max-w-2xl">
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
                Purpose-built checks for high-stakes financial interfaces
              </h2>
              <p className="mt-3 text-sm sm:text-base text-slate-600 dark:text-slate-300">
                Inspect screen specifications, state payloads, or UI screenshots against live market
                benchmarks before code reaches production.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0F1623] flex flex-col justify-between gap-4">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    01. Monetary Precision &amp; Tick Rules
                  </h3>
                  <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                    Flags floating-point drift, unguarded rounding modes, sub-penny tick violations,
                    and cross-currency pip truncation before order routing reaches production.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onEnterWorkspace('runner')}
                  className="self-start text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline underline-offset-4 cursor-pointer"
                >
                  Run precision check
                </button>
              </div>

              <div className="lg:col-span-5 p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0F1623] flex flex-col justify-between gap-4">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    02. Execution Guardrails &amp; A11y
                  </h3>
                  <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Verifies idempotency keys, two-step confirmation on destructive liquidations,
                    tabular numeral alignment, and non-color deficit labels.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onEnterWorkspace('reports')}
                  className="self-start text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline underline-offset-4 cursor-pointer"
                >
                  Review audit ledger
                </button>
              </div>

              <div
                id="coverage"
                className="scroll-mt-20 lg:col-span-5 p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0F1623] flex flex-col justify-between gap-4"
              >
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    03. Domain Test Coverage Matrix
                  </h3>
                  <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Maps branch and statement coverage directly to financial invariants so missing
                    edge-case assertions stand out immediately.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onEnterWorkspace('coverage')}
                  className="self-start text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline underline-offset-4 cursor-pointer"
                >
                  Inspect coverage matrix
                </button>
              </div>

              <div className="lg:col-span-7 p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0F1623] flex flex-col justify-between gap-4">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    04. Live Market Feeds &amp; Gemini Intelligence
                  </h3>
                  <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                    Captures live spot crypto, ECB FX benchmarks, and U.S. Treasury rates to
                    compute spot-vs-index spreads and surface real-time QA watchlist risks.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onEnterWorkspace('market')}
                  className="self-start text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline underline-offset-4 cursor-pointer"
                >
                  Open live market feed
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Sample Audits Preview */}
        <section
          id="sample-reports"
          className="scroll-mt-20 border-t border-slate-200 dark:border-slate-800/90"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16">
            <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
              <div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Sample Screen Audits
                </h2>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                  Explore realistic pass, warning, and release-blocking findings across brokerage
                  and treasury workflows.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onEnterWorkspace('reports')}
                className="text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline underline-offset-4 cursor-pointer whitespace-nowrap rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
              >
                View all in Workspace
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] overflow-hidden divide-y divide-slate-200 dark:divide-slate-800">
              {reports.slice(0, 4).map((report) => (
                <div
                  key={report.id}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-white">
                        {report.screenName}
                      </span>
                      <span className="text-xs text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {report.category}
                      </span>
                      <span className="text-xs text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {report.environment}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 line-clamp-1">
                      {report.summary}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 sm:gap-5 shrink-0">
                    <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                      {report.passCount}P / {report.warningCount}W / {report.failCount}F
                    </span>
                    <StatusIndicator status={report.status} />
                    <button
                      type="button"
                      onClick={() => onEnterWorkspace('reports', report.id)}
                      className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline underline-offset-4 whitespace-nowrap cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
                    >
                      Inspect
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800/90 py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span>LedgerGuard QA · Financial Screen &amp; Logic Verification</span>
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={onToggleTheme}
              className="hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              Switch to {isDark ? 'Light' : 'Dark'} Mode
            </button>
            <button
              type="button"
              onClick={() => onEnterWorkspace('overview')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              Enter Workspace
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
