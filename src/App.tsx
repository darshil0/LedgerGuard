import { useCallback, useEffect, useMemo, useState } from 'react';
import { CoverageView } from './components/CoverageView.tsx';
import { LandingPage } from './components/LandingPage.tsx';
import { MarketFeedView } from './components/MarketFeedView.tsx';
import type { QaRunnerPrefill } from './components/MarketFeedView.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import type { RuleSearchTrigger } from './components/ReportsView.tsx';
import { RunCheckView } from './components/RunCheckView.tsx';
import { WorkspaceShell } from './components/WorkspaceShell.tsx';
import type { WorkspaceTab } from './components/WorkspaceShell.tsx';
import { isSafeHttpUrl } from './lib/marketUtils.ts';
import { SAMPLE_COVERAGE_MODULES, SAMPLE_REPORTS } from './lib/sampleData.ts';
import type { LiveMarketSnapshot, QaReport } from './lib/types.ts';
import { isValidTargetRoute } from './lib/validation.ts';

const CUSTOM_REPORTS_STORAGE_KEY = 'ledgerguard_custom_reports_v1';
const THEME_STORAGE_KEY = 'ledgerguard_theme_v1';

function readInitialAutostart(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('autostart') === '1';
}

function isValidStoredAssertion(item: unknown): boolean {
  if (!item || typeof item !== 'object') return false;
  const a = item as Record<string, unknown>;
  return (
    typeof a.id === 'string' &&
    typeof a.ruleCode === 'string' &&
    typeof a.title === 'string' &&
    typeof a.suite === 'string' &&
    (a.status === 'passed' || a.status === 'warning' || a.status === 'failed') &&
    (a.severity === 'critical' ||
      a.severity === 'high' ||
      a.severity === 'medium' ||
      a.severity === 'low') &&
    typeof a.expected === 'string' &&
    typeof a.actual === 'string' &&
    typeof a.remediation === 'string'
  );
}

function isValidStoredReport(item: unknown): item is QaReport {
  if (!item || typeof item !== 'object') return false;
  const r = item as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    typeof r.screenName === 'string' &&
    typeof r.category === 'string' &&
    (r.status === 'passed' || r.status === 'warning' || r.status === 'failed') &&
    typeof r.passCount === 'number' &&
    typeof r.warningCount === 'number' &&
    typeof r.failCount === 'number' &&
    typeof r.durationMs === 'number' &&
    typeof r.executedAt === 'string' &&
    typeof r.summary === 'string' &&
    Array.isArray(r.assertions) &&
    r.assertions.every(isValidStoredAssertion)
  );
}

function readStoredCustomReports(): QaReport[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_REPORTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidStoredReport).map((report) => ({
      ...report,
      targetRoute:
        typeof report.targetRoute === 'string' && isValidTargetRoute(report.targetRoute)
          ? report.targetRoute
          : undefined,
      groundingSources: Array.isArray(report.groundingSources)
        ? report.groundingSources.filter(
            (s) =>
              s &&
              typeof s.title === 'string' &&
              typeof s.uri === 'string' &&
              isSafeHttpUrl(s.uri)
          )
        : undefined,
    }));
  } catch {
    return [];
  }
}

