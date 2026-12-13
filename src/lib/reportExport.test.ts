import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExportFilename,
  escapeCsvCell,
  formatReportAsCsv,
  formatReportAsJson,
} from './reportExport.ts';
import { SAMPLE_REPORTS } from './sampleData.ts';

test('formatReportAsJson produces pretty-printed valid JSON matching report', () => {
  const report = SAMPLE_REPORTS[0];
  const json = formatReportAsJson(report);
  assert.ok(json.includes('\n  "id":'));
  const parsed = JSON.parse(json) as { id: string; assertions: unknown[] };
  assert.equal(parsed.id, report.id);
  assert.equal(parsed.assertions.length, report.assertions.length);
});

test('escapeCsvCell neutralizes spreadsheet formula prefixes including leading whitespace and escapes quotes', () => {
  assert.equal(escapeCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(escapeCsvCell('  =CMD("calc")'), '"\'  =CMD(""calc"")"');
  assert.equal(escapeCsvCell('\t+SUM(A1:A2)'), '"\'\t+SUM(A1:A2)"');
  assert.equal(escapeCsvCell('+SUM(A1:A2)'), '"\'+SUM(A1:A2)"');
  assert.equal(escapeCsvCell('-100'), '"\'-100"');
  assert.equal(escapeCsvCell('@malicious'), '"\'@malicious"');
  assert.equal(escapeCsvCell('Normal, "quoted" text'), '"Normal, ""quoted"" text"');
});

test('formatReportAsCsv outputs header plus one row per assertion', () => {
  const report = SAMPLE_REPORTS[1];
  const csv = formatReportAsCsv(report);
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 1 + report.assertions.length);
  assert.ok(lines[0].startsWith('"Report ID","Screen Name","Category"'));
  assert.ok(lines[1].includes(report.assertions[0].ruleCode));
});

test('buildExportFilename creates clean kebab-case filenames', () => {
  assert.equal(
    buildExportFilename('FX Margin Liquidation Modal', 'csv'),
    'fx-margin-liquidation-modal-qa-report.csv'
  );
  assert.equal(
    buildExportFilename('   ', 'json'),
    'qa-report-qa-report.json'
  );
});
