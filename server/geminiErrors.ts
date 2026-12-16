import type { Response } from 'express';
import { GeminiConfigError } from './geminiQa.ts';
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

  const rawMessage = error instanceof Error ? error.message : String(error);
  console.error(`[${context} Error]`, sanitizeErrorForLog(rawMessage));

  if (rawMessage.includes('429') || rawMessage.includes('RESOURCE_EXHAUSTED')) {
    res.status(429).json({
      error: 'Gemini API rate limit reached. Wait a moment and retry.',
    });
    return;
  }

  if (
    rawMessage.includes('API_KEY_INVALID') ||
    rawMessage.includes('PERMISSION_DENIED') ||
    rawMessage.includes('401') ||
    rawMessage.includes('403')
  ) {
    res.status(503).json({
      error: 'Gemini API credentials could not be verified on the server.',
    });
    return;
  }

  if (rawMessage.includes('malformed JSON') || rawMessage.includes('empty response')) {
    res.status(502).json({
      error: 'Gemini returned an incomplete response. Please retry.',
    });
    return;
  }

  res.status(502).json({
    error: 'Gemini verification service is temporarily unavailable. Please retry.',
  });
}
