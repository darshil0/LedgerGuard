import { useMemo } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { computePassRateTrend, summarizeRemediation } from '../lib/qaEngine.ts';
import type { PassRateTrendPoint, QaReport, RemediationMap } from '../lib/types.ts';

interface PassRateTrendChartProps {
  reports: QaReport[];
  remediationMap: RemediationMap;
  branchCoverage: number;
  coverageSource: 'vitest' | 'sample';
  isDark: boolean;
  activeTimeRangeLabel?: string;
  onResetTimeRange?: () => void;
  onInspectReport: (reportId: string) => void;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: PassRateTrendPoint }>;
}

export function formatTooltipTimestamp(dateIso: string, fallbackLabel: string): string {
  const parsed = new Date(dateIso);
  if (Number.isNaN(parsed.getTime())) return fallbackLabel;
  const datePart = parsed.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  const timePart = parsed.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  });
  return `${datePart} · ${timePart} UTC`;
}

export function TrendTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0].payload;
  const metaParts = [pt.category, pt.environment].filter(Boolean);

  return (
    <div
      role="tooltip"
      className="min-w-[240px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs px-3.5 py-3 shadow-lg text-xs space-y-2"
    >
      <div className="space-y-0.5">
        <p className="font-semibold text-slate-900 dark:text-white leading-snug">
          {pt.screenName}
        </p>
        {metaParts.length > 0 && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {metaParts.join(' · ')}
          </p>
        )}
        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
          {formatTooltipTimestamp(pt.dateIso, pt.label)}
        </p>
      </div>

      <dl className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1 font-mono tabular-nums text-[11px]">
        <div className="flex items-center justify-between gap-4">
          <dt className="font-sans text-slate-500 dark:text-slate-400">Pass rate</dt>
          <dd className="flex items-center gap-1.5 font-semibold text-blue-600 dark:text-blue-400">
            <span>{pt.passRate.toFixed(1)}%</span>
            {pt.previousPassRateDelta !== null && (
              <span
                className={
                  pt.previousPassRateDelta > 0
                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                    : pt.previousPassRateDelta < 0
                      ? 'text-rose-600 dark:text-rose-400 font-medium'
                      : 'text-slate-400 font-normal'
                }
              >
                ({pt.previousPassRateDelta > 0 ? `+${pt.previousPassRateDelta.toFixed(1)}` : pt.previousPassRateDelta.toFixed(1)})
              </span>
            )}
          </dd>
        </div>

        <div className="flex items-center justify-between gap-4">
          <dt className="font-sans text-slate-500 dark:text-slate-400">3-run rolling avg</dt>
          <dd className="text-emerald-600 dark:text-emerald-400">{pt.rollingAvg.toFixed(1)}%</dd>
        </div>

        <div className="flex items-center justify-between gap-4">
          <dt className="font-sans text-slate-500 dark:text-slate-400">Total audits</dt>
          <dd className="text-slate-800 dark:text-slate-200">
            {pt.runIndex} of {pt.totalAudits}
          </dd>
        </div>

        <div className="flex items-center justify-between gap-4">
          <dt className="font-sans text-slate-500 dark:text-slate-400">Passed assertions</dt>
          <dd className="text-emerald-700 dark:text-emerald-400 font-medium">
            {pt.passed} / {pt.totalAssertions}
          </dd>
        </div>

        <div className="flex items-center justify-between gap-4">
          <dt className="font-sans text-slate-500 dark:text-slate-400">Warnings / Failed</dt>
          <dd className="text-slate-700 dark:text-slate-300">
            <span className="text-amber-600 dark:text-amber-400">{pt.warning}W</span>
            {' / '}
            <span className="text-rose-600 dark:text-rose-400">{pt.failed}F</span>
          </dd>
        </div>

        <div className="flex items-center justify-between gap-4">
          <dt className="font-sans text-slate-500 dark:text-slate-400">Open failures</dt>
          <dd
            className={
              pt.openFailures > 0
                ? 'text-rose-600 dark:text-rose-400 font-semibold'
                : 'text-emerald-600 dark:text-emerald-400'
            }
          >
            {pt.openFailures}
          </dd>
        </div>

        {pt.resolvedOrAccepted > 0 && (
          <div className="flex items-center justify-between gap-4">
            <dt className="font-sans text-slate-500 dark:text-slate-400">Resolved / accepted</dt>
            <dd className="text-slate-600 dark:text-slate-300">{pt.resolvedOrAccepted}</dd>
          </div>
        )}
      </dl>

      <p className="pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[10px] text-slate-400 dark:text-slate-500">
        Click point to inspect full report
      </p>
    </div>
  );
}

