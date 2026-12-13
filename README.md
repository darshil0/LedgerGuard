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
- **KPI Summary Strip**: Tracks user-generated audit pass rate, critical/high blockers, measured branch coverage (N/A until raw counts are connected), and mean audit latency. Built-in sample audits are excluded from these KPIs.
- **Outcome & Coverage Charts (`Charts`)**: Compares `Passed` / `Warning` / `Failed` assertion counts for user-generated audits; bundled coverage modules are illustrative, not CI telemetry.
- **Interactive Severity Breakdown (`SeverityBreakdownChart`)**: Recharts visualization grouping non-passing assertions by **Critical**, **Warning**, and **Info** across **Bar** and **Donut** modes, with custom tooltips, interactive bar/slice/legend filters, and one-click drill-down into matching reports.
- **Screen Audit Ledger**: Filterable by text query, domain category, and pass/warning/failed status.

### Market Feeds & AI (`MarketFeedView`)
- Displays live crypto feed health, daily ECB reference rates, Treasury average interest rates, verified instrument quotes, and fresh Coinbase-vs-CoinGecko cross-venue basis-point (`bps`) spreads.
- Generates search-grounded Gemini intelligence briefs scoped by focus area (`All Financial Markets`, `Order Execution & Slippage`, `FX Margin & Pip Precision`, `Treasury & Settlement Rates`) with one-click prefill into the QA runner.

### Run QA Check (`RunCheckView`)
- Validated multi-suite form capturing screen name, domain category, optional target route/staging URL, environment (`Staging`, `Production`, `Sandbox`), specification/state JSON, optional live market context, and optional structurally validated UI screenshot (`PNG`, `JPEG`, or `WebP`, up to 4 MB / 40 megapixels). Screenshot uploads require the user to confirm they manually removed sensitive content; OCR-based redaction is not provided.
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
| **CoinGecko Market API** | Crypto reference prices & 24h percentage change for cross-venue spread monitoring | Same `15s` cache + `5s` cooldown |
| **ECB FX Reference (Frankfurter)** | Daily `EUR/USD`, `GBP/USD`, `USD/JPY`, `USD/CHF` reference rates (not intraday quotes) | Cached; source date is retained |
| **U.S. Treasury Fiscal Data** | Average interest rates for `Treasury Bills`, `Treasury Notes`, `Treasury Bonds` (not live market yields) | Latest valid record selected and cached |
| **Gemini** | Multimodal screen audit (`/api/qa/analyze`) & Google Search–grounded market brief (`/api/market/intelligence`) | Configured with `GEMINI_MODEL` (default `gemini-2.5-flash`); server-side only via `GEMINI_API_KEY`; falls back to snapshot-grounded JSON when Search quota is limited. Model IDs are checked at startup when a key is configured. |

Cross-venue spreads are calculated only from fresh, sufficiently time-aligned quotes. If all upstream market sources fail, the API reports an error instead of caching an empty success.

---

## API Endpoints

All API responses enforce `Cache-Control: no-store`.

