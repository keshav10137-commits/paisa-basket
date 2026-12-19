import * as Sentry from "@sentry/nextjs";
import { getPrismaClient } from "../prisma";
import { getN8nWebhookSecret, signN8nPayload } from "./security";

function sanitizeError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg
    .replace(/(re_|phc_|phx_|sntry[a-z]*_)[A-Za-z0-9_]+/g, "[REDACTED]")
    .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]")
    .slice(0, 300);
}

export interface N8nDispatchResult {
  eventId: string;
  recorded: boolean;
  dispatched: boolean;
  skippedReason?: string;
}

export async function dispatchToN8n(
  input: {
    eventId: string;
    eventType: string;
    webhookPath: string;
    userId?: string | null;
    orderId?: string | null;
    payload: Record<string, unknown>;
  },
  options?: {
    fetchFn?: typeof fetch;
    baseUrlOverride?: string;
    secretOverride?: string;
    skipDb?: boolean;
  },
): Promise<N8nDispatchResult> {
  const hasDb =
    Boolean(process.env.DATABASE_URL?.trim()) &&
    options?.skipDb !== true &&
    (options?.skipDb === false || process.env.NODE_ENV !== "test");
  let recorded = false;

  if (hasDb) {
    try {
      const prisma = getPrismaClient();
      if (prisma) {
        const existing = await prisma.automationEvent.findUnique({
          where: { eventId: input.eventId },
        });
        if (existing && (existing.status === "dispatched" || existing.status === "completed")) {
          return {
            eventId: input.eventId,
            recorded: true,
            dispatched: false,
            skippedReason: "duplicate_event",
          };
        }
        await prisma.automationEvent.upsert({
          where: { eventId: input.eventId },
          create: {
            eventId: input.eventId,
            eventType: input.eventType,
            userId: input.userId ?? null,
            orderId: input.orderId ?? null,
            status: "pending",
            payload: input.payload as object,
          },
          update: {
            attempts: { increment: 1 },
          },
        });
        recorded = true;
      }
    } catch (err) {
      Sentry.captureException(err, { tags: { module: "n8n_outbox", eventType: input.eventType } });
    }
  }

  const baseUrl = (options?.baseUrlOverride ?? process.env.N8N_WEBHOOK_BASE_URL ?? "")
    .trim()
    .replace(/\/+$/, "");
  const secret = options?.secretOverride ?? getN8nWebhookSecret();

  if (!baseUrl || !secret) {
    return {
      eventId: input.eventId,
      recorded,
      dispatched: false,
      skippedReason: "n8n_not_configured",
    };
  }

  const fetchFn = options?.fetchFn ?? fetch;
  const rawBody = JSON.stringify({
    eventId: input.eventId,
    eventType: input.eventType,
    timestamp: new Date().toISOString(),
    payload: input.payload,
  });

  let lastError: string | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = signN8nPayload(rawBody, ts, secret);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);

    try {
      const targetPath = input.webhookPath.startsWith("/") ? input.webhookPath : `/${input.webhookPath}`;
      const res = await fetchFn(`${baseUrl}${targetPath}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-PaisaBasket-Timestamp": ts,
          "X-PaisaBasket-Signature": sig,
          "X-PaisaBasket-Idempotency-Key": input.eventId,
        },
        body: rawBody,
        signal: controller.signal,
      });

      if (res.ok) {
        const prisma = hasDb ? getPrismaClient() : null;
        if (prisma) {
          await prisma.automationEvent
            .update({
              where: { eventId: input.eventId },
              data: {
                status: "dispatched",
                attempts: { increment: 1 },
                dispatchedAt: new Date(),
                lastError: null,
              },
            })
            .catch(() => {});
        }
        return { eventId: input.eventId, recorded, dispatched: true };
      }

      lastError = `n8n webhook responded with HTTP ${res.status}`;
    } catch (err) {
      lastError = sanitizeError(err);
    } finally {
      clearTimeout(timer);
    }
  }

  const prisma = hasDb ? getPrismaClient() : null;
  if (prisma) {
    await prisma.automationEvent
      .update({
        where: { eventId: input.eventId },
        data: {
          status: "failed",
          attempts: { increment: 1 },
          lastError,
        },
      })
      .catch(() => {});
  }

  Sentry.captureMessage(`n8n dispatch failed for ${input.eventType}: ${lastError}`, {
    level: "warning",
    tags: { module: "n8n_dispatch", eventType: input.eventType },
  });

  return {
    eventId: input.eventId,
    recorded,
    dispatched: false,
    skippedReason: lastError ?? "dispatch_failed",
  };
}
