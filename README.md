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
2. **Live Upstream Market Grounding**: Captures real-time quotes from Coinbase Spot, CoinGecko, the European Central Bank (Frankfurter), and U.S. Treasury Fiscal Data on the server so QA evaluations and intelligence briefs reflect current market spreads and rates.
3. **Interactive Triage & Traceability**: Connects Overview severity charts, Coverage invariant checklists, and Audit Reports search/filtering so engineers can drill directly into failing rules and export formatted JSON or formula-safe CSV reports.
4. **Defense-in-Depth Security**: Protects backend Gemini quotas and client rendering with same-origin/JSON enforcement, sliding-window rate limiting, upload magic-byte verification, prompt boundary fencing, and strict URI/CSP sanitization.

---

## Workspace Views

### Marketing Overview (`LandingPage`)
- Presents the four core capabilities (`01. Monetary Precision & Tick Rules`, `02. Execution Guardrails & A11y`, `03. Domain Test Coverage Matrix`, `04. Live Market Feeds & Gemini Intelligence`), pre-loaded audit previews, and direct workspace entry.
- Supports persistent dark (default) and light theme toggling stored in `localStorage`.

### Overview Dashboard (`OverviewView`)
- **Real-Time Market Pulse**: Shows live BTC-USD, ETH-USD, EUR/USD, USD/JPY, and U.S. Treasury Bills quotes alongside feed health and manual refresh controls.
- **KPI Summary Strip**: Tracks Assertion Pass Rate, Critical Blockers, Mean Branch Coverage, and Mean Audit Latency.
- **Outcome & Coverage Charts (`Charts`)**: Compares `Passed` / `Warning` / `Failed` assertion counts per audited screen and tracks core financial module branch coverage against the 85% release threshold.
- **Interactive Severity Breakdown (`SeverityBreakdownChart`)**: Recharts visualization grouping non-passing assertions by **Critical**, **Warning**, and **Info** across **Bar** and **Donut** modes, with custom tooltips, interactive bar/slice/legend filters, and one-click drill-down into matching reports.
- **Screen Audit Ledger**: Filterable by text query, domain category, and pass/warning/failed status.

### Live Market & AI (`MarketFeedView`)
- Displays live feed health, latency, verified instrument quotes, and Coinbase-vs-CoinGecko cross-venue basis-point (`bps`) spreads.
- Generates search-grounded Gemini intelligence briefs scoped by focus area (`All Financial Markets`, `Order Execution & Slippage`, `FX Margin & Pip Precision`, `Treasury & Settlement Rates`) with one-click prefill into the QA runner.

### Run QA Check (`RunCheckView`)
- Validated multi-suite form capturing screen name, domain category, optional target route/staging URL, environment (`Staging`, `Production`, `Sandbox`), specification/state JSON, optional live market context, and optional UI screenshot (`PNG`, `JPEG`, or `WebP` up to 4 MB).
- Includes built-in preset scenarios for rapid testing and validates inputs identically on client and server via Zod.

### Audit Reports (`ReportsView`)
- **Unified Search & Multi-Criteria Filtering**: Search across rule codes (e.g., `FIN-PREC-101`), screen names, target routes, titles, expected/observed details, and remediation notes, combined with status (`all`, `failed`, `warning`, `passed`), severity (`critical`, `high`, `medium`, `low`), financial domain, and QA suite filters.
- **Dual Display Modes**: Switch between **By Report** (master-detail screen report inspector) and **All Findings** (flat cross-screen assertion feed).
- **Exports & Persistence**: Persists user-generated custom Gemini reports in `localStorage` alongside four built-in sample reports and exports any selected report as formatted **JSON** or formula-safe **CSV** (`reportExport.ts`).

### Test Coverage (`CoverageView`)
- Tracks statement, branch, and invariant test coverage across core financial modules (`orderPrecision.ts`, `marginCalculator.ts`, `settlementLedger.ts`, `optionsGreeks.ts`, `kycSuitability.ts`).
- Clicking uncovered invariant rule badges deep-links directly into **Audit Reports** pre-filtered to that rule code.

---

## Real-Time Market Feeds & Gemini Intelligence

| Feed / Service | Data Captured | Refresh & Caching |
| :--- | :--- | :--- |
| **Coinbase Spot API** | `BTC-USD`, `ETH-USD`, `SOL-USD` live spot quotes | `15s` server TTL cache, `5s` force-refresh cooldown, single-flight request coalescing |
| **CoinGecko Market API** | Crypto reference prices & 24h percentage change for cross-venue spread monitoring | Same `15s` cache + `5s` cooldown |
| **ECB FX Reference (Frankfurter)** | `EUR/USD`, `GBP/USD`, `USD/JPY`, `USD/CHF` reference rates | Same `15s` cache + `5s` cooldown |
| **U.S. Treasury Fiscal Data** | Average interest rates for `Treasury Bills`, `Treasury Notes`, `Treasury Bonds` | Same `15s` cache + `5s` cooldown |
| **Gemini** | Multimodal screen audit (`/api/qa/analyze`) & Google Search–grounded market brief (`/api/market/intelligence`) | Configured with `GEMINI_MODEL` (default `gemini-2.5-flash`); server-side only via `GEMINI_API_KEY`; falls back cleanly to snapshot-grounded JSON when Search quota is limited |

