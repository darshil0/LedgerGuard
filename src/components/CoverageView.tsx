import { useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, Loader2, RefreshCw, Search, XCircle } from 'lucide-react';
import { calculateCoverageStats } from '../lib/qaEngine.ts';
import type { CoverageModule, ScreenCategory } from '../lib/types.ts';
import { SCREEN_CATEGORIES } from '../lib/validation.ts';
import { formatUtcShort } from './StatusIndicator.tsx';

interface CoverageViewProps {
  modules: CoverageModule[];
  source: 'vitest' | 'sample';
  generatedAt?: string | null;
  statusMessage?: string | null;
  isLoading?: boolean;
  onRefresh?: () => void;
  onFindRuleInReports: (ruleCode: string) => void;
}

export function CoverageView({
  modules,
  source,
  generatedAt,
  statusMessage,
  isLoading = false,
  onRefresh,
  onFindRuleInReports,
}: CoverageViewProps) {
  const [query, setQuery] = useState('');
  const [domainFilter, setDomainFilter] = useState<'all' | ScreenCategory>('all');
  const [uncoveredOnly, setUncoveredOnly] = useState(false);
  const [expandedIds, setExpandedIds] = useState<string[]>(['cov-margin-calc']);

  const stats = useMemo(() => calculateCoverageStats(modules), [modules]);

  const filteredModules = useMemo(() => {
    const q = query.trim().toLowerCase();
    return modules.filter((mod) => {
      if (domainFilter !== 'all' && mod.domain !== domainFilter) return false;
      if (uncoveredOnly && mod.invariants.every((inv) => inv.covered)) return false;
      if (!q) return true;
      return (
        mod.modulePath.toLowerCase().includes(q) ||
        mod.domain.toLowerCase().includes(q) ||
        mod.invariants.some(
          (inv) =>
            inv.name.toLowerCase().includes(q) || inv.linkedRule.toLowerCase().includes(q)
        )
      );
    });
  }, [modules, query, domainFilter, uncoveredOnly]);

  function toggleExpand(id: string) {
    setExpandedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  return (
    <div className="space-y-6">
      <div
        role="note"
        className={`rounded-xl border px-4 py-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          source === 'vitest'
            ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/20 text-emerald-900 dark:text-emerald-200'
            : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 text-slate-600 dark:text-slate-300'
        }`}
      >
        <div>
          {source === 'vitest' ? (
            <>
              <strong className="font-semibold">Live Vitest Coverage:</strong>{' '}
              Loaded from <span className="font-mono">coverage/coverage-summary.json</span>
              {generatedAt ? ` · Generated ${formatUtcShort(generatedAt)}` : ''}
            </>
          ) : (
            <>
              <strong className="text-slate-900 dark:text-white">Illustrative Reference Data:</strong>{' '}
              {statusMessage ??
                'Run npm run test:coverage to display live Vitest module coverage here.'}
            </>
          )}
        </div>
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="min-h-8 inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            {isLoading ? (
              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
            )}
            <span>{isLoading ? 'Loading…' : 'Refresh Coverage'}</span>
          </button>
        )}
      </div>

      {/* Coverage Summary Strip */}
      <section aria-label="Coverage summary metrics" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Weighted Statement Coverage</p>
          <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1.5">
            {stats.avgStatementsRaw !== null ? `${stats.avgStatementsRaw.toFixed(1)}%` : 'N/A'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {stats.avgStatementsRaw !== null
              ? `Across ${modules.length} ${source === 'vitest' ? 'instrumented' : 'core domain'} modules`
              : `Unweighted sample avg: ${stats.avgStatements.toFixed(1)}%`}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {source === 'vitest' ? 'Weighted Branch Coverage' : 'Weighted Branch Coverage (Illustrative)'}
          </p>
          <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1.5">
            {stats.avgBranchesRaw !== null ? `${stats.avgBranchesRaw.toFixed(1)}%` : 'N/A'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {stats.avgBranchesRaw !== null
              ? 'Target release gate: 85.0%'
              : `Unweighted Branch Coverage (Illustrative): ${stats.avgBranches.toFixed(1)}%`}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {source === 'vitest' ? 'Functions Covered' : 'Unit Test Suite'}
          </p>
          <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1.5">
            {stats.totalTestsPassing} / {stats.totalTests}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {source === 'vitest' ? 'Live Vitest function counts' : 'Sample reference suite counts'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Weighted Invariant Coverage</p>
          <p
            className={`font-mono text-2xl font-semibold tabular-nums mt-1.5 ${
              stats.uncoveredInvariantsCount > 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {stats.avgInvariants.toFixed(1)}%
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {stats.uncoveredInvariantsCount} gap{stats.uncoveredInvariantsCount === 1 ? '' : 's'} across {stats.totalInvariantsCount} invariants
          </p>
        </div>
      </section>

      {/* Filterable Module Matrix */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623]">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Financial Logic Test Coverage Matrix
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Expand a module to inspect covered invariants and gaps mapped to QA rule codes
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 w-full lg:w-auto">
            <div className="relative w-full sm:w-56">
              <label htmlFor="coverage-search" className="sr-only">
                Search modules or invariants
              </label>
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="coverage-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search file or rule code..."
                className="w-full min-h-9 pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <select
              aria-label="Filter coverage by financial domain"
              value={domainFilter}
              onChange={(e) => setDomainFilter(e.target.value as 'all' | ScreenCategory)}
              className="w-full sm:w-auto min-h-9 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="all">All Domains</option>
              {SCREEN_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setUncoveredOnly((v) => !v)}
              aria-pressed={uncoveredOnly}
              className={`min-h-9 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-500 ${
                uncoveredOnly
                  ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              Gaps Only
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {filteredModules.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                No logic modules match your current filter.
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Clear search or domain filters to inspect all financial logic modules.
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setDomainFilter('all');
                  setUncoveredOnly(false);
                }}
                className="mt-4 min-h-9 px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-500"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            filteredModules.map((mod) => {
              const isExpanded = expandedIds.includes(mod.id);
              const belowGate = mod.branchCoverage < 85;
              return (
                <div key={mod.id}>
                  <button
                    type="button"
                    onClick={() => toggleExpand(mod.id)}
                    aria-expanded={isExpanded}
                    className="w-full px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-blue-500"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                      )}
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {mod.modulePath}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {mod.domain} · Updated {formatUtcShort(mod.lastRunAt)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-6 shrink-0 text-xs font-mono tabular-nums">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 mr-1.5 font-sans">
                          Stmt
                        </span>
                        <span className="text-slate-900 dark:text-slate-100">
                          {mod.statementCoverage.toFixed(1)}%
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 mr-1.5 font-sans">
                          Branch
                        </span>
                        <span
                          className={
                            belowGate
                              ? 'text-amber-600 dark:text-amber-400 font-semibold'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }
                        >
                          {mod.branchCoverage.toFixed(1)}%
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 mr-1.5 font-sans">
                          Tests
                        </span>
                        <span className="text-slate-900 dark:text-slate-100">
                          {mod.testsPassing}/{mod.testsTotal}
                        </span>
                      </div>
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="px-5 pb-4 pt-1 bg-slate-50/70 dark:bg-slate-900/40 border-t border-slate-100 dark:border-slate-800/70">
                      <ul className="divide-y divide-slate-200/70 dark:divide-slate-800">
                        {mod.invariants.map((inv) => (
                          <li
                            key={inv.id}
                            className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2.5">
                              {inv.covered ? (
                                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium shrink-0">
                                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Covered</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 font-medium shrink-0">
                                  <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Gap</span>
                                </span>
                              )}
                              <span className="text-slate-800 dark:text-slate-200">{inv.name}</span>
                            </div>

                            <button
                              type="button"
                              onClick={() => onFindRuleInReports(inv.linkedRule)}
                              className="font-mono text-[11px] text-blue-600 dark:text-blue-400 hover:underline self-start sm:self-auto cursor-pointer"
                            >
                              {inv.linkedRule}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
