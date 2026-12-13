import { useMemo, useState } from 'react';
import { ArrowUpRight, Download, FileSpreadsheet, Trash2 } from 'lucide-react';
import { isSafeHttpUrl } from '../lib/marketUtils.ts';
import {
  buildExportFilename,
  formatReportAsCsv,
  formatReportAsJson,
} from '../lib/reportExport.ts';
import type { CheckStatus, QaReport } from '../lib/types.ts';
import {
  formatUtcShort,
  SeverityText,
  StatusIndicator,
  SUITE_DISPLAY_NAMES,
} from './StatusIndicator.tsx';

interface ReportsViewProps {
  reports: QaReport[];
  selectedReportId: string | null;
  onSelectReport: (id: string) => void;
  onDeleteCustomReport: (id: string) => void;
  onStartNewCheck: () => void;
}

export function ReportsView({
  reports,
  selectedReportId,
  onSelectReport,
  onDeleteCustomReport,
  onStartNewCheck,
}: ReportsViewProps) {
  const [assertionFilter, setAssertionFilter] = useState<'all' | CheckStatus>('all');
  const [lastExportLabel, setLastExportLabel] = useState<string | null>(null);

  const activeReport = useMemo(() => {
    return reports.find((r) => r.id === selectedReportId) ?? reports[0] ?? null;
  }, [reports, selectedReportId]);

  const filteredAssertions = useMemo(() => {
    if (!activeReport) return [];
    if (assertionFilter === 'all') return activeReport.assertions;
    return activeReport.assertions.filter((a) => a.status === assertionFilter);
  }, [activeReport, assertionFilter]);

  function handleExport(report: QaReport, format: 'json' | 'csv') {
    const content =
      format === 'json' ? formatReportAsJson(report) : formatReportAsCsv(report);
    const mimeType =
      format === 'json' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8';
    const filename = buildExportFilename(report.screenName, format);

    const blob = new Blob([content], { type: mimeType });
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

  if (!activeReport) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-12 text-center">
        <p className="text-sm font-medium text-slate-900 dark:text-white">
          No audit reports available yet.
        </p>
        <button
          type="button"
          onClick={onStartNewCheck}
          className="mt-4 px-4 py-2 text-xs font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-500 cursor-pointer"
        >
          Run First QA Check
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left List */}
      <aside
        aria-label="Audit reports list"
        className="lg:col-span-4 lg:sticky lg:top-22 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-xs font-semibold text-slate-900 dark:text-white">
            Audit Reports ({reports.length})
          </h2>
          <button
            type="button"
            onClick={onStartNewCheck}
            className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline underline-offset-4 cursor-pointer"
          >
            New Check
          </button>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[680px] lg:max-h-[calc(100vh-9rem)] overflow-y-auto">
          {reports.map((report) => {
            const isSelected = report.id === activeReport.id;
            return (
              <button
                key={report.id}
                type="button"
                onClick={() => {
                  onSelectReport(report.id);
                  setAssertionFilter('all');
                  setLastExportLabel(null);
                }}
                aria-current={isSelected ? 'true' : undefined}
                className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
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
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>
                    {report.category} · {report.environment}
                  </span>
                  <span className="font-mono tabular-nums">
                    {report.passCount}P / {report.warningCount}W / {report.failCount}F
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Right Detail Inspector */}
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
                    <span className="font-mono break-all sm:break-normal">{activeReport.targetRoute}</span>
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

                {activeReport.source === 'gemini' && (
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

          {(activeReport.marketContextSummary ||
            (activeReport.groundingSources && activeReport.groundingSources.length > 0)) && (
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
                  <span className="font-mono text-[11px]">{activeReport.marketContextSummary}</span>
                </p>
              )}

              {activeReport.groundingSources && activeReport.groundingSources.length > 0 && (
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
                        <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden="true" />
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

            <div
              role="group"
              aria-label="Filter assertions by status"
              className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            >
              {(['all', 'failed', 'warning', 'passed'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setAssertionFilter(status)}
                  aria-pressed={assertionFilter === status}
                  className={`min-h-8 px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-500 ${
                    assertionFilter === status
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

        {/* Assertions List */}
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {filteredAssertions.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No assertions with status &ldquo;{assertionFilter}&rdquo; in this audit.
            </div>
          ) : (
            filteredAssertions.map((assertion) => (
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
    </div>
  );
}
