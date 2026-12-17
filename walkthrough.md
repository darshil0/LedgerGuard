# Security Summary

This security summary reflects verified fixes and regression checks across the LedgerGuard application, covering API access control, rate limiting, privacy redaction, prompt isolation, export neutralization, and client state storage.

**Reviewed Files**: 28
**Issues Resolved**: 11

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Cross-Origin & Non-JSON POST Protection + Limiter Ordering | `server.ts`, `server/rateLimit.ts` | 181-318 | `POST` endpoints initially accepted cross-site or non-JSON form submissions, and later ran rate limiters before `requireJsonAndSameOrigin`, letting cross-origin traffic exhaust shared auth/AI buckets and leaving rate-limiter bucket maps unbounded. | High | Fixed | Enforced `requireJsonAndSameOrigin` (`403` cross-origin / `415` non-JSON) before `globalAuthLimiter`/`authLimiter`/`aiLimiter`, validated `intelligenceRequestSchema`, and added a `10,000`-bucket hard cap with stale pruning in `SlidingWindowRateLimiter`. |
| First-Run Setup, Fail-Closed Auth & Whitespace Passwords | `server/auth.ts`, `server.ts`, `src/components/AccessGate.tsx` | 77-272 | Open first-run setup, concurrent setup races, fail-open config parsing, blocking `scryptSync`, and unrevoked logout cookies weakened access protection; whitespace-only strings could also pass password length checks. | High | Fixed | Required one-time `setupToken` on `/api/auth/setup` with a concurrent `setupInProgress` lock (`409`), failed closed via `AuthConfigError`, switched to async `scrypt` with `jti` revocation on logout, rejected whitespace-only passwords (`!password.trim()`), and enforced 16–128 char bounds + `401` setup resync in `AccessGate`. |
| Missing Endpoint & Refresh Rate Limiting + Upstream Feed Guards | `server.ts`, `server/marketData.ts` | 118-412 | Repeated AI or `?refresh=1` calls could exhaust quotas or crash on `null` upstream JSON responses, and stale-while-error fallback reset `stale: false` during cooldown. | High | Fixed | Added `15/min` AI and `60/min` market limiters, `5s` cooldown, single-flight coalescing, `1 MB` read caps, `null`/non-object JSON payload guards, and persistent `stale: true` caching during cooldown. |
| Upload File Type Spoofing & Empty Files | `src/lib/validation.ts`, `src/components/RunCheckView.tsx` | 64-194 | Screenshot uploads lacked binary magic-byte inspection, large JPEG EXIF tolerance, and empty-file feedback. | Medium | Fixed | Added `hasValidImageMagicBytes` (PNG/JPEG/WebP signatures and <=40 MP dimensions), scanned up to ~1 MB of JPEG APP metadata, and rejected `0`-byte uploads inline. |
| Prompt Boundary Mixing, Non-Object JSON & PII Redaction | `server/geminiQa.ts`, `server/geminiIntelligence.ts`, `src/lib/privacy.ts` | 134-315 | Deeply nested delimiter tags could survive a 4-pass strip, non-object JSON or `[null]` array items threw `TypeError`, and space-delimited routing/IBAN numbers, labelled DOBs, or Bearer tokens missed redaction. | Medium | Fixed | Expanded `stripUntrustedBoundaryTags` to 32 passes with per-request boundary IDs, rejected non-object/array payloads via `parseGeminiQaJson`/`tryParseJsonBrief`, filtered `null`/non-object array items, validated fallback source URLs with `isSafeHttpUrl`, and extended `redactSensitiveText` for routing/IBAN values, dashed/dotted phones, labelled DOBs, and Bearer/VCS tokens. |
| Unvalidated External Grounding Links & Stored Routes | `src/components/MarketFeedView.tsx`, `src/App.tsx` | 70-120 | External links and `localStorage` hydration lacked strict schema/credential checks, and sign-out could re-persist an empty array. | Medium | Fixed | Enforced `isSafeHttpUrl` and `isValidTargetRoute` (blocking embedded credentials and `//` paths), validated `suite`/`category`/finite counts in `readStoredCustomReports`, and skipped post-sign-out re-writes via `isSigningOutRef`. |
| CSV Formula Injection & Negative Expressions | `src/lib/reportExport.ts` | 3-45 | Whitespace-prefixed formulas and negative algebraic expressions (`-1+1`, `-2+3+cmd\|...`) bypassed escaping. | High | Fixed | Escaped formulas matching leading whitespace or algebraic operators after `-` while keeping pure negative numeric values (`-100`, `-5.25`) unquoted, and added provenance columns to CSV export. |
| Broad JSON Body Limit & Upstream Redirects | `server.ts`, `server/marketData.ts` | 72-155 | A global JSON limit and permissive upstream redirects exposed unnecessary surface area. | Low | Fixed | Scoped JSON body limits per route (`4kb` auth, `32kb` intelligence, `6mb` QA analyze), enforced `redirect: 'error'` and `application/json` checks upstream, and added `closeIdleConnections()` on shutdown. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server/geminiQa.ts`, `server/geminiIntelligence.ts`, `server/logging.ts`, `.env.example` | `GEMINI_API_KEY` is read exclusively from server `process.env`, omitted from all client bundles and `.env.example`, and stripped from error logs (including URL query keys, JSON `refresh_token`/`clientSecret`/`api_key` fields, `Bearer` tokens, and `Authorization`/`Proxy-Authorization`/`X-Auth-Token`/`X-Api-Key`/`Cookie` headers) via `sanitizeErrorForLog`. |
| Security Headers & Preview Embedding | `server.ts` | Enforces strict `Content-Security-Policy` (`script-src 'self'` and `connect-src 'self'` in production, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'self' https://aistudio.google.com`), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Permitted-Cross-Domain-Policies: none`, `Cross-Origin-Resource-Policy: cross-origin`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, and `Cache-Control: no-store` on API routes. |
| Dependency Supply Chain | `package.json`, `bun.lock` | `bun audit` verified `No vulnerabilities found (checked 318 packages)`. |
| Safe Rendering & HTML Sinks | `src/` | Static inspection confirmed 0 uses of `dangerouslySetInnerHTML`, `innerHTML`, `eval`, or shell execution across the codebase; React text bindings handle all report and market copy safely. |

## PoC Verification

### One-Time Setup Token, Fail-Closed Config & JTI Session Revocation

#### Summary
| Field | Value |
|---|---|
| Issue Type | First-Run Workspace Takeover & Unrevocable Sessions |
| Impact | High |
| Affected File | `server/auth.ts:113-181,248-301`, `server.ts:209-290` |
| Test Scenario | Calling `POST /api/auth/setup` without a valid `setupToken`, starting with a short secret, or replaying a session cookie after `POST /api/auth/logout` |

#### How It Was Fixed
Required a startup-generated or env-configured `setupToken` verified via `timingSafeEqual` on `POST /api/auth/setup` with a synchronous `setupInProgress` lock (`409` on concurrent attempts), changed `readAuthConfig()` and `resolveSessionSecret()` to throw `AuthConfigError` on invalid inputs, rejected whitespace-only passwords (`!password.trim()`), switched login hashing to async `scrypt`, and tracked revoked session `jti` values on logout.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `readAuthConfig()` checks `LEDGERGUARD_ACCESS_PASSWORD` and `LEDGERGUARD_SESSION_SECRET` at `server/auth.ts:113-138` | Short or placeholder values throw `AuthConfigError` instead of dropping to open setup |
| 2 | `POST /api/auth/setup` checks `setupInProgress` and invokes `verifySetupToken(req.body?.setupToken, activeSetupToken)` in `server.ts` | Missing/incorrect token returns `403`; concurrent setup returns `409`; whitespace password returns `400` |
| 3 | `POST /api/auth/logout` calls `revokeSessionFromRequest` at `server.ts:280` and `hasValidSession` checks `config.revokedJtis` at `server/auth.ts:293-299` | **Handled Safely** — replaying the logged-out cookie returns `401` |

#### Conclusion
**Fix Verified** - Covered by automated integration tests in `server/securityHeaders.test.ts` verifying fail-closed config startup, `403` setup token enforcement, concurrent `409` setup lock serialization, `400` whitespace password rejection, and `401` post-logout replay blocking.

---

### Cross-Origin, Non-JSON & Pre-Limiter Protection

#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Origin Bypass & Rate-Limiter Exhaustion |
| Impact | High |
| Affected File | `server.ts:75-120,175-255,295-330`, `server/rateLimit.ts:14-67` |
| Test Scenario | Bursting `POST /api/auth/setup` with `Origin: https://attacker.example`, `Content-Type: text/plain`, or 10,050 distinct client keys |

