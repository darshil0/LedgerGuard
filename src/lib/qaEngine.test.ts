import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCoverageStats,
  classifyAssertionSeverityTier,
  computeDashboardMetrics,
  computeReportStatus,
  computeSeverityBreakdown,
  filterReports,
  runStaticFinancialChecks,
} from './qaEngine.ts';
import { SAMPLE_COVERAGE_MODULES, SAMPLE_REPORTS } from './sampleData.ts';
import { isValidTargetRoute, validateQaRequest } from './validation.ts';
import type { QaAssertion } from './types.ts';

test('validateQaRequest rejects invalid routes and short specs', () => {
  const res = validateQaRequest({
    screenName: 'AB',
    category: 'Order Execution',
    targetRoute: 'javascript:alert(1)',
    environment: 'Staging',
    specification: 'Too short',
    suites: [],
  });

  assert.equal(res.success, false);
  if (!res.success) {
    assert.ok(res.fieldErrors.screenName);
    assert.ok(res.fieldErrors.targetRoute);
    assert.ok(res.fieldErrors.specification);
    assert.ok(res.fieldErrors.suites);
  }
});

test('isValidTargetRoute blocks unsafe protocols and accepts valid paths/URLs', () => {
  assert.equal(isValidTargetRoute('/trade/orders'), true);
  assert.equal(isValidTargetRoute('https://staging.broker.example/orders'), true);
  assert.equal(isValidTargetRoute(''), true);
  assert.equal(isValidTargetRoute('javascript:void(0)'), false);
  assert.equal(isValidTargetRoute('data:text/html,hi'), false);
  assert.equal(isValidTargetRoute('//evil.example.com'), false);
});

test('validateQaRequest accepts valid payload and deduplicates suites', () => {
  const res = validateQaRequest({
    screenName: 'Options Spread Ticket',
    category: 'Order Execution',
    targetRoute: '/trade/options',
    environment: 'Staging',
    specification:
      'Uses BigInt minor units for strike prices, requires confirm modal and idempotency key.',
    suites: ['precision', 'precision', 'guardrails'],
  });

  assert.equal(res.success, true);
  if (res.success) {
    assert.deepEqual(res.data.suites, ['precision', 'guardrails']);
    assert.equal(res.data.targetRoute, '/trade/options');
  }
});

test('validateQaRequest requires screenshotMimeType when screenshotBase64 is provided', () => {
  const res = validateQaRequest({
    screenName: 'Margin Screen',
    category: 'Margin & Risk',
    environment: 'Staging',
    specification: 'Displays maintenance margin ratio and liquidation warning banner.',
    suites: ['precision'],
    screenshotBase64: 'SGVsbG8=',
  });

  assert.equal(res.success, false);
  if (!res.success) {
    assert.ok(res.fieldErrors.screenshotMimeType);
  }
});

test('runStaticFinancialChecks flags unsafe float arithmetic and missing guardrails', () => {
  const assertions = runStaticFinancialChecks({
    screenName: 'Quick Swap Ticket',
    category: 'Order Execution',
    environment: 'Staging',
    specification: 'Computes order total via parseFloat(qty) * price.toFixed(2) and posts immediately.',
    suites: ['precision', 'guardrails'],
  });

  const precisionCheck = assertions.find((a) => a.ruleCode === 'FIN-PREC-001');
  const guardCheck = assertions.find((a) => a.ruleCode === 'FIN-GRD-002');
  assert.equal(precisionCheck?.status, 'failed');
  assert.equal(guardCheck?.status, 'failed');
});

test('runStaticFinancialChecks passes when safe financial patterns are documented', () => {
  const assertions = runStaticFinancialChecks({
    screenName: 'Treasury Wire Transfer',
    category: 'Ledger & Settlement',
    environment: 'Production',
    specification:
      'Uses BigInt minorUnits for currency math, UUID idempotency key with confirmation modal, explicit fee disclosure, tabular-nums with aria-label status, and min/max balance checks.',
    suites: ['precision', 'guardrails', 'compliance', 'accessibility', 'edge-cases'],
  });

  assert.equal(assertions.length, 5);
  assert.ok(assertions.every((a) => a.status === 'passed'));
});

