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

const PAN_CANDIDATE_RE = /\b(?:\d[ \-.\u00A0]?){13,19}\b/g;
const SSN_DASHED_OR_SPACED_RE = /\b(?!000|666|9\d{2})\d{3}[-\s\u00A0](?!00)\d{2}[-\s\u00A0](?!0000)\d{4}\b/g;
const SSN_LABELLED_RE = /\b(ssn|social\s+security(?:\s+number)?)\s*(?::|=|#|-|\bis\b)?\s*\d{9}\b/gi;
const ACCOUNT_LABELLED_RE =
  /\b(account(?:\s*(?:no|num|number|id))?|acct(?:\s*(?:no|num|number|#))?|routing(?:\s*(?:no|num|number))?|aba(?:\s*routing)?|iban)\s*(?:(?::|=|#|-)\s*((?=[A-Z0-9-]*\d)[A-Z0-9][A-Z0-9-]{4,33})|\bis\s+(\d{5,34})|\s+(?:[A-Z]{2}\d{2}[A-Z0-9]{10,30}|\d{5,34}))\b/gi;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_RE = /(?:\+?1[-.\s\u00A0]?)?\(\d{3}\)[-.\s\u00A0]?\d{3}[-.\s\u00A0]?\d{4}\b|\+\d{1,3}[-.\s\u00A0]\d{3}[-.\s\u00A0]\d{3}[-.\s\u00A0]\d{4}\b/g;
const TOKEN_RE = /\b(?:sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g;

export function redactSensitiveText(input: string): SensitiveRedactionResult {
  let panCount = 0;
  let ssnCount = 0;
  let accountCount = 0;
  let piiCount = 0;

  let text = input.replace(TOKEN_RE, () => {
    piiCount += 1;
    return '[REDACTED_TOKEN]';
  });

  text = text.replace(EMAIL_RE, () => {
    piiCount += 1;
    return '[REDACTED_EMAIL]';
  });

  text = text.replace(SSN_DASHED_OR_SPACED_RE, () => {
    ssnCount += 1;
    return '[REDACTED_SSN]';
  });

  text = text.replace(SSN_LABELLED_RE, (_match, label: string) => {
    ssnCount += 1;
    return `${label}: [REDACTED_SSN]`;
  });

  text = text.replace(ACCOUNT_LABELLED_RE, (_match, label: string) => {
    accountCount += 1;
    return `${label}: [REDACTED_ACCOUNT]`;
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