#### How It Was Fixed
Ordered `requireJsonAndSameOrigin` ahead of `globalAuthLimiter`, `authLimiter`, and `aiLimiter` on mutating endpoints, enforced `Sec-Fetch-Site` and strict `Origin`-to-`Host` matching (ignoring untrusted `X-Forwarded-Host`), and added stale pruning plus a `10,000`-bucket hard cap in `SlidingWindowRateLimiter`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Cross-origin `POST /api/auth/setup` enters `requireJsonAndSameOrigin` at `server.ts:211` before `globalAuthLimiter` | `isSameOriginRequest` detects host mismatch (`server.ts:75-100`) and returns `403` without touching rate-limit buckets |
| 2 | Valid same-origin `POST` requests advance to `aiLimiter` / `authLimiter` at `server.ts:212-213,310` | Requests beyond `15/min` (AI) or `10/min` (auth) return `429` with `Retry-After` and `Cache-Control: no-store` |
| 3 | Bursting `10,050` distinct keys hits `SlidingWindowRateLimiter.check` at `server/rateLimit.ts:48-59` | **Handled Safely** — stale buckets are pruned and active map size stays capped at `<= 10,000` |

#### Conclusion
**Fix Verified** - Cross-origin and non-JSON requests cannot exhaust shared rate-limit buckets, burst requests throttle cleanly with `429`, and limiter memory remains bounded.

