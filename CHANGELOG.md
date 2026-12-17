# Changelog

All notable changes to **LedgerGuard QA** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Security & Correctness Remediation
- **Authentication, Session Revocation & Production Mode (`server/auth.ts`, `server.ts`, `package.json`, `src/components/AccessGate.tsx`)**:
  - Closed unauthenticated first-run setup takeover by requiring a one-time server `setupToken` (`LEDGERGUARD_SETUP_TOKEN` or startup-logged token) on `POST /api/auth/setup`.
  - Changed `readAuthConfig()` and `resolveSessionSecret()` to fail closed (`AuthConfigError`) when an environment password or session secret is explicitly set to a short or placeholder value.
  - Switched `npm start` to run `node server.ts --production` (enforcing strict production `script-src`/`connect-src` CSP without dev middleware) and added server-side session `jti` revocation on `POST /api/auth/logout`.
  - Switched login/setup password hashing to async `scrypt` so requests do not block the Node event loop, eliminated duplicate startup hashing, serialized concurrent `POST /api/auth/setup` attempts with an in-flight lock (`409`), synced `AccessGate` to probe `/api/auth/session` on `401` so server restarts transition cleanly back to setup mode, added workspace-wide secondary login throttling, normalized IPv4-mapped IPv6 addresses in `rateLimit.ts`, and added `Cross-Origin-Opener-Policy: same-origin-allow-popups`.
- **CSV Injection, Privacy Redaction & Log Sanitization (`src/lib/reportExport.ts`, `src/lib/privacy.ts`, `server/logging.ts`)**:
  - Closed the CSV negative-expression bypass so payloads like `-1+1` and `-2+3+cmd|...` are prefixed while pure negative numbers (`-100`, `-5.25`) remain unescaped; added `Source`, `Request ID`, `Input Hash`, and `Prompt Hash` columns to CSV exports.
  - Updated `redactSensitiveText` to require digits in labelled account/routing identifiers (leaving prose such as `"Account: overdrawn state"` and `"Account is frozen"` intact) while masking dot/NBSP PANs, spaced SSNs, email addresses, dashed/dotted/parenthesized phone numbers, labelled dates of birth (`DOB:`), `Bearer` tokens, and GitHub/GitLab/API tokens without affecting operational fields like `record_date`.
  - Extended `sanitizeErrorForLog` to redact JSON-formatted secrets (`api_key`, `password`, `refresh_token`, `clientSecret`, `secretKey`) and HTTP header tokens (`X-Api-Key`, `X-Auth-Token`, `Api-Key`, `Authorization`, `Proxy-Authorization`, `Cookie`, `Set-Cookie`) alongside Bearer/query secrets.
- **Static QA Semantics, Gemini Pipeline & Market Feed Resilience (`src/lib/qaEngine.ts`, `src/lib/validation.ts`, `server/geminiClient.ts`, `server/geminiQa.ts`, `server/geminiIntelligence.ts`, `server/marketData.ts`)**:
  - Extracted `splitAnalysisClauses`, `isTermNegatedInClause`, and `mentionsPositiveTerm` in `src/lib/qaEngine.ts` to isolate sentences, contrast pivots (`but`/`however`/`yet`/`instead`), and independent clauses while preserving comma/disjunction negated lists (`"No confirmation modal, idempotency key, or lock is implemented"`), double negations (`"never hidden"`, `"is not missing"`), and negated unsafe float mentions (`"Never use parseFloat or toFixed"`); aligned `computeDashboardMetrics` branch coverage with `calculateCoverageStats`.
  - Preserved valid non-colliding model rule codes (`FIN-AI-*` fallback when missing or colliding with static rules), filtered `null`/non-object model array elements and normalized mixed-case `suite`/`status`/`severity` values in `normalizeGeminiAssertions` and `geminiIntelligence`, enforced plain-object validation in `tryParseJsonBrief` and `isSafeHttpUrl` checks on fallback market snapshot sources, scoped Search fallback away from generic 5xx server failures, replaced the template `User-Agent` header with `LedgerGuard-QA/1.0`, capped AI assertions at 6 per run, emitted full 64-character SHA-256 `inputHash`/`promptHash` values, propagated client `AbortSignal` cancellations through `withGeminiRetry`, and mapped safety-blocked responses to HTTP `422`.
  - Capped upstream market JSON reads at `1 MB`, added 5-minute stale-while-error fallback snapshots (`stale: true`), clarified Treasury average debt rates and CoinGecko index labels, preserved ZWJ/ZWNJ Unicode joiners in `sanitizeText`, and increased JPEG metadata buffer scanning for large EXIF/ICC headers.
