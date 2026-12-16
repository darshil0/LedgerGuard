import type { Response } from 'express';
import {
  GeminiConfigError,
  GeminiResponseFormatError,
  getGeminiErrorStatus,
} from './geminiClient.ts';
import { sanitizeErrorForLog } from './logging.ts';

export function sendGeminiErrorResponse(
  res: Response,
  error: unknown,
  context: string
): void {
  res.setHeader('Cache-Control', 'no-store');

  if (error instanceof GeminiConfigError) {
    console.warn(`[${context} Config]`, sanitizeErrorForLog(error.message));
    res.status(error.statusCode).json({ error: error.message });
    return;
  }

  if (error instanceof GeminiResponseFormatError) {
    console.error(`[${context} ResponseFormat]`, sanitizeErrorForLog(error.message));
    if (error.safetyBlocked) {
      res.status(422).json({
        error: 'Gemini withheld the response due to content safety rules. Remove sensitive or restricted phrasing and retry.',
      });
      return;
    }
    res.status(502).json({
      error: 'Gemini returned an incomplete response. Please retry.',
    });
    return;
  }

  const rawMessage = error instanceof Error ? error.message : String(error);
  const status = getGeminiErrorStatus(error);
  console.error(`[${context} Error]`, sanitizeErrorForLog(rawMessage));

  if (
    error instanceof Error &&
    (error.name === 'AbortError' || error.name === 'TimeoutError')
  ) {
    res.status(504).json({
      error: 'Gemini verification request timed out or was cancelled. Please retry.',
    });
    return;
  }

  if (status === 429 || rawMessage.includes('RESOURCE_EXHAUSTED')) {
    res.status(429).json({
      error: 'Gemini API rate limit reached. Wait a moment and retry.',
    });
    return;
  }

  if (
    status === 401 ||
    status === 403 ||
    rawMessage.includes('API_KEY_INVALID') ||
    rawMessage.includes('PERMISSION_DENIED')
  ) {
    res.status(503).json({
      error: 'Gemini API credentials could not be verified on the server.',
    });
    return;
  }

  if (status === 400) {
    res.status(400).json({
      error: 'The verification request could not be processed by Gemini.',
    });
    return;
  }

  if (status === 404) {
    res.status(503).json({
      error: 'Configured Gemini model is unavailable. Check server configuration.',
    });
    return;
  }

  res.status(502).json({
    error: 'Gemini verification service is temporarily unavailable. Please retry.',
  });
}