export default function App() {
  const [inWorkspace, setInWorkspace] = useState<boolean>(readInitialAutostart);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [customReports, setCustomReports] = useState<QaReport[]>(readStoredCustomReports);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(
    SAMPLE_REPORTS[0]?.id ?? null
  );
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light') return false;
    return true;
  });

  const [marketSnapshot, setMarketSnapshot] = useState<LiveMarketSnapshot | null>(null);
  const [isLoadingMarket, setIsLoadingMarket] = useState(false);
  const [marketError, setMarketError] = useState<string | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [runnerPrefill, setRunnerPrefill] = useState<QaRunnerPrefill | null>(null);
  const [ruleSearchTrigger, setRuleSearchTrigger] = useState<RuleSearchTrigger | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [isDark]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CUSTOM_REPORTS_STORAGE_KEY, JSON.stringify(customReports));
    } catch {
      // Ignore storage quota errors
    }
  }, [customReports]);

  const fetchMarketSnapshot = useCallback(async (force = false) => {
    setIsLoadingMarket(true);
    setMarketError(null);
    try {
      const url = force ? '/api/market/snapshot?refresh=1' : '/api/market/snapshot';
      const response = await fetch(url);
      const body = (await response.json()) as {
        snapshot?: LiveMarketSnapshot;
        error?: string;
      };
      if (!response.ok || !body.snapshot) {
        setMarketError(body.error ?? 'Unable to load live market snapshot.');
        return;
      }
      setMarketSnapshot(body.snapshot);
    } catch {
      setMarketError('Network error while fetching live market feeds.');
    } finally {
      setIsLoadingMarket(false);
    }
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [inWorkspace, activeTab]);

  useEffect(() => {
    if (!inWorkspace) return;
    if (!marketSnapshot) {
      void fetchMarketSnapshot(false);
    }
    if (geminiConfigured === null) {
      fetch('/api/health')
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { geminiConfigured?: boolean } | null) => {
          if (data && typeof data.geminiConfigured === 'boolean') {
            setGeminiConfigured(data.geminiConfigured);
          }
        })
        .catch(() => {
          // Ignore transient health check failure
        });
    }
  }, [inWorkspace, marketSnapshot, geminiConfigured, fetchMarketSnapshot]);

  const allReports = useMemo(
    () => [...customReports, ...SAMPLE_REPORTS],
    [customReports]
  );

  function handleEnterWorkspace(tab: WorkspaceTab = 'overview', reportId?: string) {
    setInWorkspace(true);
    setActiveTab(tab);
    if (reportId) {
      setSelectedReportId(reportId);
    }
  }

  function handleInspectReport(reportId: string) {
    setRuleSearchTrigger(null);
    setSelectedReportId(reportId);
    setActiveTab('reports');
  }

  function handleReportCreated(newReport: QaReport) {
    setRuleSearchTrigger(null);
    setCustomReports((prev) => [newReport, ...prev]);
    setSelectedReportId(newReport.id);
    setActiveTab('reports');
  }

  function handleDeleteCustomReport(reportId: string) {
    setCustomReports((prev) => prev.filter((r) => r.id !== reportId));
    if (selectedReportId === reportId) {
      setSelectedReportId(SAMPLE_REPORTS[0]?.id ?? null);
    }
  }

  function handleFindRuleInReports(ruleCode: string) {
    const match = allReports.find((r) =>
      r.assertions.some((a) => a.ruleCode === ruleCode)
    );
    if (match) {
      setSelectedReportId(match.id);
    }
    setRuleSearchTrigger((prev) => ({
      query: ruleCode,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
    setActiveTab('reports');
  }

  const handleClearPrefill = useCallback(() => {
    setRunnerPrefill(null);
  }, []);

  function handleLaunchQaWithContext(prefill: QaRunnerPrefill) {
    setRunnerPrefill(prefill);
    setActiveTab('runner');
  }

  if (!inWorkspace) {
    return (
      <LandingPage
        reports={allReports}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        onEnterWorkspace={handleEnterWorkspace}
      />
    );
  }

  return (
    <WorkspaceShell
      activeTab={activeTab}
      reportCount={allReports.length}
      isDark={isDark}
      onSelectTab={setActiveTab}
      onToggleTheme={() => setIsDark((d) => !d)}
      onExitToLanding={() => setInWorkspace(false)}
    >
      {activeTab === 'overview' && (
        <OverviewView
          reports={allReports}
          coverageModules={SAMPLE_COVERAGE_MODULES}
          marketSnapshot={marketSnapshot}
          isLoadingMarket={isLoadingMarket}
          marketError={marketError}
          isDark={isDark}
          onRefreshMarket={() => void fetchMarketSnapshot(true)}
          onOpenMarketFeed={() => setActiveTab('market')}
          onInspectReport={handleInspectReport}
          onStartNewCheck={() => setActiveTab('runner')}
        />
      )}

      {activeTab === 'market' && (
        <MarketFeedView
          snapshot={marketSnapshot}
          isLoadingSnapshot={isLoadingMarket}
          snapshotError={marketError}
          geminiConfigured={geminiConfigured}
          onRefreshSnapshot={(force) => void fetchMarketSnapshot(Boolean(force))}
          onLaunchQaWithContext={handleLaunchQaWithContext}
        />
      )}

      {activeTab === 'runner' && (
        <RunCheckView
          marketSnapshot={marketSnapshot}
          isLoadingMarket={isLoadingMarket}
          geminiConfigured={geminiConfigured}
          prefillDraft={runnerPrefill}
          onClearPrefill={handleClearPrefill}
          onRefreshMarket={() => void fetchMarketSnapshot(true)}
          onReportCreated={handleReportCreated}
        />
      )}

      {activeTab === 'reports' && (
        <ReportsView
          reports={allReports}
          selectedReportId={selectedReportId}
          ruleSearchTrigger={ruleSearchTrigger}
          onSelectReport={setSelectedReportId}
          onDeleteCustomReport={handleDeleteCustomReport}
          onStartNewCheck={() => setActiveTab('runner')}
        />
      )}

      {activeTab === 'coverage' && (
        <CoverageView
          modules={SAMPLE_COVERAGE_MODULES}
          onFindRuleInReports={handleFindRuleInReports}
        />
      )}
    </WorkspaceShell>
  );
}
