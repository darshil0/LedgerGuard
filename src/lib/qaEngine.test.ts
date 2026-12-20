import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  calculateCoverageStats,
  classifyAssertionSeverityTier,
  computeDashboardMetrics,
  computePassRateTrend,
  computeReportDiff,
  computeReportStatus,
  computeSeverityBreakdown,
  DEFAULT_REPORT_FILTER_CRITERIA,
  filterReports,
  filterReportsByTimeRange,
  filterReportsWithAssertions,
  flattenFilteredAssertions,
  hasActiveReportFilters,
  makeRemediationKey,
  runStaticFinancialChecks,
  summarizeRemediation,
} from './qaEngine.ts';
import { computeSpreadBps, formatQuoteValue, roundHalfEven } from './marketUtils.ts';
import { passesLuhnCheck, redactSensitiveText } from './privacy.ts';
import { SAMPLE_COVERAGE_MODULES, SAMPLE_REPORTS } from './sampleData.ts';
import {
  hasValidImageMagicBytes,
  intelligenceRequestSchema,
  isValidTargetRoute,
  sanitizeText,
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
  assert.equal(isValidTargetRoute('/\\evil.example.com'), false);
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
  assert.equal(precisionCheck?.source, 'static');
});

test('runStaticFinancialChecks passes when safe financial patterns and word variants are documented', () => {
  const assertions = runStaticFinancialChecks({
    screenName: 'Treasury Wire Transfer',
    category: 'Ledger & Settlement',
    environment: 'Production',
    specification:
      'Uses BigInt minorUnits for currency math, idempotency key with confirmation dialog disabled while pending, itemized fees, tabular-nums labels, and min/max limits.',
    suites: ['precision', 'guardrails', 'compliance', 'accessibility', 'edge-cases'],
  });

  assert.equal(assertions.length, 5);
  assert.ok(assertions.every((a) => a.status === 'passed' && a.source === 'static'));
});

