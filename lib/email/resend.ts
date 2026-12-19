import type { SupabaseClient } from "@supabase/supabase-js";
import type { EmailOutboxRecord, EmailOutboxType, OrderEmailTemplateData } from "../orders/types";
import { renderOrderEmail } from "./templates";

const RESEND_ENDPOINT = "https://api.resend.com/emails";

export interface SendResendEmailResult {
  ok: boolean;
  providerMessageId: string | null;
  errorMessage: string | null;
  retryable: boolean;
}

function sanitizeErrorMessage(raw: string): string {
  return raw
    .replace(/re_[A-Za-z0-9_]+/g, "[REDACTED_KEY]")
    .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]")
    .slice(0, 300);
}

export function computeNextRetryIso(attempts: number, nowMs: number = Date.now()): string {
  const backoffSeconds = Math.min(3600, 30 * Math.pow(2, Math.max(0, attempts - 1)));
  return new Date(nowMs + backoffSeconds * 1000).toISOString();
}

export async function sendViaResendApi(
  input: {
    to: string;
    subject: string;
    html: string;
    text: string;
    idempotencyKey: string;
  },
  options?: {
    apiKey?: string;
    fromEmail?: string;
    fetchFn?: typeof fetch;
    timeoutMs?: number;
  },
): Promise<SendResendEmailResult> {
  const apiKey = options?.apiKey ?? process.env.RESEND_API_KEY?.trim();
  const fromEmail = options?.fromEmail ?? process.env.RESEND_FROM_EMAIL?.trim() ?? "PaisaBasket <onboarding@resend.dev>";
  const fetchFn = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 8000;

  if (!apiKey || apiKey === "re_your_resend_api_key_here") {
    return {
      ok: false,
      providerMessageId: null,
      errorMessage: "RESEND_API_KEY is not configured on the server.",
      retryable: true,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchFn(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey,
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        text: input.text,
      }),
      signal: controller.signal,
    });

    const rawBody = await response.text();
    let parsed: { id?: string; message?: string; name?: string } | null = null;
    try {
      parsed = rawBody ? (JSON.parse(rawBody) as { id?: string; message?: string; name?: string }) : null;
    } catch {
      parsed = null;
    }

    if (!response.ok || !parsed?.id) {
      const reason = parsed?.message || parsed?.name || `Resend API responded with status ${response.status}`;
      const retryable = response.status >= 500 || response.status === 429 || response.status === 408;
      return {
        ok: false,
        providerMessageId: null,
        errorMessage: sanitizeErrorMessage(reason),
        retryable,
      };
    }

    return {
      ok: true,
      providerMessageId: parsed.id,
      errorMessage: null,
      retryable: false,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Resend request failed";
    return {
      ok: false,
      providerMessageId: null,
      errorMessage: sanitizeErrorMessage(msg),
      retryable: true,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function normalizeOutboxRow(row: Record<string, unknown>): EmailOutboxRecord {
  return {
    id: String(row.id),
    orderId: String(row.order_id),
    emailType: row.email_type as EmailOutboxType,
    idempotencyKey: String(row.idempotency_key),
    recipientEmail: String(row.recipient_email),
    subject: String(row.subject),
    payload: (row.payload ?? {}) as OrderEmailTemplateData,
    status: row.status as EmailOutboxRecord["status"],
    attempts: Number(row.attempts ?? 0),
    maxAttempts: Number(row.max_attempts ?? 3),
    providerMessageId: (row.provider_message_id as string | null) ?? null,
    lastError: (row.last_error as string | null) ?? null,
    nextRetryAt: (row.next_retry_at as string | null) ?? null,
    sentAt: (row.sent_at as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function processOutboxRecord(
  supabase: SupabaseClient,
  userId: string,
  outbox: EmailOutboxRecord,
  options?: {
    forceRetry?: boolean;
    apiKey?: string;
    fromEmail?: string;
    fetchFn?: typeof fetch;
    now?: number;
  },
): Promise<EmailOutboxRecord> {
  const nowMs = options?.now ?? Date.now();

  // Duplicate email prevention: never resend an already delivered email.
  if (outbox.status === "sent") {
    return outbox;
  }

  if (outbox.attempts >= outbox.maxAttempts) {
    return outbox;
  }

  if (!options?.forceRetry && outbox.nextRetryAt && Date.parse(outbox.nextRetryAt) > nowMs) {
    return outbox;
  }

  const nextAttempts = outbox.attempts + 1;
  const { error: lockError } = await supabase
    .from("email_outbox")
    .update({
      status: "sending",
      attempts: nextAttempts,
      updated_at: new Date(nowMs).toISOString(),
    })
    .eq("id", outbox.id)
    .eq("user_id", userId)
    .in("status", ["pending", "failed"]);

  if (lockError) {
    return outbox;
  }

  const rendered = renderOrderEmail(outbox.emailType, outbox.payload);
  const sendRes = await sendViaResendApi(
    {
      to: outbox.recipientEmail,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      idempotencyKey: outbox.idempotencyKey,
    },
    {
      apiKey: options?.apiKey,
      fromEmail: options?.fromEmail,
      fetchFn: options?.fetchFn,
    },
  );

  const completedAt = new Date(nowMs).toISOString();
  if (sendRes.ok && sendRes.providerMessageId) {
    const { data: updated } = await supabase
      .from("email_outbox")
      .update({
        status: "sent",
        provider_message_id: sendRes.providerMessageId,
        last_error: null,
        next_retry_at: null,
        sent_at: completedAt,
        updated_at: completedAt,
      })
      .eq("id", outbox.id)
      .eq("user_id", userId)
      .select("*")
      .maybeSingle();

    console.info(
      `[email_outbox] delivered type=${outbox.emailType} order=${outbox.orderId} messageId=${sendRes.providerMessageId}`,
    );

    return updated ? normalizeOutboxRow(updated as Record<string, unknown>) : {
      ...outbox,
      status: "sent",
      attempts: nextAttempts,
      providerMessageId: sendRes.providerMessageId,
      lastError: null,
      nextRetryAt: null,
      sentAt: completedAt,
      updatedAt: completedAt,
    };
  }

  const nextRetryAt =
    sendRes.retryable && nextAttempts < outbox.maxAttempts
      ? computeNextRetryIso(nextAttempts, nowMs)
      : null;

  const { data: failedRow } = await supabase
    .from("email_outbox")
    .update({
      status: "failed",
      last_error: sendRes.errorMessage ?? "Email delivery failed.",
      next_retry_at: nextRetryAt,
      updated_at: completedAt,
    })
    .eq("id", outbox.id)
    .eq("user_id", userId)
    .select("*")
    .maybeSingle();

  console.warn(
    `[email_outbox] failed type=${outbox.emailType} order=${outbox.orderId} attempt=${nextAttempts}/${outbox.maxAttempts} reason=${sendRes.errorMessage ?? "unknown"}`,
  );

  return failedRow ? normalizeOutboxRow(failedRow as Record<string, unknown>) : {
    ...outbox,
    status: "failed",
    attempts: nextAttempts,
    lastError: sendRes.errorMessage,
    nextRetryAt,
    updatedAt: completedAt,
  };
}

export async function deliverOutboxById(
  supabase: SupabaseClient,
  userId: string,
  outboxId: string | null | undefined,
  options?: { forceRetry?: boolean },
): Promise<EmailOutboxRecord | null> {
  if (!outboxId) return null;
  const { data, error } = await supabase
    .from("email_outbox")
    .select("*")
    .eq("id", outboxId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !data) return null;
  return processOutboxRecord(supabase, userId, normalizeOutboxRow(data as Record<string, unknown>), options);
}
