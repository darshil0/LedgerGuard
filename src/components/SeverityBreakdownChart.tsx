import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Info,
  PieChart as PieChartIcon,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { computeSeverityBreakdown } from '../lib/qaEngine.ts';
import type {
  FailureSeverityTier,
  QaReport,
  SeverityBreakdownItem,
} from '../lib/types.ts';

interface SeverityBreakdownChartProps {
  reports: QaReport[];
  isDark: boolean;
  onInspectReport: (reportId: string) => void;
}

type ChartMode = 'bar' | 'donut';

const TIER_META: Record<
  FailureSeverityTier,
  {
    colorLight: string;
    colorDark: string;
    textClass: string;
    description: string;
  }
> = {
  Critical: {
    colorLight: '#e11d48',
    colorDark: '#f43f5e',
    textClass: 'text-rose-700 dark:text-rose-400',
    description: 'Release-blocking defects & high-risk failures',
  },
  Warning: {
    colorLight: '#d97706',
    colorDark: '#f59e0b',
    textClass: 'text-amber-700 dark:text-amber-400',
    description: 'Compliance disclosures & medium-impact defects',
  },
  Info: {
    colorLight: '#2563eb',
    colorDark: '#3b82f6',
    textClass: 'text-blue-700 dark:text-blue-400',
    description: 'Low-severity polish & accessibility advisories',
  },
};

function TierIcon({ tier, className }: { tier: FailureSeverityTier; className?: string }) {
  if (tier === 'Critical') {
    return <XCircle className={className ?? 'w-3.5 h-3.5 shrink-0'} aria-hidden="true" />;
  }
  if (tier === 'Warning') {
    return <AlertTriangle className={className ?? 'w-3.5 h-3.5 shrink-0'} aria-hidden="true" />;
  }
  return <Info className={className ?? 'w-3.5 h-3.5 shrink-0'} aria-hidden="true" />;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: SeverityBreakdownItem }>;
}

function CustomSeverityTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  const meta = TIER_META[item.tier];

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B111C] px-3 py-2.5 shadow-sm text-xs">
      <div className={`flex items-center gap-1.5 font-semibold ${meta.textClass}`}>
        <TierIcon tier={item.tier} />
        <span>{item.tier} Severity</span>
      </div>
      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{meta.description}</p>
      <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1 font-mono tabular-nums">
        <div className="flex items-center justify-between gap-6">
          <span className="text-slate-500 dark:text-slate-400">Total findings</span>
          <span className="font-semibold text-slate-900 dark:text-white">
            {item.count} ({item.percentage.toFixed(1)}%)
          </span>
        </div>
        <div className="flex items-center justify-between gap-6">
          <span className="text-slate-500 dark:text-slate-400">Failed assertions</span>
          <span className="text-rose-700 dark:text-rose-400">{item.failedCount}</span>
        </div>
        <div className="flex items-center justify-between gap-6">
          <span className="text-slate-500 dark:text-slate-400">Warnings / advisories</span>
          <span className="text-amber-700 dark:text-amber-400">{item.warningCount}</span>
        </div>
      </div>
    </div>
  );
}

