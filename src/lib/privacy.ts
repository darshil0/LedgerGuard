export interface SensitiveRedactionResult {
  redactedText: string;
  counts: {
    panCount: number;
    ssnCount: number;
    accountCount: number;
    piiCount: number;
    total: number;
  };
}

export function passesLuhnCheck(rawDigits: string): boolean {
  const digits = rawDigits.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;

  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

const PAN_CANDIDATE_RE = /\b\d(?:[ \-.\u00A0]?\d){12,18}\b/g;
const SSN_DASHED_OR_SPACED_RE = /\b(?!000|666|9\d{2})\d{3}[-\s\u00A0](?!00)\d{2}[-\s\u00A0](?!0000)\d{4}\b/g;
const SSN_LABELLED_RE =
  /\b(ssn|social\s+security(?:\s+number)?)(\s*(?::|=|#|-|\bis\b)?\s*)\d{9}\b/gi;
const SSN_UNLABELLED_RE = /\b(?!000|666|9\d{2})\d{3}(?!00)\d{2}(?!0000)\d{4}\b/g;
const DOB_LABELLED_RE =
  /\b(dob|date\s+of\s+birth|birth\s*date)(\s*(?::|=|\bis\b)?\s*)(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4})\b/gi;
const ACCOUNT_LABELLED_RE =
  /\b(account(?:\s*(?:no|num|number|id))?|acct(?:\s*(?:no|num|number|#))?|routing(?:\s*(?:no|num|number))?|aba(?:\s*routing)?|iban)(\s*(?::|=|#|-|\bis\b)\s*|\s+)((?=[A-Z0-9-]*\d(?:[A-Z0-9-]*\d){3})[A-Z0-9][A-Z0-9-]{4,33}|[A-Z]{2}\d{2}[A-Z0-9]{10,30})\b/gi;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_RE =
  /(?:\+?1[-.\s\u00A0]?)?\(\d{3}\)[-.\s\u00A0]?\d{3}[-.\s\u00A0]?\d{4}\b|\+\d{1,3}[-.\s\u00A0]\d{3}[-.\s\u00A0]\d{3}[-.\s\u00A0]\d{4}\b|\b\d{3}[-.\u00A0]\d{3}[-.\u00A0]\d{4}\b/g;
const BEARER_TOKEN_RE = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}\b/gi;
const TOKEN_RE =
  /\b(?:eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{12,}|sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{16,}|glpat-[A-Za-z0-9_-]{16,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})\b/g;
const KEY_VALUE_SECRET_RE =
  /\b(api[_-]?key|secret(?:[_-]?key)?|access[_-]?token|auth[_-]?token|client[_-]?secret|private[_-]?key|password|passwd|pwd)(["']?\s*[:=]\s*["']?)(?!\[REDACTED\b|(?:true|false|null|none|undefined|required|optional|empty|string|number|boolean|masked|hidden|redacted|enabled|disabled|placeholder)\b)([^\s"',;}\]]{6,})/gi;

export function redactSensitiveText(input: string): SensitiveRedactionResult {
  let panCount = 0;
  let ssnCount = 0;
  let accountCount = 0;
  let piiCount = 0;

  let text = input.replace(BEARER_TOKEN_RE, (_match, prefix: string) => {
    piiCount += 1;
    return `${prefix}[REDACTED_TOKEN]`;
  });

  text = text.replace(TOKEN_RE, () => {
    piiCount += 1;
    return '[REDACTED_TOKEN]';
  });

  text = text.replace(KEY_VALUE_SECRET_RE, (_match, label: string, sep: string) => {
    piiCount += 1;
    return `${label}${sep}[REDACTED_SECRET]`;
  });

  text = text.replace(EMAIL_RE, () => {
    piiCount += 1;
    return '[REDACTED_EMAIL]';
  });

  text = text.replace(SSN_DASHED_OR_SPACED_RE, () => {
    ssnCount += 1;
    return '[REDACTED_SSN]';
  });

  text = text.replace(SSN_LABELLED_RE, (_match, label: string, sep: string) => {
    ssnCount += 1;
    return `${label}${sep}[REDACTED_SSN]`;
  });

  text = text.replace(DOB_LABELLED_RE, (_match, label: string, sep: string) => {
    piiCount += 1;
    return `${label}${sep}[REDACTED_DOB]`;
  });

  text = text.replace(ACCOUNT_LABELLED_RE, (_match, label: string, sep: string) => {
    accountCount += 1;
    return `${label}${sep}[REDACTED_ACCOUNT]`;
  });

  text = text.replace(SSN_UNLABELLED_RE, () => {
    ssnCount += 1;
    return '[REDACTED_SSN]';
  });

  text = text.replace(PHONE_RE, () => {
    piiCount += 1;
    return '[REDACTED_PHONE]';
  });

  text = text.replace(PAN_CANDIDATE_RE, (candidate) => {
    const digits = candidate.replace(/\D/g, '');
    if (passesLuhnCheck(digits)) {
      panCount += 1;
      return '[REDACTED_PAN]';
    }
    return candidate;
  });

  return {
    redactedText: text,
    counts: {
      panCount,
      ssnCount,
      accountCount,
      piiCount,
      total: panCount + ssnCount + accountCount + piiCount,
    },
  };
}
