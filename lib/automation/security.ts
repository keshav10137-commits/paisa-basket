import { createHmac, timingSafeEqual } from "crypto";
import { distributedRateLimit } from "../security/redis";

const REPLAY_WINDOW_SECONDS = 300;

export function getN8nWebhookSecret(): string | null {
  const raw = process.env.N8N_WEBHOOK_SECRET?.trim();
  if (!raw || raw.includes("replace_with") || raw.length < 16) return null;
  return raw;
}

export function signN8nPayload(
  rawBody: string,
  timestampSeconds: string,
  secret: string,
): string {
  const digest = createHmac("sha256", secret)
    .update(`${timestampSeconds}.${rawBody}`)
    .digest("hex");
  return `v1=${digest}`;
}

export type WebhookVerificationResult =
  | {
      ok: true;
      timestamp: string;
      idempotencyKey: string | null;
    }
  | {
      ok: false;
      status: number;
      code: string;
      message: string;
    };

export async function verifyN8nWebhookRequest(
  headers: Headers,
  rawBody: string,
  options?: {
    rateLimitKey?: string;
    maxRequestsPerMinute?: number;
    secretOverride?: string;
    nowMs?: number;
  },
): Promise<WebhookVerificationResult> {
  const secret = options?.secretOverride ?? getN8nWebhookSecret();
  if (!secret) {
    return {
      ok: false,
      status: 503,
      code: "N8N_NOT_CONFIGURED",
      message: "N8N_WEBHOOK_SECRET is not configured on the server.",
    };
  }

  const rlKey = options?.rateLimitKey ?? "n8n-webhook";
  const rl = await distributedRateLimit(rlKey, options?.maxRequestsPerMinute ?? 60, 60_000);
  if (!rl.allowed) {
    return {
      ok: false,
      status: 429,
      code: "RATE_LIMITED",
      message: `Too many automation webhook requests. Retry in ${rl.retryAfterSeconds}s.`,
    };
  }

  const timestamp = headers.get("x-paisabasket-timestamp")?.trim() ?? "";
  const signature = headers.get("x-paisabasket-signature")?.trim() ?? "";
  const idempotencyKey = headers.get("x-paisabasket-idempotency-key")?.trim() || null;

  if (!timestamp || !signature) {
    return {
      ok: false,
      status: 401,
      code: "MISSING_SIGNATURE",
      message: "Missing webhook authentication headers.",
    };
  }

  const tsNum = Number(timestamp);
  const nowSec = Math.floor((options?.nowMs ?? Date.now()) / 1000);
  if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > REPLAY_WINDOW_SECONDS) {
    return {
      ok: false,
      status: 401,
      code: "EXPIRED_TIMESTAMP",
      message: "Webhook timestamp is outside the allowed 5-minute replay window.",
    };
  }

  const expected = signN8nPayload(rawBody, timestamp, secret);
  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(signature, "utf8");

  if (expectedBuf.length !== actualBuf.length || !timingSafeEqual(expectedBuf, actualBuf)) {
    return {
      ok: false,
      status: 401,
      code: "INVALID_SIGNATURE",
      message: "Invalid webhook signature.",
    };
  }

  return { ok: true, timestamp, idempotencyKey };
}
