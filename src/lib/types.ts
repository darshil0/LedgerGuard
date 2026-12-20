export type ScreenCategory =
  | 'Order Execution'
  | 'Portfolio & PnL'
  | 'Ledger & Settlement'
  | 'Margin & Risk'
  | 'KYC & Compliance';

export type CheckSuiteId =
  | 'precision'
  | 'guardrails'
  | 'compliance'
  | 'accessibility'
  | 'edge-cases';

export type CheckStatus = 'passed' | 'warning' | 'failed';

export type SeverityLevel = 'critical' | 'high' | 'medium' | 'low';

export type EnvironmentType = 'Staging' | 'Production' | 'Sandbox';

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface MarketQuote {
  id: string;
  symbol: string;
  assetClass: 'Crypto' | 'FX' | 'Rates';
  price: number;
  decimals: number;
  unitPrefix?: string;
  unitSuffix?: string;
  change24hPct?: number | null;
  sourceName: string;
  sourceUrl: string;
  asOf: string;
}

export interface MarketFeedSourceStatus {
  id: string;
  name: string;
  status: 'live' | 'unavailable';
  latencyMs: number;
  error?: string;
}

export interface CrossSourceSpread {
  symbol: string;
  primarySource: string;
  primaryPrice: number;
  secondarySource: string;
  secondaryPrice: number;
  spreadBps: number;
}

export type CrossVenueSpread = CrossSourceSpread;

export interface LiveMarketSnapshot {
  fetchedAt: string;
  stale?: boolean;
  staleAgeSeconds?: number;
  quotes: MarketQuote[];
  spreads: CrossSourceSpread[];
  sources: MarketFeedSourceStatus[];
}

export type IntelligenceFocus =
  | 'all'
  | 'order-execution'
  | 'fx-margin'
  | 'treasury-rates';

export interface GeminiIntelligenceBrief {
  generatedAt: string;
  focus: IntelligenceFocus;
  modelUsed: string;
  headline: string;
  marketSummary: string;
  qaWatchlist: Array<{
    title: string;
    domain: ScreenCategory;
    severity: SeverityLevel;
    detail: string;
  }>;
  groundingSources: GroundingSource[];
  searchQueries: string[];
}

export interface QaAssertion {
  id: string;
  ruleCode: string;
  title: string;
  suite: CheckSuiteId;
  status: CheckStatus;
  severity: SeverityLevel;
  expected: string;
  actual: string;
  remediation: string;
  source?: 'static' | 'gemini';
}

export interface RedactionSummary {
  panCount: number;
  ssnCount: number;
  accountCount: number;
  piiCount?: number;
}

export type RemediationStatus = 'open' | 'resolved' | 'accepted_risk';

export interface AssertionRemediation {
  status: RemediationStatus;
  note?: string;
  updatedAt: string;
}

export type RemediationMap = Record<string, AssertionRemediation>;

export interface QaReport {
  id: string;
  screenName: string;
  category: ScreenCategory;
  targetRoute?: string;
  environment: EnvironmentType;
  executedAt: string;
  durationMs: number;
  modelUsed: string;
  status: CheckStatus;
  passCount: number;
  warningCount: number;
  failCount: number;
  summary: string;
  suitesRun: CheckSuiteId[];
  assertions: QaAssertion[];
  source: 'sample' | 'gemini' | 'static' | 'mixed';
  parentReportId?: string;
  specificationSnapshot?: string;
  requestId?: string;
  inputHash?: string;
  promptHash?: string;
  redactionSummary?: RedactionSummary;
  liveMarketFetchedAt?: string;
  marketContextSummary?: string;
  groundingSources?: GroundingSource[];
}

export interface QaAnalysisRequest {
  screenName: string;
  category: ScreenCategory;
  targetRoute?: string;
  environment: EnvironmentType;
  specification: string;
  suites: CheckSuiteId[];
  includeLiveMarketContext?: boolean;
  parentReportId?: string;
  screenshotBase64?: string;
  screenshotMimeType?: 'image/png' | 'image/jpeg' | 'image/webp';
  screenshotRedactionConfirmed?: boolean;
}

