# Changelog

All notable changes to **LedgerGuard QA** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Audit finding IDs are kept in parentheses at the end of each entry for traceability: `S` = security, `C` = correctness, `F` = frontend and state, `O` = reliability and operations, `T` = tooling and quality. Entries marked **Breaking** change behavior that existing deployments or API clients may depend on.

## [Unreleased]

### Added

- **Re-run & Regression Diffing**: Persisted optional `parentReportId` and redacted `specificationSnapshot` (capped at 12,000 chars) on new reports (`server/geminiQa.ts`, `src/lib/validation.ts`), added **Re-run Audit** prefill linkage in `RunCheckView` and `ReportsView`, and added `computeReportDiff` with an inline **Compare vs baseline** diff panel covering regressions, fixes, additions, removals, unchanged checks, and pass-rate/severity deltas.
- **Assertion Remediation Tracking**: Added `RemediationMap` persistence (`REMEDIATION_STORAGE_KEY`, capped at 2,000 entries, cleared with custom reports on sign-out when enabled), `makeRemediationKey` / `summarizeRemediation` helpers, inline `Open` / `Resolved` / `Accepted Risk` status selectors with optional note editing across both `ReportsView` modes, report header roll-ups, and open-count indicators in the Overview ledger.
- **JSON Backup Export & Import**: Added `formatReportsBackupJson` and validated `parseReportsBackupJson` (`BACKUP_SCHEMA_VERSION = 1`, `MAX_BACKUP_BYTES = 2.5 MB`) with **Export Backup** / **Import Backup** controls in `ReportsView` supporting full backups, raw arrays, and single exported reports while skipping invalid entries.
- **Live Vitest Coverage Endpoint**: Added `server/coverageData.ts` (`parseVitestCoverageSummary`, `readLiveVitestCoverage`, 1 MB file cap) and authenticated `GET /api/coverage` (`Cache-Control: no-store`) wired into `CoverageView` and `OverviewView`, with a manual **Refresh Coverage** control and graceful fallback to illustrative sample modules.
- **Overview Pass-Rate Trend Chart, Time-Range Filters & Rich Tooltips**: Added `computePassRateTrend`, `filterReportsByTimeRange` (`AuditTimeRange`), and `src/components/PassRateTrendChart.tsx` (Recharts `ComposedChart` with per-run pass rate area, 3-run rolling average dashed line, click-to-inspect points, `vs first run` delta, remediation rail, and live vs sample branch coverage readout). Added **Last 7 Days**, **Last 30 Days**, and **All Time** filter buttons above the chart in `OverviewView` (updating all charts and the audit ledger together, with a **Show All Time** empty-state reset) and enhanced `TrendTooltip` with full UTC timestamps (including year), domain/environment metadata, cumulative `Total audits`, explicit `Passed assertions`, prior-run delta, warnings/failures, open failures, resolved/accepted risk counts, and a dashed crosshair cursor.
- `clean` script that removes `dist` and `coverage` on all platforms. (T2)
- Explicit non-applicable `FIN-GRD-002` checks for non-transactional categories. (C8)
- `src/lib/reportStorage.ts` (`REPORT_SCHEMA_VERSION = 2`) with strict report schema validation, non-destructive quarantining of corrupt reports, and cross-tab synchronization through `mergeReportsById`. (F1)
- Responsive screenshot validation with inline error rendering in `RunCheckView`. (F2)
- "Clear local reports on sign out" toggle, defaulting to `true`, across `WorkspaceShell`, `AccessGate`, and `App`. (F4)
- 55-second AI request deadline (`AI_REQUEST_DEADLINE_MS` / `GEMINI_TOTAL_REQUEST_DEADLINE_MS`), composed with client disconnect, on `/api/market/intelligence` and `/api/qa/analyze`. (O1)
- Startup logging of the active `GEMINI_MODEL` through `validateGeminiModelAtStartup`. (O2)

### Changed

