import { ApiError, GoogleGenAI } from '@google/genai';
import type { GenerateContentResponse } from '@google/genai';
import { sanitizeErrorForLog } from './logging.ts';

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
export const GEMINI_REQUEST_TIMEOUT_MS = 45_000;
const VALID_MODEL_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{1,127}$/;

export function getGeminiModelName(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export class GeminiConfigError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 503) {
    super(message);
    this.name = 'GeminiConfigError';
    this.statusCode = statusCode;
  }
}

export class GeminiResponseFormatError extends Error {
  safetyBlocked: boolean;
  finishReason?: string;
  constructor(message: string, options: { safetyBlocked?: boolean; finishReason?: string } = {}) {
    super(message);
    this.name = 'GeminiResponseFormatError';
    this.safetyBlocked = Boolean(options.safetyBlocked);
    this.finishReason = options.finishReason;
  }
}

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY' && key !== 'replace-with-your-server-side-gemini-api-key');
}

export function getGeminiErrorStatus(error: unknown): number | undefined {
  if (error instanceof ApiError && Number.isInteger(error.status)) {
    return error.status;
  }
  if (error && typeof error === 'object') {
    if ('status' in error && typeof (error as { status?: unknown }).status === 'number') {
      return (error as { status: number }).status;
    }
    if ('statusCode' in error && typeof (error as { statusCode?: unknown }).statusCode === 'number') {
      return (error as { statusCode: number }).statusCode;
    }
  }
  return undefined;
}

export function getAiClient(): GoogleGenAI {
  if (!isGeminiConfigured()) {
    throw new GeminiConfigError(
      'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY in your server environment configuration to run live Gemini checks.',
      503
    );
  }

  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY?.trim(),
    httpOptions: {
      timeout: GEMINI_REQUEST_TIMEOUT_MS,
      headers: {
        'User-Agent': 'LedgerGuard-QA/1.0',
      },
    },
  });
}

export const GEMINI_TOTAL_REQUEST_DEADLINE_MS = 55_000;
const RETRY_429_DELAYS_MS = [2_000, 5_000];

export async function validateGeminiModelAtStartup(): Promise<void> {
  const modelName = getGeminiModelName();
  if (!VALID_MODEL_ID_RE.test(modelName)) {
    throw new GeminiConfigError(
      'GEMINI_MODEL contains an invalid model identifier.',
      500
    );
  }

  console.info(`[Gemini Startup] Using model "${modelName}".`);

  if (!isGeminiConfigured()) {
    return;
  }

  try {
    const ai = getAiClient();
    await ai.models.get({
      model: modelName,
      config: { abortSignal: AbortSignal.timeout(10_000) },
    });
  } catch (error) {
    const status = getGeminiErrorStatus(error);
    const msg = error instanceof Error ? error.message : String(error);
    if (status === 404 && process.env.STRICT_GEMINI_MODEL_CHECK !== 'false') {
      throw new GeminiConfigError(
        `Configured GEMINI_MODEL "${modelName}" was not found on the Gemini API.`,
        503
      );
    }
    console.warn(
      '[Gemini Startup Check] Could not verify configured model availability:',
      sanitizeErrorForLog(msg).slice(0, 200)
    );
  }
}

export function composeTimeoutAndAbortSignal(
  timeoutMs: number,
  externalSignal?: AbortSignal
): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!externalSignal) return timeoutSignal;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([timeoutSignal, externalSignal]);
  }
  return externalSignal;
}

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function withGeminiRetry<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  options: {
    maxRetries?: number;
    externalSignal?: AbortSignal;
    retry429?: boolean;
    totalDeadlineMs?: number;
    sleepFn?: (ms: number, signal?: AbortSignal) => Promise<void>;
  } = {}
): Promise<T> {
  const maxRetries = options.maxRetries ?? 2;
  const retry429 = options.retry429 ?? false;
  const totalDeadlineMs = options.totalDeadlineMs ?? GEMINI_TOTAL_REQUEST_DEADLINE_MS;
  const deadlineAt = Date.now() + totalDeadlineMs;
  const sleep = options.sleepFn ?? sleepWithSignal;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    if (options.externalSignal?.aborted) {
      throw options.externalSignal.reason instanceof Error
        ? options.externalSignal.reason
        : new DOMException('Request aborted by client', 'AbortError');
    }

    const remainingMs = deadlineAt - Date.now();
    if (remainingMs <= 0) {
      throw new DOMException('Gemini request exceeded total deadline.', 'TimeoutError');
    }

    const attemptSignal = composeTimeoutAndAbortSignal(
      Math.min(GEMINI_REQUEST_TIMEOUT_MS, remainingMs),
      options.externalSignal
    );

    try {
      return await fn(attemptSignal);
    } catch (error) {
      lastError = error;
      const status = getGeminiErrorStatus(error);
      const isNonRetryable =
        status === 400 ||
        status === 401 ||
        status === 403 ||
        status === 404 ||
        (status === 429 && !retry429);
      const isAborted =
        error instanceof Error &&
        (error.name === 'AbortError' || error.name === 'TimeoutError');

      if (isNonRetryable || isAborted || attempt === maxRetries) {
        throw error;
      }

      const delayMs =
        status === 429
          ? RETRY_429_DELAYS_MS[Math.min(attempt, RETRY_429_DELAYS_MS.length - 1)]
          : 500 * Math.pow(2, attempt);
      const remainingAfterError = deadlineAt - Date.now();
      if (remainingAfterError <= delayMs) {
        throw error;
      }
      await sleep(delayMs, options.externalSignal);
    }
  }

  throw lastError;
}

const SAFETY_FINISH_REASONS = new Set(['SAFETY', 'RECITATION', 'PROHIBITED_CONTENT', 'BLOCKLIST']);

export function extractGeminiResponseText(
  response: GenerateContentResponse,
  contextLabel: string
): string {
  const promptBlockReason = response.promptFeedback?.blockReason;
  if (promptBlockReason) {
    throw new GeminiResponseFormatError(
      `${contextLabel} prompt was blocked by safety policy (${String(promptBlockReason)}).`,
      { safetyBlocked: true, finishReason: String(promptBlockReason) }
    );
  }

  const finishReason = response.candidates?.[0]?.finishReason;
  const text = (response.text ?? '').trim();
  if (!text) {
    if (finishReason && SAFETY_FINISH_REASONS.has(String(finishReason))) {
      throw new GeminiResponseFormatError(
        `${contextLabel} response was blocked by safety policy (${String(finishReason)}).`,
        { safetyBlocked: true, finishReason: String(finishReason) }
      );
    }
    if (String(finishReason) === 'MAX_TOKENS') {
      throw new GeminiResponseFormatError(
        `${contextLabel} response was truncated at MAX_TOKENS before returning output.`,
        { finishReason: 'MAX_TOKENS' }
      );
    }
    if (finishReason && String(finishReason) !== 'STOP') {
      throw new GeminiResponseFormatError(
        `${contextLabel} returned no content (finishReason: ${String(finishReason)}).`,
        { finishReason: String(finishReason) }
      );
    }
    throw new GeminiResponseFormatError(`${contextLabel} returned an empty response.`, {
      finishReason: finishReason ? String(finishReason) : undefined,
    });
  }
  return text;
}