export interface CoverageInvariant {
  id: string;
  name: string;
  covered: boolean;
  linkedRule: string;
}

export interface CoverageModule {
  id: string;
  modulePath: string;
  domain: ScreenCategory;
  statementCoverage: number;
  branchCoverage: number;
  functionCoverage?: number;
  lineCoverage?: number;
  invariantCoverage: number;
  testsPassing: number;
  testsTotal: number;
  statementsCovered?: number;
  statementsTotal?: number;
  branchesCovered?: number;
  branchesTotal?: number;
  functionsCovered?: number;
  functionsTotal?: number;
  linesCovered?: number;
  linesTotal?: number;
  lastRunAt: string;
  invariants: CoverageInvariant[];
}

export interface LiveCoveragePayload {
  source: 'vitest' | 'unavailable';
  generatedAt: string | null;
  modules: CoverageModule[];
  message?: string;
}

export interface DashboardMetrics {
  totalReports: number;
  overallPassRate: number;
  criticalFailures: number;
  highFailures: number;
  averageBranchCoverage: number;
  meanDurationMs: number;
  totalAssertions: number;
  passedAssertions: number;
  warningAssertions: number;
  failedAssertions: number;
}

export type FailureSeverityTier = 'Critical' | 'Warning' | 'Info';

export interface SeverityBreakdownItem {
  tier: FailureSeverityTier;
  count: number;
  failedCount: number;
  warningCount: number;
  percentage: number;
}

export interface SeverityFindingItem {
  reportId: string;
  screenName: string;
  category: ScreenCategory;
  assertion: QaAssertion;
  tier: FailureSeverityTier;
}

export interface SeverityBreakdownResult {
  totalIssues: number;
  tiers: SeverityBreakdownItem[];
  findings: SeverityFindingItem[];
}

export interface PresetScenario {
  id: string;
  label: string;
  screenName: string;
  category: ScreenCategory;
  targetRoute: string;
  environment: EnvironmentType;
  suites: CheckSuiteId[];
  specification: string;
}

export interface ReportFilterCriteria {
  query: string;
  status: 'all' | CheckStatus;
  severity: 'all' | SeverityLevel;
  category: 'all' | ScreenCategory;
  suite: 'all' | CheckSuiteId;
}

export interface FilteredReportEntry {
  report: QaReport;
  assertions: QaAssertion[];
  matchedByReportMetadataOnly: boolean;
}

export interface CrossReportAssertionHit {
  report: QaReport;
  assertion: QaAssertion;
}

export type ReportDiffKind = 'regression' | 'fix' | 'added' | 'removed' | 'unchanged';

export interface ReportDiffItem {
  key: string;
  ruleCode: string;
  title: string;
  kind: ReportDiffKind;
  baselineAssertion?: QaAssertion;
  currentAssertion?: QaAssertion;
}

export interface ReportDiffResult {
  baselineId: string;
  currentId: string;
  baselinePassRate: number;
  currentPassRate: number;
  passRateDelta: number;
  criticalDelta: number;
  highDelta: number;
  regressions: ReportDiffItem[];
  fixes: ReportDiffItem[];
  added: ReportDiffItem[];
  removed: ReportDiffItem[];
  unchanged: ReportDiffItem[];
}

export type AuditTimeRange = '7d' | '30d' | 'all';

export interface PassRateTrendPoint {
  reportId: string;
  screenName: string;
  category?: ScreenCategory;
  environment?: EnvironmentType;
  dateIso: string;
  label: string;
  runIndex: number;
  totalAudits: number;
  passRate: number;
  rollingAvg: number;
  previousPassRateDelta: number | null;
  totalAssertions: number;
  passed: number;
  warning: number;
  failed: number;
  openFailures: number;
  resolvedOrAccepted: number;
}


