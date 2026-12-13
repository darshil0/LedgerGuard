import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateGeminiIntelligence } from './server/geminiIntelligence.ts';
import { analyzeFinancialScreen, GeminiConfigError, isGeminiConfigured } from './server/geminiQa.ts';
import { fetchLiveMarketSnapshot } from './server/marketData.ts';
import { intelligenceFocusSchema, validateQaRequest } from './src/lib/validation.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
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
  ].join('; ');

  return {
    'Content-Security-Policy': csp,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'X-DNS-Prefetch-Control': 'off',
    'Cross-Origin-Resource-Policy': 'same-origin',
  };
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const securityHeaders = buildSecurityHeaders(isProduction);
  app.use((req: Request, res: Response, next: NextFunction) => {
    for (const [header, value] of Object.entries(securityHeaders)) {
      res.setHeader(header, value);
    }
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use(express.json({ limit: '6mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      status: 'ok',
      geminiConfigured: isGeminiConfigured(),
    });
  });

  app.get('/api/market/snapshot', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const forceRefresh = req.query.refresh === '1';
      const snapshot = await fetchLiveMarketSnapshot(forceRefresh);
      res.status(200).json({ snapshot });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to fetch market feeds.';
      console.error('[Market Snapshot Error]', msg);
      res.status(502).json({ error: 'Unable to fetch live market snapshot right now.' });
    }
  });

  app.post('/api/market/intelligence', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const parsedFocus = intelligenceFocusSchema.safeParse(req.body?.focus ?? 'all');
    if (!parsedFocus.success) {
      res.status(400).json({ error: 'Select a valid intelligence focus area.' });
      return;
    }

    try {
      const snapshot = await fetchLiveMarketSnapshot(Boolean(req.body?.refresh));
      const brief = await generateGeminiIntelligence(parsedFocus.data, snapshot);
      res.status(200).json({ brief, snapshot });
    } catch (error) {
      if (error instanceof GeminiConfigError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      const rawMsg = error instanceof Error ? error.message : 'Unexpected intelligence failure.';
      if (rawMsg.includes('API_KEY_INVALID') || rawMsg.includes('PERMISSION_DENIED')) {
        res.status(403).json({
          error:
            'Gemini API key was rejected. Verify GEMINI_API_KEY in Settings > Secrets and try again.',
        });
        return;
      }
      if (rawMsg.includes('RESOURCE_EXHAUSTED') || rawMsg.includes('429')) {
        res.status(429).json({
          error: 'Gemini API rate limit reached. Wait a moment before refreshing intelligence.',
        });
        return;
      }
      if (rawMsg.includes('503') || rawMsg.includes('UNAVAILABLE')) {
        res.status(503).json({
          error: 'Gemini intelligence model is experiencing temporary high demand. Please retry shortly.',
        });
        return;
      }

      console.error('[Market Intelligence Error]', rawMsg);
      res.status(502).json({
        error: 'Unable to generate real-time Gemini intelligence right now.',
      });
    }
  });

  app.post('/api/qa/analyze', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');

    const validation = validateQaRequest(req.body);
    if (!validation.success) {
      res.status(400).json({
        error: validation.message,
        fieldErrors: validation.fieldErrors,
      });
      return;
    }

    try {
      let liveSnapshot = null;
      if (validation.data.includeLiveMarketContext !== false) {
        try {
          liveSnapshot = await fetchLiveMarketSnapshot(false);
        } catch {
          // Non-fatal: continue QA audit even if external market APIs time out
        }
      }
      const report = await analyzeFinancialScreen(validation.data, liveSnapshot);
      res.status(200).json({ report });
    } catch (error) {
      if (error instanceof GeminiConfigError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }

      const rawMsg = error instanceof Error ? error.message : 'Unexpected analysis failure.';
      if (rawMsg.includes('API_KEY_INVALID') || rawMsg.includes('PERMISSION_DENIED')) {
        res.status(403).json({
          error:
            'Gemini API key was rejected. Verify GEMINI_API_KEY in Settings > Secrets and try again.',
        });
        return;
      }
      if (rawMsg.includes('RESOURCE_EXHAUSTED') || rawMsg.includes('429')) {
        res.status(429).json({
          error: 'Gemini API rate limit reached. Wait a moment before running another check.',
        });
        return;
      }
      if (rawMsg.includes('503') || rawMsg.includes('UNAVAILABLE')) {
        res.status(503).json({
          error: 'Gemini QA model is experiencing temporary high demand. Please retry shortly.',
        });
        return;
      }

      console.error('[QA Analyze Error]', rawMsg);
      res.status(502).json({
        error: 'Unable to complete AI analysis right now. Please try again shortly.',
      });
    }
  });

  // Handle oversized JSON payloads gracefully
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (
      err &&
      typeof err === 'object' &&
      'type' in err &&
      (err as { type?: string }).type === 'entity.too.large'
    ) {
      res.status(413).json({ error: 'Request payload exceeds the 6 MB limit.' });
      return;
    }
    if (err instanceof SyntaxError) {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }
    next(err);
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const port = Number(process.env.PORT) || 3000;

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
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

  app.listen(port, '0.0.0.0', () => {
    console.log(`LedgerGuard QA server listening on port ${port}`);
  });
}

// Only bind listener when executed directly (allows unit testing createApp without port conflicts)
const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