---

## API Endpoints

All API responses enforce `Cache-Control: no-store`.

| Method | Path | Limits & Guards | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | — | Returns `{ status: "ok", geminiConfigured }`. |
| `GET` | `/api/market/snapshot` | `60 req/min` per client; `5s` cooldown on `?refresh=1` | Returns live quotes, source latency/status, and cross-venue spreads. |
| `POST` | `/api/market/intelligence` | `15 req/min` per client; same-origin + `application/json`; `32kb` max body; strict `intelligenceRequestSchema` | Fetches/reuses market snapshot and returns a Gemini market & QA intelligence brief. |
| `POST` | `/api/qa/analyze` | `15 req/min` per client; same-origin + `application/json`; `6mb` max body; `qaAnalysisRequestSchema` + image magic bytes | Evaluates screen spec, optional screenshot, and live market context; returns a `QaReport`. |
| `*` | `/api/*` unmatched routes | JSON `404` response | Prevents unknown API paths from falling through to the SPA. |

---

## Security Controls

- **Server-Only Secret Isolation**: `GEMINI_API_KEY` is read exclusively from server `process.env`, never exposed to browser code, and redacted from server logs alongside query keys, tokens, and Bearer headers via `sanitizeErrorForLog`.
- **Cross-Origin & Content-Type Enforcement (`server.ts`)**: Mutating `POST` API routes require an origin matching `Host` or `X-Forwarded-Host`, reject cross-site fetches (`Sec-Fetch-Site: cross-site`) with `403`, and reject non-JSON submissions with `415`.
- **Rate Limiting & Upstream Fetch Protection (`server/rateLimit.ts`, `server/marketData.ts`)**: Sliding-window limiters use the server-resolved client address and ignore spoofable forwarding headers, return `429` with `Retry-After`, and protect upstream market fetches from HTTP redirects, cache stampedes, and oversized timeouts.
- **Upload Signature & Schema Validation (`src/lib/validation.ts`)**: Rejects spoofed screenshot uploads by verifying PNG, JPEG, and WebP magic header bytes (`hasValidImageMagicBytes`) in addition to MIME allowlists and the 4 MB base64 ceiling.
- **Prompt Boundary Fencing (`server/geminiQa.ts`, `server/geminiIntelligence.ts`)**: Isolates user-submitted screen metadata and specifications inside XML delimiter tags (`<untrusted_screen_metadata>`, `<untrusted_screen_specification>`), strips delimiter tag spoofs, and sanitizes/bounds all returned model fields.
- **Safe URLs, Storage Hydration & CSV Exports (`src/lib/marketUtils.ts`, `src/lib/reportExport.ts`, `src/App.tsx`)**: Rejects `javascript:`, `data:`, `vbscript:`, protocol-relative `//`, and credentialed (`user:pass@`) URLs across target routes, external grounding links, and `localStorage` report hydration; neutralizes CSV spreadsheet formulas including leading-whitespace payloads (`/^\s*[=+\-@\t\r]/`).
- **HTTP Security Headers (`server.ts`)**: Sets `Content-Security-Policy` (`object-src 'none'`, `base-uri 'self'`, `form-action 'self'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-DNS-Prefetch-Control: off`, `X-Permitted-Cross-Domain-Policies: none`, `Cross-Origin-Resource-Policy: same-origin`, and HSTS over HTTPS while preserving preview iframe compatibility.

---

## Project Structure

```text
.
├── .env.example                        # Template for GEMINI_API_KEY and APP_URL
├── CHANGELOG.md                        # Versioned release and change history
├── README.md                           # Project architecture, API, security, and usage docs
├── walkthrough.md                      # Security audit summary and PoC verification traces
├── index.html                          # HTML entry point, fonts, and page metadata
├── metadata.json                       # App manifest and server-side Gemini capability
├── package.json                        # Dependencies and npm scripts
├── server.ts                           # Express server, security headers, origin/JSON guards, API routes
├── server/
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
        ├── validation.ts               # Zod schemas, image magic-byte check, safe route validation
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

Configure runtime variables via `.env` or AI Studio **Settings > Secrets** (see `.env.example`). LedgerGuard requires Node.js `>=22`.

- `GEMINI_API_KEY`: Server-side Google Gemini API key (required for live `/api/qa/analyze` and `/api/market/intelligence` requests; never exposed client-side).
- `GEMINI_MODEL`: Optional Gemini model override (defaults to `gemini-2.5-flash`).
- `APP_URL`: Public host URL injected at runtime.
- `PORT`: Optional server port override (defaults to `3000`).

---

## Scripts & Verification

```bash
# Install dependencies (Node.js >=22)
npm install

# Run full-stack development server (Express + Vite middleware on port 3000)
npm run dev

# Run TypeScript type check
npm run lint

# Run unit and server security integration tests (tsx test runner)
npm test

# Build production client bundle
npm run build

# Start production server (serves dist/ and /api/*)
NODE_ENV=production npm start

# Remove generated build/server artifacts (cross-platform)
npm run clean
```

---

## Additional Documentation

- **`CHANGELOG.md`**: Chronological history of features, UI updates, and security improvements.
- **`walkthrough.md`**: Detailed security review summary, reviewed file inventory, verified safeguards, and step-by-step verification traces.
