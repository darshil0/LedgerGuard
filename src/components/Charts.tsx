import { useState } from 'react';
import type { CoverageModule, QaReport } from '../lib/types.ts';

interface PassFailChartProps {
  reports: QaReport[];
  onSelectReport?: (reportId: string) => void;
}

export function PassFailBreakdownChart({ reports, onSelectReport }: PassFailChartProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const displayed = reports.slice(0, 6);
  const maxTotal = Math.max(
    1,
    ...displayed.map((r) => r.passCount + r.warningCount + r.failCount)
  );

  const hoveredReport = displayed.find((r) => r.id === hoveredId) ?? null;

  return (
    <section
      aria-labelledby="chart-pass-fail-heading"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-4 mb-4">
        <div>
          <h3
            id="chart-pass-fail-heading"
            className="text-sm font-semibold text-slate-900 dark:text-slate-100"
          >
            Assertion Outcomes by Screen
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Pass, warning, and failure counts across recent financial screen audits
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500" aria-hidden="true" />
            Passed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-amber-500" aria-hidden="true" />
            Warning
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-rose-500" aria-hidden="true" />
            Failed
          </span>
        </div>
      </div>

      {displayed.length === 0 ? (
        <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
          No audit reports available to chart.
        </div>
      ) : (
        <div className="space-y-3" role="list" aria-label="Screen assertion outcomes">
          {displayed.map((report) => {
            const total = report.passCount + report.warningCount + report.failCount;
            const passPct = total > 0 ? (report.passCount / maxTotal) * 100 : 0;
            const warnPct = total > 0 ? (report.warningCount / maxTotal) * 100 : 0;
            const failPct = total > 0 ? (report.failCount / maxTotal) * 100 : 0;

            return (
              <div
                key={report.id}
                role="listitem"
                onMouseEnter={() => setHoveredId(report.id)}
                onMouseLeave={() => setHoveredId(null)}
                className="group"
              >
                <div className="flex items-center justify-between gap-3 text-xs mb-1">
                  <button
                    type="button"
                    onClick={() => onSelectReport?.(report.id)}
                    className="font-medium text-slate-800 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 hover:underline underline-offset-4 truncate text-left focus-visible:outline-2 focus-visible:outline-blue-500 rounded cursor-pointer"
                  >
                    {report.screenName}
                  </button>
                  <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400 shrink-0">
                    {report.passCount}P / {report.warningCount}W / {report.failCount}F
                  </span>
                </div>

                <div
                  className="h-3 w-full rounded-sm bg-slate-100 dark:bg-slate-800/80 overflow-hidden flex"
                  aria-label={`${report.screenName}: ${report.passCount} passed, ${report.warningCount} warnings, ${report.failCount} failed`}
                >
                  {passPct > 0 && (
                    <div
                      style={{ width: `${passPct}%` }}
                      className="h-full bg-emerald-500 transition-opacity duration-150"
                    />
                  )}
                  {warnPct > 0 && (
                    <div
                      style={{ width: `${warnPct}%` }}
                      className="h-full bg-amber-500 transition-opacity duration-150"
                    />
                  )}
                  {failPct > 0 && (
                    <div
                      style={{ width: `${failPct}%` }}
                      className="h-full bg-rose-500 transition-opacity duration-150"
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 min-h-5 text-xs text-slate-500 dark:text-slate-400">
        {hoveredReport ? (
          <span>
            {hoveredReport.screenName} · {hoveredReport.category} · {hoveredReport.environment}
          </span>
        ) : (
          <span>Click any screen label above to inspect full assertion details.</span>
        )}
      </div>
    </section>
  );
}

export function CoverageModuleChart({ modules }: { modules: CoverageModule[] }) {
  const chartWidth = 520;
  const barHeight = 18;
  const rowGap = 38;
  const chartHeight = Math.max(110, modules.length * rowGap + 24);
  const labelWidth = 175;
  const barAreaWidth = chartWidth - labelWidth - 52;

  return (
    <section
      aria-labelledby="chart-coverage-heading"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-4 mb-4">
        <div>
          <h3
            id="chart-coverage-heading"
            className="text-sm font-semibold text-slate-900 dark:text-slate-100"
          >
            Core Financial Logic Coverage
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Branch coverage vs. 85% release threshold across domain modules
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-blue-500" aria-hidden="true" />
            At or above 85%
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-amber-500" aria-hidden="true" />
            Below 85%
          </span>
        </div>
      </div>

      {modules.length === 0 ? (
        <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
          No coverage modules available to chart.
        </div>
      ) : (
        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${chartWidth} ${chartHeight}`}
            className="w-full h-auto min-w-[360px]"
            role="img"
            aria-label="Horizontal bar chart showing branch test coverage for financial logic modules"
          >
            {/* 85% Release Target Guideline */}
            <line
              x1={labelWidth + barAreaWidth * 0.85}
              y1={4}
              x2={labelWidth + barAreaWidth * 0.85}
              y2={chartHeight - 18}
              stroke="currentColor"
              className="text-slate-300 dark:text-slate-700"
              strokeDasharray="3 3"
              strokeWidth={1}
            />
            <text
              x={labelWidth + barAreaWidth * 0.85}
              y={chartHeight - 4}
              textAnchor="middle"
              className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono"
            >
              85% Target
            </text>

            {modules.map((mod, idx) => {
              const y = 10 + idx * rowGap;
              const fileName = mod.modulePath.split('/').pop() ?? mod.modulePath;
              const ratio = Number.isFinite(mod.branchCoverage)
                ? Math.max(0, Math.min(1, mod.branchCoverage / 100))
                : 0;
              const width = Math.max(4, ratio * barAreaWidth);
              const meetsTarget = mod.branchCoverage >= 85;

              return (
                <g key={mod.id}>
                  <text
                    x={0}
                    y={y + 13}
                    className="fill-slate-700 dark:fill-slate-300 text-[11px] font-mono"
                  >
                    {fileName}
                  </text>
                  <rect
                    x={labelWidth}
                    y={y}
                    width={barAreaWidth}
                    height={barHeight}
                    rx={3}
                    className="fill-slate-100 dark:fill-slate-800/80"
                  />
                  <rect
                    x={labelWidth}
                    y={y}
                    width={width}
                    height={barHeight}
                    rx={3}
                    className={meetsTarget ? 'fill-blue-500' : 'fill-amber-500'}
                  />
                  <text
                    x={labelWidth + barAreaWidth + 8}
                    y={y + 13}
                    className="fill-slate-700 dark:fill-slate-200 text-[11px] font-mono tabular-nums"
                  >
                    {mod.branchCoverage.toFixed(1)}%
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </section>
  );
}
