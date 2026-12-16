import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuthentication } from './components/AccessGate.tsx';
import type { QaRunnerPrefill } from './components/MarketFeedView.tsx';
import type { RuleSearchTrigger } from './components/ReportsView.tsx';
import type { WorkspaceTab } from './components/WorkspaceShell.tsx';
import { isSafeHttpUrl } from './lib/marketUtils.ts';
import { SAMPLE_COVERAGE_MODULES, SAMPLE_REPORTS } from './lib/sampleData.ts';
import type { LiveMarketSnapshot, QaReport } from './lib/types.ts';
import { CHECK_SUITES, isValidTargetRoute, SCREEN_CATEGORIES } from './lib/validation.ts';
import { readJsonResponse } from './lib/api.ts';

const LandingPage = lazy(() => import('./components/LandingPage.tsx').then((m) => ({ default: m.LandingPage })));
const OverviewView = lazy(() => import('./components/OverviewView.tsx').then((m) => ({ default: m.OverviewView })));
const MarketFeedView = lazy(() => import('./components/MarketFeedView.tsx').then((m) => ({ default: m.MarketFeedView })));
const ReportsView = lazy(() => import('./components/ReportsView.tsx').then((m) => ({ default: m.ReportsView })));
const RunCheckView = lazy(() => import('./components/RunCheckView.tsx').then((m) => ({ default: m.RunCheckView })));
const CoverageView = lazy(() => import('./components/CoverageView.tsx').then((m) => ({ default: m.CoverageView })));
const WorkspaceShell = lazy(() => import('./components/WorkspaceShell.tsx').then((m) => ({ default: m.WorkspaceShell })));

const CUSTOM_REPORTS_STORAGE_KEY = 'ledgerguard_custom_reports_v2';
const LEGACY_CUSTOM_REPORTS_STORAGE_KEY = 'ledgerguard_custom_reports_v1';
const THEME_STORAGE_KEY = 'ledgerguard_theme_v1';
const MAX_STORED_REPORTS = 100;
const MAX_STORED_REPORTS_CHARS = 2_000_000;

function readInitialAutostart(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('autostart') === '1';
}

const VALID_SUITE_SET = new Set<string>(CHECK_SUITES);
const VALID_CATEGORY_SET = new Set<string>(SCREEN_CATEGORIES);

function isValidStoredAssertion(item: unknown): boolean {
  if (!item || typeof item !== 'object') return false;
  const a = item as Record<string, unknown>;
  return (
    typeof a.id === 'string' &&
    typeof a.ruleCode === 'string' &&
    typeof a.title === 'string' &&
    typeof a.suite === 'string' &&
    VALID_SUITE_SET.has(a.suite) &&
    (a.status === 'passed' || a.status === 'warning' || a.status === 'failed') &&
    (a.severity === 'critical' ||
      a.severity === 'high' ||
      a.severity === 'medium' ||
      a.severity === 'low') &&
    typeof a.expected === 'string' &&
    typeof a.actual === 'string' &&
    typeof a.remediation === 'string' &&
    (a.source === undefined || a.source === 'static' || a.source === 'gemini')
  );
}

function isValidStoredReport(item: unknown): item is QaReport {
  if (!item || typeof item !== 'object') return false;
  const r = item as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    typeof r.screenName === 'string' &&
    typeof r.category === 'string' &&
    VALID_CATEGORY_SET.has(r.category) &&
    (r.status === 'passed' || r.status === 'warning' || r.status === 'failed') &&
    typeof r.passCount === 'number' &&
    Number.isFinite(r.passCount) &&
    typeof r.warningCount === 'number' &&
    Number.isFinite(r.warningCount) &&
    typeof r.failCount === 'number' &&
    Number.isFinite(r.failCount) &&
    typeof r.durationMs === 'number' &&
    Number.isFinite(r.durationMs) &&
    typeof r.executedAt === 'string' &&
    typeof r.summary === 'string' &&
    (r.source === 'sample' || r.source === 'gemini' || r.source === 'static' || r.source === 'mixed') &&
    (r.modelUsed === undefined || typeof r.modelUsed === 'string') &&
    (r.environment === undefined ||
      r.environment === 'Staging' ||
      r.environment === 'Production' ||
      r.environment === 'Sandbox') &&
    Array.isArray(r.assertions) &&
    r.assertions.every(isValidStoredAssertion)
  );
}

interface StoredReportsLoadResult {
  reports: QaReport[];
  skippedCorrupt: number;
}

