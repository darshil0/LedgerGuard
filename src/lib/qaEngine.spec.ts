import { describe, expect, it } from 'vitest';
import {
  calculateCoverageStats,
  classifyAssertionSeverityTier,
  computeDashboardMetrics,
  computeReportStatus,
  computeSeverityBreakdown,
  DEFAULT_REPORT_FILTER_CRITERIA,
  filterReports,
  filterReportsWithAssertions,
  flattenFilteredAssertions,
  hasActiveReportFilters,
  runStaticFinancialChecks,
  splitAnalysisClauses,
} from './qaEngine.ts';
import { SAMPLE_COVERAGE_MODULES, SAMPLE_REPORTS } from './sampleData.ts';
import type { CoverageModule, QaAnalysisRequest, QaAssertion, QaReport } from './types.ts';

function makeAssertion(overrides: Partial<QaAssertion> = {}): QaAssertion {
  return {
    id: 'assert-1',
    ruleCode: 'FIN-TEST-001',
    title: 'Sample assertion',
    suite: 'precision',
    status: 'passed',
    severity: 'medium',
    expected: 'Expected invariant',
    actual: 'Actual behavior',
    remediation: 'Fix instructions',
    source: 'static',
    ...overrides,
  };
}

function makeReport(overrides: Partial<QaReport> = {}): QaReport {
  const assertions = overrides.assertions ?? [makeAssertion()];
  const derived = computeReportStatus(assertions);
  return {
    id: 'rpt-test-1',
    screenName: 'Test Order Ticket',
    category: 'Order Execution',
    targetRoute: '/trade/test',
    environment: 'Staging',
    executedAt: '2026-12-15T12:00:00.000Z',
    durationMs: 1200,
    modelUsed: 'gemini-4-hydrogen',
    status: overrides.status ?? derived.status,
    passCount: overrides.passCount ?? derived.passCount,
    warningCount: overrides.warningCount ?? derived.warningCount,
    failCount: overrides.failCount ?? derived.failCount,
    summary: 'Verified order flow and precision invariants.',
    suitesRun: ['precision'],
    assertions,
    source: 'mixed',
    ...overrides,
  };
}

function makeCoverageModule(overrides: Partial<CoverageModule> = {}): CoverageModule {
  return {
    id: 'mod-1',
    modulePath: 'src/finance/sample.ts',
    domain: 'Order Execution',
    statementCoverage: 90,
    branchCoverage: 80,
    invariantCoverage: 100,
    testsPassing: 10,
    testsTotal: 10,
    lastRunAt: '2026-12-15T12:00:00.000Z',
    invariants: [
      { id: 'inv-1', name: 'Tick check', covered: true, linkedRule: 'FIN-PREC-001' },
    ],
    ...overrides,
  };
}

describe('computeReportStatus', () => {
  it('derives passed, warning, and failed statuses with accurate counts', () => {
    expect(computeReportStatus([])).toEqual({
      status: 'passed',
      passCount: 0,
      warningCount: 0,
      failCount: 0,
    });

    expect(
      computeReportStatus([
        makeAssertion({ status: 'passed' }),
        makeAssertion({ status: 'passed' }),
      ])
    ).toEqual({
      status: 'passed',
      passCount: 2,
      warningCount: 0,
      failCount: 0,
    });

    expect(
      computeReportStatus([
        makeAssertion({ status: 'passed' }),
        makeAssertion({ status: 'warning' }),
      ])
    ).toEqual({
      status: 'warning',
      passCount: 1,
      warningCount: 1,
      failCount: 0,
    });

    expect(
      computeReportStatus([
        makeAssertion({ status: 'passed' }),
        makeAssertion({ status: 'warning' }),
        makeAssertion({ status: 'failed' }),
      ])
    ).toEqual({
      status: 'failed',
      passCount: 1,
      warningCount: 1,
      failCount: 1,
    });
  });
});