test('runStaticFinancialChecks ignores negated claims and omits transactional guardrail on KYC screens', () => {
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

  const kycAssertions = runStaticFinancialChecks({
    screenName: 'Options Suitability Form',
    category: 'KYC & Compliance',
    environment: 'Staging',
    specification: 'Displays risk disclosure terms, WCAG contrast labels, and min equity checks.',
    suites: ['guardrails', 'compliance', 'accessibility', 'edge-cases'],
  });
  const kycGuard = kycAssertions.find((a) => a.ruleCode === 'FIN-GRD-002');
  assert.equal(kycGuard?.status, 'passed');
  assert.ok(kycGuard?.actual.includes('Not applicable'));

  // C1: short-window negation ("without delay using BigInt") does not negate BigInt, and ambiguous missing-mention guardrails warn rather than fail
  const windowNegCheck = runStaticFinancialChecks({
    screenName: 'Order Ticket',
    category: 'Order Execution',
    environment: 'Staging',
    specification: 'Validates quantity without delay using BigInt minorUnits; confirmation modal required.',
    suites: ['precision', 'guardrails'],
  });
  assert.equal(windowNegCheck.find((a) => a.ruleCode === 'FIN-PREC-001')?.status, 'passed');
  assert.equal(windowNegCheck.find((a) => a.ruleCode === 'FIN-GRD-002')?.status, 'passed');

  const ambiguousGuardCheck = runStaticFinancialChecks({
    screenName: 'Limit Order Entry',
    category: 'Order Execution',
    environment: 'Staging',
    specification: 'Renders limit price and quantity fields with live market spread.',
    suites: ['guardrails'],
  });
  assert.equal(ambiguousGuardCheck[0]?.status, 'warning');
  assert.equal(ambiguousGuardCheck[0]?.severity, 'medium');

  const validPhrasing = runStaticFinancialChecks({
    screenName: 'Order Ticket',
    category: 'Order Execution',
    environment: 'Staging',
    specification: 'Submit button is disabled after the first click. Fees displayed, never hidden.',
    suites: ['guardrails', 'compliance'],
  });
  assert.equal(validPhrasing.find((a) => a.ruleCode === 'FIN-GRD-002')?.status, 'passed');
  assert.equal(validPhrasing.find((a) => a.ruleCode === 'FIN-CMP-003')?.status, 'passed');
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

test('computeDashboardMetrics, filterReports, and calculateCoverageStats operate deterministically', () => {
  const metrics = computeDashboardMetrics(SAMPLE_REPORTS, SAMPLE_COVERAGE_MODULES);
  assert.equal(metrics.totalReports, 4);
  assert.equal(metrics.criticalFailures, 2);
  assert.equal(metrics.highFailures, 1);
  assert.ok(metrics.overallPassRate > 0 && metrics.overallPassRate <= 100);

  const failedOnly = filterReports(SAMPLE_REPORTS, '', 'failed', 'all');
  assert.equal(failedOnly.length, 1);
  assert.equal(failedOnly[0].id, 'rpt-fx-margin-02');

  const queryMatch = filterReports(SAMPLE_REPORTS, 'ABA 9-digit', 'all', 'all');
  assert.equal(queryMatch.length, 1);
  assert.equal(queryMatch[0].id, 'rpt-ach-ledger-03');

  // Tokenized multi-word search parity with filterReportsWithAssertions
  const tokenMatch = filterReports(SAMPLE_REPORTS, 'FIN-PREC-101 JPY', 'all', 'all');
  assert.equal(tokenMatch.length, 1);
  assert.equal(tokenMatch[0].id, 'rpt-fx-margin-02');

  const covStats = calculateCoverageStats(SAMPLE_COVERAGE_MODULES);
  assert.equal(covStats.totalTests, 123);
  assert.equal(covStats.totalTestsPassing, 119);
  assert.equal(covStats.uncoveredInvariantsCount, 3);
  assert.equal(covStats.totalInvariantsCount, 15);
  assert.equal(covStats.avgInvariants, 80);
  assert.equal(covStats.avgStatementsRaw, null);
  assert.equal(covStats.avgBranchesRaw, null);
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

  const byRuleCode = filterReportsWithAssertions(SAMPLE_REPORTS, {
    ...DEFAULT_REPORT_FILTER_CRITERIA,
    query: 'FIN-PREC-101',
  });
  assert.equal(byRuleCode.length, 1);
  assert.equal(byRuleCode[0].report.id, 'rpt-fx-margin-02');
  assert.equal(byRuleCode[0].assertions.length, 1);
  assert.equal(byRuleCode[0].assertions[0].ruleCode, 'FIN-PREC-101');
  assert.equal(byRuleCode[0].matchedByReportMetadataOnly, false);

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

  const complianceInExecution = filterReportsWithAssertions(SAMPLE_REPORTS, {
    ...DEFAULT_REPORT_FILTER_CRITERIA,
    category: 'Order Execution',
    suite: 'compliance',
  });
  assert.equal(complianceInExecution.length, 1);
  assert.equal(complianceInExecution[0].assertions[0].ruleCode, 'FIN-CMP-003');

  const unmatched = filterReportsWithAssertions(SAMPLE_REPORTS, {
    ...DEFAULT_REPORT_FILTER_CRITERIA,
    query: 'NONEXISTENT-RULE-999',
  });
  assert.equal(unmatched.length, 0);
});

test('image structure validation rejects truncated, spoofed, and >40MP images while accepting valid headers', () => {
  const truncatedPngBase64 = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  ]).toString('base64');

  const valid1x1PngBase64 = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x02, 0x00, 0x00, 0x00,
  ]).toString('base64');

  const oversized8000x6000PngBase64 = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x1f, 0x40, 0x00, 0x00, 0x17, 0x70,
    0x08, 0x02, 0x00, 0x00, 0x00,
  ]).toString('base64');

  const valid1x1JpegBase64 = Buffer.from([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01,
  ]).toString('base64');

  const valid1x1WebpBase64 = Buffer.concat([
    Buffer.from('RIFF', 'ascii'),
    Buffer.from([0x16, 0x00, 0x00, 0x00]),
    Buffer.from('WEBPVP8X', 'ascii'),
    Buffer.from([0x0a, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]),
  ]).toString('base64');

  const spoofedSvgBase64 = Buffer.from('<svg onload="alert(1)"></svg>', 'utf8').toString('base64');

  assert.equal(hasValidImageMagicBytes(valid1x1PngBase64, 'image/png'), true);
  assert.equal(hasValidImageMagicBytes(valid1x1JpegBase64, 'image/jpeg'), true);
  assert.equal(hasValidImageMagicBytes(valid1x1WebpBase64, 'image/webp'), true);
  assert.equal(hasValidImageMagicBytes(spoofedSvgBase64, 'image/png'), false);
  assert.equal(hasValidImageMagicBytes(valid1x1JpegBase64, 'image/png'), false);

  assert.equal(isValidTargetRoute('https://user:secret@staging.broker.example/orders'), false);
  assert.equal(sanitizeText('Order\u202E\u200BTicket'), 'OrderTicket');
  assert.equal(sanitizeText('نمسته\u200Dभारत 👨‍👩‍👧‍👦'), 'نمسته\u200Dभारत 👨‍👩‍👧‍👦');
  assert.equal(sanitizeText('می\u200Cخواهم سفارش ثبت کنم'), 'می\u200Cخواهم سفارش ثبت کنم');

  const truncatedReq = validateQaRequest({
    screenName: 'Margin Screen',
    category: 'Margin & Risk',
    environment: 'Staging',
    targetRoute: '/margin/monitor',
    specification: 'Displays maintenance margin ratio and liquidation warning banner.',
    suites: ['precision'],
    screenshotBase64: truncatedPngBase64,
    screenshotMimeType: 'image/png',
  });
  assert.equal(truncatedReq.success, false);

  const oversizedReq = validateQaRequest({
    screenName: 'Margin Screen',
    category: 'Margin & Risk',
    environment: 'Staging',
    targetRoute: '/margin/monitor',
    specification: 'Displays maintenance margin ratio and liquidation warning banner.',
    suites: ['precision'],
    screenshotBase64: oversized8000x6000PngBase64,
    screenshotMimeType: 'image/png',
  });
  assert.equal(oversizedReq.success, false);

  // Missing screenshotRedactionConfirmed with valid image must fail (S9d)
  const missingConfirm = validateQaRequest({
    screenName: 'Margin Screen',
    category: 'Margin & Risk',
    environment: 'Staging',
    targetRoute: '/margin/monitor',
    specification: 'Displays maintenance margin ratio and liquidation warning banner.',
    suites: ['precision'],
    screenshotBase64: valid1x1PngBase64,
    screenshotMimeType: 'image/png',
  });
  assert.equal(missingConfirm.success, false);
  if (!missingConfirm.success) {
    assert.ok(missingConfirm.fieldErrors.screenshotRedactionConfirmed);
  }

  const acceptedPng = validateQaRequest({
    screenName: 'Margin Screen',
    category: 'Margin & Risk',
    environment: 'Staging',
    targetRoute: '/margin/monitor',
    specification: 'Displays maintenance margin ratio and liquidation warning banner.',
    suites: ['precision'],
    screenshotBase64: valid1x1PngBase64,
    screenshotMimeType: 'image/png',
    screenshotRedactionConfirmed: true,
  });
  assert.equal(acceptedPng.success, true);

  const acceptedJpeg = validateQaRequest({
    screenName: 'Margin Screen',
    category: 'Margin & Risk',
    environment: 'Staging',
    targetRoute: '/margin/monitor',
    specification: 'Displays maintenance margin ratio and liquidation warning banner.',
    suites: ['precision'],
    screenshotBase64: valid1x1JpegBase64,
    screenshotMimeType: 'image/jpeg',
    screenshotRedactionConfirmed: true,
  });
  assert.equal(acceptedJpeg.success, true);

  // JPEG with >64KB APP1/APP2 EXIF/ICC segments before SOF0 must still succeed
  const appChunkPayload = Buffer.alloc(60_000, 0x41);
  const bigExifJpegBase64 = Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    Buffer.from([0xff, 0xe1, 0xea, 0x62]), // APP1 segLen = 60002 (2 + 60000)
    appChunkPayload,
    Buffer.from([0xff, 0xe2, 0xea, 0x62]), // APP2 segLen = 60002 (total metadata > 120 KB)
    appChunkPayload,
    Buffer.from([0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x10, 0x00, 0x10, 0x01]),
  ]).toString('base64');
  const acceptedBigExifJpeg = validateQaRequest({
    screenName: 'Margin Screen',
    category: 'Margin & Risk',
    environment: 'Staging',
    targetRoute: '/margin/monitor',
    specification: 'Displays maintenance margin ratio and liquidation warning banner.',
    suites: ['precision'],
    screenshotBase64: bigExifJpegBase64,
    screenshotMimeType: 'image/jpeg',
    screenshotRedactionConfirmed: true,
  });
  assert.equal(acceptedBigExifJpeg.success, true);

  const acceptedWebp = validateQaRequest({
    screenName: 'Margin Screen',
    category: 'Margin & Risk',
    environment: 'Staging',
    targetRoute: '/margin/monitor',
    specification: 'Displays maintenance margin ratio and liquidation warning banner.',
    suites: ['precision'],
    screenshotBase64: valid1x1WebpBase64,
    screenshotMimeType: 'image/webp',
    screenshotRedactionConfirmed: true,
  });
  assert.equal(acceptedWebp.success, true);

  // JPEG with >1.05 MB metadata before SOF returns a specific metadata-scan error (C7)
  const hugeMetadata = Buffer.alloc(1_100_000, 0x00);
  const hugeExifJpegBase64 = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x04, 0x00, 0x00]),
    hugeMetadata,
    Buffer.from([0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x10, 0x00, 0x10, 0x01]),
  ]).toString('base64');
  const rejectedHugeExifJpeg = validateQaRequest({
    screenName: 'Margin Screen',
    category: 'Margin & Risk',
    environment: 'Staging',
    targetRoute: '/margin/monitor',
    specification: 'Displays maintenance margin ratio and liquidation warning banner.',
    suites: ['precision'],
    screenshotBase64: hugeExifJpegBase64,
    screenshotMimeType: 'image/jpeg',
    screenshotRedactionConfirmed: true,
  });
  assert.equal(rejectedHugeExifJpeg.success, false);
  if (!rejectedHugeExifJpeg.success) {
    assert.ok(rejectedHugeExifJpeg.fieldErrors.screenshotBase64.includes('1 MB metadata scan limit'));
  }

  assert.equal(intelligenceRequestSchema.safeParse({ focus: 'fx-margin', refresh: false }).success, true);
  assert.equal(intelligenceRequestSchema.safeParse({ focus: 'fx-margin', extra: 'bad' }).success, false);
  assert.equal(intelligenceRequestSchema.safeParse({ focus: 'invalid' }).success, false);
});