function readStoredCustomReports(): StoredReportsLoadResult {
  if (typeof window === 'undefined') return { reports: [], skippedCorrupt: 0 };
  try {
    const raw =
      window.localStorage.getItem(CUSTOM_REPORTS_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_CUSTOM_REPORTS_STORAGE_KEY);
    if (!raw) return { reports: [], skippedCorrupt: 0 };
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return { reports: [], skippedCorrupt: 1 };
    const valid = parsed.filter(isValidStoredReport);
    const skippedCorrupt = parsed.length - valid.length;
    const reports = valid.slice(0, MAX_STORED_REPORTS).map((report) => ({
      ...report,
      modelUsed: typeof report.modelUsed === 'string' ? report.modelUsed : 'unknown',
      environment: report.environment ?? 'Staging',
      suitesRun: Array.isArray(report.suitesRun) ? report.suitesRun : [],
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
    return { reports, skippedCorrupt };
  } catch {
    console.error('Stored QA reports could not be read; ignoring invalid browser storage.');
    return { reports: [], skippedCorrupt: 1 };
  }
}

export default function App() {
  const { signOut } = useAuthentication();
  const [inWorkspace, setInWorkspace] = useState<boolean>(readInitialAutostart);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [initialStorageState] = useState<StoredReportsLoadResult>(() => readStoredCustomReports());
  const [customReports, setCustomReports] = useState<QaReport[]>(initialStorageState.reports);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(
    SAMPLE_REPORTS[0]?.id ?? null
  );
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      if (window.localStorage.getItem(THEME_STORAGE_KEY) === 'light') return false;
    } catch (error) {
      console.warn('Theme preference could not be read from local storage.', error);
    }
    return true;
  });

  const [marketSnapshot, setMarketSnapshot] = useState<LiveMarketSnapshot | null>(null);
  const [isLoadingMarket, setIsLoadingMarket] = useState(false);
  const [marketError, setMarketError] = useState<string | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [runnerPrefill, setRunnerPrefill] = useState<QaRunnerPrefill | null>(null);
  const [ruleSearchTrigger, setRuleSearchTrigger] = useState<RuleSearchTrigger | null>(null);
  const [storageNotice, setStorageNotice] = useState<string | null>(() =>
    initialStorageState.skippedCorrupt > 0
      ? `Skipped ${initialStorageState.skippedCorrupt} corrupt saved report(s) from browser storage.`
      : null
  );
  const marketRequestController = useRef<AbortController | null>(null);
  const healthCheckStartedRef = useRef(false);
  const hasUserMutatedReportsRef = useRef(false);
  const isSigningOutRef = useRef(false);

  useEffect(
    () => () => {
      const controller = marketRequestController.current;
      marketRequestController.current = null;
      controller?.abort('unmounted');
    },
    []
  );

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
      setStorageNotice('Theme preference could not be saved in this browser.');
    }
  }, [isDark]);

  useEffect(() => {
    if (isSigningOutRef.current) return;
    if (!hasUserMutatedReportsRef.current && initialStorageState.skippedCorrupt > 0) {
      return;
    }
    try {
      let boundedReports = customReports.slice(0, MAX_STORED_REPORTS);
      let serialized = JSON.stringify(boundedReports);
      while (serialized.length > MAX_STORED_REPORTS_CHARS && boundedReports.length > 1) {
        boundedReports = boundedReports.slice(0, -1);
        serialized = JSON.stringify(boundedReports);
      }
      if (serialized.length > MAX_STORED_REPORTS_CHARS) {
        throw new Error('The latest QA report exceeds the local storage limit and was not persisted.');
      }
      window.localStorage.setItem(CUSTOM_REPORTS_STORAGE_KEY, serialized);
      window.localStorage.removeItem(LEGACY_CUSTOM_REPORTS_STORAGE_KEY);
      if (boundedReports.length < customReports.length) {
        setStorageNotice(
          `Only the newest ${boundedReports.length} reports fit within the browser storage limit.`
        );
      } else if (hasUserMutatedReportsRef.current) {
        setStorageNotice(null);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Browser storage failed.';
      setStorageNotice(`Reports could not be fully saved: ${message}`);
    }
  }, [customReports, initialStorageState.skippedCorrupt]);

  const fetchMarketSnapshot = useCallback(async (force = false) => {
    setIsLoadingMarket(true);
    setMarketError(null);
    marketRequestController.current?.abort('superseded');
    const controller = new AbortController();
    marketRequestController.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort('timeout'), 12_000);
    try {
      const url = force ? '/api/market/snapshot?refresh=1' : '/api/market/snapshot';
      const response = await fetch(url, { signal: controller.signal });
      const body = await readJsonResponse<{
        snapshot?: LiveMarketSnapshot;
        error?: string;
      }>(response);
      if (marketRequestController.current !== controller) return;
      if (!response.ok || !body.snapshot) {
        setMarketError(body.error ?? 'Unable to load live market snapshot.');
        return;
      }
      setMarketSnapshot(body.snapshot);
    } catch (error) {
      if (marketRequestController.current === controller) {
        setMarketError(
          controller.signal.aborted
            ? controller.signal.reason === 'timeout'
              ? 'Market feed request timed out.'
              : 'Market feed request was cancelled.'
            : error instanceof Error
              ? error.message
              : 'Unable to fetch live market feeds.'
        );
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (marketRequestController.current === controller) {
        marketRequestController.current = null;
        setIsLoadingMarket(false);
      }
    }
  }, []);

  const cancelMarketSnapshot = useCallback(() => {
    marketRequestController.current?.abort('user');
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [inWorkspace, activeTab]);

  useEffect(() => {
    if (!inWorkspace) return;
    if (!marketSnapshot && !isLoadingMarket && !marketError) {
      void fetchMarketSnapshot(false);
    }
    if (geminiConfigured === null && !healthCheckStartedRef.current) {
      healthCheckStartedRef.current = true;
      fetch('/api/health', { signal: AbortSignal.timeout(5_000) })
        .then((res) => readJsonResponse<{ geminiConfigured?: boolean }>(res))
        .then((data) => {
          if (data && typeof data.geminiConfigured === 'boolean') {
            setGeminiConfigured(data.geminiConfigured);
          }
        })
        .catch((error: unknown) => {
          healthCheckStartedRef.current = false;
          console.warn(
            'Health check failed:',
            error instanceof Error ? error.message : 'Unknown error'
          );
        });
    }
  }, [inWorkspace, marketSnapshot, isLoadingMarket, marketError, geminiConfigured, fetchMarketSnapshot]);

  const allReports = useMemo(
    () => [...customReports, ...SAMPLE_REPORTS],
    [customReports]
  );
  useEffect(() => {
    function syncReports(event: StorageEvent) {
      if (event.key === CUSTOM_REPORTS_STORAGE_KEY || event.key === null) {
        const loaded = readStoredCustomReports();
        setCustomReports(loaded.reports);
      }
    }
    window.addEventListener('storage', syncReports);
    return () => window.removeEventListener('storage', syncReports);
  }, []);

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
    hasUserMutatedReportsRef.current = true;
    setRuleSearchTrigger(null);
    setCustomReports((prev) => [newReport, ...prev].slice(0, MAX_STORED_REPORTS));
    setSelectedReportId(newReport.id);
    setActiveTab('reports');
  }

  function handleDeleteCustomReport(reportId: string) {
    hasUserMutatedReportsRef.current = true;
    setCustomReports((prev) => prev.filter((r) => r.id !== reportId));
    if (selectedReportId === reportId) {
      setSelectedReportId(SAMPLE_REPORTS[0]?.id ?? null);
    }
  }

  async function handleSignOut() {
    isSigningOutRef.current = true;
    hasUserMutatedReportsRef.current = false;
    healthCheckStartedRef.current = false;
    setCustomReports([]);
    setMarketSnapshot(null);
    setGeminiConfigured(null);
    setStorageNotice(null);
    try {
      window.localStorage.removeItem(CUSTOM_REPORTS_STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_CUSTOM_REPORTS_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    await signOut();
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

  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Loading LedgerGuard…</div>}>
      {!inWorkspace ? (
        <LandingPage
          reports={allReports}
          isDark={isDark}
          onToggleTheme={() => setIsDark((d) => !d)}
          onEnterWorkspace={handleEnterWorkspace}
        />
      ) : (
        <WorkspaceShell
          activeTab={activeTab}
          reportCount={allReports.length}
          isDark={isDark}
          onSelectTab={setActiveTab}
          onToggleTheme={() => setIsDark((d) => !d)}
          onExitToLanding={() => setInWorkspace(false)}
          onSignOut={() => void handleSignOut()}
        >
          {storageNotice && (
            <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200" role="status">
              {storageNotice}
            </div>
          )}
          {activeTab === 'overview' && (
            <OverviewView
              reports={allReports}
              coverageModules={SAMPLE_COVERAGE_MODULES}
              marketSnapshot={marketSnapshot}
              isLoadingMarket={isLoadingMarket}
              marketError={marketError}
              isDark={isDark}
              onRefreshMarket={() => void fetchMarketSnapshot(true)}
              onCancelMarket={cancelMarketSnapshot}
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
          onCancelSnapshot={cancelMarketSnapshot}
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
          onCancelMarket={cancelMarketSnapshot}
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
      )}
    </Suspense>
  );
}