describe('runStaticFinancialChecks', () => {
  it('returns an empty list when no suites are requested', () => {
    const req: QaAnalysisRequest = {
      screenName: 'Empty Check',
      category: 'Order Execution',
      environment: 'Staging',
      specification: 'Uses BigInt minorUnits for currency arithmetic.',
      suites: [],
    };
    expect(runStaticFinancialChecks(req)).toEqual([]);
  });

  it('flags unsafe floating point patterns and gives precision credit when fixed-point is specified', () => {
    const unsafeFloatSpec: QaAnalysisRequest = {
      screenName: 'FX Spot',
      category: 'Order Execution',
      environment: 'Staging',
      specification: 'Calculates notional using parseFloat(qty) and 0.1 + 0.2 or Number * 1.05.',
      suites: ['precision'],
    };
    const [unsafePrec] = runStaticFinancialChecks(unsafeFloatSpec);
    expect(unsafePrec.ruleCode).toBe('FIN-PREC-001');
    expect(unsafePrec.status).toBe('failed');
    expect(unsafePrec.severity).toBe('critical');

    const safeAlongsideToFixed: QaAnalysisRequest = {
      screenName: 'FX Spot',
      category: 'Order Execution',
      environment: 'Staging',
      specification: 'Computes cents using BigInt integer minorUnits and formats display with toFixed(2).',
      suites: ['precision'],
    };
    const [safePrec] = runStaticFinancialChecks(safeAlongsideToFixed);
    expect(safePrec.status).toBe('passed');
    expect(safePrec.severity).toBe('medium');

    const unspecifiedPrec: QaAnalysisRequest = {
      screenName: 'FX Spot',
      category: 'Order Execution',
      environment: 'Staging',
      specification: 'Renders current buy and sell buttons for active traders.',
      suites: ['precision'],
    };
    const [warnPrec] = runStaticFinancialChecks(unspecifiedPrec);
    expect(warnPrec.status).toBe('warning');
    expect(warnPrec.severity).toBe('medium');
  });

  it('treats explicit negations of safe precision libraries as unverified', () => {
    const req: QaAnalysisRequest = {
      screenName: 'Order Ticket',
      category: 'Order Execution',
      environment: 'Staging',
      specification: 'We do not use Decimal or minor units anywhere; we rely on plain arithmetic.',
      suites: ['precision'],
    };
    const [prec] = runStaticFinancialChecks(req);
    expect(prec.status).toBe('warning');
  });

  it('evaluates guardrails only on transactional categories and handles disabled-while-pending cleanly', () => {
    const transactionalPass: QaAnalysisRequest = {
      screenName: 'Margin Closeout',
      category: 'Margin & Risk',
      environment: 'Production',
      specification: 'Requires confirmation modal; submit button is disabled while pending and debounced.',
      suites: ['guardrails'],
    };
    const [grdPass] = runStaticFinancialChecks(transactionalPass);
    expect(grdPass.ruleCode).toBe('FIN-GRD-002');
    expect(grdPass.status).toBe('passed');
    expect(grdPass.severity).toBe('low');

    const transactionalFail: QaAnalysisRequest = {
      screenName: 'Settlement Transfer',
      category: 'Ledger & Settlement',
      environment: 'Staging',
      specification: 'Executes immediate bank transfer without confirmation modal or idempotency lock.',
      suites: ['guardrails'],
    };
    const [grdFail] = runStaticFinancialChecks(transactionalFail);
    expect(grdFail.status).toBe('failed');
    expect(grdFail.severity).toBe('critical');

    for (const nonTransactional of ['Portfolio & PnL', 'KYC & Compliance'] as const) {
      const result = runStaticFinancialChecks({
        screenName: 'Read-only View',
        category: nonTransactional,
        environment: 'Staging',
        specification: 'Displays balances and regulatory statements.',
        suites: ['guardrails'],
      });
      expect(result).toHaveLength(1);
      expect(result[0].ruleCode).toBe('FIN-GRD-002');
      expect(result[0].status).toBe('passed');
      expect(result[0].actual).toContain('Not applicable');
    }

    const windowNegated = runStaticFinancialChecks({
      screenName: 'FX Order Ticket',
      category: 'Order Execution',
      environment: 'Staging',
      specification: 'Validates inputs without delay using BigInt cents and requires confirmation.',
      suites: ['precision', 'guardrails'],
    });
    expect(windowNegated.find((a) => a.ruleCode === 'FIN-PREC-001')?.status).toBe('passed');
    expect(windowNegated.find((a) => a.ruleCode === 'FIN-GRD-002')?.status).toBe('passed');

    const ambiguousTransactional = runStaticFinancialChecks({
      screenName: 'FX Order Ticket',
      category: 'Order Execution',
      environment: 'Staging',
      specification: 'Displays symbol, quantity input, and current market bid/ask spread.',
      suites: ['guardrails'],
    });
    expect(ambiguousTransactional[0].status).toBe('warning');
    expect(ambiguousTransactional[0].severity).toBe('medium');
  });

  it('checks compliance, accessibility, and edge-cases with clause-scoped negation handling', () => {
    const mixedClauses: QaAnalysisRequest = {
      screenName: 'Order Ticket',
      category: 'Order Execution',
      environment: 'Staging',
      specification:
        'No fees disclosed! Uses BigInt integer cents. Uses tabular-nums and WCAG contrast labels. Missing stale quote timeout handling.',
      suites: ['precision', 'compliance', 'accessibility', 'edge-cases'],
    };

    const checks = runStaticFinancialChecks(mixedClauses);
    expect(checks.find((c) => c.ruleCode === 'FIN-PREC-001')?.status).toBe('passed');
    expect(checks.find((c) => c.ruleCode === 'FIN-CMP-003')?.status).toBe('warning');
    expect(checks.find((c) => c.ruleCode === 'FIN-A11Y-004')?.status).toBe('passed');
    expect(checks.find((c) => c.ruleCode === 'FIN-EDGE-005')?.status).toBe('warning');

    const allWarn: QaAnalysisRequest = {
      screenName: 'Bare Screen',
      category: 'Portfolio & PnL',
      environment: 'Sandbox',
      specification: 'Displays user holdings in a basic card layout.',
      suites: ['compliance', 'accessibility', 'edge-cases'],
    };
    const warnChecks = runStaticFinancialChecks(allWarn);
    expect(warnChecks).toHaveLength(3);
    expect(warnChecks.every((c) => c.status === 'warning')).toBe(true);

    const suffixNegated: QaAnalysisRequest = {
      screenName: 'Order Ticket',
      category: 'Order Execution',
      environment: 'Staging',
      specification: 'Confirmation modal is missing. Confirmation modal is disabled.',
      suites: ['guardrails'],
    };
    const [suffixGuard] = runStaticFinancialChecks(suffixNegated);
    expect(suffixGuard.ruleCode).toBe('FIN-GRD-002');
    expect(suffixGuard.status).toBe('failed');
  });

  it('scopes negation per clause across contrast pivots, compound lists, and double negations', () => {
    expect(
      splitAnalysisClauses(
        'No confirmation modal, idempotency key, or double-submit lock is implemented. Confirmation modal is missing, but idempotency lock is enforced.'
      )
    ).toEqual([
      'No confirmation modal, idempotency key, or double-submit lock is implemented',
      'Confirmation modal is missing,',
      'idempotency lock is enforced',
    ]);

    // Negated lists across commas and disjunctions must not false-pass
    const negatedListChecks = runStaticFinancialChecks({
      screenName: 'Order Ticket',
      category: 'Order Execution',
      environment: 'Staging',
      specification:
        'We do not use Decimal, BigNumber, or integer minor units. No confirmation modal, idempotency key, or double-submit lock is implemented.',
      suites: ['precision', 'guardrails'],
    });
    expect(negatedListChecks.find((c) => c.ruleCode === 'FIN-PREC-001')?.status).toBe('warning');
    expect(negatedListChecks.find((c) => c.ruleCode === 'FIN-GRD-002')?.status).toBe('failed');

    // Negated unsafe float mentions do not false-fail; contrast pivots restore positive clause
    const contrastChecks = runStaticFinancialChecks({
      screenName: 'Order Ticket',
      category: 'Order Execution',
      environment: 'Staging',
      specification:
        'Never use parseFloat or toFixed(); we do not use Decimal, but we enforce BigInt integer cents. Confirmation modal and idempotency key are missing.',
      suites: ['precision', 'guardrails'],
    });
    expect(contrastChecks.find((c) => c.ruleCode === 'FIN-PREC-001')?.status).toBe('passed');
    expect(contrastChecks.find((c) => c.ruleCode === 'FIN-GRD-002')?.status).toBe('failed');

    const independentClauseChecks = runStaticFinancialChecks({
      screenName: 'Order Ticket',
      category: 'Order Execution',
      environment: 'Staging',
      specification:
        'There is no idempotency key and confirmation modal is required. Fees displayed and confirmation modal is not missing.',
      suites: ['guardrails', 'compliance'],
    });
    expect(independentClauseChecks.find((c) => c.ruleCode === 'FIN-GRD-002')?.status).toBe('passed');
    expect(independentClauseChecks.find((c) => c.ruleCode === 'FIN-CMP-003')?.status).toBe('passed');

    const splitComplianceGuard = runStaticFinancialChecks({
      screenName: 'Order Ticket',
      category: 'Order Execution',
      environment: 'Staging',
      specification: 'Fees displayed and confirmation modal is missing.',
      suites: ['compliance', 'guardrails'],
    });
    expect(splitComplianceGuard.find((c) => c.ruleCode === 'FIN-CMP-003')?.status).toBe('passed');
    expect(splitComplianceGuard.find((c) => c.ruleCode === 'FIN-GRD-002')?.status).toBe('failed');
  });
});

