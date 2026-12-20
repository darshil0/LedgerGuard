import { useMemo, useState } from 'react';
import { Activity, ArrowUpRight, RefreshCw, Search } from 'lucide-react';
import { formatQuoteValue } from '../lib/marketUtils.ts';
import {
  calculateCoverageStats,
  filterReports,
  filterReportsByTimeRange,
  makeRemediationKey,
} from '../lib/qaEngine.ts';
import type {
  AuditTimeRange,
  CheckStatus,
  CoverageModule,
  LiveMarketSnapshot,
  QaReport,
  RemediationMap,
  ScreenCategory,
} from '../lib/types.ts';
import { SCREEN_CATEGORIES } from '../lib/validation.ts';
import { CoverageModuleChart, PassFailBreakdownChart } from './Charts.tsx';
import { PassRateTrendChart } from './PassRateTrendChart.tsx';
import { SeverityBreakdownChart } from './SeverityBreakdownChart.tsx';
import { formatUtcShort, StatusIndicator } from './StatusIndicator.tsx';

interface OverviewViewProps {
  reports: QaReport[];
  coverageModules: CoverageModule[];
  coverageSource?: 'vitest' | 'sample';
  remediationMap?: RemediationMap;
  marketSnapshot: LiveMarketSnapshot | null;
  isLoadingMarket: boolean;
  marketError: string | null;
  isDark: boolean;
  onRefreshMarket: () => void;
  onCancelMarket?: () => void;
  onOpenMarketFeed: () => void;
  onInspectReport: (reportId: string) => void;
  onStartNewCheck: () => void;
}

