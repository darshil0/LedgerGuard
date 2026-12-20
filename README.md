# LedgerGuard QA

LedgerGuard QA is an AI-powered financial verification dashboard for auditing trading terminals, brokerage order tickets, margin liquidation modals, and treasury settlement ledgers before release. It pairs deterministic financial invariant checks with configurable server-side Gemini multimodal analysis, live upstream market benchmarks, interactive Recharts visualizations, and test coverage tracking in a dark- and light-theme workspace.

## Table of Contents

- [Architecture & Capabilities](#architecture--capabilities)
- [Getting Started](#getting-started)
- [Workspace Views](#workspace-views)
- [Real-Time Market Feeds & Gemini Intelligence](#real-time-market-feeds--gemini-intelligence)
- [API Endpoints](#api-endpoints)
- [Security Controls](#security-controls)
- [Project Structure](#project-structure)
- [Environment Variables](#environment-variables)
- [Scripts & Verification](#scripts--verification)
- [Additional Documentation](#additional-documentation)
- [License](#license)

---

## Architecture & Capabilities

1. **Deterministic + AI Financial Auditing**: Runs fast client/server static checks (`runStaticFinancialChecks`) alongside structured Gemini analysis (`analyzeFinancialScreen`) across five domain suites (`precision`, `guardrails`, `compliance`, `accessibility`, and `edge-cases`).
2. **Market Reference Grounding**: Fetches live crypto spot quotes, daily ECB reference rates, and U.S. Treasury average interest-rate records on user visit or explicit refresh. Normalized ISO-8601 source timestamps and freshness limits are retained so stale references are never presented as live quotes.
3. **Interactive Triage, Remediation & Regression Tracking**: Connects Overview pass-rate trends, live Vitest coverage checklists, and Audit Reports search/filtering so engineers can re-run checks, diff regressions against baselines, track `Open` / `Resolved` / `Accepted Risk` status per assertion, back up/restore local reports as validated JSON, and export formula-safe CSV or JSON reports.
4. **Defense-in-Depth Security**: Requires a server-configured password session (binding unconfigured instances to `127.0.0.1` with a one-time setup token) and protects Gemini quotas, local storage snapshots, coverage reads, and client rendering with same-origin/JSON enforcement, sliding-window rate limiting, bounded image validation, prompt boundary fencing, pre-redacted spec snapshots, and strict URI/CSP sanitization.

---

## Getting Started

**Prerequisites**: Node.js at least `22.18` (native TypeScript execution is used by the production `start` script; CI runs Node `22.x`) and Bun `1.4.5` (CI installs with the committed `bun.lock`).

1. Install dependencies: `bun install --frozen-lockfile` (or `npm install`).
2. Copy `.env.example` to `.env`. Set `GEMINI_API_KEY` to enable live Gemini audits and intelligence briefs.
3. Start the development server: `npm run dev` (port `3000`).
4. First run: when no `LEDGERGUARD_ACCESS_PASSWORD` is configured, the server binds to `127.0.0.1` only. Open the workspace and use the access gate to choose a password (16–128 characters). The gate asks for the one-time setup token, which is printed in the server startup logs unless you set `LEDGERGUARD_SETUP_TOKEN`.
5. Production: set `LEDGERGUARD_ACCESS_PASSWORD` and `LEDGERGUARD_SESSION_SECRET` (at least 32 random characters), run `npm run build`, then `npm start`. Set `TRUST_PROXY_HOPS` only when deployed behind a trusted reverse proxy.

See [Environment Variables](#environment-variables) for the full list and [Scripts & Verification](#scripts--verification) for all commands.

---

## Workspace Views

### Marketing Overview (`LandingPage`)
- Presents the four core capabilities (`01. Monetary Precision & Tick Rules`, `02. Execution Guardrails & A11y`, `03. Domain Test Coverage Matrix`, `04. Live Market Feeds & Gemini Intelligence`), pre-loaded audit previews, and direct workspace entry.
- Supports persistent dark (default) and light theme toggling stored in `localStorage`.

### Overview Dashboard (`OverviewView`)
- **Market Reference Pulse**: Displays a compact five-instrument pulse bar (`BTC-USD`, `ETH-USD`, `EUR/USD`, `USD/JPY`, and `US Treasury Bills`) alongside feed health, a stale-snapshot age indicator, and manual refresh controls (`SOL-USD` is also fetched from Coinbase and shown with full quote and spread details in **Market Feeds & AI**).
- **Pass-Rate Trend Chart (`PassRateTrendChart`)**: Replaces static KPI cards with a Recharts `ComposedChart` plotting per-run assertion pass rate (area) and a 3-run rolling average (dashed line) with **Last 7 Days**, **Last 30 Days**, and **All Time** filter buttons (`filterReportsByTimeRange`, updating the trend chart, breakdown charts, severity chart, and ledger together, with a one-click **Show All Time** reset on empty windows). Hover tooltips (`TrendTooltip`) show full UTC timestamps (including year), screen domain and environment, cumulative `Total audits` (`X of Y`), explicit `Passed assertions` (`X / Y`), prior-run pass-rate delta, 3-run rolling average, warnings/failures, open failures, and resolved/accepted risk counts with a dashed crosshair cursor; clicking a point opens its full report. The side rail summarizes latest pass rate (`vs first run` delta), remediation queue counts (`open`, `resolved`, `accepted`), and live or sample branch coverage. Built-in sample audits are excluded by default and can be toggled explicitly.
- **Outcome & Coverage Charts (`Charts`)**: Compares `Passed` / `Warning` / `Failed` assertion counts for user-generated audits alongside module branch coverage (live Vitest metrics when available, otherwise illustrative baselines).
- **Interactive Severity Breakdown (`SeverityBreakdownChart`)**: Recharts visualization bucketing non-passing assertions (`failed` and `warning` statuses across raw `critical`, `high`, `medium`, `low` severities) into **Critical** (`failed` with `critical` or `high`), **Warning** (`failed` with `medium`, plus `warning` with `critical`, `high`, or `medium`), and **Info** (`failed` or `warning` with `low`) across **Bar** and **Donut** modes, with custom tooltips, interactive bar/slice/legend filters, and one-click drill-down into matching reports.
- **Screen Audit Ledger**: Filterable by text query, domain category, and pass/warning/failed status, showing open unresolved assertion counts (`N open`) alongside each report.

### Market Feeds & AI (`MarketFeedView`)
- Displays live crypto feed health, daily ECB reference rates, Treasury average interest rates (with normalized ISO-8601 `asOf` timestamps), verified instrument quotes, and the **Spot vs. Index Spread Monitor**, which shows fresh Coinbase-vs-CoinGecko basis-point (`bps`) spreads (`CrossSourceSpread`).
- Generates search-grounded Gemini intelligence briefs scoped by focus area (`All Financial Markets`, `Order Execution & Slippage`, `FX Margin & Pip Precision`, `Treasury & Settlement Rates`) with one-click prefill into the QA runner.

### Run QA Check (`RunCheckView`)
- Validated multi-suite form capturing screen name, domain category, optional target route/staging URL, environment (`Staging`, `Production`, `Sandbox`), specification/state JSON, optional live market context, and an optional, structurally validated, non-empty UI screenshot (`PNG`, `JPEG`, or `WebP`, up to 4 MB / 40 megapixels).
- Supports **Re-run Audit** prefill from existing reports, carrying an optional `parentReportId` linkage banner (with one-click **Unlink**) so subsequent runs automatically compare against their baseline.
- Text inputs are redacted before model submission (and before storing the report's `specificationSnapshot`, capped at 12,000 characters): card numbers, SSNs (labelled and unlabelled), labelled account/routing/IBAN numbers, labelled dates of birth, emails, phones, and Bearer/JWT/VCS/API tokens. Screenshot uploads require the user to confirm they manually removed sensitive content (`screenshotRedactionConfirmed`).
- Includes built-in preset scenarios for rapid testing and validates inputs identically on client and server via Zod.

### Audit Reports (`ReportsView`)
- **Unified Search & Multi-Criteria Filtering**: Searches across rule codes (e.g., `FIN-PREC-101`), screen names, target routes, titles, expected/observed details, and remediation notes, combined with status (`all`, `failed`, `warning`, `passed`), severity (`critical`, `high`, `medium`, `low`), financial domain, and QA suite filters.
- **Dual Display Modes**: Switch between **By Report** (master-detail screen report inspector) and **All Findings** (flat cross-screen assertion feed).
- **Re-run & Regression Diffing**: Click **Re-run Audit** to open a prefilled runner linked to the selected report. Use **Compare vs baseline** (auto-selecting `parentReportId` when present) to inspect regressions, fixes, added/removed/unchanged assertions, and pass-rate, critical, and high failure deltas.
- **Assertion Remediation Tracking**: Every non-passing assertion in both display modes includes an inline **Open** / **Resolved** / **Accepted Risk** status selector and toggleable rationale note editor, persisted in `localStorage` (`REMEDIATION_STORAGE_KEY`, up to 2,000 entries) with roll-up counts in report headers and the Overview ledger.
- **Exports, Backups & Persistence (`src/lib/reportStorage.ts`, `src/lib/reportExport.ts`)**: Persists up to 100 version-2 (`REPORT_SCHEMA_VERSION = 2`) user-generated reports within a 2 MB browser-storage budget, quarantines corrupt items non-destructively, merges cross-tab `storage` updates by report ID, and lets users toggle `"Clear local reports on sign out"` (enabled by default, clearing both custom reports and remediation notes). Exports support formatted **JSON**, nullish-safe formula-safe **CSV**, and versioned **Export Backup** / **Import Backup** JSON files (up to 2.5 MB; accepts full backups, report arrays, or single exported reports and skips invalid entries).

### Test Coverage (`CoverageView`)
- Fetches live module coverage from the authenticated `GET /api/coverage` endpoint backed by `coverage/coverage-summary.json` (generated by `npm run test:coverage`), displaying weighted statement/branch coverage, live function counts, generation timestamp, and a manual **Refresh Coverage** control.
- Falls back cleanly to illustrative financial-module reference data (`orderPrecision.ts`, `marginCalculator.ts`, `settlementLedger.ts`, `optionsGreeks.ts`, `kycSuitability.ts`) with a clear notice when `coverage/coverage-summary.json` is unavailable.
- Clicking uncovered invariant rule badges deep-links directly into **Audit Reports** pre-filtered to that rule code.

---

## Real-Time Market Feeds & Gemini Intelligence

| Feed / Service | Data Captured | Refresh & Caching |
| :--- | :--- | :--- |
| **Coinbase Spot API** | `BTC-USD`, `ETH-USD`, `SOL-USD` live spot quotes | `15s` server TTL cache, `30s` force-refresh cooldown, single-flight request coalescing |
| **CoinGecko Market API** | Crypto aggregated index prices and 24h percentage change for spot-vs-index spread monitoring | Same `15s` cache and `30s` cooldown; `300s` freshness limit for spread comparisons |
| **ECB Daily FX Reference (Frankfurter)** | Daily `EUR/USD`, `GBP/USD`, `USD/JPY`, `USD/CHF` reference rates (not intraday quotes) | Cached; banker's rounding (`roundHalfEven`) applied and date normalized to ISO-8601 UTC (`asOf`) |
| **U.S. Treasury Fiscal Data** | Monthly average interest rates on outstanding debt (`Treasury Bills`, `Treasury Notes`, `Treasury Bonds`) | Fetches latest 25 records, retains latest valid record per security, normalizes `record_date` to ISO-8601 UTC |
| **Gemini** | Multimodal screen audit grounded with optional live market rates (`/api/qa/analyze`) and Google Search-grounded market brief (`/api/market/intelligence`) | Model set by `GEMINI_MODEL` (default `gemini-4-hydrogen`); server-side only via `GEMINI_API_KEY`; `55s` total request deadline across retries, `[2s, 5s]` retry backoff on HTTP `429`, safety-block `422` classification, and snapshot-grounded JSON fallback when Search is unavailable |

Spot-vs-index spreads (`CrossSourceSpread`) are calculated only from fresh, time-aligned quotes (CoinGecko timestamps within 300 seconds). Upstream JSON responses are capped at `256 KB` (`262,144` bytes). On partial upstream outages within the 5-minute window, healthy feeds merge with cached source quotes and mark `stale: true` with `staleAgeSeconds`; if all upstream feeds fail with no recent snapshot, the endpoint fails cleanly with `502`.

---

## API Endpoints

All API responses enforce `Cache-Control: no-store` and `Cross-Origin-Resource-Policy: same-origin`, and attach a unique `X-Request-Id` header.

| Method | Path | Limits & Guards | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/auth/session` | Public session probe; no-store | Returns only `{ configured, authenticated }`; it does not expose any other setup state. |
| `POST` | `/api/auth/setup` | `10 req/min` per client + `40 req/min` global; same-origin JSON; `4kb` max body; requires `setupToken` | Configures an initial 16–128 character workspace password when none is set via env. Verifies the one-time server `setupToken` (`403` if invalid) and issues a 2-hour sliding HttpOnly session cookie (`409` once configured). |
| `POST` | `/api/auth/login` | `10 req/min` per client + `40 req/min` global + per-IP/global exponential backoff; same-origin JSON; `4kb` max body | Verifies the configured access password asynchronously (`scrypt`) and issues a 2-hour sliding HttpOnly session cookie. |
| `POST` | `/api/auth/logout` | Same-origin JSON; `1kb` max body | Revokes the active session `jti` on the server (denylist entries expire at `exp`) and clears the session cookie. |
| `GET` | `/api/coverage` | Authenticated; no-store; 1 MB file cap | Reads the fixed path `coverage/coverage-summary.json` generated by `npm run test:coverage` and returns `{ source: "vitest" | "unavailable", generatedAt, modules, message? }`. |
| `GET` | `/api/health` | Authenticated | Returns `{ status: "ok", geminiConfigured }`. |
| `GET` | `/api/market/snapshot` | Authenticated; `60 req/min` per client; `30s` cooldown on `?refresh=1` | Returns market references, source latency/status, stale age/indicator, and fresh spot-vs-index spreads. |
| `POST` | `/api/market/intelligence` | Authenticated; `15 req/min` per client; same-origin JSON; `32kb` max body; strict `intelligenceRequestSchema`; `55s` deadline | Fetches or reuses the market snapshot and returns a Gemini market & QA intelligence brief (cancels cleanly on client disconnect or deadline). |
| `POST` | `/api/qa/analyze` | Authenticated; `15 req/min` per client; same-origin JSON; `6mb` max body; Zod + image structure/dimensions + redaction confirmation checks; `55s` deadline | Evaluates the screen spec, optional manually redacted screenshot, optional `parentReportId`, and live market context; returns a provenance-labelled `QaReport` (with a redacted `specificationSnapshot` capped at 12,000 chars), deterministic fallback codes, and full 64-character SHA-256 hashes. |
| `*` | `/api/*` unmatched routes | JSON `404` response | Prevents unknown API paths from falling through to the SPA. |

---

## Security Controls

### Secret Isolation
- `GEMINI_API_KEY` is read exclusively from server `process.env` and is never exposed to browser code.
- `sanitizeErrorForLog` redacts it from server logs, along with query keys, JSON secrets (`api_key`, `password`, `refresh_token`, `clientSecret`, `secretKey`, `x-goog-api-key`), auth/proxy/cookie/Goog headers (including `X-Goog-Api-Key`), and Bearer tokens.

### Password Access Gate (`server/auth.ts`, `src/components/AccessGate.tsx`, `server.ts`)
- All data and AI routes require a valid HMAC-SHA256-signed, 2-hour sliding HttpOnly session cookie, with `scrypt` + `timingSafeEqual` password verification, server-side `jti` revocation on sign-out, and automatic client session resynchronization on `401`.
- `readAuthConfig()` and `readAuthConfigAsync()` fail closed (`AuthConfigError`) on short, whitespace-only, or placeholder env inputs.
- Unconfigured servers bind to `127.0.0.1` and require a one-time `setupToken` on `POST /api/auth/setup`, with concurrent request locking (`409`).
- Cookies use `SameSite=None; Secure; Partitioned` over HTTPS/production (supporting embedded AI Studio iframes) and `SameSite=Lax` in local HTTP development.

### Cross-Origin & Content-Type Enforcement (`server.ts`)
- Mutating `POST` API routes enforce `requireJsonAndSameOrigin` before rate limiting and body parsing.
- Requests must carry an `Origin` header that matches `Host`; cross-site fetches (`Sec-Fetch-Site: cross-site`) are rejected with `403`, and non-JSON submissions with `415`.

### Proxy Trust & Rate Limiting (`server.ts`, `server/rateLimit.ts`, `server/marketData.ts`)
- `TRUST_PROXY_HOPS` defaults to `0` (validated integer `0`–`5`, normalizing IPv4-mapped IPv6 addresses). The server warns at startup, and once more on the first `X-Forwarded-For` header received, while `TRUST_PROXY_HOPS=0`.
- `SlidingWindowRateLimiter` is capped at `10,000` active buckets, and `LoginBackoffTracker` applies per-IP and global exponential delays.
- Upstream market fetches enforce `5.5s` timeouts, `redirect: 'error'`, JSON `Content-Type` verification, null-payload guards, a `256 KB` response cap, and single-flight coalescing.

### Upload Structure & Privacy (`src/lib/validation.ts`, `src/lib/privacy.ts`)
- Empty uploads are rejected, and decoded PNG/JPEG/WebP binary structure is verified alongside MIME and 4 MB size checks. JPEG metadata is scanned up to about 1 MB before a specific EXIF/ICC scan-limit error is reported; dimensions are limited to `16,384 px` per edge and `40 MP` total.
- Redacted without altering plain English status prose or operational dates: Luhn-valid card numbers (trailing whitespace preserved), labelled and unlabelled SSNs, emails, phone numbers, labelled dates of birth (`DOB:`), bare JWTs (`eyJ...`), Bearer/VCS/API tokens, and digit-bearing account/routing/IBAN identifiers (labelled accounts require at least 4 digits).
- Screenshot uploads require explicit `screenshotRedactionConfirmed === true`.

### Prompt Boundary Fencing (`server/geminiQa.ts`, `server/geminiIntelligence.ts`)
- Strips nested/spaced delimiter spoofs and isolates user-submitted metadata and specifications inside per-request randomized boundary tags (`<untrusted_screen_metadata_<id>>`, `<untrusted_screen_specification_<id>>`).
- Validates plain-object JSON responses, filters malformed array items, and warns on unknown AI enum fallbacks.
- Derives deterministic title-hashed `FIN-AI-<SUITE>-<4HEX>` fallback rule codes, and distinguishes `MAX_TOKENS` from safety blocks (`422`).

### Safe URLs, Storage Hydration, Backups & CSV Exports (`src/lib/marketUtils.ts`, `src/lib/reportStorage.ts`, `src/lib/reportExport.ts`, `server/coverageData.ts`, `src/App.tsx`)
- Rejects unsafe routes and grounding links.
- Stores version-2 reports and remediation statuses with strict schema validation, quarantines corrupt items, merges cross-tab storage updates by ID, supports configurable sign-out clearing (reports and remediation notes), and preserves ZWJ/ZWNJ Unicode joiners.
- Persists only pre-redacted `specificationSnapshot` text (capped at `12,000` characters) on new reports so raw PANs, SSNs, or secrets are never written to browser storage.
- Validates JSON backup imports (`MAX_BACKUP_BYTES = 2.5 MB`, schema-checked reports and remediation entries, max 100 reports / 2,000 remediation entries) and reads Vitest coverage exclusively from the fixed path `coverage/coverage-summary.json` (capped at `1 MB`).
- Neutralizes spreadsheet formulas (including negative expressions such as `-1+1` and `-2+3+cmd|...`) while keeping pure negative numbers, handles nullish values safely, and exports provenance columns in UTF-8 BOM CSV.

### HTTP Security Headers & Production Mode (`server.ts`, `package.json`)
- `npm start` sets `NODE_ENV=production` on all platforms and invokes `startServer()`. Server startup refuses Vite dev middleware if `dist/index.html` exists without `--dev`.
- Strict CSP (`frame-ancestors 'self' https://aistudio.google.com`, no `'unsafe-inline'` or `ws:` in production).
- `Cross-Origin-Resource-Policy: same-origin` on `/api`, `Cross-Origin-Opener-Policy: same-origin`, `nosniff`, strict referrer policy, permissions policy, and `X-Permitted-Cross-Domain-Policies: none`.
- HSTS on HTTPS, or when `TRUST_PROXY_HOPS > 0` with `X-Forwarded-Proto: https`.

---

## Project Structure

```text
.
├── .editorconfig                       # Consistent UTF-8 and LF formatting rules
├── .env.example                        # Template for auth, proxy, and Gemini environment
├── .gitattributes                      # LF line-ending normalization across OSes
├── .github/workflows/ci.yml            # Node 22 + Bun 1.4.5 CI: lint, test, coverage, build, prod CSP smoke check
├── bun.lock                            # Bun dependency lockfile
├── CHANGELOG.md                        # Versioned release and change history
├── index.html                          # HTML entry point, fonts, and page metadata
├── LICENSE                             # Project license
├── metadata.json                       # App manifest and server-side Gemini capability
├── package.json                        # Dependencies (including react-is) and npm/bun scripts
├── README.md                           # Project architecture, API, security, and usage docs
├── server.ts                           # Express server, auth gate, headers, deadline control, API routes
├── tsconfig.json                       # Strict TypeScript configuration
├── vite.config.ts                      # Vite 8 build and manual vendor chunk configuration
├── vitest.config.ts                    # Unified Vitest config + v8 coverage thresholds
├── walkthrough.md                      # Current Security Summary and PoC Verification walkthrough
├── server/
│   ├── auth.ts                         # Async scrypt, fail-closed config, JTI denylist, 2h sliding sessions
│   ├── coverageData.ts                 # Live Vitest coverage-summary.json parser and bounded reader (1 MB cap)
│   ├── geminiClient.ts                 # Shared Gemini client, startup logging/validation, 55s deadline + 429 backoff
│   ├── geminiErrors.ts                 # Structured Gemini error mapping (including safety 422) and responses
│   ├── geminiIntelligence.ts           # Search-grounded market & QA intelligence brief generator
│   ├── geminiQa.ts                     # Server-side Gemini financial QA engine, privacy redaction, prompt fencing
│   ├── logging.ts                      # Secret-safe server log sanitization (URL, JSON, headers, Bearer)
│   ├── marketAndGemini.test.ts         # Vitest tests for market resilience, spreads, retries, and error routing
│   ├── marketData.ts                   # Live upstream feeds with 256 KB cap, 30s cooldown, partial-source merge
│   ├── rateLimit.ts                    # Sliding-window rate limiter + per-IP/global exponential LoginBackoffTracker
│   └── securityHeaders.test.ts         # Vitest tests for headers, auth, setup token, JTI revocation, /api/coverage
└── src/
    ├── App.tsx                         # Root state, storage/remediation sync, live coverage fetch, sign-out toggle
    ├── index.css                       # Tailwind CSS v4 entry and custom dark-mode variant
    ├── main.tsx                        # React 19 entry point wrapped in AccessGate
    ├── assets/                         # Bundled static visual assets for the overview landing page
    ├── components/
    │   ├── AccessGate.tsx              # First-run password setup and session sign-in gate
    │   ├── Charts.tsx                  # Screen outcomes and branch coverage SVG charts
    │   ├── components.test.tsx         # Vitest UI rendering tests for AccessGate, Overview, Tooltip, Coverage, Runner, Reports, Shell
    │   ├── CoverageView.tsx            # Live Vitest coverage matrix (with sample fallback) and rule-linked gaps
    │   ├── LandingPage.tsx             # Public overview, capabilities grid, and sample audit preview
    │   ├── MarketFeedView.tsx          # Upstream feed health, quotes table, spreads, Gemini brief
    │   ├── OverviewView.tsx            # Overview time-range filters, trend chart, pulse bar, charts, and audit ledger
    │   ├── PassRateTrendChart.tsx      # Recharts pass-rate trend area, 3-run rolling avg, detailed tooltip & rail
    │   ├── ReportsView.tsx             # Filters, diffing, remediation tracking, re-run, backups, exports
    │   ├── RunCheckView.tsx            # Validated QA check form, re-run linkage, presets, screenshot safeguard
    │   ├── SeverityBreakdownChart.tsx  # Interactive Recharts Bar/Donut severity breakdown
    │   ├── StatusIndicator.tsx         # Semantic status/severity labels and UTC formatting
    │   └── WorkspaceShell.tsx          # Responsive sidebar, mobile drawer, Clear local reports toggle
    └── lib/
        ├── api.ts                      # Resilient JSON response parsing for HTTP/proxy errors
        ├── marketUtils.spec.ts         # Vitest suite covering rounding, spreads, formatting, URL checks
        ├── marketUtils.test.ts         # Vitest suite for spreads, formatting, credential/scheme URL filtering
        ├── marketUtils.ts              # Banker rounding, basis-point spread math, quote formatting, safe URL filtering
        ├── privacy.ts                  # Luhn PAN, SSN, DOB, JWT/token, and account-number redaction
        ├── qaEngine.spec.ts            # Vitest suite covering qaEngine checks, metrics, filtering, severity breakdown
        ├── qaEngine.test.ts            # Vitest suite for validation, redaction, diffing, trends, time-range filter, remediation
        ├── qaEngine.ts                 # Static checks, metrics, diffing, pass-rate trends, time-range & report filters
        ├── reportExport.test.ts        # Vitest unit tests for JSON/CSV formatting and CSV injection safety
        ├── reportExport.ts             # JSON and UTF-8 BOM CSV serialization with formula & nullish escaping
        ├── reportStorage.spec.ts       # Vitest tests for reportStorage, remediation map, and JSON backup import/export
        ├── reportStorage.ts            # Version-2 report & remediation persistence, quarantine, JSON backup I/O
        ├── sampleData.ts               # Sample reports, coverage modules, and preset scenarios
        ├── types.ts                    # Shared TypeScript domain, diff, trend, remediation, and coverage interfaces
        └── validation.ts               # Zod schemas, parentReportId, screenshot structure/dimension checks, route checks
```

---

## Environment Variables

Configure runtime variables via `.env` or server environment configuration (see `.env.example`). LedgerGuard requires Node.js at least `22.18` for native TypeScript execution in the production `start` script.

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `LEDGERGUARD_ACCESS_PASSWORD` | Optional locally; recommended in production | None | Workspace password (16–128 characters). When set, the server skips first-run setup and can bind to non-loopback interfaces; when unset, the server binds to `127.0.0.1` until setup completes. Invalid, short, or whitespace-only values throw `AuthConfigError` at startup. |
| `LEDGERGUARD_SETUP_TOKEN` | Optional | Auto-generated | One-time token protecting first-run `POST /api/auth/setup`. When omitted, a token is generated and printed in the server startup logs. |
| `LEDGERGUARD_SESSION_SECRET` | Optional in development; set in production | Random per process | Session signing secret, at least 32 random characters. Set it in production so sessions stay valid across restarts. Invalid, short, or whitespace-only values throw `AuthConfigError` at startup. |
| `GEMINI_API_KEY` | Required for live Gemini features | None | Server-side Google Gemini API key for live audits and intelligence briefs. Never exposed client-side. |
| `GEMINI_MODEL` | Optional | `gemini-4-hydrogen` | Gemini model override. The active model is logged at server startup (note: short-term GA model IDs are subject to provider retirement policies). |
| `STRICT_GEMINI_MODEL_CHECK` | Optional | Enabled | By default, startup fails on an HTTP `404` from the model check when `GEMINI_API_KEY` is configured. Set to `"false"` to log a warning instead. |
| `TRUST_PROXY_HOPS` | Optional | `0` | Integer `0`–`5`. Leave at `0` unless deployed behind a configured trusted reverse proxy. |
| `PORT` | Optional | `3000` | Server port override. |
| `DISABLE_HMR` | Optional | Unset | Set to `"true"` in development to disable Vite HMR and file watching (`vite.config.ts`). |

---

## Scripts & Verification

```bash
# Install dependencies (CI uses Bun with the committed lockfile; standard npm install also works)
bun install --frozen-lockfile

# Run full-stack development server (port 3000, explicit --dev flag)
npm run dev

# Run strict TypeScript type check
npm run lint

# Run unified Vitest test suite across server, library, and UI component tests (alias: npm run test:unit)
npm test

# Run Vitest with v8 coverage report (thresholds enforced in vitest.config.ts)
npm run test:coverage

# Build production client bundle
npm run build

# Start production server (cross-platform NODE_ENV=production; refuses Vite dev middleware if dist/ exists)
npm start

# Remove generated build and coverage artifacts (cross-platform)
npm run clean
```

---

## Additional Documentation

- **[`CHANGELOG.md`](./CHANGELOG.md)**: Chronological history of features, UI updates, and security/reliability remediations.
- **[`walkthrough.md`](./walkthrough.md)**: Current Security Summary, verified safeguards, and verification traces across auth, rate limiting, prompt isolation, upload validation, and CSV export.

---

## License

Licensed under the [MIT License](./LICENSE).

