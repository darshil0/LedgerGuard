import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Download,
  FileSpreadsheet,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { isSafeHttpUrl } from '../lib/marketUtils.ts';
import {
  DEFAULT_REPORT_FILTER_CRITERIA,
  filterReportsWithAssertions,
  flattenFilteredAssertions,
  hasActiveReportFilters,
} from '../lib/qaEngine.ts';
import {
  buildExportFilename,
  formatReportAsCsv,
  formatReportAsJson,
  UTF8_BOM,
} from '../lib/reportExport.ts';
import type {
  CheckStatus,
  CheckSuiteId,
  QaReport,
  ReportFilterCriteria,
  ScreenCategory,
  SeverityLevel,
} from '../lib/types.ts';
import { CHECK_SUITES, SCREEN_CATEGORIES } from '../lib/validation.ts';
import {
  formatUtcShort,
  SeverityText,
  StatusIndicator,
  SUITE_DISPLAY_NAMES,
} from './StatusIndicator.tsx';

export interface RuleSearchTrigger {
  query: string;
  nonce: number;
}

interface ReportsViewProps {
  reports: QaReport[];
  selectedReportId: string | null;
  ruleSearchTrigger?: RuleSearchTrigger | null;
  onSelectReport: (id: string) => void;
  onDeleteCustomReport: (id: string) => void;
  onStartNewCheck: () => void;
}

type ReportsDisplayMode = 'by-report' | 'all-findings';