export function OverviewView({
  reports,
  coverageModules,
  coverageSource = 'sample',
  remediationMap = {},
  marketSnapshot,
  isLoadingMarket,
  marketError,
  isDark,
  onRefreshMarket,
  onCancelMarket,
  onOpenMarketFeed,
  onInspectReport,
  onStartNewCheck,
}: OverviewViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CheckStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ScreenCategory>('all');
  const [includeSampleBaseline, setIncludeSampleBaseline] = useState(false);
  const [timeRange, setTimeRange] = useState<AuditTimeRange>('all');

  const userReports = useMemo(
    () => reports.filter((r) => r.source !== 'sample'),
    [reports]
  );
  const sampleCount = reports.length - userReports.length;
  const scopedReports = includeSampleBaseline ? reports : userReports;
  const timeScopedReports = useMemo(
    () => filterReportsByTimeRange(scopedReports, timeRange),
    [scopedReports, timeRange]
  );

  const covStats = useMemo(
    () => calculateCoverageStats(coverageModules),
    [coverageModules]
  );
  const branchCoverageValue = covStats.avgBranchesRaw ?? covStats.avgBranches;

  const filteredReports = useMemo(
    () => filterReports(timeScopedReports, searchQuery, statusFilter, categoryFilter),
    [timeScopedReports, searchQuery, statusFilter, categoryFilter]
  );

  const timeRangeOptions: Array<{ id: AuditTimeRange; label: string }> = [
    { id: '7d', label: 'Last 7 Days' },
    { id: '30d', label: 'Last 30 Days' },
    { id: 'all', label: 'All Time' },
  ];
  const activeTimeRangeLabel =
    timeRange === 'all'
      ? undefined
      : timeRangeOptions.find((opt) => opt.id === timeRange)?.label;

  const pulseQuotes = useMemo(() => {
    if (!marketSnapshot) return [];
    const wantedIds = ['cb-btc-usd', 'cb-eth-usd', 'ecb-eur-usd', 'ecb-usd-jpy', 'ust-treasury-bills'];
    const byId = wantedIds
      .map((id) => marketSnapshot.quotes.find((q) => q.id === id))
      .filter((q): q is NonNullable<typeof q> => Boolean(q));
    return byId.length > 0 ? byId : marketSnapshot.quotes.slice(0, 5);
  }, [marketSnapshot]);

  const liveSourcesCount =
    marketSnapshot?.sources.filter((s) => s.status === 'live').length ?? 0;

  return (
    <div className="space-y-6">
      {/* Real-Time Market Pulse Strip */}
      <section
        aria-label="Real-time market reference pulse"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623]"
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs">
            <Activity className="w-3.5 h-3.5 text-blue-500 shrink-0" aria-hidden="true" />
            <span className="font-semibold text-slate-900 dark:text-white">
              Real-Time Market Pulse
            </span>
            <span className="text-slate-400" aria-hidden="true">
              ·
            </span>
            <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              {marketSnapshot
                ? marketSnapshot.stale
                  ? `Cached snapshot (${marketSnapshot.staleAgeSeconds ?? 0}s old, upstream recovering) · ${formatUtcShort(marketSnapshot.fetchedAt)}`
                  : `${liveSourcesCount}/${marketSnapshot.sources.length} feeds live · ${formatUtcShort(marketSnapshot.fetchedAt)}`
                : isLoadingMarket
                  ? 'Connecting to live feeds...'
                  : marketError ?? 'Feeds idle'}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {isLoadingMarket && onCancelMarket && (
              <button
                type="button"
                onClick={onCancelMarket}
                className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline underline-offset-4 cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              onClick={onRefreshMarket}
              disabled={isLoadingMarket}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3 h-3 ${isLoadingMarket ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={onOpenMarketFeed}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline underline-offset-4 cursor-pointer whitespace-nowrap"
            >
              <span>Live Market &amp; AI</span>
              <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
        </div>

        {pulseQuotes.length > 0 ? (
          <div className="grid grid-cols-2 lg:grid-cols-5">
            {pulseQuotes.map((quote, idx) => {
              const isLastWideOnMobile = idx === 4 && pulseQuotes.length === 5;
              const topBorderMobile = idx >= 2 ? 'border-t border-slate-200 dark:border-slate-800 lg:border-t-0' : '';
              const leftBorderMobile = idx % 2 === 1 ? 'border-l border-slate-200 dark:border-slate-800' : '';
              const leftBorderDesktop = idx > 0 ? 'lg:border-l lg:border-slate-200 dark:lg:border-slate-800' : '';

              return (
                <div
                  key={quote.id}
                  className={`px-4 py-3 min-w-0 ${isLastWideOnMobile ? 'col-span-2 lg:col-span-1' : ''} ${topBorderMobile} ${leftBorderMobile} ${leftBorderDesktop}`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-300 truncate">
                      {quote.symbol}
                    </span>
                    <span className="shrink-0">{quote.assetClass}</span>
                  </div>
                  <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white truncate">
                    {formatQuoteValue(quote)}
                  </p>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
            {marketError ?? 'Fetching live Coinbase, ECB FX, and U.S. Treasury rates...'}
          </div>
        )}
      </section>

      {/* Live vs Sample Scope Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] px-4 py-3 text-xs">
        <div className="text-slate-600 dark:text-slate-300">
          {includeSampleBaseline ? (
            <span>
              Showing <strong className="text-slate-900 dark:text-white">{userReports.length} live</strong>{' '}
              + <strong className="text-slate-900 dark:text-white">{sampleCount} illustrative sample</strong> audits
            </span>
          ) : (
            <span>
              Live metrics reflect <strong className="text-slate-900 dark:text-white">{userReports.length}</strong>{' '}
              {userReports.length === 1 ? 'audit' : 'audits'} run in this workspace
              {userReports.length === 0 ? ' (sample baseline excluded)' : ''}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2.5">
          {sampleCount > 0 && (
            <button
              type="button"
              onClick={() => setIncludeSampleBaseline((prev) => !prev)}
              aria-pressed={includeSampleBaseline}
              className={`min-h-8 px-3 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                includeSampleBaseline
                  ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {includeSampleBaseline ? 'Hide Sample Baseline' : `Include ${sampleCount} Sample Audits`}
            </button>
          )}
          <button
            type="button"
            onClick={onStartNewCheck}
            className="min-h-8 px-3 py-1 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-500 cursor-pointer whitespace-nowrap"
          >
            Run New Check
          </button>
        </div>
      </div>

      {/* Time Range Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filter audit history by time range"
          className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
        >
          {timeRangeOptions.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => setTimeRange(option.id)}
              aria-pressed={timeRange === option.id}
              className={`min-h-8 px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                timeRange === option.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
        {timeRange !== 'all' && (
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Showing {timeScopedReports.length} of {scopedReports.length} audit{scopedReports.length === 1 ? '' : 's'}
          </span>
        )}
      </div>

      {/* Time-Series Pass-Rate Trend & Remediation Rail */}
      <PassRateTrendChart
        reports={timeScopedReports}
        remediationMap={remediationMap}
        branchCoverage={branchCoverageValue}
        coverageSource={coverageSource}
        isDark={isDark}
        activeTimeRangeLabel={activeTimeRangeLabel}
        onResetTimeRange={() => setTimeRange('all')}
        onInspectReport={onInspectReport}
      />

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <PassFailBreakdownChart reports={timeScopedReports} onSelectReport={onInspectReport} />
        <CoverageModuleChart modules={coverageModules} />
      </div>

      {/* Interactive Recharts Severity Breakdown */}
      <SeverityBreakdownChart
        reports={timeScopedReports}
        isDark={isDark}
        onInspectReport={onInspectReport}
      />

      {/* Recent Audit Reports Table */}
      <section
        aria-labelledby="recent-audits-heading"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623]"
      >
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2
              id="recent-audits-heading"
              className="text-sm font-semibold text-slate-900 dark:text-white"
            >
              Screen Audit Ledger
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Filter by verification status or search rule codes and screen routes
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 w-full lg:w-auto">
            {/* Search Input */}
            <div className="relative w-full sm:w-56">
              <label htmlFor="overview-report-search" className="sr-only">
                Search screen audits
              </label>
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="overview-report-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search screens or rules..."
                className="w-full min-h-9 pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {/* Category Select */}
            <div className="w-full sm:w-auto">
              <label htmlFor="overview-category-filter" className="sr-only">
                Filter by category
              </label>
              <select
                id="overview-category-filter"
                value={categoryFilter}
                onChange={(e) =>
                  setCategoryFilter(e.target.value as 'all' | ScreenCategory)
                }
                className="w-full sm:w-auto min-h-9 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="all">All Categories</option>
                {SCREEN_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            {/* Segmented Status Filter */}
            <div
              role="group"
              aria-label="Filter reports by status"
              className="grid grid-cols-4 sm:inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            >
              {(['all', 'passed', 'warning', 'failed'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  aria-pressed={statusFilter === status}
                  className={`min-h-8 px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap cursor-pointer ${
                    statusFilter === status
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredReports.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              No screen audits match your current filters.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Clear your search filters or run a new Gemini QA check.
            </p>
            <div className="mt-4 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('all');
                  setCategoryFilter('all');
                }}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Reset Filters
              </button>
              <button
                type="button"
                onClick={onStartNewCheck}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-500 cursor-pointer"
              >
                Run New Check
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4">Screen</th>
                  <th className="py-2.5 px-4">Domain</th>
                  <th className="py-2.5 px-4">Environment</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Assertions</th>
                  <th className="py-2.5 px-4 text-right">Executed</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {filteredReports.map((report) => (
                  <tr
                    key={report.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {report.screenName}
                      </div>
                      {report.targetRoute && (
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {report.targetRoute}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {report.category}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {report.environment}
                    </td>
                    <td className="py-2.5 px-4">
                      <StatusIndicator status={report.status} />
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      <span>
                        {report.passCount}P / {report.warningCount}W / {report.failCount}F
                      </span>
                      {(() => {
                        const unresolved = report.assertions.filter((a) => {
                          if (a.status === 'passed') return false;
                          const rem = remediationMap[makeRemediationKey(report.id, a.id)];
                          return !rem || rem.status === 'open';
                        }).length;
                        if (report.passCount === report.assertions.length || unresolved === 0) {
                          return null;
                        }
                        return (
                          <span className="ml-2 text-[11px] text-rose-600 dark:text-rose-400">
                            ({unresolved} open)
                          </span>
                        );
                      })()}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatUtcShort(report.executedAt)}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onInspectReport(report.id)}
                        className="text-blue-600 dark:text-blue-400 hover:underline underline-offset-4 font-medium cursor-pointer"
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