export function SeverityBreakdownChart({
  reports,
  isDark,
  onInspectReport,
}: SeverityBreakdownChartProps) {
  const [chartMode, setChartMode] = useState<ChartMode>('bar');
  const [selectedTier, setSelectedTier] = useState<'all' | FailureSeverityTier>('all');

  const breakdown = useMemo(() => computeSeverityBreakdown(reports, true), [reports]);

  const filteredFindings = useMemo(() => {
    if (selectedTier === 'all') return breakdown.findings;
    return breakdown.findings.filter((item) => item.tier === selectedTier);
  }, [breakdown.findings, selectedTier]);

  const activeTierSummary = useMemo(() => {
    if (selectedTier === 'all') {
      return {
        count: breakdown.totalIssues,
        label: 'Total Issues',
      };
    }
    const found = breakdown.tiers.find((t) => t.tier === selectedTier);
    return {
      count: found?.count ?? 0,
      label: selectedTier,
    };
  }, [breakdown, selectedTier]);

  function handleToggleTier(tier: FailureSeverityTier) {
    setSelectedTier((prev) => (prev === tier ? 'all' : tier));
  }

  const gridStroke = isDark ? '#1e293b' : '#e2e8f0';
  const axisTickColor = isDark ? '#94a3b8' : '#64748b';
  const cursorFill = isDark ? 'rgba(30, 41, 59, 0.45)' : 'rgba(241, 245, 249, 0.85)';

  return (
    <section
      aria-labelledby="chart-severity-heading"
      data-testid="severity-breakdown-section"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-5"
    >
      {/* Card Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div>
          <h3
            id="chart-severity-heading"
            className="text-sm font-semibold text-slate-900 dark:text-slate-100"
          >
            QA Assertion Failure Breakdown by Severity
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Click a severity bar, slice, or filter tab to inspect matching financial findings
          </p>
        </div>

        {/* Interactive Chart Mode Toggle */}
        <div
          role="group"
          aria-label="Severity chart display mode"
          className="inline-flex items-center self-start sm:self-auto p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shrink-0"
        >
          <button
            type="button"
            onClick={() => setChartMode('bar')}
            aria-pressed={chartMode === 'bar'}
            className={`min-h-8 inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-500 ${
              chartMode === 'bar'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Bar View</span>
          </button>
          <button
            type="button"
            onClick={() => setChartMode('donut')}
            aria-pressed={chartMode === 'donut'}
            className={`min-h-8 inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-500 ${
              chartMode === 'donut'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <PieChartIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Donut View</span>
          </button>
        </div>
      </div>

      {breakdown.totalIssues === 0 ? (
        <div className="py-12 text-center">
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
            Zero assertion failures or warnings across audited screens.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            All recorded financial QA assertions are currently passing.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Interactive Recharts Visualization + Severity Counts */}
          <div className="lg:col-span-7 min-w-0">
            <div
              className="relative w-full h-[220px] min-w-0"
              data-testid="severity-recharts-container"
            >
              <ResponsiveContainer key={chartMode} width="100%" height={220} minWidth={0}>
                {chartMode === 'bar' ? (
                  <BarChart
                    data={breakdown.tiers}
                    margin={{ top: 10, right: 12, left: -16, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke={gridStroke}
                    />
                    <XAxis
                      dataKey="tier"
                      tickLine={false}
                      axisLine={{ stroke: gridStroke }}
                      tick={{
                        fill: axisTickColor,
                        fontSize: 12,
                        fontWeight: 500,
                      }}
                    />
                    <YAxis
                      allowDecimals={false}
                      tickLine={false}
                      axisLine={false}
                      tick={{
                        fill: axisTickColor,
                        fontSize: 11,
                        fontFamily: 'JetBrains Mono, ui-monospace, monospace',
                      }}
                    />
                    <Tooltip
                      cursor={{ fill: cursorFill }}
                      content={<CustomSeverityTooltip />}
                    />
                    <Bar
                      dataKey="count"
                      barSize={52}
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                      cursor="pointer"
                      onClick={(_, index) => {
                        const clicked = breakdown.tiers[index];
                        if (clicked) handleToggleTier(clicked.tier);
                      }}
                    >
                      {breakdown.tiers.map((entry) => {
                        const meta = TIER_META[entry.tier];
                        const fill = isDark ? meta.colorDark : meta.colorLight;
                        const dimmed = selectedTier !== 'all' && selectedTier !== entry.tier;
                        return (
                          <Cell
                            key={entry.tier}
                            fill={fill}
                            fillOpacity={dimmed ? 0.28 : 1}
                          />
                        );
                      })}
                    </Bar>
                  </BarChart>
                ) : (
                  <PieChart>
                    <Tooltip content={<CustomSeverityTooltip />} />
                    <Pie
                      data={breakdown.tiers.filter((t) => t.count > 0)}
                      dataKey="count"
                      nameKey="tier"
                      cx="50%"
                      cy="50%"
                      innerRadius={58}
                      outerRadius={86}
                      paddingAngle={3}
                      stroke={isDark ? '#0F1623' : '#ffffff'}
                      strokeWidth={2}
                      isAnimationActive={false}
                      cursor="pointer"
                      onClick={(_, index) => {
                        const nonZero = breakdown.tiers.filter((t) => t.count > 0);
                        const clicked = nonZero[index];
                        if (clicked) handleToggleTier(clicked.tier);
                      }}
                    >
                      {breakdown.tiers
                        .filter((t) => t.count > 0)
                        .map((entry) => {
                          const meta = TIER_META[entry.tier];
                          const fill = isDark ? meta.colorDark : meta.colorLight;
                          const dimmed =
                            selectedTier !== 'all' && selectedTier !== entry.tier;
                          return (
                            <Cell
                              key={entry.tier}
                              fill={fill}
                              fillOpacity={dimmed ? 0.28 : 1}
                            />
                          );
                        })}
                    </Pie>
                  </PieChart>
                )}
              </ResponsiveContainer>

              {chartMode === 'donut' && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white leading-none">
                    {activeTierSummary.count}
                  </span>
                  <span className="mt-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {activeTierSummary.label}
                  </span>
                </div>
              )}
            </div>

            {/* Interactive Severity Legend Strip */}
            <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-3 gap-2">
              {breakdown.tiers.map((item) => {
                const meta = TIER_META[item.tier];
                const isSelected = selectedTier === item.tier;
                return (
                  <button
                    key={item.tier}
                    type="button"
                    onClick={() => handleToggleTier(item.tier)}
                    aria-pressed={isSelected}
                    className={`min-h-11 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 ${
                      isSelected
                        ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                        : 'border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/60'
                    }`}
                  >
                    <div className={`flex items-center gap-1.5 text-xs font-medium ${meta.textClass}`}>
                      <TierIcon tier={item.tier} />
                      <span>{item.tier}</span>
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                      <span className="text-sm font-semibold text-slate-900 dark:text-white">
                        {item.count}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {item.percentage.toFixed(1)}%
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Interactive Severity Findings Drill-Down */}
          <div className="lg:col-span-5 lg:border-l lg:border-slate-200 dark:lg:border-slate-800 lg:pl-6 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {selectedTier === 'all'
                  ? `All Findings (${filteredFindings.length})`
                  : `${selectedTier} Findings (${filteredFindings.length})`}
              </span>

              <div
                role="group"
                aria-label="Filter findings by severity tier"
                className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              >
                {(['all', 'Critical', 'Warning', 'Info'] as const).map((tierOption) => (
                  <button
                    key={tierOption}
                    type="button"
                    onClick={() => setSelectedTier(tierOption)}
                    aria-pressed={selectedTier === tierOption}
                    className={`min-h-7 px-2 py-0.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-500 ${
                      selectedTier === tierOption
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tierOption === 'all' ? 'All' : tierOption}
                  </button>
                ))}
              </div>
            </div>

            {filteredFindings.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No findings recorded at the {selectedTier} severity level.
                </p>
                <button
                  type="button"
                  onClick={() => setSelectedTier('all')}
                  className="mt-3 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline underline-offset-4 cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
                >
                  Show all severity levels
                </button>
              </div>
            ) : (
              <ul
                aria-label="Filtered QA findings by severity"
                className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[252px] overflow-y-auto pr-1"
              >
                {filteredFindings.map((item) => {
                  const meta = TIER_META[item.tier];
                  return (
                    <li key={`${item.reportId}-${item.assertion.id}`} className="py-2.5 first:pt-1 last:pb-1">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className={`inline-flex items-center gap-1 font-medium shrink-0 ${meta.textClass}`}>
                            <TierIcon tier={item.tier} className="w-3 h-3 shrink-0" />
                            <span>{item.tier}</span>
                          </span>
                          <span className="text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono text-slate-600 dark:text-slate-400 truncate">
                            {item.assertion.ruleCode}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onInspectReport(item.reportId)}
                          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline underline-offset-4 shrink-0 cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
                        >
                          <span>Inspect</span>
                          <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                      <p className="mt-1 text-xs font-medium text-slate-900 dark:text-slate-100 leading-snug">
                        {item.assertion.title}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {item.screenName} · {item.assertion.status === 'failed' ? 'Failed assertion' : 'Warning'}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
