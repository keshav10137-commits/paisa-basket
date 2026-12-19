import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearRateLimitBuckets } from "../security/rate-limit";
import { acquireShortLock, clearMemoryLocksForTests, distributedRateLimit } from "../security/redis";
import { signN8nPayload, verifyN8nWebhookRequest } from "./security";
import { dispatchToN8n } from "./n8n";

const TEST_SECRET = "test-n8n-webhook-secret-32-chars-min";

beforeEach(() => {
  clearRateLimitBuckets();
  clearMemoryLocksForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("n8n webhook HMAC security & rate limiting", () => {
  it("verifies valid signed requests within the replay window", async () => {
    const nowMs = 1_700_000_000_000;
    const ts = String(Math.floor(nowMs / 1000));
    const body = JSON.stringify({ executionId: "exec-1" });
    const sig = signN8nPayload(body, ts, TEST_SECRET);

    const headers = new Headers({
      "x-paisabasket-timestamp": ts,
      "x-paisabasket-signature": sig,
      "x-paisabasket-idempotency-key": "idem-1",
    });

    const result = await verifyN8nWebhookRequest(headers, body, {
      secretOverride: TEST_SECRET,
      nowMs,
    });

    expect(result).toEqual({
      ok: true,
      timestamp: ts,
      idempotencyKey: "idem-1",
    });
  });

  it("rejects missing, tampered, or expired signatures and enforces rate limits", async () => {
    const nowMs = 1_700_000_000_000;
    const ts = String(Math.floor(nowMs / 1000));
    const body = JSON.stringify({ executionId: "exec-2" });

    const missing = await verifyN8nWebhookRequest(new Headers(), body, {
      secretOverride: TEST_SECRET,
      nowMs,
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.status).toBe(401);

    const expiredTs = String(Math.floor(nowMs / 1000) - 600);
    const expiredHeaders = new Headers({
      "x-paisabasket-timestamp": expiredTs,
      "x-paisabasket-signature": signN8nPayload(body, expiredTs, TEST_SECRET),
    });
    const expired = await verifyN8nWebhookRequest(expiredHeaders, body, {
      secretOverride: TEST_SECRET,
      nowMs,
    });
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.code).toBe("EXPIRED_TIMESTAMP");

    const invalidHeaders = new Headers({
      "x-paisabasket-timestamp": ts,
      "x-paisabasket-signature": "v1=0000000000000000000000000000000000000000000000000000000000000000",
    });
    const invalid = await verifyN8nWebhookRequest(invalidHeaders, body, {
      secretOverride: TEST_SECRET,
      nowMs,
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.code).toBe("INVALID_SIGNATURE");

    const validHeaders = new Headers({
      "x-paisabasket-timestamp": ts,
      "x-paisabasket-signature": signN8nPayload(body, ts, TEST_SECRET),
    });
    for (let i = 0; i < 2; i++) {
      const ok = await verifyN8nWebhookRequest(validHeaders, body, {
        secretOverride: TEST_SECRET,
        nowMs,
        rateLimitKey: "n8n-rl-test",
        maxRequestsPerMinute: 2,
      });
      expect(ok.ok).toBe(true);
    }
    const limited = await verifyN8nWebhookRequest(validHeaders, body, {
      secretOverride: TEST_SECRET,
      nowMs,
      rateLimitKey: "n8n-rl-test",
      maxRequestsPerMinute: 2,
    });
    expect(limited.ok).toBe(false);
    if (!limited.ok) expect(limited.status).toBe(429);
  });
});

describe("n8n outbound dispatcher & retry handling", () => {
  it("retries failed webhook calls and succeeds on retry with signed headers", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response("temporary error", { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));

    const result = await dispatchToN8n(
      {
        eventId: "order.created:ord-1",
        eventType: "order.created",
        webhookPath: "/order-status",
        payload: { orderId: "ord-1", status: "confirmed" },
      },
      {
        fetchFn,
        baseUrlOverride: "https://n8n.example.com/webhook",
        secretOverride: TEST_SECRET,
        skipDb: true,
      },
    );

    expect(result.dispatched).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const callHeaders = fetchFn.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(callHeaders["X-PaisaBasket-Idempotency-Key"]).toBe("order.created:ord-1");
    expect(callHeaders["X-PaisaBasket-Signature"]).toMatch(/^v1=[a-f0-9]{64}$/);
  });

  it("handles unreachable n8n endpoints gracefully without throwing", async () => {
    const fetchFn = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"));
    const result = await dispatchToN8n(
      {
        eventId: "order.cancelled:ord-2",
        eventType: "order.cancelled",
        webhookPath: "/order-status",
        payload: { orderId: "ord-2" },
      },
      {
        fetchFn,
        baseUrlOverride: "https://n8n.example.com/webhook",
        secretOverride: TEST_SECRET,
        skipDb: true,
      },
    );

    expect(result.dispatched).toBe(false);
    expect(result.skippedReason).toContain("ECONNREFUSED");
  });
});

describe("Upstash Redis distributed rate limiting & locks", () => {
  it("uses Upstash REST API when configured and falls back cleanly in memory otherwise", async () => {
    const mem = await distributedRateLimit("mem-key", 1, 60_000);
    expect(mem.allowed).toBe(true);
    expect(mem.backend).toBe("memory");

    expect(await acquireShortLock("lock-1", 30)).toBe(true);
    expect(await acquireShortLock("lock-1", 30)).toBe(false);

    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "upstash_test_token_123");

    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ result: 1 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ result: 1 }), { status: 200 }));

    const upstashRes = await distributedRateLimit("redis-key", 5, 60_000, fetchFn);
    expect(upstashRes.allowed).toBe(true);
    expect(upstashRes.backend).toBe("upstash");
    expect(upstashRes.remaining).toBe(4);
  });
});