export function PassRateTrendChart({
  reports,
  remediationMap,
  branchCoverage,
  coverageSource,
  isDark,
  activeTimeRangeLabel,
  onResetTimeRange,
  onInspectReport,
}: PassRateTrendChartProps) {
  const trendPoints = useMemo(
    () => computePassRateTrend(reports, remediationMap),
    [reports, remediationMap]
  );

  const remediation = useMemo(
    () => summarizeRemediation(reports, remediationMap),
    [reports, remediationMap]
  );

  const latestPoint = trendPoints[trendPoints.length - 1] ?? null;
  const firstPoint = trendPoints[0] ?? null;
  const passRateDelta =
    latestPoint && firstPoint && trendPoints.length >= 2
      ? Math.round((latestPoint.passRate - firstPoint.passRate) * 10) / 10
      : null;

  const gridStroke = isDark ? '#1e293b' : '#e2e8f0';
  const axisTickColor = isDark ? '#94a3b8' : '#64748b';

  return (
    <section
      aria-labelledby="pass-rate-trend-heading"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] overflow-hidden"
    >
      <div className="p-5 grid grid-cols-1 xl:grid-cols-12 gap-5 items-center">
        {/* Time-series chart */}
        <div className="xl:col-span-8 space-y-3 min-w-0">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <h2
                id="pass-rate-trend-heading"
                className="text-sm font-semibold text-slate-900 dark:text-white"
              >
                Assertion Pass-Rate Trend
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Per-run pass rate with 3-run rolling average · click a point to inspect the report
              </p>
            </div>
            <div className="flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-0.5 bg-blue-500 rounded-full" aria-hidden="true" />
                Pass Rate
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-3 border-t-2 border-dashed border-emerald-500"
                  aria-hidden="true"
                />
                3-Run Avg
              </span>
            </div>
          </div>

          {trendPoints.length === 0 ? (
            <div className="h-[220px] rounded-lg border border-dashed border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center gap-3 text-center px-6">
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
                {activeTimeRangeLabel
                  ? `No audits recorded in the ${activeTimeRangeLabel} window.`
                  : 'Run a QA check or toggle the sample baseline to plot pass-rate trends across audits.'}
              </p>
              {activeTimeRangeLabel && onResetTimeRange && (
                <button
                  type="button"
                  onClick={onResetTimeRange}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Show All Time
                </button>
              )}
            </div>
          ) : (
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={trendPoints}
                  margin={{ top: 10, right: 12, left: -12, bottom: 0 }}
                  onClick={(state) => {
                    const rawIdx = state?.activeTooltipIndex;
                    const activeIdx =
                      typeof rawIdx === 'number'
                        ? rawIdx
                        : typeof rawIdx === 'string' && rawIdx.trim() !== ''
                          ? Number(rawIdx)
                          : -1;
                    const clicked =
                      Number.isInteger(activeIdx) && activeIdx >= 0
                        ? trendPoints[activeIdx]
                        : undefined;
                    if (clicked) onInspectReport(clicked.reportId);
                  }}
                >
                  <defs>
                    <linearGradient id="passRateAreaFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3b82f6" stopOpacity={isDark ? 0.28 : 0.18} />
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: axisTickColor, fontSize: 11 }}
                    axisLine={{ stroke: gridStroke }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fill: axisTickColor, fontSize: 11 }}
                    tickFormatter={(v) => `${v}%`}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    content={<TrendTooltip />}
                    cursor={{
                      stroke: isDark ? '#475569' : '#94a3b8',
                      strokeWidth: 1,
                      strokeDasharray: '3 3',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="passRate"
                    stroke="#3b82f6"
                    strokeWidth={2}
                    fill="url(#passRateAreaFill)"
                    activeDot={{ r: 5, cursor: 'pointer' }}
                    dot={{ r: 3.5, fill: '#3b82f6', strokeWidth: 0, cursor: 'pointer' }}
                  />
                  <Line
                    type="monotone"
                    dataKey="rollingAvg"
                    stroke="#10b981"
                    strokeWidth={1.75}
                    strokeDasharray="4 4"
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Live delta & remediation rail */}
        <div className="xl:col-span-4 xl:border-l xl:border-slate-200 dark:xl:border-slate-800 xl:pl-5 grid grid-cols-2 xl:grid-cols-1 gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Latest Run Pass Rate
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {latestPoint ? `${latestPoint.passRate.toFixed(1)}%` : 'N/A'}
              </span>
              {passRateDelta !== null && (
                <span
                  className={`font-mono text-xs font-medium tabular-nums ${
                    passRateDelta > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : passRateDelta < 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {passRateDelta > 0 ? `+${passRateDelta.toFixed(1)}` : passRateDelta.toFixed(1)} pts vs first run
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              {latestPoint
                ? `${latestPoint.screenName} (${trendPoints.length} run${trendPoints.length === 1 ? '' : 's'})`
                : 'No completed audits in scope'}
            </p>
          </div>

          <div className="min-w-0 xl:pt-3 xl:border-t xl:border-slate-100 dark:xl:border-slate-800/80">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Remediation Queue
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 font-mono tabular-nums">
              <span
                className={`text-xl font-semibold ${
                  remediation.open > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {remediation.open}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">open</span>
              <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                {remediation.resolved} resolved
              </span>
              <span className="text-[11px] text-amber-600 dark:text-amber-400">
                {remediation.acceptedRisk} accepted
              </span>
            </div>
          </div>

          <div className="col-span-2 xl:col-span-1 min-w-0 xl:pt-3 xl:border-t xl:border-slate-100 dark:xl:border-slate-800/80">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Branch Coverage ({coverageSource === 'vitest' ? 'Live Vitest' : 'Sample'})
            </p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {branchCoverage.toFixed(1)}%
              </span>
              <span
                className={`text-[11px] font-medium ${
                  branchCoverage >= 85
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {branchCoverage >= 85 ? 'Meets 85% gate' : 'Below 85% gate'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