test('redactSensitiveText masks PANs, SSNs, emails, and account numbers without corrupting status prose', () => {
  assert.equal(passesLuhnCheck('4532015112830366'), true);
  assert.equal(passesLuhnCheck('4532015112830367'), false);

  const result = redactSensitiveText(
    'Order 100.50 USD with card 4532-0151-1283-0366, SSN 123-45-6789, and Account: CHK98765432.'
  );
  assert.equal(result.counts.panCount, 1);
  assert.equal(result.counts.ssnCount, 1);
  assert.equal(result.counts.accountCount, 1);
  assert.equal(result.counts.total, 3);
  assert.ok(result.redactedText.includes('[REDACTED_PAN]'));
  assert.ok(result.redactedText.includes('[REDACTED_SSN]'));
  assert.ok(result.redactedText.includes('[REDACTED_ACCOUNT]'));
  assert.ok(result.redactedText.includes('100.50 USD'));

  const proseCheck = redactSensitiveText(
    'Account: overdrawn state blocks order; Account is frozen. Routing 021000021 and IBAN DE89370400440532013000. Contact qa@broker.example or 4532.0151.1283.0366, SSN 123 45 6789.'
  );
  assert.ok(proseCheck.redactedText.includes('Account: overdrawn state'));
  assert.ok(proseCheck.redactedText.includes('Account is frozen'));
  assert.ok(!proseCheck.redactedText.includes('021000021'));
  assert.ok(!proseCheck.redactedText.includes('DE89370400440532013000'));
  assert.equal(proseCheck.counts.accountCount, 2);
  assert.ok(proseCheck.redactedText.includes('[REDACTED_EMAIL]'));
  assert.ok(proseCheck.redactedText.includes('[REDACTED_PAN]'));
  assert.ok(proseCheck.redactedText.includes('[REDACTED_SSN]'));

  const extendedPii = redactSensitiveText(
    'Call 555-123-4567 or 555.987.6543; DOB: 1990-05-14; record_date: 2026-12-15; Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload.sig; bare eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload123.signature456; token gho_AbCdEf12345678901234 and glpat-AbCdEf1234567890; unlabelled 123456789 and Account: V2-STATUS Account is 98765432; Card 4532-0151-1283-0366 charged.'
  );
  assert.ok(!extendedPii.redactedText.includes('555-123-4567'));
  assert.ok(!extendedPii.redactedText.includes('555.987.6543'));
  assert.ok(!extendedPii.redactedText.includes('1990-05-14'));
  assert.ok(extendedPii.redactedText.includes('DOB: [REDACTED_DOB]'));
  assert.ok(extendedPii.redactedText.includes('record_date: 2026-12-15'));
  assert.ok(!extendedPii.redactedText.includes('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'));
  assert.ok(extendedPii.redactedText.includes('Bearer [REDACTED_TOKEN]'));
  assert.ok(extendedPii.redactedText.includes('bare [REDACTED_TOKEN]'));
  assert.ok(!extendedPii.redactedText.includes('gho_AbCdEf12345678901234'));
  assert.ok(!extendedPii.redactedText.includes('glpat-AbCdEf1234567890'));
  assert.ok(!extendedPii.redactedText.includes('123456789'));
  assert.ok(extendedPii.redactedText.includes('unlabelled [REDACTED_SSN]'));
  assert.ok(extendedPii.redactedText.includes('Account: V2-STATUS'));
  assert.ok(extendedPii.redactedText.includes('Account is [REDACTED_ACCOUNT]'));
  assert.ok(extendedPii.redactedText.includes('Card [REDACTED_PAN] charged.'));
});

