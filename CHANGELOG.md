# Changelog

All notable changes to **LedgerGuard QA** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- **Multi-Criteria Search & Filtering (`ReportsView`, `src/lib/qaEngine.ts`, `CoverageView`)**:
  - Added unified search across rule codes, screen names, target routes, assertion titles, expected/observed details, and remediation notes.
  - Added combinable filters for assertion status (`all`, `failed`, `warning`, `passed`), severity (`critical`, `high`, `medium`, `low`), financial domain category, and QA check suite (`filterReportsWithAssertions`, `flattenFilteredAssertions`).
  - Added **By Report** and cross-screen **All Findings** display modes plus deep-linking from `CoverageView` rule badges into `ReportsView`.
- **Server Rate Limiting & Abuse Controls (`server/rateLimit.ts`, `server.ts`, `server/marketData.ts`)**:
  - Added sliding-window rate limiters (`15/min` on AI endpoints, `60/min` on market snapshots) returning `429` and `Retry-After`.
  - Added a 5-second force-refresh cooldown and single-flight request coalescing (`inFlightSnapshotPromise`) for upstream market fetches.
  - Added `isSameOriginRequest` and `requireJsonAndSameOrigin` middleware (`403` cross-origin, `415` non-JSON) and strict `intelligenceRequestSchema` validation.
- **Security Audit Documentation (`walkthrough.md`)**: Documented the full security review summary, safeguard inventory, and step-by-step verification traces.
- **Interactive Recharts Severity Visualization (`SeverityBreakdownChart`)**: Added an interactive Recharts breakdown of QA assertion failures and warnings by severity tier (**Critical**, **Warning**, **Info**) on the Overview dashboard (`OverviewView`), supporting Bar and Donut chart modes, custom theme-aware tooltips, clickable bars/slices/legend filters, and one-click drill-down to matching audit reports.
- **Severity Aggregation Logic (`src/lib/qaEngine.ts`)**: Added `classifyAssertionSeverityTier` and `computeSeverityBreakdown` pure functions along with unit test coverage in `src/lib/qaEngine.test.ts`.
- **Expanded Automated Test Suite**: Expanded coverage to 25 unit and HTTP integration tests across `server/securityHeaders.test.ts`, `src/lib/qaEngine.test.ts`, `src/lib/marketUtils.test.ts`, and `src/lib/reportExport.test.ts`, including negation-aware static checks and same-origin enforcement.

### Changed
- **Runtime & Package Metadata**:
  - Renamed the package to `ledgerguard`, promoted the package version to `1.0.0`, and declared Node.js `>=22`.
  - Removed unused `esbuild` and `autoprefixer` dependencies that could conflict with Vite package resolution.
  - Replaced the Unix-only `clean` script with a cross-platform Node.js implementation and enabled strict TypeScript checking.
- **Gemini Runtime Configuration**:
  - Added `GEMINI_MODEL` support for both QA and intelligence requests, with `gemini-2.5-flash` as the default.
  - Replaced AI assertion collision-prone `Date.now()` identifiers with namespaced rule codes and unique UUID assertion/report IDs.
  - Hardened untrusted prompt tag stripping and text sanitization for bidi and zero-width characters.
- **API Routing & Request Identity**:
  - `/api/*` requests that do not match a registered endpoint now return a JSON `404` instead of falling through to the SPA.
  - Mutating API endpoints now require an `Origin` header matching the request host; requests without an origin or with a mismatched origin are rejected.
  - Rate-limit buckets now use the server-resolved client address rather than the spoofable first `X-Forwarded-For` value.
