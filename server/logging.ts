const SENSITIVE_QUERY_PARAM_RE =
  /([?&](?:key|api_key|apikey|token|access_token|secret|password|passwd|session|auth)=)([^&\s'"]+)/gi;

const BEARER_TOKEN_RE = /(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi;

const KEY_VALUE_SECRET_RE =
  /\b(secret|secretKey|clientSecret|password|passwd|token|access_token|refresh_token|id_token|api_key|apikey|sessionSecret|setup_?token|authorization|x-api-key|x-auth-token|x-goog-api-key)=([^\s&;'"]+)/gi;

const JSON_SECRET_RE =
  /("?(?:api_?key|secret|secretKey|clientSecret|password|passwd|token|access_token|refresh_token|id_token|sessionSecret|setup_?token|authorization|x-api-key|x-auth-token|x-goog-api-key)"?\s*:\s*")((?:\\.|[^"\\])+)(")/gi;

const HEADER_TOKEN_SECRET_RE =
  /\b((?:Proxy-)?Authorization\s*:\s*(?:Basic|Digest|Token|Negotiate|NTLM)\s+|(?:X-Api-Key|X-Auth-Token|X-Goog-Api-Key|Api-Key)\s*:\s*)([^\s,;"'\r\n]+)/gi;

const COOKIE_HEADER_RE = /\b((?:Set-)?Cookie\s*:\s*)([^\r\n]+)/gi;

const KNOWN_TOKEN_PREFIX_RE =
  /\b(?:AIza[0-9A-Za-z_-]{10,}|sk-[A-Za-z0-9_-]{16,}|(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{12,}|gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|glpat-[A-Za-z0-9_-]{16,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})\b/g;

export function sanitizeErrorForLog(raw: string): string {
  return raw
    .replace(SENSITIVE_QUERY_PARAM_RE, '$1[REDACTED]')
    .replace(BEARER_TOKEN_RE, '$1[REDACTED]')
    .replace(JSON_SECRET_RE, '$1[REDACTED]$3')
    .replace(HEADER_TOKEN_SECRET_RE, '$1[REDACTED]')
    .replace(COOKIE_HEADER_RE, '$1[REDACTED]')
    .replace(KEY_VALUE_SECRET_RE, '$1=[REDACTED]')
    .replace(KNOWN_TOKEN_PREFIX_RE, '[REDACTED_KEY]')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim();
}