describe('computeDashboardMetrics', () => {
  it('returns zeroes when reports and coverage modules are empty', () => {
    expect(computeDashboardMetrics([], [])).toEqual({
      totalReports: 0,
      overallPassRate: 0,
      criticalFailures: 0,
      highFailures: 0,
      averageBranchCoverage: 0,
      meanDurationMs: 0,
      totalAssertions: 0,
      passedAssertions: 0,
      warningAssertions: 0,
      failedAssertions: 0,
    });
  });

  it('aggregates pass rate, critical/high failures, duration, and branch coverage accurately', () => {
    const reports = [
      makeReport({
        id: 'r1',
        durationMs: 1000,
        assertions: [
          makeAssertion({ status: 'passed', severity: 'low' }),
          makeAssertion({ status: 'failed', severity: 'critical' }),
          makeAssertion({ status: 'failed', severity: 'high' }),
        ],
      }),
      makeReport({
        id: 'r2',
        durationMs: 2000,
        assertions: [
          makeAssertion({ status: 'warning', severity: 'critical' }),
          makeAssertion({ status: 'failed', severity: 'medium' }),
          makeAssertion({ status: 'passed', severity: 'high' }),
        ],
      }),
    ];
    const modules = [
      makeCoverageModule({ branchCoverage: 82.4 }),
      makeCoverageModule({ id: 'mod-2', branchCoverage: 91.2 }),
    ];

    const metrics = computeDashboardMetrics(reports, modules);
    expect(metrics).toEqual({
      totalReports: 2,
      overallPassRate: 33.3,
      criticalFailures: 1,
      highFailures: 1,
      averageBranchCoverage: 86.8,
      meanDurationMs: 1500,
      totalAssertions: 6,
      passedAssertions: 2,
      warningAssertions: 1,
      failedAssertions: 3,
    });
  });
});

