import test from 'node:test';
import assert from 'node:assert/strict';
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
} from './qaEngine.ts';
import { SAMPLE_COVERAGE_MODULES, SAMPLE_REPORTS } from './sampleData.ts';
import {
  hasValidImageMagicBytes,
  intelligenceRequestSchema,
  isValidTargetRoute,
  validateQaRequest,
} from './validation.ts';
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

test('runStaticFinancialChecks ignores negated and variant keyword claims', () => {
  const assertions = runStaticFinancialChecks({
    screenName: 'Order Execution',
    category: 'Order Execution',
    environment: 'Staging',
    specification:
      'There is no fee disclosure, no confirmation dialog, no limit checks, and we do not use Decimal or idempotency keys.',
    suites: ['precision', 'guardrails', 'compliance', 'edge-cases'],
  });

  assert.equal(assertions.find((a) => a.ruleCode === 'FIN-PREC-001')?.status, 'warning');
  assert.equal(assertions.find((a) => a.ruleCode === 'FIN-GRD-002')?.status, 'failed');
  assert.equal(assertions.find((a) => a.ruleCode === 'FIN-CMP-003')?.status, 'warning');
  assert.equal(assertions.find((a) => a.ruleCode === 'FIN-EDGE-005')?.status, 'warning');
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
  assert.equal(classifyAssertionSeverityTier({ status: 'warning', severity: 'critical' }), 'Warning');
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

test('filterReportsWithAssertions searches by rule code, screen name, severity, status, and suite', () => {
  assert.equal(hasActiveReportFilters(DEFAULT_REPORT_FILTER_CRITERIA), false);

  // Rule code search narrows both reports and matching assertions
  const byRuleCode = filterReportsWithAssertions(SAMPLE_REPORTS, {
    ...DEFAULT_REPORT_FILTER_CRITERIA,
    query: 'FIN-PREC-101',
  });
  assert.equal(byRuleCode.length, 1);
  assert.equal(byRuleCode[0].report.id, 'rpt-fx-margin-02');
  assert.equal(byRuleCode[0].assertions.length, 1);
  assert.equal(byRuleCode[0].assertions[0].ruleCode, 'FIN-PREC-101');
  assert.equal(byRuleCode[0].matchedByReportMetadataOnly, false);

  // Screen name search preserves screen assertions while applying structured filters
  const byScreenName = filterReportsWithAssertions(SAMPLE_REPORTS, {
    ...DEFAULT_REPORT_FILTER_CRITERIA,
    query: 'Equities Limit',
  });
  assert.equal(byScreenName.length, 1);
  assert.equal(byScreenName[0].report.id, 'rpt-eq-order-01');
  assert.equal(byScreenName[0].assertions.length, 7);

  const byScreenNameMetadataOnly = filterReportsWithAssertions(SAMPLE_REPORTS, {
    ...DEFAULT_REPORT_FILTER_CRITERIA,
    query: 'Treasury ACH',
  });
  assert.equal(byScreenNameMetadataOnly.length, 1);
  assert.equal(byScreenNameMetadataOnly[0].report.id, 'rpt-ach-ledger-03');
  assert.equal(byScreenNameMetadataOnly[0].assertions.length, 6);
  assert.equal(byScreenNameMetadataOnly[0].matchedByReportMetadataOnly, true);

  // Multi-criteria: Failed + Critical
  const failedCritical = filterReportsWithAssertions(SAMPLE_REPORTS, {
    ...DEFAULT_REPORT_FILTER_CRITERIA,
    status: 'failed',
    severity: 'critical',
  });
  assert.equal(failedCritical.length, 1);
  assert.equal(failedCritical[0].report.id, 'rpt-fx-margin-02');
  assert.deepEqual(
    failedCritical[0].assertions.map((a) => a.ruleCode),
    ['FIN-PREC-101', 'FIN-GRD-102']
  );

  // Multi-criteria: Warning + Medium across multiple reports
  const warningMedium = filterReportsWithAssertions(SAMPLE_REPORTS, {
    ...DEFAULT_REPORT_FILTER_CRITERIA,
    status: 'warning',
    severity: 'medium',
  });
  assert.equal(warningMedium.length, 2);
  const flattened = flattenFilteredAssertions(warningMedium);
  assert.equal(flattened.length, 3);
  assert.deepEqual(
    flattened.map((hit) => hit.assertion.ruleCode),
    ['FIN-A11Y-302', 'FIN-CMP-003', 'FIN-EDGE-303']
  );

  // Suite + category combination
  const complianceInExecution = filterReportsWithAssertions(SAMPLE_REPORTS, {
    ...DEFAULT_REPORT_FILTER_CRITERIA,
    category: 'Order Execution',
    suite: 'compliance',
  });
  assert.equal(complianceInExecution.length, 1);
  assert.equal(complianceInExecution[0].assertions[0].ruleCode, 'FIN-CMP-003');

  // Unmatched query returns empty list
  const unmatched = filterReportsWithAssertions(SAMPLE_REPORTS, {
    ...DEFAULT_REPORT_FILTER_CRITERIA,
    query: 'NONEXISTENT-RULE-999',
  });
  assert.equal(unmatched.length, 0);
});

test('hasValidImageMagicBytes and validateQaRequest reject spoofed image payloads and credentialed routes', () => {
  const validPngBase64 = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  ]).toString('base64');
  const validJpegBase64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString('base64');
  const validWebpBase64 = Buffer.from('RIFF\x24\x00\x00\x00WEBP', 'binary').toString('base64');
  const spoofedSvgBase64 = Buffer.from('<svg onload="alert(1)"></svg>', 'utf8').toString('base64');

  assert.equal(hasValidImageMagicBytes(validPngBase64, 'image/png'), true);
  assert.equal(hasValidImageMagicBytes(validJpegBase64, 'image/jpeg'), true);
  assert.equal(hasValidImageMagicBytes(validWebpBase64, 'image/webp'), true);
  assert.equal(hasValidImageMagicBytes(spoofedSvgBase64, 'image/png'), false);
  assert.equal(hasValidImageMagicBytes(validJpegBase64, 'image/png'), false);

  assert.equal(isValidTargetRoute('https://user:secret@staging.broker.example/orders'), false);

  const spoofedReq = validateQaRequest({
    screenName: 'Margin Screen',
    category: 'Margin & Risk',
    environment: 'Staging',
    targetRoute: 'https://user:pass@broker.example/margin',
    specification: 'Displays maintenance margin ratio and liquidation warning banner.',
    suites: ['precision'],
    screenshotBase64: spoofedSvgBase64,
    screenshotMimeType: 'image/png',
  });
  assert.equal(spoofedReq.success, false);
  if (!spoofedReq.success) {
    assert.ok(spoofedReq.fieldErrors.screenshotBase64);
    assert.ok(spoofedReq.fieldErrors.targetRoute);
  }

  const acceptedReq = validateQaRequest({
    screenName: 'Margin Screen',
    category: 'Margin & Risk',
    environment: 'Staging',
    targetRoute: '/margin/monitor',
    specification: 'Displays maintenance margin ratio and liquidation warning banner.',
    suites: ['precision'],
    screenshotBase64: validPngBase64,
    screenshotMimeType: 'image/png',
  });
  assert.equal(acceptedReq.success, true);

  assert.equal(intelligenceRequestSchema.safeParse({ focus: 'fx-margin', refresh: false }).success, true);
  assert.equal(intelligenceRequestSchema.safeParse({ focus: 'fx-margin', extra: 'bad' }).success, false);
  assert.equal(intelligenceRequestSchema.safeParse({ focus: 'invalid' }).success, false);
});