test('roundHalfEven and market formatting use banker rounding', () => {
  assert.equal(roundHalfEven(0.125, 2), 0.12);
  assert.equal(roundHalfEven(0.135, 2), 0.14);
  assert.equal(roundHalfEven(2.5, 0), 2);
  assert.equal(roundHalfEven(3.5, 0), 4);
  assert.equal(
    formatQuoteValue({ price: 1.125, decimals: 2, unitPrefix: '$' }),
    '$1.12'
  );
  assert.equal(computeSpreadBps(100, 100.5), 49.88);
});

test('strict base64 validation, expanded secret redaction, and direct assertion metrics counting', () => {
  const valid1x1PngBase64 = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x02, 0x00, 0x00, 0x00,
  ]).toString('base64');
  const corruptedBase64 = `${valid1x1PngBase64}AB=C`;
  const badBase64Req = validateQaRequest({
    screenName: 'Margin Screen',
    category: 'Margin & Risk',
    environment: 'Staging',
    targetRoute: '/margin/monitor',
    specification: 'Displays maintenance margin ratio and liquidation warning banner.',
    suites: ['precision'],
    screenshotBase64: corruptedBase64,
    screenshotMimeType: 'image/png',
    screenshotRedactionConfirmed: true,
  });
  assert.equal(badBase64Req.success, false);
  if (!badBase64Req.success) {
    assert.ok(badBase64Req.fieldErrors.screenshotBase64);
  }

  const secretRedacted = redactSensitiveText(
    'aws=AKIAIOSFODNN7EXAMPLE pat=github_pat_11ABCDEF0123456789 stripe=sk_live_51AbCdEfGhIjKlMn api_key=my_real_secret_123 password: "hunter2password" password: required secret=true'
  );
  assert.ok(!secretRedacted.redactedText.includes('AKIAIOSFODNN7EXAMPLE'));
  assert.ok(!secretRedacted.redactedText.includes('github_pat_11ABCDEF0123456789'));
  assert.ok(!secretRedacted.redactedText.includes('sk_live_51AbCdEfGhIjKlMn'));
  assert.ok(!secretRedacted.redactedText.includes('my_real_secret_123'));
  assert.ok(!secretRedacted.redactedText.includes('hunter2password'));
  assert.ok(secretRedacted.redactedText.includes('password: required'));
  assert.ok(secretRedacted.redactedText.includes('secret=true'));

  const staleCountReport = {
    ...SAMPLE_REPORTS[0],
    passCount: 99,
    warningCount: 0,
    failCount: 0,
    assertions: SAMPLE_REPORTS[0].assertions.slice(0, 2).map((a, idx) => ({
      ...a,
      status: idx === 0 ? ('passed' as const) : ('failed' as const),
    })),
  };
  const metrics = computeDashboardMetrics([staleCountReport], SAMPLE_COVERAGE_MODULES);
  assert.equal(metrics.totalAssertions, 2);
  assert.equal(metrics.passedAssertions, 1);
  assert.equal(metrics.failedAssertions, 1);
  assert.equal(metrics.overallPassRate, 50);
});

