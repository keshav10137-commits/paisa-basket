import { checkRateLimit, type RateLimitResult } from "./rate-limit";

function getUpstashConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token || url.includes("YOUR_") || token.includes("your_")) {
    return null;
  }
  return { url, token };
}

export function isUpstashConfigured(): boolean {
  return Boolean(getUpstashConfig());
}

async function upstashCommand(
  args: (string | number)[],
  fetchFn: typeof fetch = fetch,
): Promise<unknown> {
  const cfg = getUpstashConfig();
  if (!cfg) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const res = await fetchFn(cfg.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { result?: unknown };
    return data.result ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Distributed rate limiter backed by Upstash Redis REST API when configured,
 * with automatic fallback to in-memory sliding-window buckets.
 */
export async function distributedRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  fetchFn: typeof fetch = fetch,
): Promise<RateLimitResult & { backend: "upstash" | "memory" }> {
  if (!isUpstashConfigured()) {
    return { ...checkRateLimit(key, maxRequests, windowMs), backend: "memory" };
  }

  const redisKey = `pb:rl:${key}`;
  const count = await upstashCommand(["INCR", redisKey], fetchFn);
  if (typeof count !== "number") {
    return { ...checkRateLimit(key, maxRequests, windowMs), backend: "memory" };
  }

  if (count === 1) {
    await upstashCommand(["PEXPIRE", redisKey, windowMs], fetchFn);
  }

  if (count > maxRequests) {
    const pttl = await upstashCommand(["PTTL", redisKey], fetchFn);
    const retryAfterSeconds =
      typeof pttl === "number" && pttl > 0
        ? Math.max(1, Math.ceil(pttl / 1000))
        : Math.max(1, Math.ceil(windowMs / 1000));
    return { allowed: false, remaining: 0, retryAfterSeconds, backend: "upstash" };
  }

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - count),
    retryAfterSeconds: 0,
    backend: "upstash",
  };
}

const memoryLocks = new Map<string, number>();

/**
 * Short-lived distributed lock (SET NX EX) to prevent duplicate webhook/cron runs.
 */
export async function acquireShortLock(
  lockKey: string,
  ttlSeconds: number = 60,
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  if (isUpstashConfigured()) {
    const result = await upstashCommand(
      ["SET", `pb:lock:${lockKey}`, "1", "NX", "EX", Math.max(1, ttlSeconds)],
      fetchFn,
    );
    if (result === "OK") return true;
    if (result === null) return false;
  }

  const now = Date.now();
  const expiresAt = memoryLocks.get(lockKey);
  if (expiresAt && expiresAt > now) {
    return false;
  }
  memoryLocks.set(lockKey, now + Math.max(1, ttlSeconds) * 1000);
  return true;
}

export function clearMemoryLocksForTests(): void {
  memoryLocks.clear();
}