- **Hardened Upload, Prompt, URL & Export Safeguards**:
  - Verified decoded PNG, JPEG, and WebP magic header bytes (`hasValidImageMagicBytes`) in `qaAnalysisRequestSchema`.
  - Scoped Express JSON limits per route (`32kb` on `/api/market/intelligence`, `6mb` on `/api/qa/analyze`) and added `X-Permitted-Cross-Domain-Policies: none`.
  - Wrapped untrusted screen metadata and specifications in `<untrusted_screen_metadata>` and `<untrusted_screen_specification>` prompt boundaries (`server/geminiQa.ts`) and added token/key log redaction (`sanitizeErrorForLog`).
  - Enforced `redirect: 'error'` and JSON `Content-Type` checks on upstream market API fetches (`server/marketData.ts`).
  - Blocked embedded URL credentials in `isSafeHttpUrl` and `isValidTargetRoute`, filtered `MarketFeedView` grounding links via `isSafeHttpUrl`, hardened `localStorage` report hydration (`src/App.tsx`), and expanded CSV formula escaping to handle leading whitespace (`/^\s*[=+\-@\t\r]/` in `src/lib/reportExport.ts`).
- **Documentation (`README.md`, `CHANGELOG.md`)**: Reorganized `README.md` with clear sections, updated project file trees, API limits/guards, multi-criteria filtering docs, and verified security controls.

### Fixed
- **False-Positive Static Checks**: Expanded guardrail, disclosure, accessibility, precision, and boundary keyword matching to recognize variants such as `idempotency`, `confirmation`, `fees`, `limits`, and `labels`.
- **Negation Handling**: Prevented static rules from passing when specifications explicitly state `no`, `not`, `never`, `without`, `missing`, or `lacks` for the required safeguard.
- **Severity Consistency**: Aligned warning classification so `critical` warnings remain **Warning** findings rather than being promoted inconsistently to **Critical**.
- **CSV Negative Values**: Preserved negative numeric values such as `-100` without converting them into spreadsheet formula prefixes.
- **Report ID Duplicates**: Removed concurrent report and AI assertion ID collisions caused by millisecond timestamps.

## [0.1.0] - 2026-12-13

### Added
- **Core Financial QA Workspace**: Built **LedgerGuard QA** with a landing overview (`LandingPage`) and persistent dark/light multi-view workspace (`WorkspaceShell`) covering `Overview`, `Live Market & AI`, `Run QA Check`, `Audit Reports`, and `Test Coverage`.
- **Server-Side Gemini Screen Auditing (`server/geminiQa.ts`)**: Integrated `@google/genai` with a configurable `GEMINI_MODEL` (default `gemini-2.5-flash`) via `/api/qa/analyze` to evaluate trading and financial screen specifications, state payloads, and uploaded UI screenshots alongside deterministic invariant pre-checks (`runStaticFinancialChecks`).
- **Real-Time Market Feeds & Gemini Intelligence (`server/marketData.ts`, `server/geminiIntelligence.ts`)**: Added live upstream data capture from Coinbase Spot API, CoinGecko Market API, ECB FX Reference (Frankfurter), and U.S. Treasury Fiscal Data (`/api/market/snapshot`), cross-venue spread calculations in basis points, and grounded Gemini intelligence briefs (`/api/market/intelligence`).
- **Report Export (`src/lib/reportExport.ts`, `ReportsView`)**: Added formatted JSON and formula-injection-safe CSV export for the currently selected QA report, backed by unit tests in `src/lib/reportExport.test.ts`.
- **Security & Validation (`server.ts`, `src/lib/validation.ts`)**: Enforced strict HTTP security headers (CSP, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Resource-Policy`, HSTS over HTTPS), Zod request validation, safe URI sanitization, and `server/securityHeaders.test.ts`.
- **Sample Financial Audits & Coverage Matrix (`src/lib/sampleData.ts`, `CoverageView`)**: Included four pre-loaded financial QA audit reports, five logic coverage modules tracking 123 domain assertions, and three preset audit scenarios.

### Changed
- **UI & Responsiveness Polish**: Refined layouts across desktop (`1440px`), mobile (`390px`), light mode, and dark mode—adding an asymmetric landing capabilities grid, a two-column QA check runner with sticky presets and live rates, responsive filter controls, automatic view-switch scroll resets, unclipped coverage chart axis labels, and a `"Back to Overview Site"` control in the mobile navigation drawer.
