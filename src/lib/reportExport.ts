import type { QaReport } from './types.ts';

const FORMULA_PREFIX_RE = /^\s*(?:[=+@]|-[^0-9.]|\t|\r)/;

export function escapeCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildExportFilename(screenName: string, ext: 'json' | 'csv'): string {
  const slug = screenName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const base = slug || 'qa-report';
  return `${base}-qa-report.${ext}`;
}

export function formatReportAsJson(report: QaReport): string {
  return JSON.stringify(report, null, 2);
}

export function formatReportAsCsv(report: QaReport): string {
  const headers = [
    'Report ID',
    'Screen Name',
    'Category',
    'Environment',
    'Target Route',
    'Executed At',
    'Overall Status',
    'Model Used',
    'Rule Code',
    'Assertion Title',
    'Suite',
    'Assertion Status',
    'Severity',
    'Expected',
    'Observed',
    'Remediation',
  ];

  const rows: string[][] =
    report.assertions.length > 0
      ? report.assertions.map((a) => [
          report.id,
          report.screenName,
          report.category,
          report.environment,
          report.targetRoute ?? '',
          report.executedAt,
          report.status,
          report.modelUsed,
          a.ruleCode,
          a.title,
          a.suite,
          a.status,
          a.severity,
          a.expected,
          a.actual,
          a.remediation,
        ])
      : [
          [
            report.id,
            report.screenName,
            report.category,
            report.environment,
            report.targetRoute ?? '',
            report.executedAt,
            report.status,
            report.modelUsed,
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
          ],
        ];

  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];

  return lines.join('\r\n');
}
