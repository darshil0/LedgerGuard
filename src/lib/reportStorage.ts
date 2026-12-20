import { isSafeHttpUrl } from './marketUtils.ts';
import type { AssertionRemediation, QaAssertion, QaReport, RemediationMap } from './types.ts';
import { CHECK_SUITES, isValidTargetRoute, SCREEN_CATEGORIES } from './validation.ts';

export const REPORT_SCHEMA_VERSION = 2;
export const BACKUP_SCHEMA_VERSION = 1;
export const CUSTOM_REPORTS_STORAGE_KEY = 'ledgerguard_custom_reports_v2';
export const LEGACY_CUSTOM_REPORTS_STORAGE_KEY = 'ledgerguard_custom_reports_v1';
export const QUARANTINED_REPORTS_STORAGE_KEY = 'ledgerguard_quarantined_reports_v2';
export const REMEDIATION_STORAGE_KEY = 'ledgerguard_remediation_v1';
export const CLEAR_ON_SIGNOUT_STORAGE_KEY = 'ledgerguard_clear_reports_on_signout_v1';
export const MAX_STORED_REPORTS = 100;
export const MAX_STORED_REPORTS_CHARS = 2_000_000;
export const MAX_QUARANTINE_CHARS = 250_000;
export const MAX_BACKUP_BYTES = 2_500_000;
export const MAX_REMEDIATION_ENTRIES = 2_000;

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const VALID_SUITE_SET = new Set<string>(CHECK_SUITES);
const VALID_CATEGORY_SET = new Set<string>(SCREEN_CATEGORIES);

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function isValidStoredAssertion(item: unknown): item is QaAssertion {
  if (!item || typeof item !== 'object') return false;
  const a = item as Record<string, unknown>;
  return (
    typeof a.id === 'string' &&
    a.id.length > 0 &&
    typeof a.ruleCode === 'string' &&
    a.ruleCode.length > 0 &&
    typeof a.title === 'string' &&
    typeof a.suite === 'string' &&
    VALID_SUITE_SET.has(a.suite) &&
    (a.status === 'passed' || a.status === 'warning' || a.status === 'failed') &&
    (a.severity === 'critical' ||
      a.severity === 'high' ||
      a.severity === 'medium' ||
      a.severity === 'low') &&
    typeof a.expected === 'string' &&
    typeof a.actual === 'string' &&
    typeof a.remediation === 'string' &&
    (a.source === undefined || a.source === 'static' || a.source === 'gemini')
  );
}

export function isValidStoredReport(item: unknown): item is QaReport {
  if (!item || typeof item !== 'object') return false;
  const r = item as Record<string, unknown>;
  const hasValidHeader =
    typeof r.id === 'string' &&
    r.id.trim().length > 0 &&
    typeof r.screenName === 'string' &&
    r.screenName.trim().length > 0 &&
    typeof r.category === 'string' &&
    VALID_CATEGORY_SET.has(r.category) &&
    (r.environment === 'Staging' ||
      r.environment === 'Production' ||
      r.environment === 'Sandbox') &&
    (r.status === 'passed' || r.status === 'warning' || r.status === 'failed') &&
    typeof r.passCount === 'number' &&
    Number.isInteger(r.passCount) &&
    r.passCount >= 0 &&
    typeof r.warningCount === 'number' &&
    Number.isInteger(r.warningCount) &&
    r.warningCount >= 0 &&
    typeof r.failCount === 'number' &&
    Number.isInteger(r.failCount) &&
    r.failCount >= 0 &&
    typeof r.durationMs === 'number' &&
    Number.isFinite(r.durationMs) &&
    r.durationMs >= 0 &&
    typeof r.executedAt === 'string' &&
    !Number.isNaN(Date.parse(r.executedAt)) &&
    typeof r.summary === 'string' &&
    typeof r.modelUsed === 'string' &&
    r.modelUsed.trim().length > 0 &&
    Array.isArray(r.suitesRun) &&
    r.suitesRun.every((s) => typeof s === 'string' && VALID_SUITE_SET.has(s)) &&
    (r.source === 'sample' ||
      r.source === 'gemini' ||
      r.source === 'static' ||
      r.source === 'mixed') &&
    Array.isArray(r.assertions) &&
    (r.parentReportId === undefined ||
      (typeof r.parentReportId === 'string' && r.parentReportId.length <= 120)) &&
    (r.specificationSnapshot === undefined ||
      (typeof r.specificationSnapshot === 'string' && r.specificationSnapshot.length <= 12_000));

  if (!hasValidHeader) return false;

  const counts = { passed: 0, warning: 0, failed: 0 };
  for (const assertion of r.assertions as unknown[]) {
    if (!isValidStoredAssertion(assertion)) return false;
    counts[assertion.status] += 1;
  }

  return (
    r.passCount === counts.passed &&
    r.warningCount === counts.warning &&
    r.failCount === counts.failed
  );
}

