import type {
  AuditTimeRange,
  CheckStatus,
  CoverageModule,
  CrossReportAssertionHit,
  DashboardMetrics,
  FailureSeverityTier,
  FilteredReportEntry,
  PassRateTrendPoint,
  QaAnalysisRequest,
  QaAssertion,
  QaReport,
  RemediationMap,
  ReportDiffItem,
  ReportDiffResult,
  ReportFilterCriteria,
  ScreenCategory,
  SeverityBreakdownItem,
  SeverityBreakdownResult,
  SeverityFindingItem,
  SeverityLevel,
} from './types.ts';

export function computeReportStatus(assertions: QaAssertion[]): {
  status: CheckStatus;
  passCount: number;
  warningCount: number;
  failCount: number;
} {
  let passCount = 0;
  let warningCount = 0;
  let failCount = 0;

  for (const item of assertions) {
    if (item.status === 'passed') passCount += 1;
    else if (item.status === 'warning') warningCount += 1;
    else if (item.status === 'failed') failCount += 1;
  }

  const status: CheckStatus =
    failCount > 0 ? 'failed' : warningCount > 0 ? 'warning' : 'passed';

  return { status, passCount, warningCount, failCount };
}

const NEGATION_PRECEDING_RE =
  /\b(?:no|not|never|without|lacks?|lacking|missing|omits?|omitted|omitting|absent|cannot|can't|don't|doesn't|didn't|isn't|aren't|wasn't|weren't|won't|couldn't|shouldn't|skips?|skipped)\b/i;

const DOUBLE_NEGATION_RE =
  /\b(?:no|not|never|without|don't|doesn't|cannot|can't)\s+(?:hides?|hidden|omits?|omitted|conceals?|skips?|skipped|missing|lacking)\b/i;

const CLAUSE_CONTRAST_SPLIT_RE =
  /\s*\b(?:but|however|yet|whereas|although|though|instead)\b\s*/i;

const CLAUSE_HAS_VERB_OR_NEG_RE =
  /(?:\b(?:is|are|was|were|has|have|had|do|does|did|can|will|should|must|uses?|used|using|requires?|required|requiring|includes?|included|including|displays?|displayed|displaying|renders?|rendered|rendering|shows?|shown|showing|supports?|supported|supporting|enforces?|enforced|enforcing|blocks?|blocked|blocking|prevents?|prevented|preventing|rejects?|rejected|rejecting|provides?|provided|providing|implements?|implemented|implementing|handles?|handled|handling|calculates?|computes?|formats?|validates?|checks?|checked|verified|allows?|disables?|disabled|enables?|enabled|locks?|locked|resets?|avoids?)\b|^\s*(?:no|not|never|without|lacks?|missing|omits?)\b)/i;

const SUFFIX_NEGATION_PHRASE_RE =
  /\b(?:(?:is|are|was|were)\s+(?:missing|omitted|absent|unavailable|skipped|disabled|not\s+(?:implemented|supported|enabled|present|available|shown|displayed|rendered|used|enforced|checked|verified))|(?:is|are|was|were)\s*missing|omitted|absent)\b[\s.]*$/i;

const DISABLED_SAFEGUARD_SUBJECT_RE =
  /\b(?:confirmation|confirm|modal|dialog|idempotency|check|checks|key|keys|validation|guardrail|guardrails|limit|limits|disclosure|disclosures|lock|locks|review|debounce|two-step)\b/i;

export function splitAnalysisClauses(text: string): string[] {
  const clauses: string[] = [];
  const sentences = text.split(/[.;!\n]+/);

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;

    const contrastParts = sentence.split(CLAUSE_CONTRAST_SPLIT_RE);
    for (const rawPart of contrastParts) {
      const part = rawPart.trim();
      if (!part) continue;

      const tokens = part.split(/(\s*,\s*|\s+\band\b\s+)/i);
      let current = tokens[0] ?? '';

      for (let i = 1; i < tokens.length; i += 2) {
        const sep = tokens[i] ?? '';
        const nextSeg = tokens[i + 1] ?? '';
        const nextStartsWithDisjunction = /^\s*(?:or|nor)\b/i.test(nextSeg);
        const nextStartsWithNegation =
          /^\s*(?:no|not|never|without|lacks?|missing)\b/i.test(nextSeg);
        const shouldSplit =
          !nextStartsWithDisjunction &&
          CLAUSE_HAS_VERB_OR_NEG_RE.test(nextSeg) &&
          (CLAUSE_HAS_VERB_OR_NEG_RE.test(current) || nextStartsWithNegation);

        if (shouldSplit) {
          if (current.trim()) clauses.push(current.trim());
          current = nextSeg;
        } else {
          current += `${sep}${nextSeg}`;
        }
      }

      if (current.trim()) {
        clauses.push(current.trim());
      }
    }
  }

  return clauses;
}

const UNSAFE_GUARDRAIL_PATTERN =
  /\b(?:posts?\s+immediately|executes?\s+immediately|submits?\s+immediately|one-click\s+(?:submit|order|execute)|immediately\s+(?:submits?|executes?|posts?)|without\s+(?:confirm\w*|idempoten\w*|modal|review\w*))\b/i;

const INLINE_BOUNDARY_VERB_RE =
  /^(?:using|via|with|enforcing|enforces|requiring|requires|displaying|displays|rendering|renders|computing|computes|calculating|calculates|handling|handles|supporting|supports)$/i;

function isPrecedingNegationWithinWindow(beforeRaw: string, extraNegationRe?: RegExp): boolean {
  const effectiveBefore = DOUBLE_NEGATION_RE.test(beforeRaw)
    ? beforeRaw.replace(new RegExp(DOUBLE_NEGATION_RE.source, 'gi'), ' ')
    : beforeRaw;

  const combinedRe = extraNegationRe
    ? new RegExp(`${NEGATION_PRECEDING_RE.source}|${extraNegationRe.source}`, 'gi')
    : new RegExp(NEGATION_PRECEDING_RE.source, 'gi');

  let lastNegMatch: RegExpExecArray | null = null;
  let candidate: RegExpExecArray | null;
  while ((candidate = combinedRe.exec(effectiveBefore)) !== null) {
    lastNegMatch = candidate;
  }
  if (!lastNegMatch) return false;

  const tailAfterNeg = effectiveBefore.slice(lastNegMatch.index + lastNegMatch[0].length);
  const tailWords = tailAfterNeg.trim().split(/\s+/).filter(Boolean);
  const isCompoundList = /(?:,|\b(?:or|nor)\b)/i.test(tailAfterNeg);

  // If a verb like "using" separates a negated noun phrase (e.g. "without latency using Decimal"), do not carry negation across it
  const hasBoundaryVerbAfterNoun = tailWords.some(
    (word, idx) => idx >= 1 && INLINE_BOUNDARY_VERB_RE.test(word.replace(/[^a-zA-Z]/g, ''))
  );
  if (hasBoundaryVerbAfterNoun) {
    return false;
  }

  if (isCompoundList) {
    return tailWords.length <= 12;
  }

  return tailWords.length <= 4;
}

export function isTermNegatedInClause(
  clause: string,
  matchStart: number,
  matchText: string,
  extraNegationRe?: RegExp
): boolean {
  const before = clause.slice(0, matchStart);

  if (isPrecedingNegationWithinWindow(before, extraNegationRe)) {
    return true;
  }

  if (/^disable/i.test(matchText) && DISABLED_SAFEGUARD_SUBJECT_RE.test(before)) {
    return true;
  }

  const after = clause.slice(matchStart + matchText.length);
  if (
    !/^disable/i.test(matchText) &&
    !DOUBLE_NEGATION_RE.test(after) &&
    SUFFIX_NEGATION_PHRASE_RE.test(after)
  ) {
    return true;
  }

  return false;
}

export function mentionsPositiveTerm(
  text: string,
  terms: RegExp,
  extraNegationRe?: RegExp
): boolean {
  const flags = terms.flags.includes('g') ? terms.flags : `${terms.flags}g`;
  return splitAnalysisClauses(text).some((clause) => {
    const matcher = new RegExp(terms.source, flags);
    let match: RegExpExecArray | null;
    while ((match = matcher.exec(clause)) !== null) {
      if (!isTermNegatedInClause(clause, match.index, match[0], extraNegationRe)) {
        return true;
      }
    }
    return false;
  });
}

export function runStaticFinancialChecks(req: QaAnalysisRequest): QaAssertion[] {
  const spec = req.specification;
  const specLower = spec.toLowerCase();
  const assertions: QaAssertion[] = [];

  if (req.suites.includes('precision')) {
    const unsafeFloatPattern =
      /\b(?:parseFloat|toFixed)\b|\b0\.1\s*\+\s*0\.2\b|\bnumber\s*\*\s*\d+\.\d+/i;
    const usesUnsafeFloat = mentionsPositiveTerm(
      spec,
      unsafeFloatPattern,
      /\bavoids?|avoided|avoiding\b/i
    );
    const safeDecimalPattern =
      /\b(decimal|big\.?js|bignumber|bigint|cents|minorunits|bps|integer)\b/i;
    const usesSafeDecimal = mentionsPositiveTerm(spec, safeDecimalPattern);

    assertions.push({
      id: 'static-prec-01',
      ruleCode: 'FIN-PREC-001',
      title: 'Fixed-point / integer minor-unit currency arithmetic',
      suite: 'precision',
      status: usesUnsafeFloat && !usesSafeDecimal ? 'failed' : usesSafeDecimal ? 'passed' : 'warning',
      severity: usesUnsafeFloat && !usesSafeDecimal ? 'critical' : 'medium',
      expected: 'Monetary and tick calculations use BigInt minor units, Decimal, or explicit rounding modes.',
      actual:
        usesUnsafeFloat && !usesSafeDecimal
          ? 'Detected floating-point conversion or unguarded toFixed() formatting in screen specification.'
          : usesSafeDecimal
          ? 'Specification references fixed-point, Decimal, or minor-unit integer math.'
          : 'No explicit decimal/rounding library specified for monetary fields.',
      remediation:
        'Represent currency amounts in integer minor units or Decimal.js with explicit ROUND_HALF_EVEN / tick-size quantization before display.',
      source: 'static',
    });
  }

  if (req.suites.includes('guardrails')) {
    const isTransactional =
      req.category === 'Order Execution' ||
      req.category === 'Ledger & Settlement' ||
      req.category === 'Margin & Risk';
    if (isTransactional) {
      const guardrailPattern =
        /\b(idempoten\w*|confirm\w*|two-step|modal|review\w*|disable\w*|debounced?|lock\w*)\b/i;
      const hasIdempotencyOrConfirm =
        mentionsPositiveTerm(specLower, guardrailPattern);

      const hasExplicitAntiPatternOrNegation =
        UNSAFE_GUARDRAIL_PATTERN.test(specLower) ||
        splitAnalysisClauses(specLower).some((clause) => {
          const matcher = new RegExp(guardrailPattern.source, 'gi');
          let m: RegExpExecArray | null;
          while ((m = matcher.exec(clause)) !== null) {
            if (isTermNegatedInClause(clause, m.index, m[0])) {
              return true;
            }
          }
          return false;
        });

      const status: CheckStatus = hasIdempotencyOrConfirm
        ? 'passed'
        : hasExplicitAntiPatternOrNegation
          ? 'failed'
          : 'warning';
      const severity: SeverityLevel =
        status === 'passed' ? 'low' : status === 'failed' ? 'critical' : 'medium';

      assertions.push({
        id: 'static-guard-01',
        ruleCode: 'FIN-GRD-002',
        title: 'Double-submit protection & execution confirmation guardrail',
        suite: 'guardrails',
        status,
        severity,
        expected: 'Transactional submissions require confirmation state and idempotency key or in-flight button lock.',
        actual: hasIdempotencyOrConfirm
          ? 'Specification includes confirmation or idempotency guardrails.'
          : status === 'failed'
            ? 'Specification explicitly omits confirmation/idempotency guardrails or triggers immediate execution.'
            : 'Specification does not mention explicit confirmation modal or idempotency lock.',
        remediation:
          'Generate a per-intent UUID idempotency key, disable the submit trigger while pending, and require an explicit confirmation summary for irreversible actions.',
        source: 'static',
      });
    } else {
      assertions.push({
        id: 'static-guard-01',
        ruleCode: 'FIN-GRD-002',
        title: 'Double-submit protection & execution confirmation guardrail',
        suite: 'guardrails',
        status: 'passed',
        severity: 'low',
        expected: 'Execution guardrails apply to transactional order, settlement, and margin categories.',
        actual: `Not applicable for non-transactional ${req.category} screen.`,
        remediation: 'No transactional submission guardrail required for read-only or compliance views.',
        source: 'static',
      });
    }
  }

  if (req.suites.includes('compliance')) {
    const disclosurePattern =
      /\b(fees?|commissions?|slippage|disclosure\w*|apr|risk|terms|spreads?|cutoffs?)\b/i;
    const hasDisclosures = mentionsPositiveTerm(specLower, disclosurePattern);

    assertions.push({
      id: 'static-comp-01',
      ruleCode: 'FIN-CMP-003',
      title: 'Fee, slippage, and regulatory disclosure visibility',
      suite: 'compliance',
      status: hasDisclosures ? 'passed' : 'warning',
      severity: 'high',
      expected: 'Estimated fees, spread/slippage, or settlement cutoff disclosures appear prior to commit.',
      actual: hasDisclosures
        ? 'Fee, slippage, or regulatory disclosure elements are defined in the specification.'
        : 'No explicit fee, slippage, or regulatory disclosure text found in specification.',
      remediation:
        'Render an itemized fee and estimated execution cost summary adjacent to the primary action button before submission.',
      source: 'static',
    });
  }

  if (req.suites.includes('accessibility')) {
    const a11yPattern =
      /\b(tabular-nums|aria-[\w-]*|labels?|contrast|wcag|keyboard|focus|screen reader)\b/i;
    const hasA11yTokens = mentionsPositiveTerm(specLower, a11yPattern);

    assertions.push({
      id: 'static-a11y-01',
      ruleCode: 'FIN-A11Y-004',
      title: 'Tabular numerals & non-color semantic status indicators',
      suite: 'accessibility',
      status: hasA11yTokens ? 'passed' : 'warning',
      severity: 'medium',
      expected: 'Numeric columns use tabular-nums and PnL/risk states include text or icon labels alongside color.',
      actual: hasA11yTokens
        ? 'Specification explicitly calls out accessibility or tabular numeral rules.'
        : 'Specification omits explicit tabular-nums, ARIA status, or color-blind labeling guarantees.',
      remediation:
        'Apply font-variant-numeric: tabular-nums on all numeric cells and pair red/green PnL colors with +/- prefixes or explicit status text.',
      source: 'static',
    });
  }

  if (req.suites.includes('edge-cases')) {
    const boundsPattern =
      /\b(min|max|zeros?|negatives?|empt\w*|stale|timeout|offline|nan|limits?|insufficient)\b/i;
    const hasBounds = mentionsPositiveTerm(specLower, boundsPattern);

    assertions.push({
      id: 'static-edge-01',
      ruleCode: 'FIN-EDGE-005',
      title: 'Boundary, stale-quote, and insufficient-balance state handling',
      suite: 'edge-cases',
      status: hasBounds ? 'passed' : 'warning',
      severity: 'high',
      expected: 'Screen explicitly blocks <= 0 quantities, NaN inputs, stale quotes, and insufficient funds.',
      actual: hasBounds
        ? 'Boundary or failure-mode states are addressed in specification.'
        : 'No boundary checks for zero/negative values, NaN, or stale market feeds detected.',
      remediation:
        'Validate numeric inputs > 0 against min/max lot bounds, block submission on NaN, and display an explicit stale-feed warning if quote age exceeds threshold.',
      source: 'static',
    });
  }

  return assertions;
}

export function computeDashboardMetrics(
  reports: QaReport[],
  coverageModules: CoverageModule[]
): DashboardMetrics {
  const totalReports = reports.length;
  let totalAssertions = 0;
  let passedAssertions = 0;
  let warningAssertions = 0;
  let failedAssertions = 0;
  let criticalFailures = 0;
  let highFailures = 0;
  let totalDuration = 0;

  for (const report of reports) {
    totalAssertions += report.assertions.length;
    totalDuration += report.durationMs;

    for (const assertion of report.assertions) {
      if (assertion.status === 'passed') {
        passedAssertions += 1;
      } else if (assertion.status === 'warning') {
        warningAssertions += 1;
      } else if (assertion.status === 'failed') {
        failedAssertions += 1;
        if (assertion.severity === 'critical') {
          criticalFailures += 1;
        } else if (assertion.severity === 'high') {
          highFailures += 1;
        }
      }
    }
  }

  const overallPassRate =
    totalAssertions > 0 ? Math.round((passedAssertions / totalAssertions) * 1000) / 10 : 0;

  const meanDurationMs = totalReports > 0 ? Math.round(totalDuration / totalReports) : 0;

  const covStats = calculateCoverageStats(coverageModules);
  const averageBranchCoverage = covStats.avgBranchesRaw ?? covStats.avgBranches;

  return {
    totalReports,
    overallPassRate,
    criticalFailures,
    highFailures,
    averageBranchCoverage,
    meanDurationMs,
    totalAssertions,
    passedAssertions,
    warningAssertions,
    failedAssertions,
  };
}

export function filterReports(
  reports: QaReport[],
  query: string,
  statusFilter: 'all' | CheckStatus,
  categoryFilter: 'all' | ScreenCategory
): QaReport[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  return reports.filter((report) => {
    if (statusFilter !== 'all' && report.status !== statusFilter) {
      return false;
    }
    if (categoryFilter !== 'all' && report.category !== categoryFilter) {
      return false;
    }
    if (tokens.length === 0) {
      return true;
    }

    const haystack = [
      report.screenName,
      report.category,
      report.environment,
      report.summary,
      report.targetRoute ?? '',
      ...report.assertions.map(
        (a) => `${a.ruleCode} ${a.title} ${a.expected} ${a.actual} ${a.remediation}`
      ),
    ]
      .join(' ')
      .toLowerCase();

    return tokens.every((token) => haystack.includes(token));
  });
}

export function calculateCoverageStats(modules: CoverageModule[]): {
  avgStatements: number;
  avgBranches: number;
  avgStatementsRaw: number | null;
  avgBranchesRaw: number | null;
  avgInvariants: number;
  totalTestsPassing: number;
  totalTests: number;
  uncoveredInvariantsCount: number;
  totalInvariantsCount: number;
} {
  if (modules.length === 0) {
    return {
      avgStatements: 0,
      avgBranches: 0,
      avgStatementsRaw: null,
      avgBranchesRaw: null,
      avgInvariants: 0,
      totalTestsPassing: 0,
      totalTests: 0,
      uncoveredInvariantsCount: 0,
      totalInvariantsCount: 0,
    };
  }

  const count = modules.length;
  const avgStatements =
    Math.round((modules.reduce((s, m) => s + m.statementCoverage, 0) / count) * 10) / 10;
  const avgBranches =
    Math.round((modules.reduce((s, m) => s + m.branchCoverage, 0) / count) * 10) / 10;

  const hasRawStatements = modules.every(
    (m) => typeof m.statementsCovered === 'number' && typeof m.statementsTotal === 'number' && m.statementsTotal > 0
  );
  const hasRawBranches = modules.every(
    (m) => typeof m.branchesCovered === 'number' && typeof m.branchesTotal === 'number' && m.branchesTotal > 0
  );

  const avgStatementsRaw = hasRawStatements
    ? Math.round(
        (modules.reduce((s, m) => s + (m.statementsCovered ?? 0), 0) /
          modules.reduce((s, m) => s + (m.statementsTotal ?? 0), 0)) *
          1000
      ) / 10
    : null;

  const avgBranchesRaw = hasRawBranches
    ? Math.round(
        (modules.reduce((s, m) => s + (m.branchesCovered ?? 0), 0) /
          modules.reduce((s, m) => s + (m.branchesTotal ?? 0), 0)) *
          1000
      ) / 10
    : null;

  const totalTestsPassing = modules.reduce((s, m) => s + m.testsPassing, 0);
  const totalTests = modules.reduce((s, m) => s + m.testsTotal, 0);
  const totalInvariantsCount = modules.reduce((s, m) => s + m.invariants.length, 0);
  const coveredInvariantsCount = modules.reduce(
    (s, m) => s + m.invariants.filter((inv) => inv.covered).length,
    0
  );
  const uncoveredInvariantsCount = totalInvariantsCount - coveredInvariantsCount;
  const avgInvariants =
    totalInvariantsCount > 0
      ? Math.round((coveredInvariantsCount / totalInvariantsCount) * 1000) / 10
      : 0;

  return {
    avgStatements,
    avgBranches,
    avgStatementsRaw,
    avgBranchesRaw,
    avgInvariants,
    totalTestsPassing,
    totalTests,
    uncoveredInvariantsCount,
    totalInvariantsCount,
  };
}

export function classifyAssertionSeverityTier(
  assertion: Pick<QaAssertion, 'status' | 'severity'>
): FailureSeverityTier | null {
  if (assertion.status === 'passed') {
    return null;
  }

  if (assertion.status === 'failed') {
    if (assertion.severity === 'critical' || assertion.severity === 'high') {
      return 'Critical';
    }
    if (assertion.severity === 'medium') {
      return 'Warning';
    }
    return 'Info';
  }

  // assertion.status === 'warning'
  if (assertion.severity === 'low') {
    return 'Info';
  }
  return 'Warning';
}

export function computeSeverityBreakdown(
  reports: QaReport[],
  includeWarnings = true
): SeverityBreakdownResult {
  const orderedTiers: FailureSeverityTier[] = ['Critical', 'Warning', 'Info'];
  const counts: Record<FailureSeverityTier, { count: number; failedCount: number; warningCount: number }> = {
    Critical: { count: 0, failedCount: 0, warningCount: 0 },
    Warning: { count: 0, failedCount: 0, warningCount: 0 },
    Info: { count: 0, failedCount: 0, warningCount: 0 },
  };
  const findings: SeverityFindingItem[] = [];

  for (const report of reports) {
    for (const assertion of report.assertions) {
      if (assertion.status === 'passed') continue;
      if (!includeWarnings && assertion.status !== 'failed') continue;

      const tier = classifyAssertionSeverityTier(assertion);
      if (!tier) continue;

      counts[tier].count += 1;
      if (assertion.status === 'failed') {
        counts[tier].failedCount += 1;
      } else {
        counts[tier].warningCount += 1;
      }

      findings.push({
        reportId: report.id,
        screenName: report.screenName,
        category: report.category,
        assertion,
        tier,
      });
    }
  }

  const tierRank: Record<FailureSeverityTier, number> = {
    Critical: 0,
    Warning: 1,
    Info: 2,
  };
  findings.sort((a, b) => {
    const rankDiff = tierRank[a.tier] - tierRank[b.tier];
    if (rankDiff !== 0) return rankDiff;
    if (a.assertion.status !== b.assertion.status) {
      return a.assertion.status === 'failed' ? -1 : 1;
    }
    return a.assertion.ruleCode.localeCompare(b.assertion.ruleCode);
  });

  const totalIssues = orderedTiers.reduce((sum, t) => sum + counts[t].count, 0);

  const tiers: SeverityBreakdownItem[] = orderedTiers.map((tier) => ({
    tier,
    count: counts[tier].count,
    failedCount: counts[tier].failedCount,
    warningCount: counts[tier].warningCount,
    percentage: totalIssues > 0 ? Math.round((counts[tier].count / totalIssues) * 1000) / 10 : 0,
  }));

  return {
    totalIssues,
    tiers,
    findings,
  };
}

export const DEFAULT_REPORT_FILTER_CRITERIA: ReportFilterCriteria = {
  query: '',
  status: 'all',
  severity: 'all',
  category: 'all',
  suite: 'all',
};

export function hasActiveReportFilters(criteria: ReportFilterCriteria): boolean {
  return (
    criteria.query.trim().length > 0 ||
    criteria.status !== 'all' ||
    criteria.severity !== 'all' ||
    criteria.category !== 'all' ||
    criteria.suite !== 'all'
  );
}

function matchesSearchTokens(haystack: string, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const lower = haystack.toLowerCase();
  return tokens.every((token) => lower.includes(token));
}

function assertionMatchesTokens(assertion: QaAssertion, tokens: string[]): boolean {
  const haystack = [
    assertion.ruleCode,
    assertion.title,
    assertion.suite,
    assertion.severity,
    assertion.status,
    assertion.expected,
    assertion.actual,
    assertion.remediation,
  ].join(' ');
  return matchesSearchTokens(haystack, tokens);
}

function reportMetadataMatchesTokens(report: QaReport, tokens: string[]): boolean {
  const haystack = [
    report.screenName,
    report.category,
    report.environment,
    report.targetRoute ?? '',
  ].join(' ');
  return matchesSearchTokens(haystack, tokens);
}

export function filterReportsWithAssertions(
  reports: QaReport[],
  criteria: ReportFilterCriteria
): FilteredReportEntry[] {
  const tokens = criteria.query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  const hasStructuredAssertionFilter =
    criteria.status !== 'all' ||
    criteria.severity !== 'all' ||
    criteria.suite !== 'all';

  const entries: FilteredReportEntry[] = [];

  for (const report of reports) {
    if (criteria.category !== 'all' && report.category !== criteria.category) {
      continue;
    }

    const structuralAssertions = report.assertions.filter((assertion) => {
      if (criteria.status !== 'all' && assertion.status !== criteria.status) {
        return false;
      }
      if (criteria.severity !== 'all' && assertion.severity !== criteria.severity) {
        return false;
      }
      if (criteria.suite !== 'all' && assertion.suite !== criteria.suite) {
        return false;
      }
      return true;
    });

    if (structuralAssertions.length === 0 && hasStructuredAssertionFilter) {
      continue;
    }

    if (tokens.length === 0) {
      entries.push({
        report,
        assertions: structuralAssertions,
        matchedByReportMetadataOnly: false,
      });
      continue;
    }

    const screenOrRouteMatched = reportMetadataMatchesTokens(report, tokens);
    const matchingAssertions = structuralAssertions.filter((a) =>
      assertionMatchesTokens(a, tokens)
    );

    if (screenOrRouteMatched) {
      entries.push({
        report,
        assertions: structuralAssertions,
        matchedByReportMetadataOnly: matchingAssertions.length === 0,
      });
      continue;
    }

    if (matchingAssertions.length > 0) {
      entries.push({
        report,
        assertions: matchingAssertions,
        matchedByReportMetadataOnly: false,
      });
      continue;
    }

    if (
      matchesSearchTokens(report.summary, tokens) &&
      (structuralAssertions.length > 0 || report.assertions.length === 0)
    ) {
      entries.push({
        report,
        assertions: structuralAssertions,
        matchedByReportMetadataOnly: true,
      });
    }
  }

  return entries;
}

const STATUS_PRIORITY: Record<CheckStatus, number> = {
  failed: 0,
  warning: 1,
  passed: 2,
};

const SEVERITY_PRIORITY: Record<SeverityLevel, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export function flattenFilteredAssertions(
  entries: FilteredReportEntry[]
): CrossReportAssertionHit[] {
  const hits: CrossReportAssertionHit[] = [];

  for (const entry of entries) {
    for (const assertion of entry.assertions) {
      hits.push({ report: entry.report, assertion });
    }
  }

  hits.sort((a, b) => {
    const statusDiff = STATUS_PRIORITY[a.assertion.status] - STATUS_PRIORITY[b.assertion.status];
    if (statusDiff !== 0) return statusDiff;
    const sevDiff =
      SEVERITY_PRIORITY[a.assertion.severity] - SEVERITY_PRIORITY[b.assertion.severity];
    if (sevDiff !== 0) return sevDiff;
    return a.assertion.ruleCode.localeCompare(b.assertion.ruleCode);
  });

  return hits;
}

export function makeRemediationKey(reportId: string, assertionId: string): string {
  return `${reportId}::${assertionId}`;
}

export function summarizeRemediation(
  reports: QaReport[],
  remediationMap: RemediationMap
): { open: number; resolved: number; acceptedRisk: number } {
  let open = 0;
  let resolved = 0;
  let acceptedRisk = 0;

  for (const report of reports) {
    for (const assertion of report.assertions) {
      if (assertion.status === 'passed') continue;
      const entry = remediationMap[makeRemediationKey(report.id, assertion.id)];
      if (entry?.status === 'resolved') {
        resolved += 1;
      } else if (entry?.status === 'accepted_risk') {
        acceptedRisk += 1;
      } else {
        open += 1;
      }
    }
  }

  return { open, resolved, acceptedRisk };
}

const STATUS_SCORE: Record<CheckStatus, number> = {
  failed: 0,
  warning: 1,
  passed: 2,
};

function computeSingleReportPassRate(report: QaReport): number {
  if (report.assertions.length === 0) return 0;
  const passed = report.assertions.filter((a) => a.status === 'passed').length;
  return Math.round((passed / report.assertions.length) * 1000) / 10;
}

function buildAssertionMatchKeys(assertions: QaAssertion[]): Map<string, QaAssertion> {
  const countsByCode = new Map<string, number>();
  for (const a of assertions) {
    const code = a.ruleCode.trim().toUpperCase();
    countsByCode.set(code, (countsByCode.get(code) ?? 0) + 1);
  }

  const map = new Map<string, QaAssertion>();
  for (const a of assertions) {
    const code = a.ruleCode.trim().toUpperCase();
    const key =
      (countsByCode.get(code) ?? 0) === 1
        ? code
        : `${code}::${a.title.trim().toLowerCase()}`;
    map.set(key, a);
  }
  return map;
}

export function computeReportDiff(baseline: QaReport, current: QaReport): ReportDiffResult {
  const baseMap = buildAssertionMatchKeys(baseline.assertions);
  const currMap = buildAssertionMatchKeys(current.assertions);

  const regressions: ReportDiffItem[] = [];
  const fixes: ReportDiffItem[] = [];
  const added: ReportDiffItem[] = [];
  const removed: ReportDiffItem[] = [];
  const unchanged: ReportDiffItem[] = [];

  for (const [key, curr] of currMap.entries()) {
    const prev = baseMap.get(key);
    if (!prev) {
      added.push({
        key,
        ruleCode: curr.ruleCode,
        title: curr.title,
        kind: 'added',
        currentAssertion: curr,
      });
      continue;
    }

    const prevScore = STATUS_SCORE[prev.status];
    const currScore = STATUS_SCORE[curr.status];
    if (currScore < prevScore) {
      regressions.push({
        key,
        ruleCode: curr.ruleCode,
        title: curr.title,
        kind: 'regression',
        baselineAssertion: prev,
        currentAssertion: curr,
      });
    } else if (currScore > prevScore) {
      fixes.push({
        key,
        ruleCode: curr.ruleCode,
        title: curr.title,
        kind: 'fix',
        baselineAssertion: prev,
        currentAssertion: curr,
      });
    } else {
      unchanged.push({
        key,
        ruleCode: curr.ruleCode,
        title: curr.title,
        kind: 'unchanged',
        baselineAssertion: prev,
        currentAssertion: curr,
      });
    }
  }

  for (const [key, prev] of baseMap.entries()) {
    if (!currMap.has(key)) {
      removed.push({
        key,
        ruleCode: prev.ruleCode,
        title: prev.title,
        kind: 'removed',
        baselineAssertion: prev,
      });
    }
  }

  const baselinePassRate = computeSingleReportPassRate(baseline);
  const currentPassRate = computeSingleReportPassRate(current);
  const countFailedSeverity = (report: QaReport, severity: SeverityLevel) =>
    report.assertions.filter((a) => a.status === 'failed' && a.severity === severity).length;

  return {
    baselineId: baseline.id,
    currentId: current.id,
    baselinePassRate,
    currentPassRate,
    passRateDelta: Math.round((currentPassRate - baselinePassRate) * 10) / 10,
    criticalDelta: countFailedSeverity(current, 'critical') - countFailedSeverity(baseline, 'critical'),
    highDelta: countFailedSeverity(current, 'high') - countFailedSeverity(baseline, 'high'),
    regressions,
    fixes,
    added,
    removed,
    unchanged,
  };
}

export function computePassRateTrend(
  reports: QaReport[],
  remediationMap: RemediationMap = {}
): PassRateTrendPoint[] {
  const sorted = [...reports].sort(
    (a, b) => Date.parse(a.executedAt) - Date.parse(b.executedAt)
  );

  const points: PassRateTrendPoint[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    const report = sorted[i];
    let passed = 0;
    let warning = 0;
    let failed = 0;
    let openFailures = 0;
    let resolvedOrAccepted = 0;

    for (const assertion of report.assertions) {
      if (assertion.status === 'passed') {
        passed += 1;
      } else {
        const remStatus = remediationMap[makeRemediationKey(report.id, assertion.id)]?.status;
        if (remStatus === 'resolved' || remStatus === 'accepted_risk') {
          resolvedOrAccepted += 1;
        } else if (assertion.status === 'failed') {
          openFailures += 1;
        }
        if (assertion.status === 'warning') warning += 1;
        else failed += 1;
      }
    }

    const totalAssertions = report.assertions.length;
    const passRate = totalAssertions > 0 ? Math.round((passed / totalAssertions) * 1000) / 10 : 0;
    const windowStart = Math.max(0, i - 2);
    const prevSlice = points.slice(windowStart);
    const rollingAvg =
      Math.round(
        ((prevSlice.reduce((sum, pt) => sum + pt.passRate, 0) + passRate) /
          (prevSlice.length + 1)) *
          10
      ) / 10;

    const parsedDate = new Date(report.executedAt);
    const label = Number.isNaN(parsedDate.getTime())
      ? `#${i + 1}`
      : parsedDate.toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          timeZone: 'UTC',
        });

    const prevPoint = i > 0 ? points[i - 1] : null;
    const previousPassRateDelta = prevPoint
      ? Math.round((passRate - prevPoint.passRate) * 10) / 10
      : null;

    points.push({
      reportId: report.id,
      screenName: report.screenName,
      category: report.category,
      environment: report.environment,
      dateIso: report.executedAt,
      label,
      runIndex: i + 1,
      totalAudits: sorted.length,
      passRate,
      rollingAvg,
      previousPassRateDelta,
      totalAssertions,
      passed,
      warning,
      failed,
      openFailures,
      resolvedOrAccepted,
    });
  }

  return points;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function filterReportsByTimeRange(
  reports: QaReport[],
  range: AuditTimeRange,
  nowMs: number = Date.now()
): QaReport[] {
  if (range === 'all') return reports;
  const days = range === '7d' ? 7 : 30;
  const cutoffMs = nowMs - days * MS_PER_DAY;
  return reports.filter((report) => {
    const executedMs = Date.parse(report.executedAt);
    return !Number.isNaN(executedMs) && executedMs >= cutoffMs;
  });
}


