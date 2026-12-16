import {
  createHmac,
  randomBytes,
  scrypt,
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

export class AuthConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthConfigError';
  }
}

export interface AuthConfig {
  passwordSalt: Buffer;
  passwordHash: Buffer;
  sessionSecret: string;
  source: 'env' | 'setup';
  revokedJtis: Map<string, number>;
}

let cachedFallbackSessionSecret: string | null = null;

function getOrCreateFallbackSessionSecret(): string {
  if (!cachedFallbackSessionSecret) {
    cachedFallbackSessionSecret = randomBytes(32).toString('hex');
  }
  return cachedFallbackSessionSecret;
}

function scryptAsync(password: string, salt: Buffer, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

export function resolveSessionSecret(rawSecret = process.env.LEDGERGUARD_SESSION_SECRET): string {
  const trimmed = rawSecret?.trim();
  if (trimmed !== undefined && trimmed !== '') {
    if (trimmed.length < MIN_SESSION_SECRET_LENGTH || PLACEHOLDER_SECRETS.has(trimmed)) {
      throw new AuthConfigError(
        `LEDGERGUARD_SESSION_SECRET must be at least ${MIN_SESSION_SECRET_LENGTH} characters and not a placeholder.`
      );
    }
    return trimmed;
  }
  return getOrCreateFallbackSessionSecret();
}

export function isValidPasswordCandidate(password: unknown): password is string {
  if (typeof password !== 'string') return false;
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    return false;
  }
  if (!password.trim() || PLACEHOLDER_PASSWORDS.has(password.trim())) {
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
    revokedJtis: new Map(),
  };
}

export async function buildAuthConfigFromPasswordAsync(
  password: string,
  sessionSecret: string,
  source: 'env' | 'setup' = 'setup'
): Promise<AuthConfig> {
  const passwordSalt = randomBytes(16);
  const passwordHash = await scryptAsync(password, passwordSalt, 64);
  return {
    passwordSalt,
    passwordHash,
    sessionSecret,
    source,
    revokedJtis: new Map(),
  };
}

export function readAuthConfig(): AuthConfig | null {
  const rawPassword = process.env.LEDGERGUARD_ACCESS_PASSWORD?.trim();
  const rawSecret = process.env.LEDGERGUARD_SESSION_SECRET?.trim();

  // Fail closed if LEDGERGUARD_SESSION_SECRET is explicitly set to a weak/placeholder value
  if (rawSecret !== undefined && rawSecret !== '') {
    if (PLACEHOLDER_SECRETS.has(rawSecret) || rawSecret.length < MIN_SESSION_SECRET_LENGTH) {
      throw new AuthConfigError(
        `LEDGERGUARD_SESSION_SECRET must be at least ${MIN_SESSION_SECRET_LENGTH} non-placeholder characters.`
      );
    }
  }

  // Fail closed if LEDGERGUARD_ACCESS_PASSWORD is explicitly set to a weak/placeholder value
  if (rawPassword !== undefined && rawPassword !== '') {
    if (!isValidPasswordCandidate(rawPassword)) {
      throw new AuthConfigError(
        `LEDGERGUARD_ACCESS_PASSWORD must be ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} non-placeholder characters.`
      );
    }
    const sessionSecret = resolveSessionSecret(rawSecret);
    return buildAuthConfigFromPassword(rawPassword, sessionSecret, 'env');
  }

  return null;
}

export function verifyAccessPasswordSync(candidate: unknown, config: AuthConfig): boolean {
  if (typeof candidate !== 'string' || candidate.length === 0 || candidate.length > MAX_PASSWORD_LENGTH) {
    return false;
  }
  const candidateHash = scryptSync(candidate, config.passwordSalt, 64);
  if (candidateHash.length !== config.passwordHash.length) {
    return false;
  }
  return timingSafeEqual(candidateHash, config.passwordHash);
}

export async function verifyAccessPassword(
  candidate: unknown,
  config: AuthConfig
): Promise<boolean> {
  if (typeof candidate !== 'string' || candidate.length === 0 || candidate.length > MAX_PASSWORD_LENGTH) {
    return false;
  }
  const candidateHash = await scryptAsync(candidate, config.passwordSalt, 64);
  if (candidateHash.length !== config.passwordHash.length) {
    return false;
  }
  return timingSafeEqual(candidateHash, config.passwordHash);
}

export function generateSetupToken(): string {
  const explicit = process.env.LEDGERGUARD_SETUP_TOKEN?.trim();
  if (explicit && explicit.length >= 16) {
    return explicit;
  }
  return randomBytes(24).toString('hex');
}

export function verifySetupToken(candidate: unknown, expected: string | null): boolean {
  if (typeof candidate !== 'string' || !expected) return false;
  const trimmed = candidate.trim();
  if (!trimmed) return false;
  const actualBuf = Buffer.from(trimmed, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (actualBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(actualBuf, expectedBuf);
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

export function inspectSessionToken(
  token: string,
  sessionSecret: string
): { valid: boolean; jti?: string; exp?: number } {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx === token.length - 1) {
    return { valid: false };
  }
  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64 || sigB64.includes('.')) {
    return { valid: false };
  }

  const expectedSig = signPayload(payloadB64, sessionSecret);
  const actualBuf = Buffer.from(sigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    return { valid: false };
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as Partial<SessionPayload>;
    const valid =
      typeof parsed.exp === 'number' &&
      Number.isFinite(parsed.exp) &&
      typeof parsed.iat === 'number' &&
      typeof parsed.jti === 'string' &&
      parsed.jti.length > 0 &&
      Date.now() < parsed.exp;
    if (!valid) return { valid: false };
    return { valid: true, jti: parsed.jti, exp: parsed.exp };
  } catch {
    return { valid: false };
  }
}

export function verifySessionToken(token: string, sessionSecret: string): boolean {
  return inspectSessionToken(token, sessionSecret).valid;
}

export function revokeSessionFromRequest(req: Pick<Request, 'headers'>, config: AuthConfig): void {
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (!cookieToken) return;
  const inspected = inspectSessionToken(cookieToken, config.sessionSecret);
  if (!inspected.valid || !inspected.jti || !inspected.exp) return;

  const now = Date.now();
  config.revokedJtis.set(inspected.jti, inspected.exp);
  if (config.revokedJtis.size > 500) {
    for (const [jti, exp] of config.revokedJtis.entries()) {
      if (exp <= now) {
        config.revokedJtis.delete(jti);
      }
    }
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
  if (!cookieToken) return false;
  const inspected = inspectSessionToken(cookieToken, config.sessionSecret);
  if (!inspected.valid || !inspected.jti) return false;
  const revokedExp = config.revokedJtis.get(inspected.jti);
  if (revokedExp !== undefined) {
    if (revokedExp > Date.now()) {
      return false;
    }
    config.revokedJtis.delete(inspected.jti);
  }
  return true;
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