describe('filterReports', () => {
  it('filters by status, category, and tokenized metadata or assertion fields', () => {
    const rNoRoute = makeReport({
      id: 'no-route',
      screenName: 'Portfolio Summary',
      category: 'Portfolio & PnL',
      targetRoute: undefined,
      environment: 'Production',
      summary: 'All PnL totals match ledger.',
      assertions: [
        makeAssertion({
          ruleCode: 'FIN-PNL-010',
          title: 'Unrealized PnL sign',
          expected: 'Negative values prefixed with minus',
          actual: 'Matched',
          remediation: 'None',
          status: 'passed',
        }),
      ],
    });
    const combined = [...SAMPLE_REPORTS, rNoRoute];

    expect(filterReports(combined, '   ', 'all', 'all')).toHaveLength(combined.length);
    expect(filterReports(combined, '', 'failed', 'all').map((r) => r.id)).toEqual([
      'rpt-fx-margin-02',
    ]);
    expect(filterReports(combined, '', 'all', 'Portfolio & PnL').map((r) => r.id)).toEqual([
      'rpt-opt-pnl-04',
      'no-route',
    ]);
    expect(filterReports(combined, 'Production FIN-PNL-010', 'all', 'all').map((r) => r.id)).toEqual([
      'no-route',
    ]);
    expect(filterReports(combined, '/margin/fx', 'all', 'Margin & Risk').length).toBeGreaterThanOrEqual(0);
  });
});

