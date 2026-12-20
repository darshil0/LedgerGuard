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
  readRemediationMap,
  readStoredCustomReports,
  REMEDIATION_STORAGE_KEY,
  type BackupImportResult,
  type StoredReportsLoadResult,
  writeClearOnSignOutPreference,
  writeRemediationMap,
  writeStoredCustomReports,
} from './lib/reportStorage.ts';
import { makeRemediationKey } from './lib/qaEngine.ts';
import { SAMPLE_COVERAGE_MODULES, SAMPLE_REPORTS } from './lib/sampleData.ts';
import type {
  LiveCoveragePayload,
  LiveMarketSnapshot,
  QaReport,
  RemediationMap,
  RemediationStatus,
} from './lib/types.ts';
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
  const [remediationMap, setRemediationMap] = useState<RemediationMap>(() => readRemediationMap());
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
  const [liveCoverage, setLiveCoverage] = useState<LiveCoveragePayload | null>(null);
  const [isLoadingCoverage, setIsLoadingCoverage] = useState(false);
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
  const coverageControllerRef = useRef<AbortController | null>(null);
  const coverageFetchStartedRef = useRef(false);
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

      const covController = coverageControllerRef.current;
      coverageControllerRef.current = null;
      covController?.abort('unmounted');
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

  const fetchLiveCoverage = useCallback(async () => {
    setIsLoadingCoverage(true);
    coverageControllerRef.current?.abort('superseded');
    const controller = new AbortController();
    coverageControllerRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort('timeout'), 8_000);
    try {
      const res = await fetch('/api/coverage', { signal: controller.signal });
      const data = await readJsonResponse<LiveCoveragePayload>(res);
      if (coverageControllerRef.current !== controller) return;
      if (res.ok && data && (data.source === 'vitest' || data.source === 'unavailable')) {
        setLiveCoverage(data);
      }
    } catch {
      // Fallback cleanly to illustrative sample coverage modules
    } finally {
      window.clearTimeout(timeoutId);
      if (coverageControllerRef.current === controller) {
        coverageControllerRef.current = null;
        setIsLoadingCoverage(false);
      }
    }
  }, []);

  useEffect(() => {
    if (isSigningOutRef.current) return;
    writeRemediationMap(remediationMap);
  }, [remediationMap]);

  useEffect(() => {
    if (!inWorkspace) return;
    if (!marketSnapshot && !isLoadingMarket && !marketError) {
      void fetchMarketSnapshot(false);
    }
    if (geminiConfigured === null && !healthError && !healthCheckStartedRef.current) {
      healthCheckStartedRef.current = true;
      void checkApiHealth();
    }
    if (!liveCoverage && !coverageFetchStartedRef.current) {
      coverageFetchStartedRef.current = true;
      void fetchLiveCoverage();
    }
  }, [
    inWorkspace,
    marketSnapshot,
    isLoadingMarket,
    marketError,
    geminiConfigured,
    healthError,
    liveCoverage,
    fetchMarketSnapshot,
    checkApiHealth,
    fetchLiveCoverage,
  ]);

  const allReports = useMemo(
    () => [...customReports, ...SAMPLE_REPORTS],
    [customReports]
  );

  const effectiveCoverageSource: 'vitest' | 'sample' =
    liveCoverage?.source === 'vitest' && liveCoverage.modules.length > 0
      ? 'vitest'
      : 'sample';

  const effectiveCoverageModules =
    effectiveCoverageSource === 'vitest' && liveCoverage
      ? liveCoverage.modules
      : SAMPLE_COVERAGE_MODULES;

  useEffect(() => {
    function syncReports(event: StorageEvent) {
      if (event.key === REMEDIATION_STORAGE_KEY) {
        setRemediationMap(readRemediationMap());
        return;
      }
      if (event.key === CUSTOM_REPORTS_STORAGE_KEY || event.key === null) {
        const loaded = readStoredCustomReports();
        if (event.key === null && event.newValue === null && loaded.reports.length === 0) {
          setCustomReports([]);
          setRemediationMap({});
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

  function handleSetRemediation(
    reportId: string,
    assertionId: string,
    status: RemediationStatus,
    note?: string
  ) {
    const key = makeRemediationKey(reportId, assertionId);
    setRemediationMap((prev) => ({
      ...prev,
      [key]: {
        status,
        note: note?.trim() ? note.trim().slice(0, 500) : undefined,
        updatedAt: new Date().toISOString(),
      },
    }));
  }

  function handleRerunReport(report: QaReport) {
    const fallbackSpec = [
      `Re-running baseline audit for ${report.screenName} (${report.category}, ${report.environment}).`,
      report.targetRoute ? `Target route: ${report.targetRoute}` : '',
      `Baseline summary: ${report.summary}`,
      report.assertions.length > 0
        ? `Baseline rules checked: ${report.assertions.map((a) => `${a.ruleCode} (${a.status})`).join(', ')}.`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    setRunnerPrefill({
      screenName: report.screenName,
      category: report.category,
      targetRoute: report.targetRoute ?? '',
      environment: report.environment,
      suites: report.suitesRun.length > 0 ? report.suitesRun : ['precision', 'guardrails', 'compliance'],
      specification: report.specificationSnapshot || fallbackSpec,
      parentReportId: report.id,
    });
    setActiveTab('runner');
  }

  function handleImportBackup(result: Extract<BackupImportResult, { ok: true }>) {
    hasUserMutatedReportsRef.current = true;
    if (result.reports.length > 0) {
      setCustomReports((prev) => mergeReportsById(prev, result.reports));
      setSelectedReportId(result.reports[0].id);
    }
    if (Object.keys(result.remediationMap).length > 0) {
      setRemediationMap((prev) => ({
        ...prev,
        ...result.remediationMap,
      }));
    }
  }

  async function handleSignOut() {
    isSigningOutRef.current = true;
    hasUserMutatedReportsRef.current = false;
    healthCheckStartedRef.current = false;
    coverageFetchStartedRef.current = false;
    healthControllerRef.current?.abort('signout');
    healthControllerRef.current = null;
    marketRequestController.current?.abort('signout');
    marketRequestController.current = null;
    coverageControllerRef.current?.abort('signout');
    coverageControllerRef.current = null;
    setMarketSnapshot(null);
    setLiveCoverage(null);
    setGeminiConfigured(null);
    setHealthError(null);
    setStorageNotice(null);
    if (clearReportsOnSignOut) {
      setCustomReports([]);
      setRemediationMap({});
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
              coverageModules={effectiveCoverageModules}
              coverageSource={effectiveCoverageSource}
              remediationMap={remediationMap}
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
              remediationMap={remediationMap}
              onSetRemediation={handleSetRemediation}
              onRerunReport={handleRerunReport}
              onImportBackup={handleImportBackup}
              onSelectReport={setSelectedReportId}
              onDeleteCustomReport={handleDeleteCustomReport}
              onStartNewCheck={() => setActiveTab('runner')}
            />
          )}

          {activeTab === 'coverage' && (
            <CoverageView
              modules={effectiveCoverageModules}
              source={effectiveCoverageSource}
              generatedAt={liveCoverage?.generatedAt}
              statusMessage={liveCoverage?.message}
              isLoading={isLoadingCoverage}
              onRefresh={() => {
                coverageFetchStartedRef.current = true;
                void fetchLiveCoverage();
              }}
              onFindRuleInReports={handleFindRuleInReports}
            />
          )}
        </WorkspaceShell>
      )}
    </Suspense>
  );
}