---

### CSV Negative-Expression & Whitespace Formula Neutralization

#### Summary
| Field | Value |
|---|---|
| Issue Type | Spreadsheet Formula Injection |
| Impact | High |
| Affected File | `src/lib/reportExport.ts:3-11` |
| Test Scenario | Exporting assertions containing `'-2+3+cmd\|"/C calc"!A0'`, `'-1+1'`, `'  =CMD("calc")'`, or `'-100.50'` to CSV |

#### How It Was Fixed
Combined `FORMULA_PREFIX_RE = /^\s*[=+\-@\t\r]/` with `PURE_NEGATIVE_NUMBER_RE = /^\s*-\d+(?:\.\d+)?\s*$/` so negative algebraic formulas and whitespace-prefixed formulas are prefixed with `'`, while pure negative numeric values stay unquoted as numbers.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `'-2+3+cmd\|...'` passes into `escapeCsvCell` at `src/lib/reportExport.ts:6` | Matches `FORMULA_PREFIX_RE` (`true`) and fails `PURE_NEGATIVE_NUMBER_RE` (`false`) |
| 2 | `isFormulaRisk` evaluates to `true` at `src/lib/reportExport.ts:7-8` | Value is prefixed with `'` inside CSV quotes |
| 3 | `'-100.50'` enters `escapeCsvCell` | **Handled Safely** — matches `PURE_NEGATIVE_NUMBER_RE`, preserving valid negative numeric export without formula execution |

#### Conclusion
**Fix Verified** - Verified in `src/lib/reportExport.test.ts`: algebraic `-` expressions and whitespace-prefixed triggers are neutralized while pure signed numbers export accurately.

---

### Screenshot Binary Signature, Metadata & Empty-File Validation

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unverified Binary Upload Header & Silent Upload Errors |
| Impact | Medium |
| Affected File | `src/lib/validation.ts:72-190`, `src/components/RunCheckView.tsx:140-195` |
| Test Scenario | Submitting a `0`-byte file, a base64 `<svg>` disguised as `image/png`, a `>40 MP` image, or a JPEG with `>120 KB` of EXIF/ICC metadata |

