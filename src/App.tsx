import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuthentication } from './components/AccessGate.tsx';
import type { QaRunnerPrefill } from './components/MarketFeedView.tsx';
import type { RuleSearchTrigger } from './components/ReportsView.tsx';
import type { WorkspaceTab } from './components/WorkspaceShell.tsx';
import {
  clearStoredCustomReports,
  CUSTOM_REPORTS_STORAGE_KEY,
  mergeReportsById,
  readClearOnSignOutPreference,
  readStoredCustomReports,
  type StoredReportsLoadResult,
  writeClearOnSignOutPreference,
  writeStoredCustomReports,
} from './lib/reportStorage.ts';
import { SAMPLE_COVERAGE_MODULES, SAMPLE_REPORTS } from './lib/sampleData.ts';
import type { LiveMarketSnapshot, QaReport } from './lib/types.ts';
import { readJsonResponse } from './lib/api.ts';

const LandingPage = lazy(() => import('./components/LandingPage.tsx').then((m) => ({ default: m.LandingPage })));
const OverviewView = lazy(() => import('./components/OverviewView.tsx').then((m) => ({ default: m.OverviewView })));
const MarketFeedView = lazy(() => import('./components/MarketFeedView.tsx').then((m) => ({ default: m.MarketFeedView })));
const ReportsView = lazy(() => import('./components/ReportsView.tsx').then((m) => ({ default: m.ReportsView })));
const RunCheckView = lazy(() => import('./components/RunCheckView.tsx').then((m) => ({ default: m.RunCheckView })));
const CoverageView = lazy(() => import('./components/CoverageView.tsx').then((m) => ({ default: m.CoverageView })));
const WorkspaceShell = lazy(() => import('./components/WorkspaceShell.tsx').then((m) => ({ default: m.WorkspaceShell })));

const THEME_STORAGE_KEY = 'ledgerguard_theme_v1';

function readInitialAutostart(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('autostart') === '1';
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
  const [clearReportsOnSignOut, setClearReportsOnSignOut] = useState<boolean>(() =>
    readClearOnSignOutPreference()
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
  const [healthError, setHealthError] = useState<string | null>(null);
  const [runnerPrefill, setRunnerPrefill] = useState<QaRunnerPrefill | null>(null);
  const [ruleSearchTrigger, setRuleSearchTrigger] = useState<RuleSearchTrigger | null>(null);
  const [storageNotice, setStorageNotice] = useState<string | null>(() =>
    initialStorageState.quarantinedCount > 0
      ? `Quarantined ${initialStorageState.quarantinedCount} corrupt saved report(s) from browser storage.`
      : null
  );
  const marketRequestController = useRef<AbortController | null>(null);
  const healthControllerRef = useRef<AbortController | null>(null);
  const healthCheckStartedRef = useRef(false);
  const hasUserMutatedReportsRef = useRef(false);
  const isSigningOutRef = useRef(false);

  useEffect(
    () => () => {
      const controller = marketRequestController.current;
      marketRequestController.current = null;
      controller?.abort('unmounted');

      const healthController = healthControllerRef.current;
      healthControllerRef.current = null;
      healthController?.abort('unmounted');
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
    if (!hasUserMutatedReportsRef.current && initialStorageState.quarantinedCount > 0) {
      return;
    }
    try {
      const result = writeStoredCustomReports(customReports);
      if (result.notice) {
        setStorageNotice(result.notice);
      } else if (hasUserMutatedReportsRef.current) {
        setStorageNotice(null);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Browser storage failed.';
      setStorageNotice(`Reports could not be fully saved: ${message}`);
    }
  }, [customReports, initialStorageState.quarantinedCount]);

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

  const checkApiHealth = useCallback(async () => {
    setHealthError(null);
    healthControllerRef.current?.abort('superseded');
    const controller = new AbortController();
    healthControllerRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort('timeout'), 5_000);
    try {
      const res = await fetch('/api/health', { signal: controller.signal });
      const data = await readJsonResponse<{ geminiConfigured?: boolean; error?: string }>(res);
      if (healthControllerRef.current !== controller) return;
      if (!res.ok) {
        throw new Error(data.error ?? `Health check returned HTTP ${res.status}.`);
      }
      if (data && typeof data.geminiConfigured === 'boolean') {
        setGeminiConfigured(data.geminiConfigured);
      }
    } catch (error: unknown) {
      if (healthControllerRef.current !== controller) return;
      healthCheckStartedRef.current = false;
      const message = controller.signal.aborted
        ? controller.signal.reason === 'timeout'
          ? 'Health check request timed out.'
          : 'Health check request was cancelled.'
        : error instanceof Error
          ? error.message
          : 'Unable to reach health endpoint.';
      setHealthError(message);
      console.warn('Health check failed:', message);
    } finally {
      window.clearTimeout(timeoutId);
      if (healthControllerRef.current === controller) {
        healthControllerRef.current = null;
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
    if (geminiConfigured === null && !healthError && !healthCheckStartedRef.current) {
      healthCheckStartedRef.current = true;
      void checkApiHealth();
    }
  }, [
    inWorkspace,
    marketSnapshot,
    isLoadingMarket,
    marketError,
    geminiConfigured,
    healthError,
    fetchMarketSnapshot,
    checkApiHealth,
  ]);

  const allReports = useMemo(
    () => [...customReports, ...SAMPLE_REPORTS],
    [customReports]
  );

  useEffect(() => {
    function syncReports(event: StorageEvent) {
      if (event.key === CUSTOM_REPORTS_STORAGE_KEY || event.key === null) {
        const loaded = readStoredCustomReports();
        if (event.key === null && event.newValue === null && loaded.reports.length === 0) {
          setCustomReports([]);
          return;
        }
        if (event.key === CUSTOM_REPORTS_STORAGE_KEY) {
          setCustomReports(loaded.reports);
          return;
        }
        setCustomReports((prev) => mergeReportsById(prev, loaded.reports));
      }
    }
    window.addEventListener('storage', syncReports);
    return () => window.removeEventListener('storage', syncReports);
  }, []);

  function handleToggleClearReportsOnSignOut(nextValue: boolean) {
    setClearReportsOnSignOut(nextValue);
    writeClearOnSignOutPreference(nextValue);
  }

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
    setCustomReports((prev) => mergeReportsById([newReport], prev));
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
    healthControllerRef.current?.abort('signout');
    healthControllerRef.current = null;
    marketRequestController.current?.abort('signout');
    marketRequestController.current = null;
    setMarketSnapshot(null);
    setGeminiConfigured(null);
    setHealthError(null);
    setStorageNotice(null);
    if (clearReportsOnSignOut) {
      setCustomReports([]);
      clearStoredCustomReports();
    }
    await signOut(clearReportsOnSignOut);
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
          clearReportsOnSignOut={clearReportsOnSignOut}
          onToggleClearReportsOnSignOut={handleToggleClearReportsOnSignOut}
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
          {healthError && (
            <div
              className="mb-4 rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200 flex items-center justify-between gap-3"
              role="alert"
            >
              <span>API health status check failed: {healthError}</span>
              <button
                type="button"
                onClick={() => {
                  healthCheckStartedRef.current = true;
                  void checkApiHealth();
                }}
                className="text-xs font-medium underline underline-offset-4 cursor-pointer shrink-0"
              >
                Retry
              </button>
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