- Replaced the static 4-card KPI strip in `OverviewView` with the interactive `PassRateTrendChart` time-series dashboard.
- Gemini findings without a rule code now receive a deterministic, title-hashed fallback code in the form `FIN-AI-<SUITE>-<4HEX>` (`resolveAiRuleCode`), and unknown Gemini status or severity values log a warning before falling back to defaults. (C2)
- `inputHash` and `promptHash` are now emitted as full 64-character SHA-256 values with canonical untrusted-content boundaries, and provenance fields are included in CSV and JSON exports. (C3)
- Renamed `CrossVenueSpread` to `CrossSourceSpread`; `CrossVenueSpread` is retained as a type alias. Clarified the U.S. Treasury average monthly debt rate descriptions. (C4)
- Raised the market force-refresh cooldown to 30 seconds. During partial upstream outages, per-source cached quotes are merged within `STALE_WHILE_ERROR_MS`, and `staleAgeSeconds` is shown in `OverviewView` and `MarketFeedView`. (C5)
- Cancellation and timeout feedback is consistent across the runner and market views, and `handleClearPrefill` remains referentially stable. (F5)
- HTTP `429` responses from Gemini are retried with an explicit `[2s, 5s]` backoff. (O1)
- **Breaking:** Startup now fails fast on an HTTP `404` from the Gemini model check when `GEMINI_API_KEY` is set, unless `STRICT_GEMINI_MODEL_CHECK` is `false`. (O3)
- Reduced the upstream market JSON response cap (`MAX_UPSTREAM_JSON_BYTES`) to 256 KB (262,144 bytes). (O4)
- CI now runs `bun install --frozen-lockfile`, `lint`, `test`, `test:coverage`, and `build`, followed by a live production-server CSP smoke check that verifies `script-src` contains neither `'unsafe-inline'` nor `ws:`. (S3, T1)
- Normalized line endings to LF across the repository (`.editorconfig`, `.gitattributes`). (T4)
- Consolidated all server, library, and UI component tests (including `components.test.tsx` and `reportStorage.spec.ts`) into a single Vitest runner: `npm test` runs `vitest run`. (T5)
- Updated `README.md`, `CHANGELOG.md`, `walkthrough.md`, and `.env.example` to match current commands, limits, endpoints, and architecture. (T6)
- Cleaned up build configuration comments in `vite.config.ts`; `DISABLE_HMR` support is unchanged. (T7)

### Fixed

- Negation handling in guardrail checks now uses a bounded-window, clause-level check (`isPrecedingNegationWithinWindow`) instead of flipping negation across a whole sentence. Ambiguous missing-mention guardrails are reported as `warning` / `medium`, while explicit unsafe guardrail patterns or explicit negation are reported as `failed` / `critical`. (C1)
- ECB and Treasury `asOf` dates are normalized to ISO-8601 UTC (`normalizeIsoAsOf`). (C4)
- A JPEG whose SOF header lies beyond the 1 MB metadata scan window now produces a specific error message. (C7)
- `extractGeminiResponseText` now distinguishes `promptFeedback.blockReason`, `MAX_TOKENS`, and safety finish reasons. (C8)
- Weighted and unweighted illustrative branch-coverage labels are now consistent between `OverviewView` and `CoverageView`. (C9)
- CSV cell escaping is now nullish-safe. (F1)
- `/api/health` errors (`healthError`) are isolated from `marketError` in `src/App.tsx`, each with its own retry control. (F3)
- `react-is` is now declared explicitly as a runtime dependency in `package.json`. (T3)

### Security

