import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateGeminiIntelligence } from './server/geminiIntelligence.ts';
import {
  analyzeFinancialScreen,
  isGeminiConfigured,
  validateGeminiModelAtStartup,
} from './server/geminiQa.ts';
import { fetchLiveMarketSnapshot } from './server/marketData.ts';
import { readLiveVitestCoverage } from './server/coverageData.ts';
import { createRateLimitMiddleware, extractClientKey, LoginBackoffTracker } from './server/rateLimit.ts';
import { intelligenceRequestSchema, validateQaRequest } from './src/lib/validation.ts';
import {
  buildAuthConfigFromPasswordAsync,
  clearSessionCookie,
  createAuthenticationMiddleware,
  createSessionToken,
  generateSetupToken,
  hasValidSession,
  isValidPasswordCandidate,
  readAuthConfig,
  readAuthConfigAsync,
  resolveSessionSecret,
  revokeSessionFromRequest,
  setSessionCookie,
  verifyAccessPassword,
  verifySetupToken,
} from './server/auth.ts';
import type { AuthConfig } from './server/auth.ts';
import { sendGeminiErrorResponse } from './server/geminiErrors.ts';
import { sanitizeErrorForLog } from './server/logging.ts';

export { sanitizeErrorForLog } from './server/logging.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const hasProductionFlag = process.argv.includes('--production');
if (hasProductionFlag && process.env.NODE_ENV !== 'production') {
  process.env.NODE_ENV = 'production';
}
const isProduction = process.env.NODE_ENV === 'production';

