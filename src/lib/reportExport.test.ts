import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  buildExportFilename,
  escapeCsvCell,
  formatReportAsCsv,
  formatReportAsJson,
  UTF8_BOM,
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

test('escapeCsvCell neutralizes spreadsheet formula prefixes while keeping signed negative numbers unquoted of tick', () => {
  assert.equal(escapeCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(escapeCsvCell('  =CMD("calc")'), '"\'  =CMD(""calc"")"');
  assert.equal(escapeCsvCell('\t+SUM(A1:A2)'), '"\'\t+SUM(A1:A2)"');
  assert.equal(escapeCsvCell('+SUM(A1:A2)'), '"\'+SUM(A1:A2)"');
  assert.equal(escapeCsvCell('-100'), '"-100"');
  assert.equal(escapeCsvCell(' -100'), '"\' -100"');
  assert.equal(escapeCsvCell('-5.25'), '"-5.25"');
  assert.equal(escapeCsvCell("-2+3+cmd|' /C calc'!A0"), '"\'-2+3+cmd|\' /C calc\'!A0"');
  assert.equal(escapeCsvCell('-1+1'), '"\'-1+1"');
  assert.equal(escapeCsvCell('-cmd'), '"\'-cmd"');
  assert.equal(escapeCsvCell('@malicious'), '"\'@malicious"');
  assert.equal(escapeCsvCell('Normal, "quoted" text'), '"Normal, ""quoted"" text"');
});

test('formatReportAsCsv outputs header with provenance columns plus one row per assertion and UTF8_BOM constant exists', () => {
  assert.equal(UTF8_BOM, '\uFEFF');
  const report = SAMPLE_REPORTS[1];
  const csv = formatReportAsCsv(report);
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 1 + report.assertions.length);
  assert.ok(lines[0].startsWith('"Report ID","Screen Name","Category"'));
  assert.ok(lines[0].includes('"Source","Request ID","Input Hash","Prompt Hash"'));
  assert.ok(lines[1].includes(report.assertions[0].ruleCode));
});

test('buildExportFilename creates clean kebab-case filenames and preserves non-Latin Unicode names', () => {
  assert.equal(
    buildExportFilename('FX Margin Liquidation Modal', 'csv'),
    'fx-margin-liquidation-modal-qa-report.csv'
  );
  assert.equal(
    buildExportFilename('東京取引画面', 'json'),
    '東京取引画面-qa-report.json'
  );
  assert.equal(
    buildExportFilename('   ', 'json'),
    'qa-report-qa-report.json'
  );
  const longAscii = `${'a'.repeat(63)} bbbbbbbbbbb`;
  const asciiFile = buildExportFilename(longAscii, 'csv');
  assert.equal(asciiFile, `${'a'.repeat(63)}-qa-report.csv`);

  const longUnicode = `${'東'.repeat(63)} 取引画面`;
  const unicodeFile = buildExportFilename(longUnicode, 'json');
  assert.equal(unicodeFile, `${'東'.repeat(63)}-qa-report.json`);
});
