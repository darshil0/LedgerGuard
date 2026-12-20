import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AccessGate } from './AccessGate.tsx';
import { CoverageView } from './CoverageView.tsx';
import { OverviewView } from './OverviewView.tsx';
import { TrendTooltip } from './PassRateTrendChart.tsx';
import { ReportsView } from './ReportsView.tsx';
import { RunCheckView } from './RunCheckView.tsx';
import { WorkspaceShell } from './WorkspaceShell.tsx';
import { SAMPLE_COVERAGE_MODULES, SAMPLE_REPORTS } from '../lib/sampleData.ts';
import type { LiveMarketSnapshot } from '../lib/types.ts';

const MOCK_SNAPSHOT: LiveMarketSnapshot = {
  fetchedAt: '2026-04-01T12:00:00.000Z',
  stale: false,
  quotes: [
    {
      id: 'cb-btc-usd',
      symbol: 'BTC-USD',
      assetClass: 'Crypto',
      price: 95000.25,
      decimals: 2,
      unitPrefix: '$',
      sourceName: 'Coinbase Spot',
      sourceUrl: 'https://api.coinbase.com/',
      asOf: '2026-04-01T12:00:00.000Z',
    },
  ],
  spreads: [],
  sources: [
    { id: 'coinbase', name: 'Coinbase Spot', status: 'live', latencyMs: 42 },
  ],
};

