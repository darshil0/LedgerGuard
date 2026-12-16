import {
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export const SESSION_COOKIE_NAME = 'ledgerguard_session';
export const MIN_PASSWORD_LENGTH = 16;
export const MAX_PASSWORD_LENGTH = 128;
export const MIN_SESSION_SECRET_LENGTH = 32;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours

const PLACEHOLDER_PASSWORDS = new Set([
  'replace-with-a-random-password-at-least-16-characters',
]);

const PLACEHOLDER_SECRETS = new Set([
  'replace-with-at-least-32-random-characters',
]);

export interface AuthConfig {
  passwordSalt: Buffer;
  passwordHash: Buffer;
  sessionSecret: string;
  source: 'env' | 'setup';
}

let cachedFallbackSessionSecret: string | null = null;

function getOrCreateFallbackSessionSecret(): string {
  if (!cachedFallbackSessionSecret) {
    cachedFallbackSessionSecret = randomBytes(32).toString('hex');
  }
  return cachedFallbackSessionSecret;
}

export function resolveSessionSecret(rawSecret = process.env.LEDGERGUARD_SESSION_SECRET): string {
  const trimmed = rawSecret?.trim();
  if (
    trimmed &&
    trimmed.length >= MIN_SESSION_SECRET_LENGTH &&
    !PLACEHOLDER_SECRETS.has(trimmed)
  ) {
    return trimmed;
  }
  return getOrCreateFallbackSessionSecret();
}

export function isValidPasswordCandidate(password: unknown): password is string {
  if (typeof password !== 'string') return false;
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    return false;
  }
  if (PLACEHOLDER_PASSWORDS.has(password.trim())) {
    return false;
  }
  return true;
}

export function buildAuthConfigFromPassword(
  password: string,
  sessionSecret: string,
  source: 'env' | 'setup' = 'setup'
): AuthConfig {
  const passwordSalt = randomBytes(16);
  const passwordHash = scryptSync(password, passwordSalt, 64);
  return {
    passwordSalt,
    passwordHash,
    sessionSecret,
    source,
  };
}

export function readAuthConfig(): AuthConfig | null {
  const rawPassword = process.env.LEDGERGUARD_ACCESS_PASSWORD?.trim();
  if (!rawPassword || !isValidPasswordCandidate(rawPassword)) {
    return null;
  }

  const rawSecret = process.env.LEDGERGUARD_SESSION_SECRET?.trim();
  if (rawSecret && !PLACEHOLDER_SECRETS.has(rawSecret) && rawSecret.length < MIN_SESSION_SECRET_LENGTH) {
    return null;
  }

  const sessionSecret = resolveSessionSecret(rawSecret);
  return buildAuthConfigFromPassword(rawPassword, sessionSecret, 'env');
}

export function verifyAccessPassword(candidate: unknown, config: AuthConfig): boolean {
  if (typeof candidate !== 'string' || candidate.length === 0 || candidate.length > MAX_PASSWORD_LENGTH) {
    return false;
  }
  const candidateHash = scryptSync(candidate, config.passwordSalt, 64);
  if (candidateHash.length !== config.passwordHash.length) {
    return false;
  }
  return timingSafeEqual(candidateHash, config.passwordHash);
}

interface SessionPayload {
  iat: number;
  exp: number;
  jti: string;
}

function signPayload(payloadB64: string, sessionSecret: string): string {
  return createHmac('sha256', sessionSecret).update(payloadB64).digest('base64url');
}

export function createSessionToken(sessionSecret: string, ttlMs = SESSION_TTL_MS): string {
  const now = Date.now();
  const payload: SessionPayload = {
    iat: now,
    exp: now + ttlMs,
    jti: randomBytes(12).toString('base64url'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signPayload(payloadB64, sessionSecret);
  return `${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string, sessionSecret: string): boolean {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx === token.length - 1) {
    return false;
  }
  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64 || sigB64.includes('.')) {
    return false;
  }

  const expectedSig = signPayload(payloadB64, sessionSecret);
  const actualBuf = Buffer.from(sigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    return false;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as Partial<SessionPayload>;
    return (
      typeof parsed.exp === 'number' &&
      Number.isFinite(parsed.exp) &&
      typeof parsed.iat === 'number' &&
      Date.now() < parsed.exp
    );
  } catch {
    return false;
  }
}

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function hasValidSession(
  req: Pick<Request, 'headers'>,
  config: AuthConfig
): boolean {
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken && verifySessionToken(cookieToken, config.sessionSecret)) {
    return true;
  }
  return false;
}

function buildCookieString(
  value: string,
  maxAgeSeconds: number,
  useSecureIframeCookie: boolean
): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (useSecureIframeCookie) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

export function setSessionCookie(
  res: Response,
  token: string,
  useSecureIframeCookie: boolean
): void {
  res.setHeader(
    'Set-Cookie',
    buildCookieString(token, Math.floor(SESSION_TTL_MS / 1000), useSecureIframeCookie)
  );
}

export function clearSessionCookie(
  res: Response,
  useSecureIframeCookie: boolean
): void {
  res.setHeader('Set-Cookie', buildCookieString('', 0, useSecureIframeCookie));
}

export function createAuthenticationMiddleware(
  configOrGetter: AuthConfig | null | (() => AuthConfig | null)
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const config =
      typeof configOrGetter === 'function' ? configOrGetter() : configOrGetter;

    if (!config || !hasValidSession(req, config)) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    next();
  };
}