- **Middleware Ordering, Bucket Bounding & Shutdown (`server.ts`, `server/rateLimit.ts`, `server/auth.ts`, `src/components/AccessGate.tsx`)**:
  - Ordered `requireJsonAndSameOrigin` ahead of `globalAuthLimiter`/`authLimiter`/`aiLimiter` on `POST /api/auth/setup`, `POST /api/auth/login`, `POST /api/market/intelligence`, and `POST /api/qa/analyze` so rejected cross-origin or non-JSON requests cannot exhaust shared rate-limit buckets.
  - Added a `10,000`-bucket hard cap with stale pruning in `SlidingWindowRateLimiter`, rejected whitespace-only passwords cleanly on both client and server (`isValidPasswordCandidate` & `AccessGate` max-128 length validation), and invoked `server.closeIdleConnections?.()` during graceful shutdown.
- **Upstream Market Guards, Prompt Hardening & Privacy (`server/marketData.ts`, `server/geminiQa.ts`, `src/lib/privacy.ts`, `src/lib/qaEngine.ts`)**:
  - Added null/non-object JSON guards across Coinbase, CoinGecko (`Number.isFinite`), Frankfurter, and U.S. Treasury feeds, reported `'No rates returned'` on empty 200 FX/Treasury responses, and preserved `stale: true` inside the stale-while-error cooldown cache.
  - Expanded untrusted XML boundary tag stripping to 32 iterative passes (`stripUntrustedBoundaryTags`, guarding empty `boundaryId`), rejected non-object/array Gemini JSON outputs with `GeminiResponseFormatError` (`parseGeminiQaJson`), and expanded `ACCOUNT_LABELLED_RE` to redact space-delimited routing numbers and IBANs without breaking status prose.
  - Enhanced static guardrail checks (`src/lib/qaEngine.ts`) so optional noun modifiers before `"is missing"` (`"Confirmation modal is missing"`) and disabled safeguard phrases (`"Confirmation modal is disabled"`) negate accurately, and removed dead unreachable filter logic.
- **UI Consistency, Provenance & Accessibility (`src/App.tsx`, `src/components/*`)**:
  - Tightened `localStorage` report hydration to validate `suite`, `category`, and finite counts, and prevented `handleSignOut` from re-writing an empty `[]` array after clearing storage keys.
  - Updated `ReportsView` to include `piiCount` in redaction counts and display `modelUsed` and `promptHash`; fixed `StatusIndicator.formatUtcShort` invalid-date handling and explicit UTC `h23` formatting; added empty-file rejection, `FileReader.onerror` file-input reset, `aria-invalid`/`aria-describedby` error associations, and accurate market-grounding wording in `RunCheckView`; surfaced cached `stale` state in `OverviewView`; aligned `Spot vs. Index Spread Monitor` naming in `MarketFeedView` and `LandingPage`; dynamically sized `CoverageModuleChart` for all modules; and added `scroll-mt-20` anchor offsets on `LandingPage`.
- **Frontend Auth Recovery, Storage Safety & CI (`src/lib/api.ts`, `src/App.tsx`, `src/components/RunCheckView.tsx`, `.github/workflows/ci.yml`, `.editorconfig`, `.gitattributes`)**:
  - Dispatched automatic `401` session-expiration recovery, cleared stored custom reports on sign-out, isolated `/api/health` checks from `marketError` and deduplicated them per session, and surfaced inline screenshot encoding errors in `RunCheckView`.
  - Pinned Bun `1.4.5` in CI, enforced `bun run test:coverage` in CI alongside a live `node server.ts --production` HTTP smoke check, removed unused `experimentalDecorators`, and added `.editorconfig` and `.gitattributes` LF rules.

