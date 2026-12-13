# Changelog

All notable changes to **LedgerGuard QA** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- **Interactive Recharts Severity Visualization (`SeverityBreakdownChart`)**: Added an interactive Recharts breakdown of QA assertion failures and warnings by severity tier (**Critical**, **Warning**, **Info**) on the Overview dashboard (`OverviewView`), supporting Bar and Donut chart modes, custom theme-aware tooltips, clickable bars/slices/legend filters, and one-click drill-down to matching audit reports.
- **Severity Aggregation Logic (`src/lib/qaEngine.ts`)**: Added `classifyAssertionSeverityTier` and `computeSeverityBreakdown` pure functions along with unit test coverage in `src/lib/qaEngine.test.ts`.
- **Documentation (`README.md`, `CHANGELOG.md`)**: Added comprehensive project documentation covering workspace views, Recharts visualizations, live market data sources, server API endpoints, security controls, and test scripts.

## [0.1.0] - 2026-12-13

### Added
- **Core Financial QA Workspace**: Built **LedgerGuard QA** with a landing overview (`LandingPage`) and persistent dark/light multi-view workspace (`WorkspaceShell`) covering `Overview`, `Live Market & AI`, `Run QA Check`, `Audit Reports`, and `Test Coverage`.
- **Server-Side Gemini Screen Auditing (`server/geminiQa.ts`)**: Integrated `@google/genai` (`gemini-4-hydrogen`) via `/api/qa/analyze` to evaluate trading and financial screen specifications, state payloads, and uploaded UI screenshots alongside deterministic invariant pre-checks (`runStaticFinancialChecks`).
- **Real-Time Market Feeds & Gemini Intelligence (`server/marketData.ts`, `server/geminiIntelligence.ts`)**: Added live upstream data capture from Coinbase Spot API, CoinGecko Market API, ECB FX Reference (Frankfurter), and U.S. Treasury Fiscal Data (`/api/market/snapshot`), cross-venue spread calculations in basis points, and grounded Gemini intelligence briefs (`/api/market/intelligence`).
- **Report Export (`src/lib/reportExport.ts`, `ReportsView`)**: Added formatted JSON and formula-injection-safe CSV export for the currently selected QA report, backed by unit tests in `src/lib/reportExport.test.ts`.
- **Security & Validation (`server.ts`, `src/lib/validation.ts`)**: Enforced strict HTTP security headers (CSP, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Resource-Policy`, HSTS over HTTPS), Zod request validation, safe URI sanitization, and `server/securityHeaders.test.ts`.
- **Sample Financial Audits & Coverage Matrix (`src/lib/sampleData.ts`, `CoverageView`)**: Included four pre-loaded financial QA audit reports, five logic coverage modules tracking 123 domain assertions, and three preset audit scenarios.

### Changed
- **UI & Responsiveness Polish**: Refined layouts across desktop (`1440px`), mobile (`390px`), light mode, and dark mode—adding an asymmetric landing capabilities grid, a two-column QA check runner with sticky presets and live rates, responsive filter controls, automatic view-switch scroll resets, unclipped coverage chart axis labels, and a `"Back to Overview Site"` control in the mobile navigation drawer.