describe('calculateCoverageStats', () => {
  it('returns neutral zeroes and null raw averages for an empty module list', () => {
    expect(calculateCoverageStats([])).toEqual({
      avgStatements: 0,
      avgBranches: 0,
      avgStatementsRaw: null,
      avgBranchesRaw: null,
      avgInvariants: 0,
      totalTestsPassing: 0,
      totalTests: 0,
      uncoveredInvariantsCount: 0,
      totalInvariantsCount: 0,
    });
  });

  it('computes unweighted defaults and null raw fields when raw denominators are missing or zero', () => {
    const partialModules = [
      makeCoverageModule({
        statementCoverage: 90,
        branchCoverage: 80,
        testsPassing: 10,
        testsTotal: 12,
        statementsCovered: 90,
        statementsTotal: 100,
        invariants: [],
      }),
      makeCoverageModule({
        id: 'mod-2',
        statementCoverage: 80,
        branchCoverage: 70,
        testsPassing: 8,
        testsTotal: 8,
        statementsCovered: 0,
        statementsTotal: 0,
        invariants: [],
      }),
    ];

    expect(calculateCoverageStats(partialModules)).toEqual({
      avgStatements: 85,
      avgBranches: 75,
      avgStatementsRaw: null,
      avgBranchesRaw: null,
      avgInvariants: 0,
      totalTestsPassing: 18,
      totalTests: 20,
      uncoveredInvariantsCount: 0,
      totalInvariantsCount: 0,
    });
  });

  it('computes weighted raw statement, branch, and invariant coverage when raw totals are provided', () => {
    const modules = [
      makeCoverageModule({
        statementCoverage: 90,
        branchCoverage: 80,
        statementsCovered: 90,
        statementsTotal: 100,
        branchesCovered: 40,
        branchesTotal: 50,
        testsPassing: 19,
        testsTotal: 20,
        invariants: [
          { id: '1', name: 'Inv 1', covered: true, linkedRule: 'R-1' },
          { id: '2', name: 'Inv 2', covered: false, linkedRule: 'R-2' },
        ],
      }),
      makeCoverageModule({
        id: 'mod-2',
        statementCoverage: 50,
        branchCoverage: 50,
        statementsCovered: 150,
        statementsTotal: 300,
        branchesCovered: 100,
        branchesTotal: 200,
        testsPassing: 25,
        testsTotal: 30,
        invariants: [
          { id: '3', name: 'Inv 3', covered: true, linkedRule: 'R-3' },
          { id: '4', name: 'Inv 4', covered: true, linkedRule: 'R-4' },
          { id: '5', name: 'Inv 5', covered: true, linkedRule: 'R-5' },
        ],
      }),
    ];

    expect(calculateCoverageStats(modules)).toEqual({
      avgStatements: 70,
      avgBranches: 65,
      avgStatementsRaw: 60, // (90 + 150) / (100 + 300) = 240 / 400 = 60%
      avgBranchesRaw: 56, // (40 + 100) / (50 + 200) = 140 / 250 = 56%
      avgInvariants: 80, // 4 / 5 = 80%
      totalTestsPassing: 44,
      totalTests: 50,
      uncoveredInvariantsCount: 1,
      totalInvariantsCount: 5,
    });
  });
});

