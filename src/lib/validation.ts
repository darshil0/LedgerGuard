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
  // Remove ASCII control chars (except \n, \r, \t) and dangerous bidi/zero-width overrides while preserving ZWJ/ZWNJ
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[\u202A-\u202E\u2066-\u2069\u200B\u200E\u200F\uFEFF]/g, '')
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
    return !trimmed.startsWith('//') && !trimmed.includes('\\');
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

export const MAX_IMAGE_PIXELS = 40_000_000;
export const MAX_IMAGE_DIMENSION = 16_384;

function decodeBase64Prefix(base64Data: string, maxChars = 88_000): Uint8Array | null {
  try {
    const sliceLen = Math.min(base64Data.length, maxChars) & ~3;
    if (sliceLen < 4) return null;
    const binary = globalThis.atob(base64Data.slice(0, sliceLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export function parseImageDimensions(
  bytes: Uint8Array,
  mimeType: (typeof ALLOWED_SCREENSHOT_MIMES)[number]
): { width: number; height: number } | null {
  if (mimeType === 'image/png') {
    if (bytes.length < 24) return null;
    // IHDR chunk name at bytes 12..15
    if (
      bytes[12] !== 0x49 ||
      bytes[13] !== 0x48 ||
      bytes[14] !== 0x44 ||
      bytes[15] !== 0x52
    ) {
      return null;
    }
    const width =
      ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0;
    const height =
      ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0;
    return { width, height };
  }

  if (mimeType === 'image/webp') {
    if (bytes.length < 30) return null;
    const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (chunk === 'VP8X') {
      const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      return { width, height };
    }
    if (chunk === 'VP8 ') {
      if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
      const width = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
      const height = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
      return { width, height };
    }
    if (chunk === 'VP8L') {
      if (bytes[20] !== 0x2f) return null;
      const b1 = bytes[21];
      const b2 = bytes[22];
      const b3 = bytes[23];
      const b4 = bytes[24];
      const width = 1 + (((b2 & 0x3f) << 8) | b1);
      const height = 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6));
      return { width, height };
    }
    return null;
  }

  if (mimeType === 'image/jpeg') {
    let offset = 2;
    while (offset + 4 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      while (offset < bytes.length && bytes[offset] === 0xff) {
        offset += 1;
      }
      if (offset >= bytes.length) break;
      const marker = bytes[offset];
      offset += 1;
      if (marker === 0xd9) break;
      if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
        continue;
      }
      if (offset + 2 > bytes.length) break;
      const segLen = (bytes[offset] << 8) | bytes[offset + 1];
      if (segLen < 2) return null;

      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof) {
        if (offset + 7 > bytes.length) return null;
        const height = (bytes[offset + 3] << 8) | bytes[offset + 4];
        const width = (bytes[offset + 5] << 8) | bytes[offset + 6];
        return { width, height };
      }
      offset += segLen;
    }
    return null;
  }

  return null;
}

export function hasValidImageMagicBytes(
  base64Data: string,
  mimeType: (typeof ALLOWED_SCREENSHOT_MIMES)[number]
): boolean {
  const bytes = decodeBase64Prefix(base64Data, 64);
  if (!bytes) return false;

  if (mimeType === 'image/png') {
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
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }

  if (mimeType === 'image/webp') {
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
}

export function validateScreenshotStructure(
  base64Data: string,
  mimeType: (typeof ALLOWED_SCREENSHOT_MIMES)[number]
): string | null {
  if (!hasValidImageMagicBytes(base64Data, mimeType)) {
    return 'Uploaded file header does not match the declared PNG, JPEG, or WebP format.';
  }

  const prefixBase64Chars = mimeType === 'image/jpeg' ? 1_400_000 : 88_000;
  const bytes = decodeBase64Prefix(base64Data, prefixBase64Chars);
  if (!bytes) {
    return 'Screenshot data could not be decoded.';
  }

  const dims = parseImageDimensions(bytes, mimeType);
  if (!dims || dims.width < 1 || dims.height < 1) {
    if (mimeType === 'image/jpeg' && base64Data.length > prefixBase64Chars) {
      return 'JPEG SOF dimension header exceeded the 1 MB metadata scan limit; strip excess EXIF/ICC metadata and retry.';
    }
    return 'Uploaded image has corrupt or unreadable dimensions.';
  }

  if (
    dims.width > MAX_IMAGE_DIMENSION ||
    dims.height > MAX_IMAGE_DIMENSION ||
    dims.width * dims.height > MAX_IMAGE_PIXELS
  ) {
    return 'Screenshot dimensions exceed the 40-megapixel safety limit.';
  }

  return null;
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
    parentReportId: z
      .string()
      .max(120, 'Parent report ID is too long.')
      .optional()
      .transform((v) => (v ? sanitizeText(v) : '')),
    screenshotBase64: z
      .string()
      .max(MAX_SCREENSHOT_BASE64_LENGTH, 'Screenshot exceeds the 4 MB upload limit.')
      .regex(
        /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/,
        'Screenshot payload must be valid base64.'
      )
      .optional(),
    screenshotMimeType: z.enum(ALLOWED_SCREENSHOT_MIMES).optional(),
    screenshotRedactionConfirmed: z.boolean().optional(),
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
    if (val.screenshotBase64 && val.screenshotRedactionConfirmed !== true) {
      ctx.addIssue({
        code: 'custom',
        path: ['screenshotRedactionConfirmed'],
        message:
          'Confirm that the attached screenshot contains no unredacted payment card numbers, SSNs, or private customer account details.',
      });
    }
    if (val.screenshotBase64 && val.screenshotMimeType) {
      const imageError = validateScreenshotStructure(
        val.screenshotBase64,
        val.screenshotMimeType
      );
      if (imageError) {
        ctx.addIssue({
          code: 'custom',
          path: ['screenshotBase64'],
          message: imageError,
        });
      }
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
        parentReportId: parsed.data.parentReportId || undefined,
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
