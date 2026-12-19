import { beforeEach, describe, expect, it, vi } from "vitest";
import { guardApiAbuse, isAutomatedBotUserAgent } from "./bot-guard";
import { clearRateLimitBuckets } from "./rate-limit";
import robots from "../../app/robots";

const mockLoadShoppingCatalog = vi.fn();

vi.mock("../../lib/live/server", () => ({
  loadShoppingCatalog: (...args: unknown[]) => mockLoadShoppingCatalog(...args),
  liveJson: (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
}));

import { GET as getLiveCatalog } from "../../app/api/live/catalog/route";

describe("Abuse protection and bot guard", () => {
  beforeEach(() => {
    clearRateLimitBuckets();
    mockLoadShoppingCatalog.mockReset();
    mockLoadShoppingCatalog.mockResolvedValue({
      products: [{ id: "milk-1l", name: "Milk 1L" }],
    });
  });

  it("detects empty and automated scraper/scanner user agents", () => {
    expect(isAutomatedBotUserAgent(null)).toBe(true);
    expect(isAutomatedBotUserAgent("")).toBe(true);
    expect(isAutomatedBotUserAgent("python-requests/2.31.0")).toBe(true);
    expect(isAutomatedBotUserAgent("curl/8.4.0")).toBe(true);
    expect(isAutomatedBotUserAgent("Scrapy/2.11 (+https://scrapy.org)")).toBe(true);
    expect(isAutomatedBotUserAgent("sqlmap/1.8")).toBe(true);

    expect(
      isAutomatedBotUserAgent(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36",
      ),
    ).toBe(false);
  });

  it("blocks automated bots with 403 BOT_DETECTED when enforced", async () => {
    const req = new Request("http://localhost/api/live/catalog", {
      headers: {
        "user-agent": "python-requests/2.31.0",
        "x-forwarded-for": "203.0.113.10",
      },
    });

    const result = await guardApiAbuse(req, {
      key: "test-bot-block",
      limit: 10,
      enforceBotCheckInTests: true,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(403);
      const body = await result.response.json();
      expect(body.error.code).toBe("BOT_DETECTED");
    }
  });

  it("allows bots when allowBots is true (e.g. signed webhooks)", async () => {
    const req = new Request("http://localhost/api/automation/n8n/price-events", {
      headers: {
        "user-agent": "curl/8.4.0",
        "x-forwarded-for": "203.0.113.11",
      },
    });

    const result = await guardApiAbuse(req, {
      key: "test-webhook-allow",
      limit: 5,
      allowBots: true,
      enforceBotCheckInTests: true,
    });

    expect(result.ok).toBe(true);
  });

  it("returns 429 RATE_LIMITED with Retry-After and X-RateLimit-Remaining when limit is exceeded", async () => {
    const makeReq = () =>
      new Request("http://localhost/api/live/catalog", {
        headers: {
          "user-agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
          "x-forwarded-for": "203.0.113.12",
        },
      });

    const first = await guardApiAbuse(makeReq(), {
      key: "test-rate-limit",
      limit: 2,
      windowMs: 60_000,
      enforceBotCheckInTests: true,
    });
    const second = await guardApiAbuse(makeReq(), {
      key: "test-rate-limit",
      limit: 2,
      windowMs: 60_000,
      enforceBotCheckInTests: true,
    });
    const third = await guardApiAbuse(makeReq(), {
      key: "test-rate-limit",
      limit: 2,
      windowMs: 60_000,
      enforceBotCheckInTests: true,
    });

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(third.ok).toBe(false);
    if (!third.ok) {
      expect(third.response.status).toBe(429);
      expect(third.response.headers.get("Retry-After")).toBeTruthy();
      expect(third.response.headers.get("X-RateLimit-Remaining")).toBe("0");
      const body = await third.response.json();
      expect(body.error.code).toBe("RATE_LIMITED");
    }
  });

  it("rate limits repeated GET /api/live/catalog scraping", async () => {
    const makeCatalogReq = () =>
      new Request("http://localhost/api/live/catalog", {
        headers: {
          "user-agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
          "x-forwarded-for": "203.0.113.13",
        },
      });

    for (let i = 0; i < 30; i += 1) {
      const res = await getLiveCatalog(makeCatalogReq());
      expect(res.status).toBe(200);
    }

    const blocked = await getLiveCatalog(makeCatalogReq());
    expect(blocked.status).toBe(429);
    const body = await blocked.json();
    expect(body.error.code).toBe("RATE_LIMITED");
  });

  it("configures robots.txt to disallow API and sensitive routes", () => {
    const config = robots();
    const rules = Array.isArray(config.rules) ? config.rules : [config.rules];
    const disallowList = rules.flatMap((rule) =>
      Array.isArray(rule.disallow)
        ? rule.disallow
        : rule.disallow
          ? [rule.disallow]
          : [],
    );

    expect(disallowList).toEqual(
      expect.arrayContaining([
        "/api/",
        "/cart",
        "/checkout",
        "/orders",
        "/dashboard",
        "/merchant",
        "/zepto",
        "/login",
      ]),
    );
  });
});
