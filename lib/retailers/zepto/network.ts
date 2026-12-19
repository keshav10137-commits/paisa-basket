const PRE_SEND_CODES = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "EADDRNOTAVAIL",
  "UND_ERR_CONNECT_TIMEOUT",
]);

const RETRYABLE_TRANSPORT_CODES = new Set([
  ...PRE_SEND_CODES,
  "ECONNRESET",
  "ETIMEDOUT",
  "EPIPE",
  "ECONNABORTED",
  "UND_ERR_SOCKET",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
]);

function collectCauseChain(err: unknown): Array<{ code?: string; name?: string; message?: string }> {
  const chain: Array<{ code?: string; name?: string; message?: string }> = [];
  let current: unknown = err;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
    const rec = current as { code?: unknown; name?: unknown; message?: unknown; cause?: unknown };
    chain.push({
      code: typeof rec.code === "string" ? rec.code : undefined,
      name: typeof rec.name === "string" ? rec.name : undefined,
      message: typeof rec.message === "string" ? rec.message : undefined,
    });
    current = rec.cause;
  }
  return chain;
}

/** Formats fetch / undici TypeError("fetch failed") errors together with their underlying cause. */
export function describeNetworkError(err: unknown): string {
  const chain = collectCauseChain(err);
  if (chain.length === 0) return "Network error";

  const rootMessage = chain[0]?.message || "Network error";
  const details = chain
    .slice(1)
    .map((entry) => {
      const tag = entry.code || (entry.name && entry.name !== "Error" ? entry.name : "");
      if (tag && entry.message && !entry.message.includes(tag)) return `${tag}: ${entry.message}`;
      return tag || entry.message || "";
    })
    .filter(Boolean);

  if (details.length === 0) return rootMessage;
  return `${rootMessage} (${details.join(" -> ")})`;
}

export function isTimeoutError(err: unknown): boolean {
  const chain = collectCauseChain(err);
  return chain.some((entry) => {
    const msg = (entry.message ?? "").toLowerCase();
    const name = (entry.name ?? "").toLowerCase();
    return (
      entry.code === "UND_ERR_CONNECT_TIMEOUT" ||
      entry.code === "UND_ERR_HEADERS_TIMEOUT" ||
      entry.code === "UND_ERR_BODY_TIMEOUT" ||
      entry.code === "ETIMEDOUT" ||
      name.includes("timeout") ||
      name === "aborterror" ||
      msg.includes("timed out") ||
      msg.includes("timeout") ||
      msg.includes("aborted")
    );
  });
}

export function isPreSendNetworkError(err: unknown): boolean {
  const chain = collectCauseChain(err);
  return chain.some(
    (entry) =>
      (entry.code !== undefined && PRE_SEND_CODES.has(entry.code)) ||
      entry.name === "ConnectTimeoutError",
  );
}

function isRetryableNetworkError(err: unknown): boolean {
  const chain = collectCauseChain(err);
  if (
    chain.some(
      (entry) =>
        (entry.code !== undefined && RETRYABLE_TRANSPORT_CODES.has(entry.code)) ||
        entry.name === "ConnectTimeoutError" ||
        entry.name === "SocketError",
    )
  ) {
    return true;
  }

  const msg = describeNetworkError(err).toLowerCase();
  return (
    msg.includes("fetch failed") ||
    msg.includes("socket") ||
    msg.includes("other side closed") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout") ||
    msg.includes("timeout")
  );
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface RetryFetchOptions {
  timeoutMs?: number;
  idempotent?: boolean;
  maxRetries?: number;
  baseDelayMs?: number;
}

/**
 * Executes fetch() with bounded retries for safe transport failures.
 * Idempotent requests retry transient socket/timeout/502-504 errors; non-idempotent
 * writes only retry pre-send connection failures so mutations are never duplicated.
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  options: RetryFetchOptions = {},
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? 15000;
  const idempotent = options.idempotent ?? false;
  const maxRetries = options.maxRetries ?? (idempotent ? 2 : 1);
  const baseDelayMs = options.baseDelayMs ?? 150;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (idempotent && attempt < maxRetries && (res.status === 502 || res.status === 503 || res.status === 504)) {
        await res.body?.cancel().catch(() => null);
        await waitMs(baseDelayMs * (attempt + 1));
        continue;
      }

      return res;
    } catch (err) {
      lastError = err;
      const canRetry = idempotent ? isRetryableNetworkError(err) : isPreSendNetworkError(err);
      if (!canRetry || attempt >= maxRetries) {
        throw err;
      }
      await waitMs(baseDelayMs * (attempt + 1));
    }
  }

  throw lastError;
}