describe('classifyAssertionSeverityTier and computeSeverityBreakdown', () => {
  it('maps every status and severity combination to the expected tier', () => {
    expect(classifyAssertionSeverityTier({ status: 'passed', severity: 'critical' })).toBeNull();
    expect(classifyAssertionSeverityTier({ status: 'failed', severity: 'critical' })).toBe('Critical');
    expect(classifyAssertionSeverityTier({ status: 'failed', severity: 'high' })).toBe('Critical');
    expect(classifyAssertionSeverityTier({ status: 'failed', severity: 'medium' })).toBe('Warning');
    expect(classifyAssertionSeverityTier({ status: 'failed', severity: 'low' })).toBe('Info');
    expect(classifyAssertionSeverityTier({ status: 'warning', severity: 'critical' })).toBe('Warning');
    expect(classifyAssertionSeverityTier({ status: 'warning', severity: 'high' })).toBe('Warning');
    expect(classifyAssertionSeverityTier({ status: 'warning', severity: 'medium' })).toBe('Warning');
    expect(classifyAssertionSeverityTier({ status: 'warning', severity: 'low' })).toBe('Info');
  });

  it('aggregates, filters warnings, calculates percentages, and sorts findings deterministically', () => {
    const reports = [
      makeReport({
        id: 'rpt-1',
        assertions: [
          makeAssertion({ id: 'a1', ruleCode: 'R-003', status: 'warning', severity: 'medium' }),
          makeAssertion({ id: 'a2', ruleCode: 'R-002', status: 'failed', severity: 'medium' }),
          makeAssertion({ id: 'a3b', ruleCode: 'R-001B', status: 'failed', severity: 'critical' }),
          makeAssertion({ id: 'a3', ruleCode: 'R-001', status: 'failed', severity: 'high' }),
          makeAssertion({ id: 'a4', ruleCode: 'R-004', status: 'failed', severity: 'low' }),
          makeAssertion({ id: 'a5', ruleCode: 'R-005', status: 'passed', severity: 'critical' }),
        ],
      }),
    ];

    const withWarnings = computeSeverityBreakdown(reports, true);
    expect(withWarnings.totalIssues).toBe(5);
    expect(withWarnings.tiers).toEqual([
      { tier: 'Critical', count: 2, failedCount: 2, warningCount: 0, percentage: 40 },
      { tier: 'Warning', count: 2, failedCount: 1, warningCount: 1, percentage: 40 },
      { tier: 'Info', count: 1, failedCount: 1, warningCount: 0, percentage: 20 },
    ]);
    expect(withWarnings.findings.map((f) => f.assertion.ruleCode)).toEqual([
      'R-001',
      'R-001B',
      'R-002',
      'R-003',
      'R-004',
    ]);

    const withoutWarnings = computeSeverityBreakdown(reports, false);
    expect(withoutWarnings.totalIssues).toBe(4);
    expect(withoutWarnings.findings.every((f) => f.assertion.status === 'failed')).toBe(true);

    const empty = computeSeverityBreakdown([], true);
    expect(empty.totalIssues).toBe(0);
    expect(empty.tiers.every((t) => t.count === 0 && t.percentage === 0)).toBe(true);
  });
});