### Added
- **Password-Gated Workspace (`server/auth.ts`, `src/components/AccessGate.tsx`)**:
  - Added a single-password access gate backed by HMAC-signed, 8-hour HttpOnly cookies with async `scrypt` + `timingSafeEqual` verification; HTTPS/production cookies use `SameSite=None; Secure; Partitioned` for AI Studio iframe support, while plain HTTP development cookies use `SameSite=Lax`.
  - Added public session probe (`/api/auth/session`), first-run setup (`/api/auth/setup`), and same-origin login/logout endpoints, plus authentication and sign-in rate limiting on protected routes.
- **Privacy, Provenance & Request Traceability**:
  - Added Luhn-validated card-number, SSN, and labelled account-identifier redaction before Gemini submission, plus request IDs and input/prompt hashes on AI-generated reports.
  - Added assertion/report provenance labels for static, Gemini, mixed, and bundled sample data, with sample records excluded from live dashboard KPIs.
- **Bounded Client Requests and Local Report Storage**:
  - Added explicit cancellation and timeouts for QA, market refresh, and intelligence requests, and surfaced non-JSON proxy responses as actionable errors.
  - Added v1 report-storage migration, cross-tab reconciliation, a 100-report/2 MB limit, and visible storage failure notices.
- **Automated CI Workflow (`.github/workflows/ci.yml`, `bun.lock`)**: Added Node.js 22 (`actions/setup-node@v4`) + Bun `1.4.5` (`oven-sh/setup-bun@v2`) verification with read-only permissions, concurrency cancellation, manual `workflow_dispatch`, frozen-lockfile install (with `bun.lock` workspace name synced to `ledgerguard`), strict TypeScript checking, unit/security and Vitest coverage suites (66 tests total: 38 `node:test` + 28 Vitest), production client build, and live Node.js `server.ts --production` HTTP + strict CSP smoke check.
- **Multi-Criteria Search & Filtering (`ReportsView`, `src/lib/qaEngine.ts`, `CoverageView`)**:
  - Added unified search across rule codes, screen names, target routes, assertion titles, expected/observed details, and remediation notes.
  - Added combinable filters for assertion status (`all`, `failed`, `warning`, `passed`), severity (`critical`, `high`, `medium`, `low`), financial domain category, and QA check suite (`filterReportsWithAssertions`, `flattenFilteredAssertions`).
  - Added **By Report** and cross-screen **All Findings** display modes plus deep-linking from `CoverageView` rule badges into `ReportsView`.
- **Server Rate Limiting & Abuse Controls (`server/rateLimit.ts`, `server.ts`, `server/marketData.ts`)**:
  - Added sliding-window rate limiters (`15/min` on AI endpoints, `60/min` on market snapshots, capped at `10,000` active buckets) returning `429` and `Retry-After`.
  - Added a 5-second force-refresh cooldown and single-flight request coalescing (`inFlightSnapshotPromise`) for upstream market fetches.
  - Added `isSameOriginRequest` and `requireJsonAndSameOrigin` middleware (`403` cross-origin, `415` non-JSON) ordered ahead of rate limiters, plus strict `intelligenceRequestSchema` validation.
- **Security Summary & PoC Walkthrough (`walkthrough.md`)**: Documented verified remediation details, `bun audit` clean status (`0` vulnerabilities across `318` packages), and step-by-step verification traces across authentication, rate limiting, privacy redaction, prompt isolation, and CSV escaping.
- **Interactive Recharts Severity Visualization (`SeverityBreakdownChart`)**: Added an interactive Recharts breakdown of QA assertion failures and warnings by severity tier (**Critical**, **Warning**, **Info**) on the Overview dashboard (`OverviewView`), supporting Bar and Donut chart modes, custom theme-aware tooltips, clickable bars/slices/legend filters, and one-click drill-down to matching audit reports.
- **Severity Aggregation Logic (`src/lib/qaEngine.ts`)**: Added `classifyAssertionSeverityTier` and `computeSeverityBreakdown` pure functions along with unit test coverage in `src/lib/qaEngine.test.ts`.
- **Vitest Unit & Coverage Suite (`vitest.config.ts`, `src/lib/qaEngine.spec.ts`, `src/lib/marketUtils.spec.ts`)**: Added 28 Vitest unit tests with `@vitest/coverage-v8` thresholds covering `qaEngine.ts` (98.82% statements, 91.92% branches, 100% functions, 100% lines) and `marketUtils.ts` (100% statements/branches/functions/lines), integrated alongside 38 `node:test` integration/security tests (66 total tests) under `npm test`, `npm run test:unit`, and `npm run test:coverage`.
- **Expanded Automated Test Suite**: Added focused unit and HTTP integration coverage across authentication, financial QA rules, market data, exports, and server security controls.

