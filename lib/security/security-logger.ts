import { createHash } from "node:crypto";
import * as Sentry from "@sentry/nextjs";
import { redactSensitiveText } from "../monitoring/sentry";

export type SecuritySeverity = "info" | "warn" | "error";

export type AuthEventOutcome = "success" | "failure" | "rate_limited" | "blocked";

export type TrafficAnomalyKind =
  | "bot_detected"
  | "rate_limited"
  | "insecure_http_redirect"
  | "invalid_webhook_signature"
  | "csrf_origin_mismatch";

function hashIdentifier(value: string | null | undefined): string | undefined {
  if (!value || !value.trim()) return undefined;
  return createHash("sha256").update(value.trim().toLowerCase()).digest("hex").slice(0, 12);
}

function emitSecurityLog(
  severity: SecuritySeverity,
  event: string,
  payload: Record<string, unknown>,
) {
  const entry = {
    timestamp: new Date().toISOString(),
    category: "security",
    event,
    severity,
    ...payload,
  };

  const line = JSON.stringify(entry);
  if (severity === "error") {
    console.error(line);
  } else if (severity === "warn") {
    console.warn(line);
  } else {
    console.info(line);
  }

  if (severity !== "info" && process.env.NODE_ENV !== "test") {
    try {
      Sentry.captureMessage(`[security] ${event}`, {
        level: severity === "error" ? "error" : "warning",
        extra: payload,
      });
    } catch {
      // Never let telemetry failures break request handling.
    }
  }
}

export function logAuthAttempt(params: {
  action: "sign_in" | "sign_up" | "demo_sign_in" | "password_reset" | "password_update" | "sign_out" | "oauth_callback";
  outcome: AuthEventOutcome;
  ip?: string;
  email?: string;
  reason?: string;
}) {
  const severity: SecuritySeverity =
    params.outcome === "success"
      ? "info"
      : params.outcome === "rate_limited" || params.outcome === "blocked"
        ? "warn"
        : "warn";

  emitSecurityLog(severity, `auth.${params.action}.${params.outcome}`, {
    action: params.action,
    outcome: params.outcome,
    ipHash: hashIdentifier(params.ip),
    accountHash: hashIdentifier(params.email),
    reason: params.reason ? redactSensitiveText(params.reason) : undefined,
  });
}

export function logApiError(params: {
  route: string;
  method: string;
  status: number;
  ip?: string;
  errorCode?: string;
  message?: string;
}) {
  const severity: SecuritySeverity = params.status >= 500 ? "error" : "warn";
  emitSecurityLog(severity, "api.error", {
    route: params.route,
    method: params.method,
    status: params.status,
    ipHash: hashIdentifier(params.ip),
    errorCode: params.errorCode,
    message: params.message ? redactSensitiveText(params.message) : undefined,
  });
}

export function logTrafficAnomaly(params: {
  kind: TrafficAnomalyKind;
  ip?: string;
  path?: string;
  userAgent?: string | null;
  detail?: string;
}) {
  emitSecurityLog("warn", `traffic.${params.kind}`, {
    kind: params.kind,
    ipHash: hashIdentifier(params.ip),
    path: params.path,
    userAgent: params.userAgent ? params.userAgent.slice(0, 120) : undefined,
    detail: params.detail ? redactSensitiveText(params.detail) : undefined,
  });
}