export function buildSecurityHeaders(production: boolean): Record<string, string> {
  const scriptSrc = production ? "'self'" : "'self' 'unsafe-inline'";
  const connectSrc = production ? "'self'" : "'self' ws: wss:";

  const csp = [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    `connect-src ${connectSrc}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self' https://aistudio.google.com",
  ].join('; ');

  return {
    'Content-Security-Policy': csp,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'X-DNS-Prefetch-Control': 'off',
    'X-Permitted-Cross-Domain-Policies': 'none',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Cross-Origin-Opener-Policy': 'same-origin',
  };
}

export function resolveBindHost(authConfig: AuthConfig | null): string {
  return authConfig ? '0.0.0.0' : '127.0.0.1';
}

export function shouldRefuseViteMiddleware(options: {
  isProduction: boolean;
  hasDevFlag: boolean;
  distIndexExists: boolean;
}): boolean {
  if (options.isProduction) return false;
  return options.distIndexExists && !options.hasDevFlag;
}

export function isSameOriginRequest(req: Pick<Request, 'headers'>): boolean {
  const fetchSite = req.headers['sec-fetch-site'];
  if (typeof fetchSite === 'string' && fetchSite.toLowerCase() === 'cross-site') {
    return false;
  }

  const origin = req.headers.origin;
  if (!origin) {
    return false;
  }

  try {
    const parsedOrigin = new URL(origin);
    if (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') {
      return false;
    }

    const rawHost = typeof req.headers.host === 'string' ? req.headers.host.trim() : '';

    if (!rawHost) {
      return false;
    }

    return parsedOrigin.host.toLowerCase() === rawHost.toLowerCase();
  } catch {
    return false;
  }
}

function requireJsonAndSameOrigin(req: Request, res: Response, next: NextFunction): void {
  if (!isSameOriginRequest(req)) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(403).json({ error: 'Cross-origin requests are not permitted.' });
    return;
  }

  if (!req.is('application/json')) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(415).json({ error: 'Content-Type must be application/json.' });
    return;
  }

  next();
}

export interface AppOptions {
  authConfig?: AuthConfig | null;
  setupToken?: string | null;
}

export function getTrustProxyHops(raw = process.env.TRUST_PROXY_HOPS): number {
  if (!raw) return 0;
  const hops = Number(raw);
  if (!Number.isInteger(hops) || hops < 0 || hops > 5) {
    throw new Error('TRUST_PROXY_HOPS must be an integer from 0 to 5.');
  }
  return hops;
}

function shouldUseSecureCookie(req: Request, trustProxyHops = 0): boolean {
  if (isProduction || req.secure) {
    return true;
  }
  if (trustProxyHops > 0) {
    const forwardedProto = req.headers['x-forwarded-proto'];
    if (typeof forwardedProto === 'string') {
      return forwardedProto.split(',')[0]?.trim().toLowerCase() === 'https';
    }
  }
  return false;
}

export function createApp(options: AppOptions = {}) {
  const app = express();
  app.disable('x-powered-by');
  const trustProxyHops = getTrustProxyHops();
  app.set('trust proxy', trustProxyHops);

  let activeAuthConfig: AuthConfig | null =
    options.authConfig === undefined ? readAuthConfig() : options.authConfig;
  let activeSetupToken: string | null =
    activeAuthConfig !== null
      ? null
      : options.setupToken !== undefined
        ? options.setupToken
        : generateSetupToken();

  const shouldSecureCookieForReq = (req: Request) => shouldUseSecureCookie(req, trustProxyHops);

  const requireAuthenticated = createAuthenticationMiddleware(
    () => activeAuthConfig,
    shouldSecureCookieForReq
  );

  let warnedXForwardedFor = false;
  const securityHeaders = buildSecurityHeaders(isProduction);
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      !warnedXForwardedFor &&
      trustProxyHops === 0 &&
      req.headers['x-forwarded-for'] !== undefined
    ) {
      warnedXForwardedFor = true;
      console.warn(
        '[Security] X-Forwarded-For header received while TRUST_PROXY_HOPS=0. Proxied clients will share one rate-limit bucket.'
      );
    }

    const requestId = randomUUID();
    res.locals.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    for (const [header, value] of Object.entries(securityHeaders)) {
      res.setHeader(header, value);
    }
    if (req.path.startsWith('/api')) {
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    }

    const forwardedProto =
      typeof req.headers['x-forwarded-proto'] === 'string'
        ? req.headers['x-forwarded-proto'].split(',')[0]?.trim().toLowerCase()
        : '';
    if (req.secure || (trustProxyHops > 0 && forwardedProto === 'https')) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  const snapshotLimiter = createRateLimitMiddleware({
    windowMs: 60_000,
    maxRequests: 60,
    message: 'Too many market feed requests. Wait a moment before refreshing.',
  });

  const aiLimiter = createRateLimitMiddleware({
    windowMs: 60_000,
    maxRequests: 15,
    message: 'Rate limit reached for AI verification requests. Wait a minute and retry.',
  });

  const authLimiter = createRateLimitMiddleware({
    windowMs: 60_000,
    maxRequests: 10,
    message: 'Too many sign-in attempts. Wait a minute before trying again.',
  });

  const globalAuthLimiter = createRateLimitMiddleware({
    windowMs: 60_000,
    maxRequests: 40,
    keyFn: () => 'auth:global',
    message: 'Authentication service is temporarily throttled. Wait a minute and try again.',
  });

  const loginBackoff = new LoginBackoffTracker();

  app.get('/api/auth/session', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const configured = Boolean(activeAuthConfig);
    const authenticated = Boolean(activeAuthConfig && hasValidSession(req, activeAuthConfig));
    res.json({
      configured,
      authenticated,
    });
  });

  let setupInProgress = false;

  app.post(
    '/api/auth/setup',
    requireJsonAndSameOrigin,
    globalAuthLimiter,
    authLimiter,
    express.json({ limit: '4kb' }),
    async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      if (activeAuthConfig !== null || setupInProgress) {
        res.status(409).json({
          error: 'Workspace access password is already configured.',
        });
        return;
      }

      if (!verifySetupToken(req.body?.setupToken, activeSetupToken)) {
        res.status(403).json({
          error:
            'Invalid or missing setup token. Enter the one-time setup token printed in server startup logs or configured via LEDGERGUARD_SETUP_TOKEN.',
        });
        return;
      }

      const password = req.body?.password;
      if (!isValidPasswordCandidate(password)) {
        res.status(400).json({
          error: 'Access password must be 16 to 128 characters and not a default placeholder.',
        });
        return;
      }

      setupInProgress = true;
      try {
        const sessionSecret = resolveSessionSecret();
        activeAuthConfig = await buildAuthConfigFromPasswordAsync(password, sessionSecret, 'setup');
        activeSetupToken = null;
        const token = createSessionToken(activeAuthConfig.sessionSecret);
        setSessionCookie(res, token, shouldSecureCookieForReq(req));
        res.status(200).json({ configured: true, authenticated: true });
      } finally {
        setupInProgress = false;
      }
    }
  );

  app.post(
    '/api/auth/login',
    requireJsonAndSameOrigin,
    globalAuthLimiter,
    authLimiter,
    express.json({ limit: '4kb' }),
    async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      if (!activeAuthConfig) {
        res.status(503).json({
          error: 'Access protection is not configured yet. Complete initial setup or set LEDGERGUARD_ACCESS_PASSWORD.',
        });
        return;
      }

      const clientKey = extractClientKey(req);
      const backoff = loginBackoff.check(clientKey);
      if (!backoff.allowed) {
        res.setHeader('Retry-After', String(backoff.retryAfterSeconds));
        res.status(429).json({
          error: 'Too many failed sign-in attempts. Wait before trying again.',
        });
        return;
      }

      const passwordOk = await verifyAccessPassword(req.body?.password, activeAuthConfig);
      if (!passwordOk) {
        loginBackoff.recordFailure(clientKey);
        res.status(401).json({ error: 'The access password is incorrect.' });
        return;
      }
      loginBackoff.recordSuccess(clientKey);
      const token = createSessionToken(activeAuthConfig.sessionSecret);
      setSessionCookie(res, token, shouldSecureCookieForReq(req));
      res.status(200).json({ configured: true, authenticated: true });
    }
  );

  app.post(
    '/api/auth/logout',
    requireJsonAndSameOrigin,
    express.json({ limit: '1kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      if (activeAuthConfig) {
        revokeSessionFromRequest(req, activeAuthConfig);
      }
      clearSessionCookie(res, shouldSecureCookieForReq(req));
      res.status(200).json({ authenticated: false });
    }
  );

  app.get('/api/health', requireAuthenticated, (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      status: 'ok',
      geminiConfigured: isGeminiConfigured(),
    });
  });

  app.get('/api/coverage', requireAuthenticated, async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const payload = await readLiveVitestCoverage(__dirname);
    res.status(200).json(payload);
  });

  app.get('/api/market/snapshot', requireAuthenticated, snapshotLimiter, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const forceRefresh = req.query.refresh === '1';
      const snapshot = await fetchLiveMarketSnapshot(forceRefresh);
      res.status(200).json({ snapshot });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to fetch market feeds.';
      console.error('[Market Snapshot Error]', sanitizeErrorForLog(msg));
      res.status(502).json({ error: 'Unable to fetch live market snapshot right now.' });
    }
  });

  const AI_REQUEST_DEADLINE_MS = 55_000;

  function createRequestAbortScope(res: Response) {
    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) {
        abortController.abort(new DOMException('Client disconnected', 'AbortError'));
      }
    };
    const deadlineTimer = setTimeout(() => {
      if (!res.writableEnded) {
        abortController.abort(new DOMException('Request deadline exceeded', 'TimeoutError'));
      }
    }, AI_REQUEST_DEADLINE_MS);
    res.once('close', onClose);
    return {
      signal: abortController.signal,
      cleanup: () => {
        clearTimeout(deadlineTimer);
        res.off('close', onClose);
      },
    };
  }

  app.post(
    '/api/market/intelligence',
    requireAuthenticated,
    requireJsonAndSameOrigin,
    aiLimiter,
    express.json({ limit: '32kb' }),
    async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const parsedBody = intelligenceRequestSchema.safeParse(req.body);
      if (!parsedBody.success) {
        res.status(400).json({ error: 'Select a valid intelligence focus area.' });
        return;
      }

      const scope = createRequestAbortScope(res);

      try {
        const snapshot = await fetchLiveMarketSnapshot(parsedBody.data.refresh);
        const brief = await generateGeminiIntelligence(
          parsedBody.data.focus,
          snapshot,
          scope.signal
        );
        if (!res.writableEnded) {
          res.status(200).json({ brief, snapshot });
        }
      } catch (error) {
        if (!res.writableEnded && !res.headersSent) {
          sendGeminiErrorResponse(res, error, 'Market Intelligence');
        }
      } finally {
        scope.cleanup();
      }
    }
  );

  app.post(
    '/api/qa/analyze',
    requireAuthenticated,
    requireJsonAndSameOrigin,
    aiLimiter,
    express.json({ limit: '6mb' }),
    async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');

      const validation = validateQaRequest(req.body);
      if (!validation.success) {
        res.status(400).json({
          error: validation.message,
          fieldErrors: validation.fieldErrors,
        });
        return;
      }

      const scope = createRequestAbortScope(res);

      try {
        let liveSnapshot = null;
        if (validation.data.includeLiveMarketContext !== false) {
          try {
            liveSnapshot = await fetchLiveMarketSnapshot(false);
          } catch {
            // Non-fatal: continue QA audit even if external market APIs time out
          }
        }
        const report = await analyzeFinancialScreen(
          validation.data,
          liveSnapshot,
          String(res.locals.requestId),
          scope.signal
        );
        if (!res.writableEnded) {
          res.status(200).json({ report });
        }
      } catch (error) {
        if (!res.writableEnded && !res.headersSent) {
          sendGeminiErrorResponse(res, error, 'QA Analyze');
        }
      } finally {
        scope.cleanup();
      }
    }
  );

  app.use('/api', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).json({ error: 'API route not found.' });
  });

  // Handle malformed or oversized JSON payloads and unexpected errors without leaking stack traces
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    if (
      err &&
      typeof err === 'object' &&
      'type' in err &&
      (err as { type?: string }).type === 'entity.too.large'
    ) {
      res.status(413).json({ error: 'Request payload exceeds the allowed size limit.' });
      return;
    }
    if (err instanceof SyntaxError) {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }
    console.error(
      '[Unhandled Server Error]',
      sanitizeErrorForLog(err instanceof Error ? err.message : String(err))
    );
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}

export async function startServer() {
  const initialAuthConfig = await readAuthConfigAsync();
  let setupToken: string | null = null;
  if (!initialAuthConfig) {
    setupToken = generateSetupToken();
    console.warn(
      'LEDGERGUARD_ACCESS_PASSWORD is not configured; binding to 127.0.0.1 until first-run setup is completed.'
    );
    console.info(`[LedgerGuard Setup] One-time setup token: ${setupToken}`);
  }
  if (isProduction && getTrustProxyHops() === 0) {
    console.warn(
      '[Security] TRUST_PROXY_HOPS is 0 in production. Behind a reverse proxy, client rate limits share one IP bucket.'
    );
  }
  await validateGeminiModelAtStartup();
  const app = createApp({ authConfig: initialAuthConfig, setupToken });
  const port = Number(process.env.PORT) || 3000;
  const bindHost = resolveBindHost(initialAuthConfig);
  const distDir = path.resolve(__dirname, 'dist');
  const distIndexExists = fs.existsSync(path.join(distDir, 'index.html'));
  const hasDevFlag = process.argv.includes('--dev');
  let closeDevServer: (() => Promise<void>) | undefined;

  if (shouldRefuseViteMiddleware({ isProduction, hasDevFlag, distIndexExists })) {
    throw new Error(
      'Refusing to launch Vite dev middleware because dist/ build artifacts exist. Run with NODE_ENV=production (npm start) or pass --dev explicitly for development.'
    );
  }

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    closeDevServer = () => vite.close();
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build artifacts not found.');
      }
    });
  }

  const server = app.listen(port, bindHost, () => {
    console.log(
      `LedgerGuard QA server listening on ${bindHost}:${port} (${isProduction ? 'production' : 'development'})`
    );
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}; shutting down gracefully.`);
    const timeout = setTimeout(() => {
      console.error('Graceful shutdown timed out.');
      process.exit(1);
    }, 10_000).unref();
    const closeHttpServer = new Promise<void>((resolve, reject) => {
      server.closeIdleConnections?.();
      server.close((error) => (error ? reject(error) : resolve()));
    });
    const closeTasks = [closeHttpServer];
    if (closeDevServer) closeTasks.push(closeDevServer());
    void Promise.all(closeTasks)
      .then(() => clearTimeout(timeout))
      .catch((error: unknown) => {
        console.error(
          'Graceful shutdown failed:',
          sanitizeErrorForLog(error instanceof Error ? error.message : String(error))
        );
        process.exitCode = 1;
        clearTimeout(timeout);
      });
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

// Only bind listener when executed directly (allows unit testing createApp without port conflicts)
const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  startServer().catch((err) => {
    console.error('Failed to start server:', sanitizeErrorForLog(String(err)));
    process.exit(1);
  });
}