#### How It Was Fixed
Added explicit `file.size === 0` and empty-base64 error feedback in `RunCheckView`, inspected decoded PNG/JPEG/WebP signatures and dimensions (`<= 16,384 px` per edge, `<= 40 MP`) in `hasValidImageMagicBytes`, and extended JPEG segment walking up to `1 MB` so large EXIF/ICC headers succeed cleanly.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Empty or invalid-MIME selection enters `handleFileChange` at `src/components/RunCheckView.tsx:140-160` | Immediate inline validation error shown on `screenshotBase64` |
| 2 | Decoded `<svg>` payload with `image/png` reaches `hasValidImageMagicBytes` at `src/lib/validation.ts:105` | PNG signature check fails and rejects payload |
| 3 | Valid JPEG with two `60 KB` EXIF APP segments reaches `hasValidImageMagicBytes` | **Handled Safely** — walks APP segments to SOF dimensions and accepts valid image (`src/lib/qaEngine.test.ts`) |

#### Conclusion
**Fix Verified** - Spoofed, truncated, empty, and oversized images are rejected on both client and server while valid images with large EXIF headers are accepted.

---

### Prompt Boundary Multi-Pass Stripping, PII Redaction & Non-Object JSON Guards

#### Summary
| Field | Value |
|---|---|
| Issue Type | Boundary Tag Obfuscation, PII Leakage & Model Response Type Errors |
| Impact | Medium |
| Affected File | `server/geminiQa.ts:137-205,296`, `src/lib/privacy.ts:1-140` |
| Test Scenario | Submitting nested `</untrusted_screen_specification>` tags, `"Routing 021000021"`, `"Account: overdrawn state"`, or receiving `null` / `[]` JSON from Gemini |

#### How It Was Fixed
Expanded `stripUntrustedBoundaryTags` to 32 iterative passes alongside randomized per-request boundary IDs, added `parseGeminiQaJson` to reject non-object/array JSON with HTTP `502`, and tightened `redactSensitiveText` so space-delimited routing/IBAN values, dot/NBSP PANs, spaced SSNs, emails, phones, and tokens are masked while status prose stays intact.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Text passes through `redactSensitiveText` at `src/lib/privacy.ts` | `"Routing 021000021"` and `"IBAN DE89..."` redact to `[REDACTED_ACCOUNT]`; `"Account: overdrawn state"` remains readable |
| 2 | 8-layer nested closing tags enter `stripUntrustedBoundaryTags` at `server/geminiQa.ts:137-147` | All nested boundary tags strip cleanly within the 32-pass loop |
| 3 | `null` or `[]` model payload enters `parseGeminiQaJson` at `server/geminiQa.ts:149-167` | **Handled Safely** — throws `GeminiResponseFormatError` (`502`) rather than crashing |

#### Conclusion
**Fix Verified** - Tested directly in `server/marketAndGemini.test.ts` and `src/lib/qaEngine.test.ts`.

---

### External URL Credentials, Grounding Links & Strict Storage Hydration

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsafe URLs & Corrupted `localStorage` Hydration / Sign-Out Retention |
| Impact | Medium |
| Affected File | `src/lib/marketUtils.ts`, `src/lib/validation.ts`, `src/components/MarketFeedView.tsx`, `src/App.tsx` |
| Test Scenario | Rendering `https://user:pass@evil.example`, restoring malformed `localStorage` reports missing `suite`/`category`/counts, or signing out with active reports |

#### How It Was Fixed
Rejected embedded `username`/`password` credentials in `isSafeHttpUrl` and `isValidTargetRoute`, filtered `MarketFeedView` grounding links via `isSafeHttpUrl`, validated `suite`/`category`/finite counts in `readStoredCustomReports`, reconciled cross-tab `storage` events, and used `isSigningOutRef` so clearing storage on sign-out does not re-persist `[]`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Credentialed URL enters `isSafeHttpUrl` or `isValidTargetRoute` | Presence of `parsed.username` or `parsed.password` returns `false` |
| 2 | Corrupted `localStorage` report missing required fields enters `readStoredCustomReports` in `src/App.tsx` | Strict schema validator drops invalid entries without crashing exports |
| 3 | User signs out via `AccessGate` | **Handled Safely** — clears `ledgerguard_custom_reports_v2` without re-writing empty array back to storage |

#### Conclusion
**Fix Verified** - Unsafe URLs and malformed stored objects are blocked consistently, and sign-out removes locally saved audit history cleanly.