### Changed
- **Authentication and Deployment Requirements**:
  - Documented required access/session secrets and `TRUST_PROXY_HOPS`; proxy trust now accepts explicit zero, defaults to zero, and HSTS is enabled only when Express considers the request secure.
  - Set cross-origin resource policy to `cross-origin` while retaining a restrictive `frame-ancestors` allowlist, and configured production session cookies for the embedded AI Studio origin.
  - Requires Node.js `>=22.18` for the production TypeScript entry point; shutdown now closes both the HTTP listener and Vite middleware.
- **Market, Coverage, and Screenshot Accuracy**:
  - Labels ECB values as daily reference data and U.S. Treasury values as average interest rates, applies freshness checks before spreads, avoids premature rounding, and errors when every upstream feed fails.
  - Displays unavailable statement/branch aggregates as N/A when raw denominators are missing and weights invariant coverage by invariant counts.
  - Validates decoded PNG/JPEG/WebP structure and dimensions (40 MP maximum); screenshot submission requires an explicit confirmation of manual sensitive-data removal (no OCR redaction is claimed).
- **Static QA Semantics**: Requires explicit positive safeguard descriptions rather than keyword mentions, treats negation as absence, and omits transactional guardrail assertions for non-transactional categories.
- **Runtime & Package Metadata**:
  - Renamed the package to `ledgerguard`, promoted the package version to `1.0.0`, and declared Node.js `>=22.18`.
  - Removed unused `esbuild` and `autoprefixer` dependencies that could conflict with Vite package resolution.
  - Replaced the Unix-only `clean` script with a cross-platform Node.js implementation and enabled strict TypeScript checking.
- **Gemini Runtime Configuration (`server/geminiQa.ts`, `server/geminiIntelligence.ts`, `server/geminiErrors.ts`)**:
  - Added `GEMINI_MODEL` support for both QA and intelligence requests (defaulting to `gemini-4-hydrogen`) with startup model validation, 45s timeouts, and structured status-based error routing.
  - Replaced collision-prone millisecond IDs with `FIN-AI-101+` namespaced rule codes and UUID assertion/report identifiers.
  - Hardened untrusted prompt boundaries with multi-pass delimiter stripping, per-request randomized boundary IDs (`<untrusted_screen_metadata_<id>>` / `<untrusted_screen_specification_<id>>`), and bidi/zero-width character sanitization.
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
- **Documentation (`README.md`, `CHANGELOG.md`, `.env.example`)**: Synchronized `README.md`, `.env.example`, and `CHANGELOG.md` with the current project layout (`AccessGate.tsx`, `src/lib/api.ts`, `server/marketAndGemini.test.ts`, `LICENSE`), `/api/auth/setup` endpoint, `gemini-4-hydrogen` default model, cookie attributes, rate limits, and market feed freshness/rounding behavior.

### Fixed
- **Unauthenticated Request Resource Use**: Authenticates protected API requests before JSON body parsing or quota-consuming rate-limit accounting.
- **Forwarded-Header Trust**: Stops using an untrusted `X-Forwarded-Proto` header to enable HSTS and supports the documented `TRUST_PROXY_HOPS=0` configuration.
- **Dashboard Empty-State Accuracy**: Shows N/A rather than a misleading 0% pass rate, zero blockers, or 0-second latency before user-generated audit data exists; labels high-severity blockers consistently.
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
