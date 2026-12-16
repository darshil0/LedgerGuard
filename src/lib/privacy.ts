export interface SensitiveRedactionResult {
  redactedText: string;
  counts: {
    panCount: number;
    ssnCount: number;
    accountCount: number;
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

const PAN_CANDIDATE_RE = /\b(?:\d[ -]?){13,19}\b/g;
const SSN_DASHED_RE = /\b(?!000|666|9\d{2})\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g;
const SSN_LABELLED_RE = /\b(ssn|social\s+security(?:\s+number)?)\s*[:#=-]?\s*\d{9}\b/gi;
const ACCOUNT_LABELLED_RE =
  /\b(account(?:\s*(?:no|num|number|id))?|acct(?:\s*(?:no|num|number|#))?|routing(?:\s*(?:no|num|number))?|aba(?:\s*routing)?|iban)\s*(?::|=|#|-|\bis\b)\s*([A-Z0-9][A-Z0-9-]{5,33})/gi;

export function redactSensitiveText(input: string): SensitiveRedactionResult {
  let panCount = 0;
  let ssnCount = 0;
  let accountCount = 0;

  let text = input.replace(SSN_DASHED_RE, () => {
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
      total: panCount + ssnCount + accountCount,
    },
  };
}
