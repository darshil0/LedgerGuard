import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AccessGate } from './AccessGate.tsx';
import { ReportsView } from './ReportsView.tsx';
import { RunCheckView } from './RunCheckView.tsx';
import { WorkspaceShell } from './WorkspaceShell.tsx';
import { SAMPLE_REPORTS } from '../lib/sampleData.ts';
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
    const selectedReport = SAMPLE_REPORTS[0];
    const html = renderToStaticMarkup(
      createElement(ReportsView, {
        reports: SAMPLE_REPORTS,
        selectedReportId: selectedReport.id,
        ruleSearchTrigger: null,
        onSelectReport: () => {},
        onDeleteCustomReport: () => {},
        onStartNewCheck: () => {},
      })
    );

    expect(html).toContain(selectedReport.screenName);
    expect(html).toContain(selectedReport.assertions[0].ruleCode);
    expect(html).toContain('Export CSV');
    expect(html).toContain('Export JSON');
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
