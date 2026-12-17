# Changelog

All notable changes to **LedgerGuard QA** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Audit Remediation Summary (`S1`–`S10`, `C1`–`C9`, `F1`–`F5`, `O1`–`O4`, `T1`–`T7`)
- **Security & Access (`S1`–`S10`)**:
  - **S1**: Bound unconfigured instances to `127.0.0.1` (`resolveBindHost`) until workspace password setup completes; required one-time `setupToken` on `POST /api/auth/setup`; stopped exposing `needsSetup` on `GET /api/auth/session` (`{ configured, authenticated }`).
  - **S2**: Hardened `readAuthConfig()` / `readAuthConfigAsync()` and `resolveSessionSecret()` to fail closed (`AuthConfigError`) on short, placeholder, or whitespace-only `LEDGERGUARD_ACCESS_PASSWORD` / `LEDGERGUARD_SESSION_SECRET` values.
  - **S3**: Updated `npm start` to execute cross-platform `NODE_ENV=production` `startServer()`, refused Vite dev middleware when `dist/index.html` exists without `--dev` (`shouldRefuseViteMiddleware`), and added a CI live production CSP smoke check verifying no `'unsafe-inline'` or `ws:` in `script-src`.
  - **S4**: Enforced in-memory `jti` session revocation on logout with automatic expiration pruning and tightened session TTL to 2 hours (`SESSION_TTL_MS`) with a 1-hour sliding refresh (`SLIDING_REFRESH_THRESHOLD_MS`).
  - **S5**: Added startup and first-`X-Forwarded-For` warnings when `TRUST_PROXY_HOPS=0`, alongside per-IP + global exponential `LoginBackoffTracker`.
  - **S6**: Switched password verification/hashing to async `crypto.scrypt` and removed duplicate startup hashing (`readAuthConfigAsync`).
  - **S7**: Added `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin` on `/api` responses, HSTS on `req.secure` or `TRUST_PROXY_HOPS > 0 && X-Forwarded-Proto=https`, and kept CSP `frame-ancestors 'self' https://aistudio.google.com`.
  - **S8**: Closed the CSV negative-expression injection bypass (`PURE_NEGATIVE_NUMBER_RE = /^-?\d+(\.\d+)?$/`) so expressions such as `-2+3+cmd|...` and `-1+1` are formula-escaped while pure negative numbers remain unquoted.
  - **S9**: Restricted `ACCOUNT_LABELLED_RE` to require >=4 digits and preserve delimiters without breaking prose, added unlabelled 9-digit SSN (`SSN_UNLABELLED_RE`) and bare JWT (`eyJ...`) redaction, preserved PAN trailing spaces, and enforced `screenshotRedactionConfirmed === true` on image submissions.
  - **S10**: Added `x-goog-api-key` to JSON and header redaction patterns in `sanitizeErrorForLog`.
- **Correctness (`C1`–`C9`)**:
  - **C1**: Replaced global sentence negation flipping with bounded-window clause negation (`isPrecedingNegationWithinWindow`) and separated ambiguous missing-mention guardrails (`warning`/`medium`) from explicit unsafe guardrail patterns or explicit negation (`failed`/`critical`).
  - **C2**: Derived deterministic title-hashed `FIN-AI-<SUITE>-<4HEX>` fallback codes in `resolveAiRuleCode` and logged warnings when unknown Gemini status/severity values fall back to defaults.
  - **C3**: Emitted full 64-character SHA-256 `inputHash`/`promptHash` values with canonical untrusted boundaries and CSV/JSON provenance fields.
  - **C4**: Renamed `CrossVenueSpread` to `CrossSourceSpread` (retaining a type alias), normalized ECB/Treasury `asOf` dates to ISO-8601 UTC (`normalizeIsoAsOf`), and clarified U.S. Treasury average monthly debt rate descriptions.
  - **C5**: Raised market force-refresh cooldown to 30 seconds, merged per-source cached quotes during partial upstream outages within `STALE_WHILE_ERROR_MS`, and surfaced `staleAgeSeconds` across `OverviewView` and `MarketFeedView`.
  - **C6**: Verified Persian ZWNJ and emoji ZWJ preservation under `sanitizeText`.
  - **C7**: Surfaced specific error messaging when JPEG SOF headers exceed the 1 MB metadata scan window.
  - **C8**: Emitted explicit non-applicable `FIN-GRD-002` checks for non-transactional categories and distinguished `promptFeedback.blockReason`, `MAX_TOKENS`, and safety finish reasons in `extractGeminiResponseText`.
  - **C9**: Aligned weighted vs. unweighted illustrative branch-coverage labels between `OverviewView` and `CoverageView`.