describe('UI component rendering (T5)', () => {
  it('renders AccessGate initial session verification state cleanly', () => {
    const html = renderToStaticMarkup(
      createElement(AccessGate, {
        children: createElement('div', null, 'Protected Workspace'),
      })
    );
    expect(html).toContain('Verifying LedgerGuard session...');
  });

  it('renders RunCheckView with presets, form controls, and Gemini availability state', () => {
    const html = renderToStaticMarkup(
      createElement(RunCheckView, {
        marketSnapshot: MOCK_SNAPSHOT,
        isLoadingMarket: false,
        geminiConfigured: true,
        prefillDraft: null,
        onClearPrefill: () => {},
        onRefreshMarket: () => {},
        onReportCreated: () => {},
      })
    );

    expect(html).toContain('Run Gemini QA Check');
    expect(html).toContain('Screen Name');
    expect(html).toContain('Target Route or Staging URL');
    expect(html).toContain('Load Sample Financial Screen Spec');
    expect(html).toContain('BTC-USD');
    expect(html).toContain('$95,000.25');
    expect(html).toContain('Card numbers (PAN), SSNs');
  });

  it('renders ReportsView with sample audit reports, export controls, and rule details', () => {
    const selectedReport = SAMPLE_REPORTS[1]; // includes failed + warning assertions
    const html = renderToStaticMarkup(
      createElement(ReportsView, {
        reports: SAMPLE_REPORTS,
        selectedReportId: selectedReport.id,
        ruleSearchTrigger: null,
        remediationMap: {
          [`${selectedReport.id}::${selectedReport.assertions[0].id}`]: {
            status: 'resolved',
            note: 'Fixed in PR #42',
            updatedAt: '2026-04-05T12:00:00.000Z',
          },
        },
        onSetRemediation: () => {},
        onRerunReport: () => {},
        onImportBackup: () => {},
        onSelectReport: () => {},
        onDeleteCustomReport: () => {},
        onStartNewCheck: () => {},
      })
    );

    expect(html).toContain(selectedReport.screenName);
    expect(html).toContain(selectedReport.assertions[0].ruleCode);
    expect(html).toContain('Export CSV');
    expect(html).toContain('Export JSON');
    expect(html).toContain('Export Backup');
    expect(html).toContain('Import Backup');
    expect(html).toContain('Re-run Audit');
    expect(html).toContain('Compare vs baseline');
    expect(html).toContain('Accepted Risk');
  });

  it('renders CoverageView for both live Vitest data and illustrative fallback states', () => {
    const liveHtml = renderToStaticMarkup(
      createElement(CoverageView, {
        modules: SAMPLE_COVERAGE_MODULES,
        source: 'vitest',
        generatedAt: '2026-04-05T12:00:00.000Z',
        onRefresh: () => {},
        onFindRuleInReports: () => {},
      })
    );
    expect(liveHtml).toContain('Live Vitest Coverage');
    expect(liveHtml).toContain('coverage/coverage-summary.json');
    expect(liveHtml).toContain('Refresh Coverage');
    expect(liveHtml).toContain('Functions Covered');

    const sampleHtml = renderToStaticMarkup(
      createElement(CoverageView, {
        modules: SAMPLE_COVERAGE_MODULES,
        source: 'sample',
        statusMessage: 'Run npm run test:coverage to generate live metrics.',
        onRefresh: () => {},
        onFindRuleInReports: () => {},
      })
    );
    expect(sampleHtml).toContain('Illustrative Reference Data');
    expect(sampleHtml).toContain('Run npm run test:coverage to generate live metrics.');
  });

  it('renders OverviewView with the pass-rate trend chart and remediation rail instead of static KPI cards', () => {
    const html = renderToStaticMarkup(
      createElement(OverviewView, {
        reports: SAMPLE_REPORTS,
        coverageModules: SAMPLE_COVERAGE_MODULES,
        coverageSource: 'vitest',
        remediationMap: {},
        marketSnapshot: MOCK_SNAPSHOT,
        isLoadingMarket: false,
        marketError: null,
        isDark: true,
        onRefreshMarket: () => {},
        onOpenMarketFeed: () => {},
        onInspectReport: () => {},
        onStartNewCheck: () => {},
      })
    );
    expect(html).toContain('Last 7 Days');
    expect(html).toContain('Last 30 Days');
    expect(html).toContain('All Time');
    expect(html).toContain('Assertion Pass-Rate Trend');
    expect(html).toContain('3-Run Avg');
    expect(html).toContain('Latest Run Pass Rate');
    expect(html).toContain('Remediation Queue');
    expect(html).toContain('Branch Coverage (Live Vitest)');
    expect(html).not.toContain('Mean Audit Latency');
  });

  it('renders TrendTooltip with timestamp, total audits, passed assertions, delta, and remediation counts', () => {
    const html = renderToStaticMarkup(
      createElement(TrendTooltip, {
        active: true,
        payload: [
          {
            payload: {
              reportId: 'rpt-2',
              screenName: 'FX Margin Calculator',
              category: 'Margin & Risk',
              environment: 'Staging',
              dateIso: '2026-04-12T14:30:00.000Z',
              label: 'Apr 12',
              runIndex: 3,
              totalAudits: 5,
              passRate: 83.3,
              rollingAvg: 77.8,
              previousPassRateDelta: 12.5,
              totalAssertions: 6,
              passed: 5,
              warning: 0,
              failed: 1,
              openFailures: 0,
              resolvedOrAccepted: 1,
            },
          },
        ],
      })
    );

    expect(html).toContain('FX Margin Calculator');
    expect(html).toContain('Margin &amp; Risk · Staging');
    expect(html).toContain('Apr 12, 2026 · 14:30 UTC');
    expect(html).toContain('Total audits');
    expect(html).toContain('3 of 5');
    expect(html).toContain('Passed assertions');
    expect(html).toContain('5 / 6');
    expect(html).toContain('83.3%');
    expect(html).toContain('+12.5');
    expect(html).toContain('77.8%');
    expect(html).toContain('Open failures');
    expect(html).toContain('Resolved / accepted');
    expect(html).toContain('Click point to inspect full report');

    // Inactive tooltip renders nothing
    expect(renderToStaticMarkup(createElement(TrendTooltip, { active: false, payload: [] }))).toBe('');
  });

  it('renders WorkspaceShell with Clear local reports on sign out toggle', () => {
    const checkedHtml = renderToStaticMarkup(
      createElement(WorkspaceShell, {
        activeTab: 'overview',
        reportCount: 4,
        isDark: true,
        clearReportsOnSignOut: true,
        onToggleClearReportsOnSignOut: () => {},
        onSelectTab: () => {},
        onToggleTheme: () => {},
        onExitToLanding: () => {},
        onSignOut: () => {},
        children: createElement('div', null, 'Workspace Body'),
      })
    );
    expect(checkedHtml).toContain('Clear local reports on sign out');
    expect(checkedHtml).toContain('checked=""');
    expect(checkedHtml).toContain('Sign Out');

    const uncheckedHtml = renderToStaticMarkup(
      createElement(WorkspaceShell, {
        activeTab: 'overview',
        reportCount: 4,
        isDark: false,
        clearReportsOnSignOut: false,
        onToggleClearReportsOnSignOut: () => {},
        onSelectTab: () => {},
        onToggleTheme: () => {},
        onExitToLanding: () => {},
        onSignOut: () => {},
        children: createElement('div', null, 'Workspace Body'),
      })
    );
    expect(uncheckedHtml).toContain('Clear local reports on sign out');
    expect(uncheckedHtml).not.toContain('checked=""');
  });
});