test('makeRemediationKey and summarizeRemediation classify non-passing assertions accurately', () => {
  const key = makeRemediationKey('r1', 'a1');
  assert.equal(key, 'r1::a1');

  const sample = SAMPLE_REPORTS[1]; // rpt-fx-margin-02 has failed + warning assertions
  const nonPassing = sample.assertions.filter((a) => a.status !== 'passed');
  assert.ok(nonPassing.length >= 2);

  const map = {
    [makeRemediationKey(sample.id, nonPassing[0].id)]: {
      status: 'resolved' as const,
      note: 'Patched in v2',
      updatedAt: '2026-04-10T10:00:00.000Z',
    },
    [makeRemediationKey(sample.id, nonPassing[1].id)]: {
      status: 'accepted_risk' as const,
      note: 'Deferred to Q3',
      updatedAt: '2026-04-10T10:00:00.000Z',
    },
  };

  const summary = summarizeRemediation([sample], map);
  assert.equal(summary.resolved, 1);
  assert.equal(summary.acceptedRisk, 1);
  assert.equal(summary.open, nonPassing.length - 2);
});

test('computeReportDiff detects regressions, fixes, additions, removals, unchanged, and duplicate ruleCodes', () => {
  const baseAssertion: QaAssertion = {
    id: 'a-base',
    ruleCode: 'FIN-PREC-001',
    title: 'Primary check',
    suite: 'precision',
    status: 'passed',
    severity: 'critical',
    expected: 'Exact math',
    actual: 'Verified',
    remediation: 'None',
  };

  const baseline = {
    ...SAMPLE_REPORTS[0],
    id: 'base-1',
    assertions: [
      { ...baseAssertion, id: 'b1', ruleCode: 'FIN-PREC-001', title: 'Alpha', status: 'passed' as const },
      { ...baseAssertion, id: 'b2', ruleCode: 'FIN-GRD-002', title: 'Beta', status: 'failed' as const, severity: 'high' as const },
      { ...baseAssertion, id: 'b3', ruleCode: 'FIN-CMP-003', title: 'Gamma', status: 'warning' as const },
      { ...baseAssertion, id: 'b4', ruleCode: 'FIN-EDGE-005', title: 'Removed', status: 'passed' as const },
      // Duplicate ruleCode matched by title
      { ...baseAssertion, id: 'b5', ruleCode: 'FIN-DUP-1', title: 'First Check', status: 'passed' as const },
      { ...baseAssertion, id: 'b6', ruleCode: 'FIN-DUP-1', title: 'Second Check', status: 'failed' as const },
    ],
  };

  const current = {
    ...SAMPLE_REPORTS[0],
    id: 'curr-1',
    assertions: [
      { ...baseAssertion, id: 'c1', ruleCode: 'FIN-PREC-001', title: 'Alpha', status: 'failed' as const, severity: 'critical' as const },
      { ...baseAssertion, id: 'c2', ruleCode: 'FIN-GRD-002', title: 'Beta', status: 'passed' as const, severity: 'high' as const },
      { ...baseAssertion, id: 'c3', ruleCode: 'FIN-CMP-003', title: 'Gamma', status: 'warning' as const },
      { ...baseAssertion, id: 'c4', ruleCode: 'FIN-A11Y-004', title: 'Added', status: 'passed' as const },
      { ...baseAssertion, id: 'c5', ruleCode: 'FIN-DUP-1', title: 'First Check', status: 'passed' as const },
      { ...baseAssertion, id: 'c6', ruleCode: 'FIN-DUP-1', title: 'Second Check', status: 'passed' as const },
    ],
  };

  const diff = computeReportDiff(baseline, current);
  assert.equal(diff.baselineId, 'base-1');
  assert.equal(diff.currentId, 'curr-1');
  assert.equal(diff.regressions.length, 1);
  assert.equal(diff.regressions[0].ruleCode, 'FIN-PREC-001');
  assert.equal(diff.fixes.length, 2);
  assert.equal(diff.added.length, 1);
  assert.equal(diff.added[0].ruleCode, 'FIN-A11Y-004');
  assert.equal(diff.removed.length, 1);
  assert.equal(diff.removed[0].ruleCode, 'FIN-EDGE-005');
  assert.equal(diff.unchanged.length, 2);
  assert.equal(diff.criticalDelta, 0);
  assert.equal(diff.highDelta, -1);
  assert.equal(diff.passRateDelta, 16.7);

  // Empty assertions report yields 0 pass rate without NaN
  const emptyDiff = computeReportDiff({ ...baseline, assertions: [] }, { ...current, assertions: [] });
  assert.equal(emptyDiff.baselinePassRate, 0);
  assert.equal(emptyDiff.currentPassRate, 0);
  assert.equal(emptyDiff.passRateDelta, 0);
});