| Method | Path | Limits & Guards | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/auth/session` | Public session probe; no-store | Reports whether password access is configured and whether the browser has a valid session. |
| `POST` | `/api/auth/login` | `10 req/min` per client; same-origin JSON; `4kb` max body | Verifies the configured access password and issues an 8-hour HttpOnly session cookie. |
| `POST` | `/api/auth/logout` | Same-origin JSON | Clears the session cookie. |
| `GET` | `/api/health` | Authenticated | Returns `{ status: "ok", geminiConfigured }`. |
| `GET` | `/api/market/snapshot` | Authenticated; `60 req/min` per client; `5s` cooldown on `?refresh=1` | Returns market references, source latency/status, and fresh cross-venue spreads. |
| `POST` | `/api/market/intelligence` | Authenticated; `15 req/min` per client; same-origin JSON; `32kb` max body; strict `intelligenceRequestSchema` | Fetches/reuses market snapshot and returns a Gemini market & QA intelligence brief. |
| `POST` | `/api/qa/analyze` | Authenticated; `15 req/min` per client; same-origin JSON; `6mb` max body; Zod + image structure/dimensions checks | Evaluates screen spec, optional manually redacted screenshot, and live market context; returns a provenance-labelled `QaReport`. |
| `*` | `/api/*` unmatched routes | JSON `404` response | Prevents unknown API paths from falling through to the SPA. |

---

## Security Controls

- **Server-Only Secret Isolation**: `GEMINI_API_KEY` is read exclusively from server `process.env`, never exposed to browser code, and redacted from server logs alongside query keys, tokens, and Bearer headers via `sanitizeErrorForLog`.
- **Password Access Gate**: The server refuses to start without `LEDGERGUARD_ACCESS_PASSWORD` (at least 16 characters) and `LEDGERGUARD_SESSION_SECRET` (at least 32 characters). A single-password sign-in issues an 8-hour HttpOnly cookie; it uses `SameSite=None; Secure` in production to support the AI Studio iframe and `SameSite=Strict` in development. Login is rate-limited and mutations require same-origin requests. Rotate both secrets per deployment.
- **Cross-Origin & Content-Type Enforcement (`server.ts`)**: Mutating `POST` API routes require an origin matching `Host`, reject cross-site fetches (`Sec-Fetch-Site: cross-site`) with `403`, and reject non-JSON submissions with `415`.
- **Proxy Trust & Rate Limiting (`server.ts`, `server/rateLimit.ts`, `server/marketData.ts`)**: Proxy trust defaults to zero. Set `TRUST_PROXY_HOPS` only to the exact number of trusted proxies, configured to overwrite forwarding headers. Rate limits use the resolved client address and protect upstream fetches from redirects, cache stampedes, and oversized timeouts.
- **Upload Structure & Privacy (`src/lib/validation.ts`, `src/lib/privacy.ts`)**: Verifies decoded PNG/JPEG/WebP structure and dimensions (40 MP maximum) as well as MIME and 4 MB size. Textual card numbers, SSNs, and labelled account identifiers are redacted before Gemini; screenshot contents are not OCR-redacted, so upload is gated on an explicit manual-redaction confirmation.
- **Prompt Boundary Fencing (`server/geminiQa.ts`, `server/geminiIntelligence.ts`)**: Isolates user-submitted screen metadata and specifications inside XML delimiter tags (`<untrusted_screen_metadata>`, `<untrusted_screen_specification>`), strips delimiter tag spoofs, and sanitizes/bounds all returned model fields.
- **Safe URLs, Storage Hydration & CSV Exports (`src/lib/marketUtils.ts`, `src/lib/reportExport.ts`, `src/App.tsx`)**: Rejects unsafe routes and grounding links; bounds browser report storage and validates hydrated data; neutralizes spreadsheet formulas while preserving legitimate negative numeric values and emits UTF-8 BOM CSV.
- **HTTP Security Headers (`server.ts`)**: Sets CSP with `frame-ancestors 'self' https://aistudio.google.com`, cross-origin resource policy for the explicitly allowed embedding surface, `nosniff`, strict referrer policy, permissions policy, and HSTS only when Express determines the request is HTTPS through the configured trusted proxy chain. Browser third-party-cookie restrictions can still affect iframe sign-in; open the app directly if the embedded session is not retained.

---

## Project Structure

```text
.
├── .env.example                        # Template for auth, proxy, and Gemini environment
├── .github/workflows/ci.yml            # Locked install, lint, test, and build checks
├── bun.lock                            # Bun dependency lockfile
├── CHANGELOG.md                        # Versioned release and change history
├── README.md                           # Project architecture, API, security, and usage docs
├── walkthrough.md                      # Security audit summary and PoC verification traces
├── index.html                          # HTML entry point, fonts, and page metadata
├── metadata.json                       # App manifest and server-side Gemini capability
├── package.json                        # Dependencies and npm scripts
├── server.ts                           # Express server, auth gate, security headers, origin/JSON guards, API routes
├── server/
│   ├── auth.ts                         # Password verification, signed sessions, and auth middleware
│   ├── geminiErrors.ts                 # Structured Gemini error mapping and responses
│   ├── logging.ts                      # Secret-safe server log sanitization
│   ├── geminiQa.ts                     # Server-side Gemini financial QA engine and prompt fencing
│   ├── geminiIntelligence.ts           # Search-grounded market & QA intelligence brief generator
│   ├── marketData.ts                   # Live upstream feeds with caching, cooldown, and coalescing
│   ├── rateLimit.ts                    # Sliding-window rate limiter and client key extractor
│   └── securityHeaders.test.ts         # Tests for headers, log redaction, origin checks, rate limits, HTTP guards
└── src/
    ├── App.tsx                         # Root state, safe localStorage hydration, theme, market polling, routing
    ├── index.css                       # Tailwind CSS v4 entry and custom dark-mode variant
    ├── main.tsx                        # React 19 entry point
    ├── components/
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
        ├── types.ts                    # Shared TypeScript domain and filter interfaces
        ├── validation.ts               # Zod schemas, screenshot structure/dimension checks, safe route validation
        ├── privacy.ts                  # Sensitive-text redaction before model submission
        ├── qaEngine.ts                 # Static checks, metrics, severity classification, multi-criteria filtering
        ├── marketUtils.ts              # Basis-point spread math, quote formatting, safe HTTP URL filtering
        ├── reportExport.ts             # JSON and CSV report serialization with formula escaping
        ├── sampleData.ts               # Sample reports, coverage modules, and preset scenarios
        ├── qaEngine.test.ts            # Unit tests for validation, magic bytes, filters, severity, static checks
        ├── marketUtils.test.ts         # Unit tests for spreads, formatting, credential/scheme URL filtering
        └── reportExport.test.ts        # Unit tests for JSON/CSV formatting and whitespace CSV injection safety
```

---

## Environment Variables

Configure runtime variables via `.env` or AI Studio **Settings > Secrets** (see `.env.example`). LedgerGuard requires Node.js `>=22.18` for native TypeScript type stripping in the production `start` script.

- `LEDGERGUARD_ACCESS_PASSWORD`: Required single-user access password, minimum 16 characters.
- `LEDGERGUARD_SESSION_SECRET`: Required random signing secret, minimum 32 characters. Keep it private and rotate to revoke existing sessions.
- `GEMINI_API_KEY`: Optional server-side Google Gemini API key (required for live Gemini audits and intelligence; never exposed client-side).
- `GEMINI_MODEL`: Optional Gemini model override (defaults to `gemini-2.5-flash`).
- `TRUST_PROXY_HOPS`: Optional integer `0`-`5`; leave at `0` unless the deployment has a correctly configured trusted reverse proxy.
- `PORT`: Optional server port override (defaults to `3000`).

---

## Scripts & Verification

```bash
# Install dependencies from the lockfile
bun install --frozen-lockfile

# Run full-stack development server (set both required auth secrets first)
bun run dev

# Run TypeScript type check
bun run lint

# Run unit and server security integration tests
bun run test

# Build production client bundle
bun run build

# Start production server (set auth secrets; serves dist/ and /api/*)
bun run start

# Remove generated build/server artifacts (cross-platform)
bun run clean
```

---

## Additional Documentation

- **`CHANGELOG.md`**: Chronological history of features, UI updates, and security improvements.
- **`walkthrough.md`**: Historical baseline security findings and verification notes; it is not a current full audit or validation report.
