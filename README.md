# LedgerGuard QA

LedgerGuard QA is an AI-powered financial QA dashboard for verifying trading terminals, brokerage order tickets, margin liquidation flows, and treasury settlement screens before release. It combines deterministic financial invariant checks with server-side Gemini analysis (`gemini-4-hydrogen`), live upstream market benchmarks, interactive Recharts visualizations, and test coverage tracking in a dark- and light-theme workspace.

## Features

### Marketing Overview & Workspace Entry
- **Landing Overview (`LandingPage`)**: Highlights core capabilities (`01. Monetary Precision & Tick Rules`, `02. Execution Guardrails & A11y`, `03. Domain Test Coverage Matrix`, `04. Live Market Feeds & Gemini Intelligence`), live capability entry points, and pre-loaded sample audits.
- **Dual-Theme Support**: Toggles smoothly between dark mode (default) and light mode with persisted theme preference in `localStorage`.

### Workspace Views
- **Overview Dashboard (`OverviewView`)**:
  - **Real-Time Market Pulse**: Displays live BTC-USD, ETH-USD, EUR/USD, USD/JPY, and U.S. Treasury Bills reference rates fetched from upstream feeds.
  - **KPI Summary Strip**: Tracks Assertion Pass Rate, Critical Blockers, Mean Branch Coverage, and Mean Audit Latency.
  - **Charts & Interactive Severity Breakdown (`Charts`, `SeverityBreakdownChart`)**:
    - Assertion outcomes per audited screen (`Passed`, `Warning`, `Failed`).
    - Core financial logic branch coverage against the 85% release threshold.
    - Interactive **Recharts** visualization of QA assertion failures and warnings grouped by severity tier (**Critical**, **Warning**, **Info**) with **Bar** and **Donut** views, hover tooltips, clickable bars/slices/legend filters, and one-click drill-down to matching audit reports.
  - **Screen Audit Ledger**: Filterable by search query, financial domain category, and pass/warning/failed status.
- **Live Market Feeds & Gemini Intelligence (`MarketFeedView`)**:
  - Aggregates real-time quotes from **Coinbase Spot API**, **CoinGecko Market API**, **ECB FX Reference (Frankfurter)**, and **U.S. Treasury Fiscal Data** (`15s` server cache with manual force refresh).
  - Computes cross-venue basis-point (`bps`) spreads between Coinbase and CoinGecko spot feeds.
  - Generates Gemini-powered QA intelligence briefs with focus filters (`All`, `Order Execution`, `FX Margin`, `Treasury Rates`) and Google Search grounding, plus one-click prefill into the QA runner.
- **Run QA Check (`RunCheckView`)**:
  - Validated runner supporting screen metadata, domain category, target route/staging URL, environment (`Staging`, `Production`, `Sandbox`), verification suites (`precision`, `guardrails`, `compliance`, `accessibility`, `edge-cases`), specification/state JSON, optional live market grounding, and optional UI screenshot upload (`PNG`, `JPEG`, `WebP` up to 4 MB).
  - Runs deterministic pre-checks (`runStaticFinancialChecks`) alongside server-side Gemini structured JSON evaluation (`analyzeFinancialScreen`).
  - Includes built-in sample financial screen presets for one-click testing.
- **Audit Reports & Exports (`ReportsView`)**:
  - Full assertion inspector displaying rule codes, severity, expected vs. observed behavior, remediation steps, attached live market context, and grounding citations.
  - Persists custom user-generated Gemini reports in `localStorage` alongside the four built-in sample reports.
  - Exports the selected report as formatted **JSON** or formula-safe **CSV** (`reportExport.ts`).
- **Financial Logic Test Coverage (`CoverageView`)**:
  - Tracks statement, branch, and invariant coverage across core financial modules (`orderPrecision.ts`, `marginCalculator.ts`, `settlementLedger.ts`, `optionsGreeks.ts`, `kycSuitability.ts`), with expandable invariant checklists linked to QA rule codes.

## Project Structure