function sanitizeStoredReport(report: QaReport): QaReport {
  return {
    ...report,
    targetRoute:
      typeof report.targetRoute === 'string' && isValidTargetRoute(report.targetRoute)
        ? report.targetRoute
        : undefined,
    groundingSources: Array.isArray(report.groundingSources)
      ? report.groundingSources.filter(
          (s) =>
            s &&
            typeof s.title === 'string' &&
            typeof s.uri === 'string' &&
            isSafeHttpUrl(s.uri)
        )
      : undefined,
  };
}

export interface StoredReportsLoadResult {
  reports: QaReport[];
  quarantinedCount: number;
}

function saveQuarantinedEntries(storage: StorageLike, entries: unknown[]): void {
  if (entries.length === 0) return;
  try {
    const payload = JSON.stringify({
      version: REPORT_SCHEMA_VERSION,
      quarantinedAt: new Date().toISOString(),
      entries: entries.slice(0, 25),
    });
    if (payload.length <= MAX_QUARANTINE_CHARS) {
      storage.setItem(QUARANTINED_REPORTS_STORAGE_KEY, payload);
    }
  } catch {
    // Best-effort quarantine only
  }
}

export function readStoredCustomReports(
  storage: StorageLike | null = getDefaultStorage()
): StoredReportsLoadResult {
  if (!storage) return { reports: [], quarantinedCount: 0 };

  try {
    const rawV2 = storage.getItem(CUSTOM_REPORTS_STORAGE_KEY);
    const rawLegacy = rawV2 ? null : storage.getItem(LEGACY_CUSTOM_REPORTS_STORAGE_KEY);
    const raw = rawV2 ?? rawLegacy;
    if (!raw) return { reports: [], quarantinedCount: 0 };

    const parsed = JSON.parse(raw) as unknown;
    let items: unknown[] | null = null;
    if (Array.isArray(parsed)) {
      items = parsed;
    } else if (parsed && typeof parsed === 'object') {
      const container = parsed as Record<string, unknown>;
      if (
        container.version === REPORT_SCHEMA_VERSION &&
        Array.isArray(container.reports)
      ) {
        items = container.reports;
      }
    }

    if (!items) {
      saveQuarantinedEntries(storage, [parsed]);
      return { reports: [], quarantinedCount: 1 };
    }

    const valid: QaReport[] = [];
    const invalid: unknown[] = [];

    for (const entry of items) {
      if (isValidStoredReport(entry)) {
        valid.push(sanitizeStoredReport(entry));
      } else {
        invalid.push(entry);
      }
    }

    if (invalid.length > 0) {
      saveQuarantinedEntries(storage, invalid);
    }

    return {
      reports: valid.slice(0, MAX_STORED_REPORTS),
      quarantinedCount: invalid.length,
    };
  } catch {
    console.error('Stored QA reports could not be read; ignoring invalid browser storage.');
    return { reports: [], quarantinedCount: 1 };
  }
}

export interface StoredReportsWriteResult {
  persistedCount: number;
  notice: string | null;
}

export function writeStoredCustomReports(
  reports: QaReport[],
  storage: StorageLike | null = getDefaultStorage()
): StoredReportsWriteResult {
  if (!storage) return { persistedCount: 0, notice: null };

  let bounded = reports.slice(0, MAX_STORED_REPORTS);
  const serialize = (list: QaReport[]) =>
    JSON.stringify({
      version: REPORT_SCHEMA_VERSION,
      reports: list,
    });

  let serialized = serialize(bounded);
  while (serialized.length > MAX_STORED_REPORTS_CHARS && bounded.length > 1) {
    bounded = bounded.slice(0, -1);
    serialized = serialize(bounded);
  }

  if (serialized.length > MAX_STORED_REPORTS_CHARS) {
    return {
      persistedCount: 0,
      notice:
        'Reports could not be fully saved: The latest QA report exceeds the local storage limit and was not persisted.',
    };
  }

  storage.setItem(CUSTOM_REPORTS_STORAGE_KEY, serialized);
  storage.removeItem(LEGACY_CUSTOM_REPORTS_STORAGE_KEY);

  return {
    persistedCount: bounded.length,
    notice:
      bounded.length < reports.length
        ? `Only the newest ${bounded.length} reports fit within the browser storage limit.`
        : null,
  };
}

export function mergeReportsById(
  local: QaReport[],
  external: QaReport[]
): QaReport[] {
  const merged = new Map<string, QaReport>();
  for (const report of external) {
    merged.set(report.id, report);
  }
  for (const report of local) {
    if (!merged.has(report.id)) {
      merged.set(report.id, report);
    }
  }
  return Array.from(merged.values())
    .sort((a, b) => Date.parse(b.executedAt) - Date.parse(a.executedAt))
    .slice(0, MAX_STORED_REPORTS);
}

