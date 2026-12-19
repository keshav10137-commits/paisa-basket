const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g;
const HTML_TAG_RE = /<[^>]*>/g;
const SAFE_ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
const BARCODE_RE = /^[A-Za-z0-9_-]{4,32}$/;

export const ALLOWED_BARCODE_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

export const MAX_BARCODE_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Strips control characters and HTML/script tags from user-supplied text
 * and caps length to prevent stored XSS and oversized payloads.
 */
export function sanitizePlainText(value: unknown, maxLength = 200): string {
  if (typeof value !== "string") return "";
  return value
    .replace(CONTROL_CHARS_RE, "")
    .replace(HTML_TAG_RE, "")
    .trim()
    .slice(0, maxLength);
}

export function parseStrictString(
  value: unknown,
  options: {
    field: string;
    minLength?: number;
    maxLength: number;
    pattern?: RegExp;
  },
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof value !== "string") {
    return { ok: false, error: `${options.field} must be a string.` };
  }
  const cleaned = sanitizePlainText(value, options.maxLength + 1);
  const minLength = options.minLength ?? 1;
  if (cleaned.length < minLength || cleaned.length > options.maxLength) {
    return {
      ok: false,
      error: `${options.field} must be between ${minLength} and ${options.maxLength} characters.`,
    };
  }
  if (options.pattern && !options.pattern.test(cleaned)) {
    return { ok: false, error: `${options.field} contains invalid characters.` };
  }
  return { ok: true, value: cleaned };
}

export function parseSafeIdentifier(
  value: unknown,
  field: string,
  maxLength = 128,
): { ok: true; value: string } | { ok: false; error: string } {
  return parseStrictString(value, {
    field,
    minLength: 1,
    maxLength,
    pattern: SAFE_ID_RE,
  });
}

export function parseStrictPositiveInt(
  value: unknown,
  options: { field: string; min?: number; max: number },
): { ok: true; value: number } | { ok: false; error: string } {
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
    return { ok: false, error: `${options.field} must be an integer.` };
  }
  const min = options.min ?? 1;
  if (value < min || value > options.max) {
    return {
      ok: false,
      error: `${options.field} must be between ${min} and ${options.max}.`,
    };
  }
  return { ok: true, value };
}

export function parseBarcodeInput(
  value: unknown,
): { ok: true; value: string } | { ok: false; error: string } {
  return parseStrictString(value, {
    field: "barcode",
    minLength: 4,
    maxLength: 32,
    pattern: BARCODE_RE,
  });
}

export function validateImageUploadFile(file: {
  name?: string;
  type: string;
  size: number;
}): { ok: true } | { ok: false; error: string } {
  const mime = file.type.trim().toLowerCase();
  if (!ALLOWED_BARCODE_IMAGE_TYPES.has(mime)) {
    return {
      ok: false,
      error: "Only PNG, JPEG, WEBP, or GIF images are allowed (SVG and scripts are blocked).",
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > MAX_BARCODE_IMAGE_BYTES) {
    return {
      ok: false,
      error: "Image size must be between 1 byte and 5 MB.",
    };
  }
  return { ok: true };
}
