import { describe, expect, it } from 'vitest';
import { escapeCsvCell, formatReportAsCsv } from './reportExport.ts';
import {
  clearStoredCustomReports,
  CUSTOM_REPORTS_STORAGE_KEY,
  isValidStoredReport,
  LEGACY_CUSTOM_REPORTS_STORAGE_KEY,
  mergeReportsById,
  QUARANTINED_REPORTS_STORAGE_KEY,
  readClearOnSignOutPreference,
  readStoredCustomReports,
  REPORT_SCHEMA_VERSION,
  type StorageLike,
  writeClearOnSignOutPreference,
  writeStoredCustomReports,
} from './reportStorage.ts';
import type { QaReport } from './types.ts';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    store,
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
}

function makeReport(overrides: Partial<QaReport> = {}): QaReport {
  return {
    id: 'rep-1',
    screenName: 'Order Ticket',
    category: 'Order Execution',
    targetRoute: '/trade',
    environment: 'Staging',
    executedAt: '2026-04-01T12:00:00.000Z',
    durationMs: 120,
    modelUsed: 'gemini-2.5-flash',
    status: 'passed',
    passCount: 1,
    warningCount: 0,
    failCount: 0,
    summary: 'All checks passed cleanly.',
    suitesRun: ['precision'],
    source: 'static',
    assertions: [
      {
        id: 'assert-1',
        ruleCode: 'FIN-PRC-001',
        title: 'Tick-size rounding verified',
        suite: 'precision',
        status: 'passed',
        severity: 'high',
        expected: 'Decimal arithmetic used',
        actual: 'Decimal.js confirmed',
        remediation: 'None required',
        source: 'static',
      },
    ],
    ...overrides,
  };
}

describe('reportStorage (F1 & F4)', () => {
  it('enforces strict report schema validation for environment, suitesRun, modelUsed, and executedAt', () => {
    expect(isValidStoredReport(makeReport())).toBe(true);

    const missingEnv = { ...makeReport() } as Record<string, unknown>;
    delete missingEnv.environment;
    expect(isValidStoredReport(missingEnv)).toBe(false);

    const invalidSuites = { ...makeReport(), suitesRun: ['unknown-suite'] };
    expect(isValidStoredReport(invalidSuites)).toBe(false);

    const missingModel = { ...makeReport() } as Record<string, unknown>;
    delete missingModel.modelUsed;
    expect(isValidStoredReport(missingModel)).toBe(false);

    const badDate = makeReport({ executedAt: 'not-an-iso-timestamp' });
    expect(isValidStoredReport(badDate)).toBe(false);

    const mismatchedCounts = makeReport({ passCount: 2, warningCount: 0, failCount: 0 });
    expect(isValidStoredReport(mismatchedCounts)).toBe(false);

    const fractionalCount = makeReport({ passCount: 1.5, warningCount: 0, failCount: 0 });
    expect(isValidStoredReport(fractionalCount)).toBe(false);
  });

  it('quarantines corrupt reports without clobbering raw storage on initial read', () => {
    const validReport = makeReport({ id: 'rep-valid' });
    const corruptReport = { id: 'rep-bad', screenName: 'Broken' };
    const rawPayload = JSON.stringify({
      version: REPORT_SCHEMA_VERSION,
      reports: [validReport, corruptReport],
    });
    const storage = createMemoryStorage({
      [CUSTOM_REPORTS_STORAGE_KEY]: rawPayload,
    });

    const loaded = readStoredCustomReports(storage);
    expect(loaded.reports).toHaveLength(1);
    expect(loaded.reports[0]?.id).toBe('rep-valid');
    expect(loaded.quarantinedCount).toBe(1);

    // Original storage key remains untouched during non-destructive initial read
    expect(storage.getItem(CUSTOM_REPORTS_STORAGE_KEY)).toBe(rawPayload);
    // Corrupt entry is quarantined for inspection
    const quarantinedRaw = storage.getItem(QUARANTINED_REPORTS_STORAGE_KEY);
    expect(quarantinedRaw).toBeTruthy();
    expect(quarantinedRaw).toContain('rep-bad');
  });

  it('wraps saved reports with schema version 2 and clears legacy v1 key', () => {
    const storage = createMemoryStorage({
      [LEGACY_CUSTOM_REPORTS_STORAGE_KEY]: JSON.stringify([makeReport({ id: 'legacy-1' })]),
    });

    const writeRes = writeStoredCustomReports([makeReport({ id: 'rep-new' })], storage);
    expect(writeRes.persistedCount).toBe(1);
    expect(writeRes.notice).toBeNull();
    expect(storage.getItem(LEGACY_CUSTOM_REPORTS_STORAGE_KEY)).toBeNull();

    const parsed = JSON.parse(storage.getItem(CUSTOM_REPORTS_STORAGE_KEY) ?? '{}') as {
      version: number;
      reports: QaReport[];
    };
    expect(parsed.version).toBe(2);
    expect(parsed.reports).toHaveLength(1);
    expect(parsed.reports[0]?.id).toBe('rep-new');
  });

  it('merges cross-tab reports by ID without losing local or external reports', () => {
    const localOlder = makeReport({
      id: 'rep-local',
      executedAt: '2026-04-01T10:00:00.000Z',
    });
    const sharedLocal = makeReport({
      id: 'rep-shared',
      summary: 'Old summary',
      executedAt: '2026-04-01T11:00:00.000Z',
    });
    const externalNewer = makeReport({
      id: 'rep-external',
      executedAt: '2026-04-01T12:00:00.000Z',
    });
    const sharedExternal = makeReport({
      id: 'rep-shared',
      summary: 'Updated from second tab',
      executedAt: '2026-04-01T11:05:00.000Z',
    });

    const merged = mergeReportsById([localOlder, sharedLocal], [externalNewer, sharedExternal]);
    expect(merged.map((r) => r.id)).toEqual(['rep-external', 'rep-shared', 'rep-local']);
    expect(merged.find((r) => r.id === 'rep-shared')?.summary).toBe('Updated from second tab');
  });

  it('persists Clear local reports on sign out preference and clears storage when requested', () => {
    const storage = createMemoryStorage({
      [CUSTOM_REPORTS_STORAGE_KEY]: JSON.stringify({ version: 2, reports: [makeReport()] }),
      [QUARANTINED_REPORTS_STORAGE_KEY]: JSON.stringify({ version: 2, entries: [] }),
    });

    expect(readClearOnSignOutPreference(storage)).toBe(true);
    writeClearOnSignOutPreference(false, storage);
    expect(readClearOnSignOutPreference(storage)).toBe(false);

    clearStoredCustomReports(storage);
    expect(storage.getItem(CUSTOM_REPORTS_STORAGE_KEY)).toBeNull();
    expect(storage.getItem(QUARANTINED_REPORTS_STORAGE_KEY)).toBeNull();
  });

  it('safely handles nullish fields in CSV cell escaping and export', () => {
    expect(escapeCsvCell(undefined)).toBe('""');
    expect(escapeCsvCell(null)).toBe('""');
    expect(escapeCsvCell(-42.5)).toBe('"-42.5"');

    const reportWithMissingModel = {
      ...makeReport(),
      modelUsed: undefined as unknown as string,
    };
    const csv = formatReportAsCsv(reportWithMissingModel);
    expect(csv).toContain('FIN-PRC-001');
  });
});
