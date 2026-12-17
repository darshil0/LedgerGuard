# LedgerGuard QA

LedgerGuard QA is an AI-powered financial verification dashboard for auditing trading terminals, brokerage order tickets, margin liquidation modals, and treasury settlement ledgers before release. It pairs deterministic financial invariant checks with configurable server-side Gemini multimodal analysis, live upstream market benchmarks, interactive Recharts visualizations, and test coverage tracking in a dark- and light-theme workspace.

## Table of Contents

- [Architecture & Capabilities](#architecture--capabilities)
- [Workspace Views](#workspace-views)
- [Real-Time Market Feeds & Gemini Intelligence](#real-time-market-feeds--gemini-intelligence)
- [API Endpoints](#api-endpoints)
- [Security Controls](#security-controls)
- [Project Structure](#project-structure)
- [Environment Variables](#environment-variables)
- [Scripts & Verification](#scripts--verification)
- [Additional Documentation](#additional-documentation)

---

## Architecture & Capabilities

1. **Deterministic + AI Financial Auditing**: Runs fast client/server static checks (`runStaticFinancialChecks`) alongside structured Gemini analysis (`analyzeFinancialScreen`) across five domain suites (`precision`, `guardrails`, `compliance`, `accessibility`, and `edge-cases`).
2. **Market Reference Grounding**: Combines live crypto spot quotes, daily ECB reference rates, and U.S. Treasury average interest-rate records; source timestamps and freshness limits are retained so stale references are not presented as live quotes.
3. **Interactive Triage & Traceability**: Connects Overview severity charts, Coverage invariant checklists, and Audit Reports search/filtering so engineers can drill directly into failing rules and export formatted JSON or formula-safe CSV reports.
4. **Defense-in-Depth Security**: Requires a server-configured password session and protects Gemini quotas and client rendering with same-origin/JSON enforcement, sliding-window rate limiting, bounded image validation, prompt boundary fencing, and strict URI/CSP sanitization.

---

## Workspace Views

### Marketing Overview (`LandingPage`)
- Presents the four core capabilities (`01. Monetary Precision & Tick Rules`, `02. Execution Guardrails & A11y`, `03. Domain Test Coverage Matrix`, `04. Live Market Feeds & Gemini Intelligence`), pre-loaded audit previews, and direct workspace entry.
- Supports persistent dark (default) and light theme toggling stored in `localStorage`.

### Overview Dashboard (`OverviewView`)
- **Market Reference Pulse**: Shows live BTC-USD and ETH-USD spot quotes, daily FX reference rates, and U.S. Treasury average interest rates alongside feed health and manual refresh controls.
- **KPI Summary Strip**: Tracks user-generated audit pass rate, critical/high blockers, an illustrative module branch-coverage baseline (`CoverageView` displays `N/A` for weighted coverage until raw covered/total counts are supplied), and mean audit latency. Built-in sample audits are excluded by default and can be toggled explicitly.
- **Outcome & Coverage Charts (`Charts`)**: Compares `Passed` / `Warning` / `Failed` assertion counts for user-generated audits; bundled coverage modules are illustrative, not CI telemetry.
- **Interactive Severity Breakdown (`SeverityBreakdownChart`)**: Recharts visualization grouping non-passing assertions by **Critical**, **Warning**, and **Info** across **Bar** and **Donut** modes, with custom tooltips, interactive bar/slice/legend filters, and one-click drill-down into matching reports.
- **Screen Audit Ledger**: Filterable by text query, domain category, and pass/warning/failed status.

### Market Feeds & AI (`MarketFeedView`)
- Displays live crypto feed health, daily ECB reference rates, Treasury average interest rates, verified instrument quotes, and the **Spot vs. Index Spread Monitor** showing fresh Coinbase-vs-CoinGecko basis-point (`bps`) spreads.
- Generates search-grounded Gemini intelligence briefs scoped by focus area (`All Financial Markets`, `Order Execution & Slippage`, `FX Margin & Pip Precision`, `Treasury & Settlement Rates`) with one-click prefill into the QA runner.

### Run QA Check (`RunCheckView`)
- Validated multi-suite form capturing screen name, domain category, optional target route/staging URL, environment (`Staging`, `Production`, `Sandbox`), specification/state JSON, optional live market context, and optional structurally validated non-empty UI screenshot (`PNG`, `JPEG`, or `WebP`, up to 4 MB / 40 megapixels). Card numbers, SSNs, labeled account/routing/IBAN numbers, labelled dates of birth, emails, phones, and Bearer/API tokens in text inputs are redacted before model submission; screenshot uploads require the user to confirm they manually removed sensitive content.
- Includes built-in preset scenarios for rapid testing and validates inputs identically on client and server via Zod.

### Audit Reports (`ReportsView`)
- **Unified Search & Multi-Criteria Filtering**: Search across rule codes (e.g., `FIN-PREC-101`), screen names, target routes, titles, expected/observed details, and remediation notes, combined with status (`all`, `failed`, `warning`, `passed`), severity (`critical`, `high`, `medium`, `low`), financial domain, and QA suite filters.
- **Dual Display Modes**: Switch between **By Report** (master-detail screen report inspector) and **All Findings** (flat cross-screen assertion feed).
- **Exports & Persistence**: Persists up to 100 user-generated reports within a 2 MB browser-storage budget, migrates v1 storage, reconciles cross-tab changes, and surfaces storage errors. Four bundled sample reports remain separate and are identified as samples. Exports support formatted **JSON** and formula-safe **CSV** (`reportExport.ts`).

### Test Coverage (`CoverageView`)
- Shows illustrative financial-module examples (`orderPrecision.ts`, `marginCalculator.ts`, `settlementLedger.ts`, `optionsGreeks.ts`, `kycSuitability.ts`). Statement and branch aggregates display **N/A** until real covered/total counts are available; invariant coverage is weighted by invariant counts.
- Clicking uncovered invariant rule badges deep-links directly into **Audit Reports** pre-filtered to that rule code.

---

## Real-Time Market Feeds & Gemini Intelligence

| Feed / Service | Data Captured | Refresh & Caching |
| :--- | :--- | :--- |
| **Coinbase Spot API** | `BTC-USD`, `ETH-USD`, `SOL-USD` live spot quotes | `15s` server TTL cache, `5s` force-refresh cooldown, single-flight request coalescing |
| **CoinGecko Market API** | Crypto aggregated index prices & 24h percentage change for spot-vs-index spread monitoring | Same `15s` cache + `5s` cooldown; 300s freshness limit for spread comparisons |
| **ECB Daily FX Reference (Frankfurter)** | Daily `EUR/USD`, `GBP/USD`, `USD/JPY`, `USD/CHF` reference rates (not intraday quotes) | Cached; banker's rounding (`roundHalfEven`) applied and source date retained |
| **U.S. Treasury Fiscal Data** | Monthly average interest rates on outstanding debt (`Treasury Bills`, `Treasury Notes`, `Treasury Bonds`, not live market yields) | Fetches latest 25 records and selects the latest valid record per security |
| **Gemini** | Multimodal screen audit grounded with optional live market rates (`/api/qa/analyze`) & Google Search–grounded market brief (`/api/market/intelligence`) | Configured with `GEMINI_MODEL` (default `gemini-4-hydrogen`); server-side only via `GEMINI_API_KEY`; 45s timeout with client abort propagation, retry on transient errors, safety-block `422` classification, and snapshot-grounded JSON fallback when Search is unavailable. |

Spot-vs-index spreads are calculated only from fresh, time-aligned quotes (CoinGecko timestamps within 300 seconds). Upstream JSON responses are capped at 1 MB; if all upstream feeds fail with a recent cached snapshot (within 5 minutes), the API serves that snapshot marked `stale: true` instead of failing, and throws when no recent snapshot exists.

---

## API Endpoints

All API responses enforce `Cache-Control: no-store` and attach a unique `X-Request-Id` header.

| Method | Path | Limits & Guards | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/auth/session` | Public session probe; no-store | Reports whether an access password is configured (`configured`, `needsSetup`) and whether the browser holds a valid session. |
| `POST` | `/api/auth/setup` | `10 req/min` per client + `40 req/min` global; same-origin JSON; `4kb` max body; requires `setupToken` | Configures an initial 16–128 character workspace password when none is set via env, verifies the one-time server `setupToken` (`403` if invalid), and issues an 8-hour HttpOnly session cookie (`409` once configured). |
| `POST` | `/api/auth/login` | `10 req/min` per client + `40 req/min` global; same-origin JSON; `4kb` max body | Verifies the configured access password asynchronously (`scrypt`) and issues an 8-hour HttpOnly session cookie. |
| `POST` | `/api/auth/logout` | Same-origin JSON; `1kb` max body | Revokes the active session `jti` on the server and clears the session cookie. |
| `GET` | `/api/health` | Authenticated | Returns `{ status: "ok", geminiConfigured }`. |
| `GET` | `/api/market/snapshot` | Authenticated; `60 req/min` per client; `5s` cooldown on `?refresh=1` | Returns market references, source latency/status, stale indicator, and fresh spot-vs-index spreads. |
| `POST` | `/api/market/intelligence` | Authenticated; `15 req/min` per client; same-origin JSON; `32kb` max body; strict `intelligenceRequestSchema` | Fetches/reuses market snapshot and returns a Gemini market & QA intelligence brief (cancels cleanly on client disconnect). |
| `POST` | `/api/qa/analyze` | Authenticated; `15 req/min` per client; same-origin JSON; `6mb` max body; Zod + image structure/dimensions checks | Evaluates screen spec, optional manually redacted screenshot, and live market context; returns a provenance-labelled `QaReport` with full 64-char SHA-256 hashes. |
| `*` | `/api/*` unmatched routes | JSON `404` response | Prevents unknown API paths from falling through to the SPA. |

---

## Security Controls

- **Server-Only Secret Isolation**: `GEMINI_API_KEY` is read exclusively from server `process.env`, never exposed to browser code, and redacted from server logs alongside query keys, JSON secrets (`api_key`, `password`, `refresh_token`, `clientSecret`, `secretKey`), auth/proxy/cookie headers, and Bearer tokens via `sanitizeErrorForLog`.
- **Password Access Gate (`server/auth.ts`, `src/components/AccessGate.tsx`)**: All data and AI routes require a valid HMAC-SHA256–signed 8-hour HttpOnly session cookie (`scrypt` + `timingSafeEqual` password verification) with server-side `jti` revocation on sign-out and automatic client session/setup resynchronization on `401`. `readAuthConfig` fails closed (`AuthConfigError`) on short or placeholder passwords/secrets, and first-run `POST /api/auth/setup` serializes concurrent setup attempts (`409`) and requires a one-time `LEDGERGUARD_SETUP_TOKEN` (auto-generated and logged on startup if omitted). Cookies use `SameSite=None; Secure; Partitioned` over HTTPS/production (supporting embedded AI Studio iframes) and `SameSite=Lax` in local HTTP development.
- **Cross-Origin & Content-Type Enforcement (`server.ts`)**: Mutating `POST` API routes enforce `requireJsonAndSameOrigin` before rate-limiting/body parsing, requiring an `Origin` header matching `Host`, rejecting cross-site fetches (`Sec-Fetch-Site: cross-site`) with `403`, and rejecting non-JSON submissions with `415`.
- **Proxy Trust & Rate Limiting (`server.ts`, `server/rateLimit.ts`, `server/marketData.ts`)**: `TRUST_PROXY_HOPS` defaults to `0` (validated integer `0`–`5`, normalizing IPv4-mapped IPv6 addresses), and the sliding-window rate limiter caps active tracking at `10,000` buckets with stale-entry pruning. Auth routes enforce both per-client and workspace-wide limits; upstream market fetches enforce `5.5s` timeouts, `redirect: 'error'`, JSON `Content-Type` verification, null-payload guards, a 1 MB response cap, and single-flight coalescing.
- **Upload Structure & Privacy (`src/lib/validation.ts`, `src/lib/privacy.ts`)**: Rejects empty uploads and verifies decoded PNG/JPEG/WebP binary structure (scanning up to ~1 MB of JPEG EXIF/ICC metadata before frame dimensions up to `16,384 px` per edge and `40 MP` total) alongside MIME and 4 MB size checks. Textual Luhn-valid card numbers (with spaces, hyphens, dots, or NBSP), SSNs, emails, dashed/dotted/parenthesized phone numbers, labelled dates of birth (`DOB:`), Bearer/VCS/API tokens, and digit-bearing account/routing/IBAN identifiers (including space-delimited routing/IBAN values) are redacted without altering plain English status prose or operational dates; screenshot uploads require explicit manual-redaction confirmation.
- **Prompt Boundary Fencing (`server/geminiQa.ts`, `server/geminiIntelligence.ts`)**: Strips nested/spaced delimiter spoofs and isolates user-submitted metadata and specifications inside per-request randomized boundary tags (`<untrusted_screen_metadata_<id>>`, `<untrusted_screen_specification_<id>>`), validates plain-object JSON responses, filters malformed array items, enforces `isSafeHttpUrl` on fallback snapshot links, and preserves valid non-colliding model rule codes.
- **Safe URLs, Storage Hydration & CSV Exports (`src/lib/marketUtils.ts`, `src/lib/reportExport.ts`, `src/App.tsx`)**: Rejects unsafe routes and grounding links; bounds browser report storage (`100` reports / `2 MB`), clears stored reports on sign-out, preserves ZWJ/ZWNJ Unicode joiners, neutralizes spreadsheet formulas (including negative expressions such as `-1+1` and `-2+3+cmd|...`) while keeping pure negative numbers, and exports provenance columns in UTF-8 BOM CSV.
- **HTTP Security Headers (`server.ts`)**: Sets strict CSP (`frame-ancestors 'self' https://aistudio.google.com`), `Cross-Origin-Resource-Policy: cross-origin`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, `nosniff`, strict referrer policy, permissions policy, `X-Permitted-Cross-Domain-Policies: none`, and HSTS when `req.secure` is true.

---

## Project Structure

```text
.
├── .editorconfig                       # Consistent UTF-8 and LF formatting rules
├── .env.example                        # Template for auth, proxy, and Gemini environment
├── .gitattributes                      # LF line-ending normalization across OSes
├── .github/workflows/ci.yml            # Node 22 + Bun 1.4.5 CI: frozen install, lint, coverage, build, prod smoke check
├── bun.lock                            # Bun dependency lockfile (synced to ledgerguard)
├── CHANGELOG.md                        # Versioned release and change history
├── LICENSE                             # Project license
├── README.md                           # Project architecture, API, security, and usage docs
├── walkthrough.md                      # Current Security Summary and PoC Verification walkthrough
├── index.html                          # HTML entry point, fonts, and page metadata
├── metadata.json                       # App manifest and server-side Gemini capability
├── package.json                        # Dependencies and npm/bun scripts
├── tsconfig.json                       # Strict TypeScript configuration
├── vite.config.ts                      # Vite 8 build and manual vendor chunk configuration
├── vitest.config.ts                    # Vitest and v8 coverage thresholds for qaEngine and marketUtils
├── server.ts                           # Express server, auth gate, security headers, origin/JSON guards, API routes
├── server/
│   ├── auth.ts                         # Async scrypt verification, setup token checks, JTI session revocation, auth middleware
│   ├── geminiClient.ts                 # Shared Gemini client factory, model validation, retry/abort, and safety checks
│   ├── geminiErrors.ts                 # Structured Gemini error mapping (including safety 422) and responses
│   ├── logging.ts                      # Secret-safe server log sanitization (URL, JSON, headers, Bearer)
│   ├── geminiQa.ts                     # Server-side Gemini financial QA engine, privacy redaction, prompt fencing
│   ├── geminiIntelligence.ts           # Search-grounded market & QA intelligence brief generator
│   ├── marketData.ts                   # Live upstream feeds with 1 MB response cap, caching, stale-while-error, coalescing
│   ├── marketAndGemini.test.ts         # Tests for market feed resilience, spreads, rule codes, and structured error routing
│   ├── rateLimit.ts                    # Sliding-window rate limiter (10k bucket cap) and normalized IPv4/IPv6 key extractor
│   └── securityHeaders.test.ts         # Tests for headers, log redaction, setup token, JTI revocation, rate limits, auth
└── src/
    ├── assets/                         # Bundled static visual assets for the overview landing page
    ├── App.tsx                         # Root state, strict localStorage hydration, theme, manual/tab market fetch, routing
    ├── index.css                       # Tailwind CSS v4 entry and custom dark-mode variant
    ├── main.tsx                        # React 19 entry point wrapped in AccessGate
    ├── components/
    │   ├── AccessGate.tsx              # First-run password setup and session sign-in gate
    │   ├── LandingPage.tsx             # Public overview, capabilities grid, and sample audit preview
    │   ├── WorkspaceShell.tsx          # Responsive sidebar, mobile drawer, header breadcrumbs
    │   ├── OverviewView.tsx            # Overview KPIs, pulse bar, charts, and audit ledger
    │   ├── SeverityBreakdownChart.tsx  # Interactive Recharts Bar/Donut severity breakdown
    │   ├── Charts.tsx                  # Screen outcomes and branch coverage SVG charts
    │   ├── MarketFeedView.tsx          # Upstream feed health, quotes table, spreads, Gemini brief
    │   ├── RunCheckView.tsx            # Validated QA check form, presets, screenshot upload
    │   ├── ReportsView.tsx             # Multi-criteria search/filters, By Report/All Findings modes, exports
    │   ├── CoverageView.tsx            # Domain coverage matrix and rule-linked invariant gaps
    │   └── StatusIndicator.tsx         # Semantic status/severity labels and UTC formatting
    └── lib/
        ├── api.ts                      # Resilient JSON response parsing for HTTP/proxy errors
        ├── types.ts                    # Shared TypeScript domain and filter interfaces
        ├── validation.ts               # Zod schemas, screenshot structure/dimension checks, safe route validation
        ├── privacy.ts                  # Luhn PAN, SSN, and account-number redaction before model submission
        ├── qaEngine.ts                 # Static checks, metrics, severity classification, multi-criteria filtering
        ├── marketUtils.ts              # Banker rounding, basis-point spread math, quote formatting, safe HTTP URL filtering
        ├── reportExport.ts             # JSON and UTF-8 BOM CSV serialization with formula escaping
        ├── sampleData.ts               # Sample reports, coverage modules, and preset scenarios
        ├── qaEngine.spec.ts            # Vitest suite covering qaEngine checks, metrics, filtering, and severity breakdown
        ├── qaEngine.test.ts            # node:test suite for validation, image headers, privacy redaction, filters, static checks
        ├── marketUtils.spec.ts         # Vitest suite achieving 100% coverage of rounding, spreads, formatting, URL checks
        ├── marketUtils.test.ts         # node:test suite for spreads, formatting, credential/scheme URL filtering
        └── reportExport.test.ts        # Unit tests for JSON/CSV formatting and CSV injection safety
```

---

## Environment Variables

Configure runtime variables via `.env` or server environment configuration (see `.env.example`). LedgerGuard requires Node.js `>=22.18` for native TypeScript type stripping in the production `start` script (`node server.ts --production`).

- `LEDGERGUARD_ACCESS_PASSWORD`: Optional in local/first-run setup (16–128 characters); recommended for production deployments so the workspace does not prompt for first-run setup.
- `LEDGERGUARD_SETUP_TOKEN`: Optional one-time token protecting first-run `/api/auth/setup` (auto-generated and printed in server startup logs when omitted).
- `LEDGERGUARD_SESSION_SECRET`: Optional in development (auto-generated ephemerally per process if omitted); set to at least 32 random characters in production to keep sessions valid across restarts and rotate to revoke active sessions.
- `GEMINI_API_KEY`: Optional server-side Google Gemini API key (required for live Gemini audits and intelligence; never exposed client-side).
- `GEMINI_MODEL`: Optional Gemini model override (defaults to `gemini-4-hydrogen`).
- `STRICT_GEMINI_MODEL_CHECK`: Optional `'true'` to fail startup if the configured model returns 404.
- `TRUST_PROXY_HOPS`: Optional integer `0`-`5`; leave at `0` unless the deployment sits behind a configured trusted reverse proxy.
- `PORT`: Optional server port override (defaults to `3000`).

---

## Scripts & Verification

```bash
# Install dependencies (Bun CI lockfile, or standard npm install)
bun install --frozen-lockfile

# Run full-stack development server (port 3000)
npm run dev

# Run strict TypeScript type check
npm run lint

# Run full test suite (38 node:test integration/unit tests + 28 Vitest tests)
npm run test

# Run Vitest unit suite only
npm run test:unit

# Run Vitest with v8 coverage report (thresholds enforced in vitest.config.ts)
npm run test:coverage

# Build production client bundle
npm run build

# Start production server (Node >=22.18; serves dist/ and /api/*)
npm run start

# Remove generated build and coverage artifacts (cross-platform)
npm run clean
```

---

## Additional Documentation

- **`CHANGELOG.md`**: Chronological history of features, UI updates, and security improvements.
- **`walkthrough.md`**: Current Security Summary, verified safeguards, dependency audit status, and PoC verification traces across auth, rate limiting, prompt isolation, upload validation, and CSV export.
