import type * as Sentry from "@sentry/nextjs";

export const SENSITIVE_KEY_RE =
  /email|phone|mobile|password|passwd|otp|token|secret|authorization|bearer|cookie|session|address|line1|line2|pincode|postal|landmark|card|cvv|pan|upi|payment_?ref|customer_?name|api_?key|x-paisabasket-signature/i;

export function redactSensitiveText(raw: string): string {
  return raw
    .replace(/(re_|phc_|phx_|sntry[a-z]*_|sk_|pk_)[A-Za-z0-9_-]+/g, "[REDACTED_KEY]")
    .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]");
}

function scrubRecord(obj: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!obj || typeof obj !== "object") return obj;
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_KEY_RE.test(k)) {
      copy[k] = "[Filtered]";
      continue;
    }
    if (typeof v === "string") {
      copy[k] = redactSensitiveText(v);
    } else if (v && typeof v === "object" && !Array.isArray(v)) {
      copy[k] = scrubRecord(v as Record<string, unknown>);
    } else {
      copy[k] = v;
    }
  }
  return copy;
}

export function scrubSentryLog(log: Sentry.Log): Sentry.Log | null {
  if (log.level === "debug" && process.env.NODE_ENV === "production") {
    return null;
  }
  if (log.message) {
    log.message = redactSensitiveText(log.message);
  }
  if (log.attributes) {
    for (const key of Object.keys(log.attributes)) {
      if (SENSITIVE_KEY_RE.test(key)) {
        delete log.attributes[key];
      } else if (typeof log.attributes[key] === "string") {
        log.attributes[key] = redactSensitiveText(log.attributes[key] as string);
      }
    }
  }
  return log;
}

export function scrubSentryBreadcrumb(breadcrumb: Sentry.Breadcrumb): Sentry.Breadcrumb | null {
  if (breadcrumb.message) {
    breadcrumb.message = redactSensitiveText(breadcrumb.message);
  }
  if (breadcrumb.data) {
    breadcrumb.data = scrubRecord(breadcrumb.data);
  }
  return breadcrumb;
}

export function scrubSentryEvent<T extends Sentry.ErrorEvent>(event: T): T | null {
  if (event.user) {
    delete event.user.email;
    delete event.user.ip_address;
    delete event.user.username;
  }

  if (event.request) {
    if (event.request.headers) {
      event.request.headers = scrubRecord(event.request.headers) as Record<string, string>;
    }
    if (event.request.cookies) {
      event.request.cookies = {};
    }
    if (event.request.data && typeof event.request.data === "object") {
      event.request.data = scrubRecord(event.request.data as Record<string, unknown>);
    } else if (typeof event.request.data === "string") {
      event.request.data = redactSensitiveText(event.request.data);
    }
  }

  if (event.extra) {
    event.extra = scrubRecord(event.extra);
  }

  if (event.exception?.values) {
    for (const ex of event.exception.values) {
      if (ex.value) ex.value = redactSensitiveText(ex.value);
    }
  }

  return event;
}