test('computePassRateTrend sorts chronologically, computes 3-run rolling average, and tracks openFailures', () => {
  const baseAssertion: QaAssertion = {
    id: 'a-1',
    ruleCode: 'R-1',
    title: 'Rule',
    suite: 'precision',
    status: 'passed',
    severity: 'critical',
    expected: 'E',
    actual: 'A',
    remediation: 'N',
  };

  const r1 = {
    ...SAMPLE_REPORTS[0],
    id: 't1',
    executedAt: '2026-04-01T10:00:00.000Z',
    assertions: [
      { ...baseAssertion, id: 't1-a1', status: 'passed' as const },
      { ...baseAssertion, id: 't1-a2', status: 'failed' as const },
    ],
  };
  const r2 = {
    ...SAMPLE_REPORTS[0],
    id: 't2',
    executedAt: '2026-04-02T10:00:00.000Z',
    assertions: [
      { ...baseAssertion, id: 't2-a1', status: 'passed' as const },
      { ...baseAssertion, id: 't2-a2', status: 'warning' as const },
    ],
  };
  const r3 = {
    ...SAMPLE_REPORTS[0],
    id: 't3',
    executedAt: '2026-04-03T10:00:00.000Z',
    assertions: [
      { ...baseAssertion, id: 't3-a1', status: 'passed' as const },
      { ...baseAssertion, id: 't3-a2', status: 'passed' as const },
    ],
  };
  const r4 = {
    ...SAMPLE_REPORTS[0],
    id: 't4',
    executedAt: 'not-a-date',
    assertions: [],
  };

  const trend = computePassRateTrend([r3, r1, r2, r4], {
    [makeRemediationKey('t1', 't1-a2')]: {
      status: 'resolved',
      updatedAt: '2026-04-04T00:00:00.000Z',
    },
  });

  assert.equal(trend.length, 4);
  const byId = new Map(trend.map((p) => [p.reportId, p]));
  assert.equal(byId.get('t1')?.passRate, 50);
  assert.equal(byId.get('t1')?.runIndex, 1);
  assert.equal(byId.get('t1')?.totalAudits, 4);
  assert.equal(byId.get('t1')?.previousPassRateDelta, null);
  assert.equal(byId.get('t1')?.openFailures, 0);
  assert.equal(byId.get('t1')?.resolvedOrAccepted, 1);
  assert.equal(byId.get('t2')?.warning, 1);
  assert.equal(byId.get('t2')?.previousPassRateDelta, 0);
  assert.equal(byId.get('t3')?.passRate, 100);
  assert.equal(byId.get('t3')?.previousPassRateDelta, 50);
  assert.equal(byId.get('t4')?.passRate, 0);
  assert.ok(byId.get('t4')?.label.startsWith('#'));

  // Without remediation, r1 has 1 open failure
  const unremediated = computePassRateTrend([r1, r2, r3]);
  assert.equal(unremediated[0].openFailures, 1);
  assert.equal(unremediated[2].rollingAvg, 66.7);
});