export function clearStoredCustomReports(
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.removeItem(CUSTOM_REPORTS_STORAGE_KEY);
    storage.removeItem(LEGACY_CUSTOM_REPORTS_STORAGE_KEY);
    storage.removeItem(QUARANTINED_REPORTS_STORAGE_KEY);
    storage.removeItem(REMEDIATION_STORAGE_KEY);
  } catch {
    // Ignore storage removal failures
  }
}

export function isValidRemediationEntry(value: unknown): value is AssertionRemediation {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  const validStatus =
    entry.status === 'open' ||
    entry.status === 'resolved' ||
    entry.status === 'accepted_risk';
  const validNote =
    entry.note === undefined ||
    (typeof entry.note === 'string' && entry.note.length <= 500);
  const validUpdatedAt =
    typeof entry.updatedAt === 'string' && !Number.isNaN(Date.parse(entry.updatedAt));
  return validStatus && validNote && validUpdatedAt;
}

export function readRemediationMap(
  storage: StorageLike | null = getDefaultStorage()
): RemediationMap {
  if (!storage) return {};
  try {
    const raw = storage.getItem(REMEDIATION_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: RemediationMap = {};
    let count = 0;
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (count >= MAX_REMEDIATION_ENTRIES) break;
      if (key.length > 0 && key.length <= 240 && isValidRemediationEntry(val)) {
        out[key] = val;
        count += 1;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function writeRemediationMap(
  map: RemediationMap,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    const entries = Object.entries(map).slice(0, MAX_REMEDIATION_ENTRIES);
    storage.setItem(REMEDIATION_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Best-effort persistence only
  }
}

export function formatReportsBackupJson(
  customReports: QaReport[],
  remediationMap: RemediationMap
): string {
  return JSON.stringify(
    {
      format: 'ledgerguard-backup',
      version: BACKUP_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      reports: customReports.slice(0, MAX_STORED_REPORTS),
      remediationMap,
    },
    null,
    2
  );
}

export type BackupImportResult =
  | {
      ok: true;
      reports: QaReport[];
      remediationMap: RemediationMap;
      skippedReports: number;
      skippedRemediation: number;
    }
  | { ok: false; error: string };

export function parseReportsBackupJson(rawText: string): BackupImportResult {
  if (rawText.length > MAX_BACKUP_BYTES) {
    return { ok: false, error: 'Backup file exceeds the 2.5 MB import limit.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'Selected file is not valid JSON.' };
  }

  let rawReports: unknown[] | null = null;
  let rawRemediation: Record<string, unknown> | null = null;

  if (Array.isArray(parsed)) {
    rawReports = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const container = parsed as Record<string, unknown>;
    if (Array.isArray(container.reports)) {
      rawReports = container.reports;
    } else if (isValidStoredReport(container)) {
      // Allow importing a single exported QA report JSON directly
      rawReports = [container];
    }
    if (
      container.remediationMap &&
      typeof container.remediationMap === 'object' &&
      !Array.isArray(container.remediationMap)
    ) {
      rawRemediation = container.remediationMap as Record<string, unknown>;
    }
  }

  if (!rawReports) {
    return {
      ok: false,
      error: 'Unrecognized JSON format. Select a LedgerGuard backup or single QA report export.',
    };
  }

  const validReports: QaReport[] = [];
  let skippedReports = 0;
  for (const item of rawReports.slice(0, MAX_STORED_REPORTS)) {
    if (isValidStoredReport(item)) {
      validReports.push(sanitizeStoredReport(item));
    } else {
      skippedReports += 1;
    }
  }
  if (rawReports.length > MAX_STORED_REPORTS) {
    skippedReports += rawReports.length - MAX_STORED_REPORTS;
  }

  const remediationMap: RemediationMap = {};
  let skippedRemediation = 0;
  if (rawRemediation) {
    for (const [key, val] of Object.entries(rawRemediation)) {
      if (
        Object.keys(remediationMap).length < MAX_REMEDIATION_ENTRIES &&
        key.length > 0 &&
        key.length <= 240 &&
        isValidRemediationEntry(val)
      ) {
        remediationMap[key] = val;
      } else {
        skippedRemediation += 1;
      }
    }
  }

  if (validReports.length === 0 && Object.keys(remediationMap).length === 0) {
    return {
      ok: false,
      error: 'Backup contains no valid QA reports or remediation entries to import.',
    };
  }

  return {
    ok: true,
    reports: validReports,
    remediationMap,
    skippedReports,
    skippedRemediation,
  };
}

export function readClearOnSignOutPreference(
  storage: StorageLike | null = getDefaultStorage()
): boolean {
  if (!storage) return true;
  try {
    const raw = storage.getItem(CLEAR_ON_SIGNOUT_STORAGE_KEY);
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function writeClearOnSignOutPreference(
  clearOnSignOut: boolean,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(CLEAR_ON_SIGNOUT_STORAGE_KEY, clearOnSignOut ? 'true' : 'false');
  } catch {
    // Ignore preference persistence errors
  }
}
