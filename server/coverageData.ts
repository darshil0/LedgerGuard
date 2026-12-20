import fs from 'node:fs/promises';
import path from 'node:path';
import type { CoverageModule, LiveCoveragePayload, ScreenCategory } from '../src/lib/types.ts';

const MAX_COVERAGE_FILE_BYTES = 1_048_576; // 1 MB safety cap

interface VitestMetricSummary {
  total?: number;
  covered?: number;
  skipped?: number;
  pct?: number;
}

interface VitestFileSummary {
  lines?: VitestMetricSummary;
  statements?: VitestMetricSummary;
  functions?: VitestMetricSummary;
  branches?: VitestMetricSummary;
}

const KNOWN_MODULE_META: Record<
  string,
  {
    id: string;
    domain: ScreenCategory;
    invariants: Array<{ id: string; name: string; linkedRule: string }>;
  }
> = {
  'src/lib/qaEngine.ts': {
    id: 'vitest-qa-engine',
    domain: 'Order Execution',
    invariants: [
      { id: 'inv-qa-status', name: 'Deterministic report status & severity aggregation', linkedRule: 'FIN-PREC-001' },
      { id: 'inv-qa-negation', name: 'Clause-scoped negation handling in static checks', linkedRule: 'FIN-GRD-002' },
      { id: 'inv-qa-diff', name: 'Run-to-run regression diff & pass-rate trend math', linkedRule: 'FIN-CMP-003' },
    ],
  },
  'src/lib/marketUtils.ts': {
    id: 'vitest-market-utils',
    domain: 'Margin & Risk',
    invariants: [
      { id: 'inv-mkt-round', name: 'Banker rounding (round half to even) on prices', linkedRule: 'FIN-PREC-001' },
      { id: 'inv-mkt-spread', name: 'Symmetric basis-point spread calculation', linkedRule: 'FIN-EDGE-005' },
      { id: 'inv-mkt-url', name: 'Safe HTTP URL filtering & control-char sanitization', linkedRule: 'FIN-CMP-003' },
    ],
  },
};

function readMetric(metric: VitestMetricSummary | undefined) {
  const total = typeof metric?.total === 'number' && Number.isFinite(metric.total) && metric.total >= 0 ? metric.total : 0;
  const covered =
    typeof metric?.covered === 'number' && Number.isFinite(metric.covered) && metric.covered >= 0
      ? Math.min(total, metric.covered)
      : 0;
  const pct =
    typeof metric?.pct === 'number' && Number.isFinite(metric.pct)
      ? Math.round(Math.max(0, Math.min(100, metric.pct)) * 10) / 10
      : total > 0
        ? Math.round((covered / total) * 1000) / 10
        : 0;
  return { total, covered, pct };
}

function toRelativeModulePath(rawKey: string, rootDir: string): string {
  const normalizedRoot = rootDir.replace(/\\/g, '/').replace(/\/+$/, '');
  const normalizedKey = rawKey.replace(/\\/g, '/');
  if (normalizedKey.startsWith(`${normalizedRoot}/`)) {
    return normalizedKey.slice(normalizedRoot.length + 1);
  }
  const srcIdx = normalizedKey.indexOf('src/');
  if (srcIdx !== -1) {
    return normalizedKey.slice(srcIdx);
  }
  return path.posix.basename(normalizedKey);
}

export function parseVitestCoverageSummary(
  parsed: unknown,
  rootDir: string,
  generatedAt: string
): LiveCoveragePayload {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      source: 'unavailable',
      generatedAt: null,
      modules: [],
      message: 'Invalid Vitest coverage summary format.',
    };
  }

  const record = parsed as Record<string, VitestFileSummary>;
  const modules: CoverageModule[] = [];

  for (const [rawKey, entry] of Object.entries(record)) {
    if (rawKey === 'total' || !entry || typeof entry !== 'object') continue;
    const relPath = toRelativeModulePath(rawKey, rootDir);
    const statements = readMetric(entry.statements);
    const branches = readMetric(entry.branches);
    const functions = readMetric(entry.functions);
    const lines = readMetric(entry.lines);
    const meta = KNOWN_MODULE_META[relPath];

    const invariants = meta
      ? meta.invariants.map((inv) => ({
          ...inv,
          covered: branches.pct >= 85 && statements.pct >= 90,
        }))
      : [
          {
            id: `inv-${relPath.replace(/[^a-z0-9]+/gi, '-')}`,
            name: 'Module meets >=85% branch coverage release gate',
            covered: branches.pct >= 85,
            linkedRule: 'FIN-PREC-001',
          },
        ];

    const coveredCount = invariants.filter((i) => i.covered).length;
    modules.push({
      id: meta?.id ?? `vitest-${relPath.replace(/[^a-z0-9]+/gi, '-')}`,
      modulePath: relPath,
      domain: meta?.domain ?? 'Ledger & Settlement',
      statementCoverage: statements.pct,
      branchCoverage: branches.pct,
      functionCoverage: functions.pct,
      lineCoverage: lines.pct,
      invariantCoverage:
        invariants.length > 0 ? Math.round((coveredCount / invariants.length) * 1000) / 10 : 0,
      testsPassing: functions.covered,
      testsTotal: functions.total,
      statementsCovered: statements.covered,
      statementsTotal: statements.total,
      branchesCovered: branches.covered,
      branchesTotal: branches.total,
      functionsCovered: functions.covered,
      functionsTotal: functions.total,
      linesCovered: lines.covered,
      linesTotal: lines.total,
      lastRunAt: generatedAt,
      invariants,
    });
  }

  modules.sort((a, b) => a.modulePath.localeCompare(b.modulePath));

  if (modules.length === 0) {
    return {
      source: 'unavailable',
      generatedAt: null,
      modules: [],
      message: 'No module entries found in coverage/coverage-summary.json.',
    };
  }

  return {
    source: 'vitest',
    generatedAt,
    modules,
  };
}

export async function readLiveVitestCoverage(rootDir = process.cwd()): Promise<LiveCoveragePayload> {
  const summaryPath = path.join(rootDir, 'coverage', 'coverage-summary.json');
  try {
    const stat = await fs.stat(summaryPath);
    if (!stat.isFile() || stat.size === 0 || stat.size > MAX_COVERAGE_FILE_BYTES) {
      return {
        source: 'unavailable',
        generatedAt: null,
        modules: [],
        message: 'Coverage summary file is missing, empty, or exceeds size limit.',
      };
    }
    const raw = await fs.readFile(summaryPath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    return parseVitestCoverageSummary(parsed, rootDir, stat.mtime.toISOString());
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code === 'ENOENT') {
      return {
        source: 'unavailable',
        generatedAt: null,
        modules: [],
        message: 'Run npm run test:coverage to generate live Vitest coverage metrics.',
      };
    }
    return {
      source: 'unavailable',
      generatedAt: null,
      modules: [],
      message: 'Unable to parse coverage/coverage-summary.json.',
    };
  }
}