- **Frontend & State (`F1`–`F5`)**:
  - **F1**: Extracted `src/lib/reportStorage.ts` (`REPORT_SCHEMA_VERSION = 2`) with strict report schema validation, non-destructive corrupt-report quarantining, cross-tab `mergeReportsById` synchronization, and nullish-safe CSV cell escaping.
  - **F2**: Wired responsive screenshot validation and inline error rendering in `RunCheckView`.
  - **F3**: Isolated `/api/health` errors (`healthError`) from `marketError` in `src/App.tsx` with independent retry controls.
  - **F4**: Added `"Clear local reports on sign out"` toggle (defaulting to `true`) across `WorkspaceShell`, `AccessGate`, and `App`.
  - **F5**: Preserved `handleClearPrefill` stability and clean cancellation/timeout feedback across runner and market views.
- **Reliability & Ops (`O1`–`O4`)**:
  - **O1**: Added a 55-second request deadline (`AI_REQUEST_DEADLINE_MS` / `GEMINI_TOTAL_REQUEST_DEADLINE_MS`) composed with client disconnect across `/api/market/intelligence` and `/api/qa/analyze`, plus explicit `[2s, 5s]` backoff on HTTP `429` retries.
  - **O2**: Logged the active `GEMINI_MODEL` at startup via `validateGeminiModelAtStartup`.
  - **O3**: Changed startup model check to fail-fast on HTTP `404` when `GEMINI_API_KEY` is set unless `STRICT_GEMINI_MODEL_CHECK === 'false'`.
  - **O4**: Tightened upstream market JSON response cap (`MAX_UPSTREAM_JSON_BYTES`) to `256 KB` (`262,144` bytes).
- **Tooling & Quality (`T1`–`T7`)**:
  - **T1**: Enforced CI workflow checks (`bun install --frozen-lockfile`, `lint`, `test`, `test:coverage`, `build`, production server CSP smoke check).
  - **T2**: Added cross-platform `clean` script removing `dist` and `coverage`.
  - **T3**: Declared `react-is` explicitly as a runtime dependency in `package.json`.
  - **T4**: Normalized line endings to LF across the repository (`.editorconfig`, `.gitattributes`).
  - **T5**: Consolidated all server, library, and UI component tests (`components.test.tsx`, `reportStorage.spec.ts`) into a single unified Vitest runner (`npm test` -> `vitest run`).
  - **T6**: Updated `README.md`, `CHANGELOG.md`, `walkthrough.md`, and `.env.example` to accurately match current commands, limits, endpoints, and architecture.
  - **T7**: Cleaned up build config comments in `vite.config.ts` while preserving `DISABLE_HMR` support.

## [0.1.0] - 2026-12-13

### Added
- **Core Financial QA Workspace**: Built **LedgerGuard QA** with a landing overview (`LandingPage`) and persistent dark/light multi-view workspace (`WorkspaceShell`) covering `Overview`, `Live Market & AI`, `Run QA Check`, `Audit Reports`, and `Test Coverage`.
- **Server-Side Gemini Screen Auditing (`server/geminiQa.ts`)**: Integrated `@google/genai` via `/api/qa/analyze` to evaluate trading and financial screen specifications, state payloads, and uploaded UI screenshots alongside deterministic invariant pre-checks (`runStaticFinancialChecks`).
- **Real-Time Market Feeds & Gemini Intelligence (`server/marketData.ts`, `server/geminiIntelligence.ts`)**: Added live upstream data capture from Coinbase Spot API, CoinGecko Market API, ECB FX Reference (Frankfurter), and U.S. Treasury Fiscal Data (`/api/market/snapshot`), basis-point spread calculations, and grounded Gemini intelligence briefs (`/api/market/intelligence`).
- **Report Export (`src/lib/reportExport.ts`, `ReportsView`)**: Added formatted JSON and formula-injection-safe CSV export for the currently selected QA report.
- **Security & Validation (`server.ts`, `src/lib/validation.ts`)**: Enforced HTTP security headers, Zod request validation, safe URI sanitization, and `server/securityHeaders.test.ts`.
- **Sample Financial Audits & Coverage Matrix (`src/lib/sampleData.ts`, `CoverageView`)**: Included four pre-loaded financial QA audit reports, five logic coverage modules tracking 123 domain assertions, and three preset audit scenarios.