- **Breaking:** Unconfigured instances bind to `127.0.0.1` (`resolveBindHost`) until workspace password setup completes. (S1)
- **Breaking:** `POST /api/auth/setup` now requires a one-time `setupToken`. (S1)
- **Breaking:** `GET /api/auth/session` no longer returns `needsSetup`; the response is now `{ configured, authenticated }`. (S1)
- **Breaking:** `readAuthConfig()`, `readAuthConfigAsync()`, and `resolveSessionSecret()` now fail closed with `AuthConfigError` when `LEDGERGUARD_ACCESS_PASSWORD` or `LEDGERGUARD_SESSION_SECRET` is too short, a placeholder value, or whitespace-only. (S2)
- `npm start` now runs `startServer()` with a cross-platform `NODE_ENV=production`. The server refuses to attach Vite dev middleware when `dist/index.html` exists unless `--dev` is passed (`shouldRefuseViteMiddleware`). (S3)
- Logout revokes the session `jti` in memory, and expired revocations are pruned automatically. Revocations are held in memory only and do not persist across restarts. (S4)
- Session TTL reduced to 2 hours (`SESSION_TTL_MS`) with a 1-hour sliding refresh (`SLIDING_REFRESH_THRESHOLD_MS`). (S4)
- Added startup and first-`X-Forwarded-For` warnings when `TRUST_PROXY_HOPS=0`. Login attempts are throttled by `LoginBackoffTracker` (per-IP and global exponential backoff). (S5)
- Password hashing and verification now use async `crypto.scrypt`, and duplicate hashing at startup was removed (`readAuthConfigAsync`). (S6)
- Added `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Resource-Policy: same-origin` on `/api` responses. HSTS is sent when `req.secure` is true, or when `TRUST_PROXY_HOPS > 0` and `X-Forwarded-Proto` is `https`. CSP `frame-ancestors 'self' https://aistudio.google.com` is unchanged. (S7)
- Closed a CSV formula-injection bypass: expressions that begin with a negative number, such as `-2+3+cmd|...` and `-1+1`, are now escaped, while purely numeric values (`PURE_NEGATIVE_NUMBER_RE = /^-?\d+(\.\d+)?$/`) remain unquoted. (S8)
- `ACCOUNT_LABELLED_RE` now requires at least 4 digits and preserves delimiters so surrounding prose is not altered. (S9)
- Added redaction for unlabelled 9-digit SSNs (`SSN_UNLABELLED_RE`) and bare JWTs (`eyJ...`), and PAN redaction now preserves trailing spaces. (S9)
- Image submissions now require `screenshotRedactionConfirmed === true`. (S9)
- Added `x-goog-api-key` to the JSON and header redaction patterns in `sanitizeErrorForLog`. (S10)

## [0.1.0] - 2026-12-13

### Added

- **Core Financial QA Workspace**: Built **LedgerGuard QA** with a landing overview (`LandingPage`) and a persistent dark/light multi-view workspace (`WorkspaceShell`) covering `Overview`, `Live Market & AI`, `Run QA Check`, `Audit Reports`, and `Test Coverage`.
- **Server-Side Gemini Screen Auditing (`server/geminiQa.ts`)**: Integrated `@google/genai` through `/api/qa/analyze` to evaluate trading and financial screen specifications, state payloads, and uploaded UI screenshots alongside deterministic invariant pre-checks (`runStaticFinancialChecks`).
- **Real-Time Market Feeds & Gemini Intelligence (`server/marketData.ts`, `server/geminiIntelligence.ts`)**: Added live upstream data capture from the Coinbase Spot API, CoinGecko Market API, ECB FX Reference (Frankfurter), and U.S. Treasury Fiscal Data (`/api/market/snapshot`), basis-point spread calculations, and grounded Gemini intelligence briefs (`/api/market/intelligence`).
- **Report Export (`src/lib/reportExport.ts`, `ReportsView`)**: Added formatted JSON and formula-injection-safe CSV export for the currently selected QA report.
- **Security & Validation (`server.ts`, `src/lib/validation.ts`)**: Enforced HTTP security headers, Zod request validation, and safe URI sanitization, with tests in `server/securityHeaders.test.ts`.
- **Sample Financial Audits & Coverage Matrix (`src/lib/sampleData.ts`, `CoverageView`)**: Included four pre-loaded financial QA audit reports, five logic coverage modules tracking 123 domain assertions, and three preset audit scenarios.

[Unreleased]: https://github.com/darshil0/LedgerGuard/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/darshil0/LedgerGuard/releases/tag/v0.1.0