const SEVERITY_OPTIONS: Array<{ value: SeverityLevel; label: string }> = [
  { value: 'critical', label: 'Critical' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
];

export function ReportsView({
  reports,
  selectedReportId,
  ruleSearchTrigger,
  onSelectReport,
  onDeleteCustomReport,
  onStartNewCheck,
}: ReportsViewProps) {
  const [criteria, setCriteria] = useState<ReportFilterCriteria>(
    DEFAULT_REPORT_FILTER_CRITERIA
  );
  const [displayMode, setDisplayMode] = useState<ReportsDisplayMode>('by-report');
  const [lastExportLabel, setLastExportLabel] = useState<string | null>(null);

  useEffect(() => {
    if (!ruleSearchTrigger) return;
    setCriteria({
      ...DEFAULT_REPORT_FILTER_CRITERIA,
      query: ruleSearchTrigger.query,
    });
    setDisplayMode('by-report');
    setLastExportLabel(null);
  }, [ruleSearchTrigger]);

  const filtersActive = useMemo(() => hasActiveReportFilters(criteria), [criteria]);

  const filteredEntries = useMemo(
    () => filterReportsWithAssertions(reports, criteria),
    [reports, criteria]
  );

  const flattenedHits = useMemo(
    () => flattenFilteredAssertions(filteredEntries),
    [filteredEntries]
  );

  const activeEntry = useMemo(() => {
    if (filteredEntries.length === 0) return null;
    return (
      filteredEntries.find((entry) => entry.report.id === selectedReportId) ??
      filteredEntries[0]
    );
  }, [filteredEntries, selectedReportId]);

  function handleResetFilters() {
    setCriteria(DEFAULT_REPORT_FILTER_CRITERIA);
  }

  function handleExport(report: QaReport, format: 'json' | 'csv') {
    const content =
      format === 'json' ? formatReportAsJson(report) : formatReportAsCsv(report);
    const mimeType =
      format === 'json' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8';
    const filename = buildExportFilename(report.screenName, format);

    const blobParts = format === 'csv' ? [UTF8_BOM, content] : [content];
    const blob = new Blob(blobParts, { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);

    setLastExportLabel(`Exported ${filename}`);
  }

  if (reports.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-12 text-center">
        <p className="text-sm font-medium text-slate-900 dark:text-white">
          No audit reports available yet.
        </p>
        <button
          type="button"
          onClick={onStartNewCheck}
          className="mt-4 min-h-9 px-4 py-2 text-xs font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-500 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
        >
          Run First QA Check
        </button>
      </div>
    );
  }

  const activeReport = activeEntry?.report ?? null;
  const visibleAssertions = activeEntry?.assertions ?? [];

  return (
    <div className="space-y-5">
      {/* Unified Search & Multi-Criteria Filter Bar */}
      <section
        aria-label="Search and filter audit reports"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          {/* Search Input */}
          <div className="relative flex-1 min-w-0">
            <label htmlFor="reports-search" className="sr-only">
              Search by rule code, screen name, route, or assertion text
            </label>
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="reports-search"
              type="search"
              value={criteria.query}
              onChange={(e) =>
                setCriteria((prev) => ({ ...prev, query: e.target.value }))
              }
              placeholder="Search rule code (e.g. FIN-PREC-101), screen name, or assertion..."
              className="w-full min-h-10 sm:min-h-9 pl-8 pr-9 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {criteria.query.length > 0 && (
              <button
                type="button"
                onClick={() => setCriteria((prev) => ({ ...prev, query: '' }))}
                aria-label="Clear search query"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-7 min-h-7 flex items-center justify-center rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-500"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 shrink-0">
            {/* Assertion Status Segmented Control */}
            <div
              role="group"
              aria-label="Filter assertions by status"
              className="grid grid-cols-4 sm:inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            >
              {(['all', 'failed', 'warning', 'passed'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() =>
                    setCriteria((prev) => ({
                      ...prev,
                      status: status as 'all' | CheckStatus,
                    }))
                  }
                  aria-pressed={criteria.status === status}
                  className={`min-h-8 px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-500 ${
                    criteria.status === status
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>

            {/* Display Mode Toggle */}
            <div
              role="group"
              aria-label="Reports view mode"
              className="grid grid-cols-2 sm:inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            >
              <button
                type="button"
                onClick={() => setDisplayMode('by-report')}
                aria-pressed={displayMode === 'by-report'}
                className={`min-h-8 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-500 ${
                  displayMode === 'by-report'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                By Report
              </button>
              <button
                type="button"
                onClick={() => setDisplayMode('all-findings')}
                aria-pressed={displayMode === 'all-findings'}
                className={`min-h-8 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-500 ${
                  displayMode === 'all-findings'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                All Findings ({flattenedHits.length})
              </button>
            </div>
          </div>
        </div>

        {/* Multi-Criteria Select Row */}
        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 md:flex md:flex-wrap items-center gap-2.5">
            <div>
              <label htmlFor="reports-severity-filter" className="sr-only">
                Filter assertions by severity
              </label>
              <select
                id="reports-severity-filter"
                value={criteria.severity}
                onChange={(e) =>
                  setCriteria((prev) => ({
                    ...prev,
                    severity: e.target.value as 'all' | SeverityLevel,
                  }))
                }
                className="w-full md:w-auto min-h-10 sm:min-h-9 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="all">All Severities</option>
                {SEVERITY_OPTIONS.map((sev) => (
                  <option key={sev.value} value={sev.value}>
                    Severity: {sev.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="reports-category-filter" className="sr-only">
                Filter reports by financial domain
              </label>
              <select
                id="reports-category-filter"
                value={criteria.category}
                onChange={(e) =>
                  setCriteria((prev) => ({
                    ...prev,
                    category: e.target.value as 'all' | ScreenCategory,
                  }))
                }
                className="w-full md:w-auto min-h-10 sm:min-h-9 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="all">All Domains</option>
                {SCREEN_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="reports-suite-filter" className="sr-only">
                Filter assertions by QA suite
              </label>
              <select
                id="reports-suite-filter"
                value={criteria.suite}
                onChange={(e) =>
                  setCriteria((prev) => ({
                    ...prev,
                    suite: e.target.value as 'all' | CheckSuiteId,
                  }))
                }
                className="w-full md:w-auto min-h-10 sm:min-h-9 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="all">All Check Suites</option>
                {CHECK_SUITES.map((suiteId) => (
                  <option key={suiteId} value={suiteId}>
                    {SUITE_DISPLAY_NAMES[suiteId]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between md:justify-end gap-3 text-xs">
            <span
              aria-live="polite"
              className="font-mono tabular-nums text-slate-500 dark:text-slate-400"
            >
              {filteredEntries.length} {filteredEntries.length === 1 ? 'report' : 'reports'} ·{' '}
              {flattenedHits.length}{' '}
              {flattenedHits.length === 1 ? 'assertion' : 'assertions'}
            </span>

            {filtersActive && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="min-h-9 inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-500"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Reset Filters</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Filtered Empty State */}
      {filteredEntries.length === 0 ? (
        <section
          aria-label="No matching audit results"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-12 text-center"
        >
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            No audit reports or assertions match your current filters.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 max-w-md mx-auto leading-relaxed">
            Adjust your rule code search, severity tier, status, or financial domain filters to view matching audit records.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleResetFilters}
              className="min-h-10 sm:min-h-9 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-500"
            >
              Reset All Filters
            </button>
            <button
              type="button"
              onClick={onStartNewCheck}
              className="min-h-10 sm:min-h-9 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-500 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
            >
              Run New QA Check
            </button>
          </div>
        </section>
      ) : displayMode === 'all-findings' ? (
        /* Consolidated Cross-Report Assertion Findings View */
        <section
          aria-label="All matching assertions across audited screens"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623]"
        >
          <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Matching Assertions Across Audits ({flattenedHits.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Sorted by failure status and severity across {filteredEntries.length} matching{' '}
                {filteredEntries.length === 1 ? 'screen audit' : 'screen audits'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDisplayMode('by-report')}
              className="self-start sm:self-auto min-h-9 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-500"
            >
              Switch to By Report
            </button>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {flattenedHits.map(({ report, assertion }) => (
              <article key={`${report.id}-${assertion.id}`} className="p-5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                      {assertion.ruleCode}
                    </span>
                    <span className="text-xs text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {assertion.title}
                    </h3>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {assertion.source && (
                      <>
                        <span className="font-mono text-[11px] uppercase text-slate-500 dark:text-slate-400">
                          {assertion.source}
                        </span>
                        <span className="text-xs text-slate-400" aria-hidden="true">
                          ·
                        </span>
                      </>
                    )}
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {SUITE_DISPLAY_NAMES[assertion.suite]}
                    </span>
                    <span className="text-xs text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <SeverityText severity={assertion.severity} />
                    <span className="text-xs text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <StatusIndicator status={assertion.status} />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    {report.screenName} · {report.category} · {report.environment}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectReport(report.id);
                      setDisplayMode('by-report');
                      setLastExportLabel(null);
                    }}
                    className="inline-flex items-center gap-1 font-medium text-blue-600 dark:text-blue-400 hover:underline underline-offset-4 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 rounded"
                  >
                    <span>Open in Report</span>
                    <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-0 md:divide-x md:divide-slate-200 dark:md:divide-slate-800 pt-2 text-xs">
                  <div className="md:pr-5">
                    <p className="font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Expected Invariant
                    </p>
                    <p className="text-slate-800 dark:text-slate-200 leading-relaxed">
                      {assertion.expected}
                    </p>
                  </div>
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 md:pt-0 md:border-t-0 md:pl-5">
                    <p className="font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Observed Behavior
                    </p>
                    <p className="text-slate-800 dark:text-slate-200 leading-relaxed">
                      {assertion.actual}
                    </p>
                  </div>
                </div>

                {assertion.status !== 'passed' && (
                  <p className="text-xs text-slate-700 dark:text-slate-300 pt-0.5">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      Remediation:{' '}
                    </span>
                    {assertion.remediation}
                  </p>
                )}
              </article>
            ))}
          </div>
        </section>
      ) : (
        /* Master-Detail By Report View */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left List */}
          <aside
            aria-label="Audit reports list"
            className="lg:col-span-4 lg:sticky lg:top-22 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-slate-900 dark:text-white">
                Audit Reports (
                {filtersActive
                  ? `${filteredEntries.length} of ${reports.length}`
                  : reports.length}
                )
              </h2>
              <button
                type="button"
                onClick={onStartNewCheck}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline underline-offset-4 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 rounded"
              >
                New Check
              </button>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[680px] lg:max-h-[calc(100vh-14rem)] overflow-y-auto">
              {filteredEntries.map((entry) => {
                const { report, assertions } = entry;
                const isSelected = activeReport ? report.id === activeReport.id : false;
                return (
                  <button
                    key={report.id}
                    type="button"
                    onClick={() => {
                      onSelectReport(report.id);
                      setLastExportLabel(null);
                    }}
                    aria-current={isSelected ? 'true' : undefined}
                    className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-blue-500 ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white leading-snug">
                        {report.screenName}
                      </span>
                      <StatusIndicator status={report.status} />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="truncate">
                        {report.category} · {report.environment}
                      </span>
                      <span className="font-mono tabular-nums shrink-0">
                        {filtersActive
                          ? `${assertions.length} ${assertions.length === 1 ? 'match' : 'matches'}`
                          : `${report.passCount}P / ${report.warningCount}W / ${report.failCount}F`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Right Detail Inspector */}
          {activeReport && (
            <section
              aria-label="Selected report details"
              className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623]"
            >
              <div className="p-5 border-b border-slate-200 dark:border-slate-800">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-3">
                      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                        {activeReport.screenName}
                      </h2>
                      <StatusIndicator status={activeReport.status} />
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span>{activeReport.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeReport.environment}</span>
                      {activeReport.targetRoute && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono break-all sm:break-normal">
                            {activeReport.targetRoute}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums whitespace-nowrap">
                        {formatUtcShort(activeReport.executedAt)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums whitespace-nowrap">
                        {(activeReport.durationMs / 1000).toFixed(2)}s
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col items-start sm:items-end gap-1.5 shrink-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleExport(activeReport, 'json')}
                        aria-label={`Export ${activeReport.screenName} as JSON`}
                        className="min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-500"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Export JSON</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleExport(activeReport, 'csv')}
                        aria-label={`Export ${activeReport.screenName} as CSV`}
                        className="min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-500"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Export CSV</span>
                      </button>

                      {activeReport.source !== 'sample' && (
                        <button
                          type="button"
                          onClick={() => onDeleteCustomReport(activeReport.id)}
                          aria-label={`Delete report ${activeReport.screenName}`}
                          className="min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-rose-500"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>

                    {lastExportLabel && (
                      <p
                        aria-live="polite"
                        className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400"
                      >
                        {lastExportLabel}
                      </p>
                    )}
                  </div>
                </div>

                <p className="mt-4 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {activeReport.summary}
                </p>

                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  <span>
                    Source:{' '}
                    {activeReport.source === 'mixed'
                      ? 'Static + Gemini'
                      : activeReport.source === 'sample'
                        ? 'Sample Baseline'
                        : activeReport.source === 'static'
                          ? 'Static Rules'
                          : 'Gemini'}
                  </span>
                  {activeReport.modelUsed && <span>Model: {activeReport.modelUsed}</span>}
                  {activeReport.requestId && <span>Req: {activeReport.requestId.slice(0, 8)}</span>}
                  {activeReport.inputHash && <span>Input SHA: {activeReport.inputHash}</span>}
                  {activeReport.promptHash && <span>Prompt SHA: {activeReport.promptHash}</span>}
                  {activeReport.redactionSummary &&
                    (() => {
                      const totalRedacted =
                        activeReport.redactionSummary.panCount +
                        activeReport.redactionSummary.ssnCount +
                        activeReport.redactionSummary.accountCount +
                        (activeReport.redactionSummary.piiCount ?? 0);
                      return totalRedacted > 0 ? (
                        <span className="text-amber-700 dark:text-amber-400">
                          Redacted {totalRedacted} sensitive token(s)
                        </span>
                      ) : null;
                    })()}
                </div>

                {(activeReport.marketContextSummary ||
                  (activeReport.groundingSources &&
                    activeReport.groundingSources.length > 0)) && (
                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-2 text-xs">
                    {activeReport.marketContextSummary && (
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          Live Market Context
                          {activeReport.liveMarketFetchedAt
                            ? ` (${formatUtcShort(activeReport.liveMarketFetchedAt)})`
                            : ''}
                          :{' '}
                        </span>
                        <span className="font-mono text-[11px]">
                          {activeReport.marketContextSummary}
                        </span>
                      </p>
                    )}

                    {activeReport.groundingSources &&
                      activeReport.groundingSources.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            Verified Sources:
                          </span>
                          {activeReport.groundingSources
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
                                <ArrowUpRight
                                  className="w-3 h-3 shrink-0"
                                  aria-hidden="true"
                                />
                              </a>
                            ))}
                        </div>
                      )}
                  </div>
                )}

                <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                    <span className="text-emerald-700 dark:text-emerald-400">
                      {activeReport.passCount} Passed
                    </span>
                    <span className="text-amber-700 dark:text-amber-400">
                      {activeReport.warningCount} Warnings
                    </span>
                    <span className="text-rose-700 dark:text-rose-400">
                      {activeReport.failCount} Failed
                    </span>
                  </div>

                  <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    Showing {visibleAssertions.length} of {activeReport.assertions.length}{' '}
                    assertions
                  </p>
                </div>
              </div>

              {/* Assertions List */}
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {visibleAssertions.length === 0 ? (
                  <div className="p-8 text-center">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      No assertions in this report match your active criteria.
                    </p>
                    {filtersActive && (
                      <button
                        type="button"
                        onClick={handleResetFilters}
                        className="mt-3 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline underline-offset-4 cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
                      >
                        Reset Filters
                      </button>
                    )}
                  </div>
                ) : (
                  visibleAssertions.map((assertion) => (
                    <article key={assertion.id} className="p-5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                            {assertion.ruleCode}
                          </span>
                          <span className="text-xs text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                            {assertion.title}
                          </h3>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          {assertion.source && (
                            <>
                              <span className="font-mono text-[11px] uppercase text-slate-500 dark:text-slate-400">
                                {assertion.source}
                              </span>
                              <span className="text-xs text-slate-400" aria-hidden="true">
                                ·
                              </span>
                            </>
                          )}
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {SUITE_DISPLAY_NAMES[assertion.suite]}
                          </span>
                          <span className="text-xs text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <SeverityText severity={assertion.severity} />
                          <span className="text-xs text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <StatusIndicator status={assertion.status} />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-0 md:divide-x md:divide-slate-200 dark:md:divide-slate-800 pt-2 text-xs">
                        <div className="md:pr-5">
                          <p className="font-medium text-slate-500 dark:text-slate-400 mb-1">
                            Expected Invariant
                          </p>
                          <p className="text-slate-800 dark:text-slate-200 leading-relaxed">
                            {assertion.expected}
                          </p>
                        </div>
                        <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 md:pt-0 md:border-t-0 md:pl-5">
                          <p className="font-medium text-slate-500 dark:text-slate-400 mb-1">
                            Observed Behavior
                          </p>
                          <p className="text-slate-800 dark:text-slate-200 leading-relaxed">
                            {assertion.actual}
                          </p>
                        </div>
                      </div>

                      {assertion.status !== 'passed' && (
                        <p className="text-xs text-slate-700 dark:text-slate-300 pt-0.5">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            Remediation:{' '}
                          </span>
                          {assertion.remediation}
                        </p>
                      )}
                    </article>
                  ))
                )}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