describe('hasActiveReportFilters, filterReportsWithAssertions, and flattenFilteredAssertions', () => {
  it('detects default vs active criteria across every filter field', () => {
    expect(hasActiveReportFilters(DEFAULT_REPORT_FILTER_CRITERIA)).toBe(false);
    expect(hasActiveReportFilters({ ...DEFAULT_REPORT_FILTER_CRITERIA, query: '  ' })).toBe(false);
    expect(hasActiveReportFilters({ ...DEFAULT_REPORT_FILTER_CRITERIA, query: 'FIN' })).toBe(true);
    expect(hasActiveReportFilters({ ...DEFAULT_REPORT_FILTER_CRITERIA, status: 'failed' })).toBe(true);
    expect(hasActiveReportFilters({ ...DEFAULT_REPORT_FILTER_CRITERIA, severity: 'high' })).toBe(true);
    expect(
      hasActiveReportFilters({ ...DEFAULT_REPORT_FILTER_CRITERIA, category: 'Margin & Risk' })
    ).toBe(true);
    expect(hasActiveReportFilters({ ...DEFAULT_REPORT_FILTER_CRITERIA, suite: 'precision' })).toBe(
      true
    );
  });

  it('filters by category, structured criteria, metadata, summary, and assertion text', () => {
    const emptyAssertionsReport = makeReport({
      id: 'empty-assertions',
      screenName: 'Audit Placeholder',
      category: 'KYC & Compliance',
      targetRoute: undefined,
      summary: 'Unique summary marker omega-99',
      assertions: [],
    });
    const routeReport = makeReport({
      id: 'route-report',
      screenName: 'Margin Console',
      category: 'Margin & Risk',
      targetRoute: '/risk/liquidation-desk',
      summary: 'Monitors maintenance margin ratios.',
      assertions: [
        makeAssertion({
          id: 'm1',
          ruleCode: 'FIN-PREC-901',
          suite: 'precision',
          status: 'failed',
          severity: 'high',
          title: 'Pip precision mismatch',
        }),
        makeAssertion({
          id: 'm2',
          ruleCode: 'FIN-CMP-902',
          suite: 'compliance',
          status: 'warning',
          severity: 'low',
          title: 'Margin call banner delay',
        }),
      ],
    });

    const reports = [...SAMPLE_REPORTS, emptyAssertionsReport, routeReport];

    // No query returns all assertions matching structural filters
    const marginPrecision = filterReportsWithAssertions(reports, {
      ...DEFAULT_REPORT_FILTER_CRITERIA,
      category: 'Margin & Risk',
      suite: 'precision',
      status: 'failed',
      severity: 'high',
    });
    expect(marginPrecision.map((e) => e.report.id)).toEqual(['route-report']);
    expect(marginPrecision[0].assertions.map((a) => a.ruleCode)).toEqual(['FIN-PREC-901']);

    // Route query matches metadata only
    const byRoute = filterReportsWithAssertions(reports, {
      ...DEFAULT_REPORT_FILTER_CRITERIA,
      query: '/risk/liquidation-desk',
    });
    expect(byRoute).toHaveLength(1);
    expect(byRoute[0].matchedByReportMetadataOnly).toBe(true);
    expect(byRoute[0].assertions).toHaveLength(2);

    // Summary-only match works including when report has zero assertions
    const bySummary = filterReportsWithAssertions(reports, {
      ...DEFAULT_REPORT_FILTER_CRITERIA,
      query: 'omega-99',
    });
    expect(bySummary).toHaveLength(1);
    expect(bySummary[0].report.id).toBe('empty-assertions');
    expect(bySummary[0].matchedByReportMetadataOnly).toBe(true);

    // Query matching metadata AND one of its assertions clears matchedByReportMetadataOnly
    const metadataAndAssertion = filterReportsWithAssertions([routeReport], {
      ...DEFAULT_REPORT_FILTER_CRITERIA,
      query: 'Margin',
    });
    expect(metadataAndAssertion).toHaveLength(1);
    expect(metadataAndAssertion[0].assertions).toHaveLength(2);
    expect(metadataAndAssertion[0].matchedByReportMetadataOnly).toBe(false);

    // Query matching only an assertion field narrows to matchingAssertions
    const assertionOnly = filterReportsWithAssertions([routeReport], {
      ...DEFAULT_REPORT_FILTER_CRITERIA,
      query: 'Pip FIN-PREC-901',
    });
    expect(assertionOnly).toHaveLength(1);
    expect(assertionOnly[0].assertions).toHaveLength(1);
    expect(assertionOnly[0].assertions[0].ruleCode).toBe('FIN-PREC-901');
    expect(assertionOnly[0].matchedByReportMetadataOnly).toBe(false);

    // Query matching metadata when report has zero assertions returns it cleanly
    const zeroAssertionsMetadataMatch = filterReportsWithAssertions([emptyAssertionsReport], {
      ...DEFAULT_REPORT_FILTER_CRITERIA,
      query: 'Placeholder',
    });
    expect(zeroAssertionsMetadataMatch).toHaveLength(1);
    expect(zeroAssertionsMetadataMatch[0].matchedByReportMetadataOnly).toBe(true);
  });

  it('flattens and sorts hits by status priority, severity priority, then ruleCode', () => {
    const entries = filterReportsWithAssertions(
      [
        makeReport({
          id: 'sort-test',
          assertions: [
            makeAssertion({ id: '1', ruleCode: 'B-PASS', status: 'passed', severity: 'critical' }),
            makeAssertion({ id: '2', ruleCode: 'B-WARN', status: 'warning', severity: 'medium' }),
            makeAssertion({ id: '3', ruleCode: 'A-WARN', status: 'warning', severity: 'medium' }),
            makeAssertion({ id: '4', ruleCode: 'C-FAIL', status: 'failed', severity: 'high' }),
            makeAssertion({ id: '5', ruleCode: 'A-FAIL', status: 'failed', severity: 'critical' }),
          ],
        }),
      ],
      DEFAULT_REPORT_FILTER_CRITERIA
    );

    const hits = flattenFilteredAssertions(entries);
    expect(hits.map((h) => h.assertion.ruleCode)).toEqual([
      'A-FAIL',
      'C-FAIL',
      'A-WARN',
      'B-WARN',
      'B-PASS',
    ]);
  });
});
