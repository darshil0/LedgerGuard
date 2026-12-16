const SENSITIVE_QUERY_PARAM_RE =
  /([?&](?:key|api_key|apikey|token|access_token|secret|password|passwd|session|auth)=)([^&\s'"]+)/gi;

const BEARER_TOKEN_RE = /(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi;

const KEY_VALUE_SECRET_RE =
  /\b(secret|password|token|api_key|apikey|sessionSecret)=([^\s&;'"]+)/gi;

const GOOGLE_API_KEY_RE = /\bAIza[0-9A-Za-z_-]{10,}\b/g;

export function sanitizeErrorForLog(raw: string): string {
  return raw
    .replace(SENSITIVE_QUERY_PARAM_RE, '$1[REDACTED]')
    .replace(BEARER_TOKEN_RE, '$1[REDACTED]')
    .replace(KEY_VALUE_SECRET_RE, '$1=[REDACTED]')
    .replace(GOOGLE_API_KEY_RE, '[REDACTED_KEY]')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim();
}
