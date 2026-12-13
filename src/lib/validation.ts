import { z } from 'zod';
import type { QaAnalysisRequest } from './types.ts';

export const SCREEN_CATEGORIES = [
  'Order Execution',
  'Portfolio & PnL',
  'Ledger & Settlement',
  'Margin & Risk',
  'KYC & Compliance',
] as const;

export const CHECK_SUITES = [
  'precision',
  'guardrails',
  'compliance',
  'accessibility',
  'edge-cases',
] as const;

export const ENVIRONMENTS = ['Staging', 'Production', 'Sandbox'] as const;

export const ALLOWED_SCREENSHOT_MIMES = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

export const MAX_SCREENSHOT_BASE64_LENGTH = 5_600_000; // ~4MB decoded binary

export function sanitizeText(value: string): string {
  // Remove ASCII control chars except \n, \r, \t
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[\u202A-\u202E\u2066-\u2069\u200B-\u200F\uFEFF]/g, '')
    .trim();
}

export function isValidTargetRoute(route: string): boolean {
  const trimmed = route.trim();
  if (trimmed === '') return true;
  if (trimmed.length > 240 || /\s/.test(trimmed)) return false;

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:')
  ) {
    return false;
  }

  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) {
      return false;
    }
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function hasValidImageMagicBytes(
  base64Data: string,
  mimeType: (typeof ALLOWED_SCREENSHOT_MIMES)[number]
): boolean {
  try {
    const headerBase64 = base64Data.slice(0, 24);
    if (headerBase64.length < 4) return false;
    const binary = globalThis.atob(headerBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }

    if (mimeType === 'image/png') {
      // PNG signature: 89 50 4E 47 0D 0A 1A 0A
      return (
        bytes.length >= 8 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a
      );
    }

    if (mimeType === 'image/jpeg') {
      // JPEG signature: FF D8 FF
      return (
        bytes.length >= 3 &&
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[2] === 0xff
      );
    }

    if (mimeType === 'image/webp') {
      // WebP signature: "RIFF" + 4 bytes size + "WEBP"
      return (
        bytes.length >= 12 &&
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
      );
    }

    return false;
  } catch {
    return false;
  }
}

export const qaAnalysisRequestSchema = z
  .object({
    screenName: z
      .string()
      .transform(sanitizeText)
      .pipe(
        z
          .string()
          .min(3, 'Screen name must be at least 3 characters.')
          .max(100, 'Screen name must be 100 characters or fewer.')
      ),
    category: z.enum(SCREEN_CATEGORIES, {
      error: 'Select a valid financial screen category.',
    }),
    targetRoute: z
      .string()
      .optional()
      .transform((v) => (v ? sanitizeText(v) : ''))
      .refine(isValidTargetRoute, {
        message: 'Target route must start with "/" or use http(s):// without spaces.',
      }),
    environment: z.enum(ENVIRONMENTS, {
      error: 'Select a valid environment.',
    }),
    specification: z
      .string()
      .transform(sanitizeText)
      .pipe(
        z
          .string()
          .min(20, 'Provide at least 20 characters of screen spec, rules, or state JSON.')
          .max(12000, 'Specification must be 12,000 characters or fewer.')
      ),
    suites: z
      .array(z.enum(CHECK_SUITES))
      .min(1, 'Select at least one QA check suite.')
      .max(5)
      .transform((arr) => Array.from(new Set(arr))),
    includeLiveMarketContext: z.boolean().optional(),
    screenshotBase64: z
      .string()
      .max(MAX_SCREENSHOT_BASE64_LENGTH, 'Screenshot exceeds the 4 MB upload limit.')
      .regex(/^[A-Za-z0-9+/=]+$/, 'Screenshot payload must be valid base64.')
      .optional(),
    screenshotMimeType: z.enum(ALLOWED_SCREENSHOT_MIMES).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.screenshotBase64 && !val.screenshotMimeType) {
      ctx.addIssue({
        code: 'custom',
        path: ['screenshotMimeType'],
        message: 'Screenshot MIME type is required when attaching an image.',
      });
    }
    if (!val.screenshotBase64 && val.screenshotMimeType) {
      ctx.addIssue({
        code: 'custom',
        path: ['screenshotBase64'],
        message: 'Screenshot data is missing.',
      });
    }
    if (
      val.screenshotBase64 &&
      val.screenshotMimeType &&
      !hasValidImageMagicBytes(val.screenshotBase64, val.screenshotMimeType)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['screenshotBase64'],
        message: 'Uploaded file header does not match the declared PNG, JPEG, or WebP format.',
      });
    }
  });

export const intelligenceFocusSchema = z.enum([
  'all',
  'order-execution',
  'fx-margin',
  'treasury-rates',
]);

export const intelligenceRequestSchema = z
  .object({
    focus: intelligenceFocusSchema.optional().default('all'),
    refresh: z.boolean().optional().default(false),
  })
  .strict();

export type ValidationResult =
  | { success: true; data: QaAnalysisRequest }
  | { success: false; fieldErrors: Record<string, string>; message: string };

export function validateQaRequest(input: unknown): ValidationResult {
  const parsed = qaAnalysisRequestSchema.safeParse(input);
  if (parsed.success) {
    return {
      success: true,
      data: {
        ...parsed.data,
        targetRoute: parsed.data.targetRoute || undefined,
      },
    };
  }

  const fieldErrors: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path[0] ? String(issue.path[0]) : 'form';
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }

  const firstMessage =
    parsed.error.issues[0]?.message ?? 'Please check the highlighted form fields.';

  return {
    success: false,
    fieldErrors,
    message: firstMessage,
  };
}