test('filterReportsByTimeRange filters 7d, 30d, and all windows while excluding invalid dates', () => {
  const nowMs = Date.parse('2026-12-20T00:00:00.000Z');
  const recent = { ...SAMPLE_REPORTS[0], id: 'r-2d', executedAt: '2026-12-18T00:00:00.000Z' };
  const exact7d = { ...SAMPLE_REPORTS[0], id: 'r-7d', executedAt: '2026-12-13T00:00:00.000Z' };
  const mid = { ...SAMPLE_REPORTS[0], id: 'r-15d', executedAt: '2026-12-05T00:00:00.000Z' };
  const old = { ...SAMPLE_REPORTS[0], id: 'r-45d', executedAt: '2026-11-05T00:00:00.000Z' };
  const badDate = { ...SAMPLE_REPORTS[0], id: 'r-bad', executedAt: 'invalid-date' };

  const input = [recent, exact7d, mid, old, badDate];
  assert.deepEqual(
    filterReportsByTimeRange(input, '7d', nowMs).map((r) => r.id),
    ['r-2d', 'r-7d']
  );
  assert.deepEqual(
    filterReportsByTimeRange(input, '30d', nowMs).map((r) => r.id),
    ['r-2d', 'r-7d', 'r-15d']
  );
  assert.equal(filterReportsByTimeRange(input, 'all', nowMs).length, 5);
});