test('computeReportStatus derives overall status accurately', () => {
  const base: QaAssertion = {
    id: '1',
    ruleCode: 'R-1',
    title: 'Rule',
    suite: 'precision',
    status: 'passed',
    severity: 'medium',
    expected: 'E',
    actual: 'A',
    remediation: 'None',
  };

  assert.equal(computeReportStatus([base]).status, 'passed');
  assert.equal(computeReportStatus([base, { ...base, status: 'warning' }]).status, 'warning');
  assert.equal(
    computeReportStatus([base, { ...base, status: 'warning' }, { ...base, status: 'failed' }])
      .status,
    'failed'
  );
});

test('computeDashboardMetrics and filterReports operate deterministically on sample data', () => {
  const metrics = computeDashboardMetrics(SAMPLE_REPORTS, SAMPLE_COVERAGE_MODULES);
  assert.equal(metrics.totalReports, 4);
  assert.equal(metrics.criticalFailures, 2);
  assert.ok(metrics.overallPassRate > 0 && metrics.overallPassRate <= 100);

  const failedOnly = filterReports(SAMPLE_REPORTS, '', 'failed', 'all');
  assert.equal(failedOnly.length, 1);
  assert.equal(failedOnly[0].id, 'rpt-fx-margin-02');

  const queryMatch = filterReports(SAMPLE_REPORTS, 'ABA 9-digit', 'all', 'all');
  assert.equal(queryMatch.length, 1);
  assert.equal(queryMatch[0].id, 'rpt-ach-ledger-03');

  const covStats = calculateCoverageStats(SAMPLE_COVERAGE_MODULES);
  assert.equal(covStats.totalTests, 123);
  assert.equal(covStats.totalTestsPassing, 119);
  assert.equal(covStats.uncoveredInvariantsCount, 3);
});

test('classifyAssertionSeverityTier maps non-passing assertions into Critical, Warning, and Info', () => {
  assert.equal(classifyAssertionSeverityTier({ status: 'passed', severity: 'critical' }), null);
  assert.equal(classifyAssertionSeverityTier({ status: 'failed', severity: 'critical' }), 'Critical');
  assert.equal(classifyAssertionSeverityTier({ status: 'failed', severity: 'high' }), 'Critical');
  assert.equal(classifyAssertionSeverityTier({ status: 'failed', severity: 'medium' }), 'Warning');
  assert.equal(classifyAssertionSeverityTier({ status: 'failed', severity: 'low' }), 'Info');
  assert.equal(classifyAssertionSeverityTier({ status: 'warning', severity: 'critical' }), 'Critical');
  assert.equal(classifyAssertionSeverityTier({ status: 'warning', severity: 'high' }), 'Warning');
  assert.equal(classifyAssertionSeverityTier({ status: 'warning', severity: 'medium' }), 'Warning');
  assert.equal(classifyAssertionSeverityTier({ status: 'warning', severity: 'low' }), 'Info');
});

test('computeSeverityBreakdown aggregates sample reports accurately across Critical, Warning, and Info', () => {
  const result = computeSeverityBreakdown(SAMPLE_REPORTS, true);
  assert.equal(result.totalIssues, 8);
  assert.equal(result.findings.length, 8);

  const critical = result.tiers.find((t) => t.tier === 'Critical');
  const warning = result.tiers.find((t) => t.tier === 'Warning');
  const info = result.tiers.find((t) => t.tier === 'Info');

  assert.equal(critical?.count, 3);
  assert.equal(critical?.failedCount, 3);
  assert.equal(critical?.warningCount, 0);
  assert.equal(critical?.percentage, 37.5);

  assert.equal(warning?.count, 4);
  assert.equal(warning?.failedCount, 0);
  assert.equal(warning?.warningCount, 4);
  assert.equal(warning?.percentage, 50);

  assert.equal(info?.count, 1);
  assert.equal(info?.failedCount, 0);
  assert.equal(info?.warningCount, 1);
  assert.equal(info?.percentage, 12.5);

  const failedOnly = computeSeverityBreakdown(SAMPLE_REPORTS, false);
  assert.equal(failedOnly.totalIssues, 3);
  assert.equal(failedOnly.tiers.find((t) => t.tier === 'Critical')?.count, 3);
  assert.equal(failedOnly.tiers.find((t) => t.tier === 'Warning')?.count, 0);

  const empty = computeSeverityBreakdown([], true);
  assert.equal(empty.totalIssues, 0);
  assert.ok(empty.tiers.every((t) => t.count === 0 && t.percentage === 0));
});