```text
.
├── index.html                        # App HTML entry point, fonts, and metadata
├── metadata.json                     # App manifest and server-side Gemini capability
├── server.ts                         # Express server, security headers, API routes, Vite/static serving
├── server/
│   ├── geminiQa.ts                   # Server-side Gemini financial screen audit engine
│   ├── geminiIntelligence.ts         # Real-time market & QA watchlist brief generator
│   ├── marketData.ts                 # Live upstream feeds (Coinbase, CoinGecko, ECB FX, U.S. Treasury)
│   └── securityHeaders.test.ts       # Unit tests for CSP and HTTP security headers
└── src/
    ├── App.tsx                       # Root state, theme persistence, market polling, view routing
    ├── index.css                     # Tailwind CSS v4 entry and custom dark-mode variant
    ├── components/
    │   ├── LandingPage.tsx           # Public overview and sample audit preview
    │   ├── WorkspaceShell.tsx        # Responsive sidebar, mobile drawer, header breadcrumbs
    │   ├── OverviewView.tsx          # Overview KPIs, pulse bar, charts, and audit ledger
    │   ├── SeverityBreakdownChart.tsx# Interactive Recharts Bar/Donut severity breakdown
    │   ├── Charts.tsx                # Screen outcomes and branch coverage SVG charts
    │   ├── MarketFeedView.tsx        # Upstream feed health, quotes table, spreads, Gemini brief
    │   ├── RunCheckView.tsx          # Validated QA check form, presets, screenshot upload
    │   ├── ReportsView.tsx           # Report inspector and JSON/CSV export actions
    │   ├── CoverageView.tsx          # Domain coverage matrix and invariant gaps
    │   └── StatusIndicator.tsx       # Semantic status/severity labels and date formatting
    └── lib/
        ├── types.ts                  # Shared TypeScript domain interfaces
        ├── validation.ts             # Zod schemas and safe route validation
        ├── qaEngine.ts               # Static checks, metrics, severity classification, filtering
        ├── marketUtils.ts            # Basis-point spread math, quote formatting, URI sanitization
        ├── reportExport.ts           # JSON and CSV report serialization with formula escaping
        ├── sampleData.ts             # Sample reports, coverage modules, and preset scenarios
        ├── qaEngine.test.ts          # Unit tests for validation, static checks, metrics, severity
        ├── marketUtils.test.ts       # Unit tests for spreads, formatting, and source sanitization
        └── reportExport.test.ts      # Unit tests for JSON/CSV formatting and CSV injection safety
```

## API Endpoints

All API responses set `Cache-Control: no-store`.

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Returns server status (`ok`) and whether `GEMINI_API_KEY` is configured (`geminiConfigured`). |
| `GET` | `/api/market/snapshot` | Returns cached (`15s` TTL) or fresh (`?refresh=1`) live market quotes, source statuses, and cross-venue spreads. |
| `POST` | `/api/market/intelligence` | Accepts `{ focus, refresh? }` and returns a Gemini intelligence brief grounded in live market quotes and search context. |
| `POST` | `/api/qa/analyze` | Validates a `QaAnalysisRequest` payload via Zod, runs deterministic checks plus Gemini multimodal analysis, and returns a `QaReport`. |

## Environment Variables

Configure environment variables via `.env` (see `.env.example`):

- `GEMINI_API_KEY`: Server-side Google Gemini API key (never exposed to client bundles or browser `localStorage`).
- `APP_URL`: Public application URL injected at runtime.
- `PORT`: Optional server port override (defaults to `3000`).

## Security Controls

- **Strict HTTP Headers (`server.ts`)**: Enforces `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, restrictive `Permissions-Policy`, `X-DNS-Prefetch-Control: off`, `Cross-Origin-Resource-Policy: same-origin`, and HSTS over HTTPS.
- **Input & Route Validation (`src/lib/validation.ts`)**: Validates all QA runner payloads with Zod, enforces payload/image size bounds (`6mb` JSON limit / `4MB` image base64 cap), and rejects unsafe URI schemes (`javascript:`, `data:`, protocol-relative `//`) in target routes and grounding links.
- **Safe CSV Exports (`src/lib/reportExport.ts`)**: Neutralizes spreadsheet formula prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`) and properly escapes quotes and CRLF line endings.

## Scripts & Verification

```bash
# Install dependencies
npm install

# Run full-stack development server (Express + Vite middleware on port 3000)
npm run dev

# Run TypeScript type check
npm run lint

# Run unit tests (Node test runner via tsx)
npm test

# Build production client bundle
npm run build

# Start production server (serves dist/ and /api/*)
NODE_ENV=production npm start
```
