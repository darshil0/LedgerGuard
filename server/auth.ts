import {
  createHmac,
  randomBytes,
  scrypt,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';
import type { NextFunction, Request, Response } from 'express';

export const SESSION_COOKIE_NAME = 'ledgerguard_session';
export const MIN_PASSWORD_LENGTH = 16;
export const MAX_PASSWORD_LENGTH = 128;
export const MIN_SESSION_SECRET_LENGTH = 32;
export const SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
export const SLIDING_REFRESH_THRESHOLD_MS = SESSION_TTL_MS / 2; // Refresh when <= 1 hour left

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

const scryptPromise = promisify(scrypt) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number
) => Promise<Buffer>;

async function scryptAsync(password: string, salt: Buffer, keylen: number): Promise<Buffer> {
  return scryptPromise(password, salt, keylen);
}

export function resolveSessionSecret(rawSecret = process.env.LEDGERGUARD_SESSION_SECRET): string {
  if (rawSecret !== undefined && rawSecret !== '') {
    const trimmed = rawSecret.trim();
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

function validateEnvAuthInputs(): { password: string; sessionSecret: string } | null {
  const rawPassword = process.env.LEDGERGUARD_ACCESS_PASSWORD;
  const rawSecret = process.env.LEDGERGUARD_SESSION_SECRET;

  // Fail closed whenever LEDGERGUARD_SESSION_SECRET is set (even whitespace) to a weak/placeholder value
  const sessionSecret = resolveSessionSecret(rawSecret);

  // Fail closed whenever LEDGERGUARD_ACCESS_PASSWORD is set (even whitespace) to a weak/placeholder value
  if (rawPassword !== undefined && rawPassword !== '') {
    if (!isValidPasswordCandidate(rawPassword)) {
      throw new AuthConfigError(
        `LEDGERGUARD_ACCESS_PASSWORD must be ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} non-placeholder characters.`
      );
    }
    return { password: rawPassword, sessionSecret };
  }

  return null;
}

export function readAuthConfig(): AuthConfig | null {
  const validated = validateEnvAuthInputs();
  if (!validated) return null;
  return buildAuthConfigFromPassword(validated.password, validated.sessionSecret, 'env');
}

export async function readAuthConfigAsync(): Promise<AuthConfig | null> {
  const validated = validateEnvAuthInputs();
  if (!validated) return null;
  return buildAuthConfigFromPasswordAsync(validated.password, validated.sessionSecret, 'env');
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

const PLACEHOLDER_SETUP_TOKENS = new Set([
  'replace-with-a-random-setup-token-at-least-16-chars',
]);

export function generateSetupToken(): string {
  const rawExplicit = process.env.LEDGERGUARD_SETUP_TOKEN;
  if (rawExplicit !== undefined && rawExplicit !== '') {
    const explicit = rawExplicit.trim();
    if (explicit.length < 16 || PLACEHOLDER_SETUP_TOKENS.has(explicit)) {
      throw new AuthConfigError(
        'LEDGERGUARD_SETUP_TOKEN must be at least 16 non-placeholder characters when configured.'
      );
    }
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
      Number.isFinite(parsed.iat) &&
      parsed.iat <= parsed.exp &&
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

const revokedPruneTimestamps = new WeakMap<AuthConfig, number>();

export function revokeSessionFromRequest(req: Pick<Request, 'headers'>, config: AuthConfig): void {
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (!cookieToken) return;
  const inspected = inspectSessionToken(cookieToken, config.sessionSecret);
  if (!inspected.valid || !inspected.jti || !inspected.exp) return;

  const now = Date.now();
  config.revokedJtis.set(inspected.jti, inspected.exp);
  const lastPruned = revokedPruneTimestamps.get(config) ?? 0;
  if (config.revokedJtis.size > 500 && now - lastPruned > 30_000) {
    revokedPruneTimestamps.set(config, now);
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

export function validateSessionWithRefresh(
  req: Pick<Request, 'headers'>,
  config: AuthConfig,
  now = Date.now()
): { valid: boolean; jti?: string; exp?: number; refreshedToken?: string } {
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (!cookieToken) return { valid: false };
  const inspected = inspectSessionToken(cookieToken, config.sessionSecret);
  if (!inspected.valid || !inspected.jti || !inspected.exp) return { valid: false };

  const revokedExp = config.revokedJtis.get(inspected.jti);
  if (revokedExp !== undefined) {
    if (revokedExp > now) {
      return { valid: false };
    }
    config.revokedJtis.delete(inspected.jti);
  }

  let refreshedToken: string | undefined;
  if (inspected.exp - now <= SLIDING_REFRESH_THRESHOLD_MS) {
    refreshedToken = createSessionToken(config.sessionSecret);
  }

  return {
    valid: true,
    jti: inspected.jti,
    exp: inspected.exp,
    refreshedToken,
  };
}

export function hasValidSession(
  req: Pick<Request, 'headers'>,
  config: AuthConfig
): boolean {
  return validateSessionWithRefresh(req, config).valid;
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
  configOrGetter: AuthConfig | null | (() => AuthConfig | null),
  shouldSecureCookieFn?: (req: Request) => boolean
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const config =
      typeof configOrGetter === 'function' ? configOrGetter() : configOrGetter;

    if (!config) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const session = validateSessionWithRefresh(req, config);
    if (!session.valid) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    if (session.refreshedToken) {
      const useSecure = shouldSecureCookieFn ? shouldSecureCookieFn(req) : false;
      setSessionCookie(res, session.refreshedToken, useSecure);
    }

    next();
  };
}
