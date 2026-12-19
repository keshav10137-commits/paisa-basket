import { NextResponse } from "next/server";
import { getClientIp } from "./http-guards";
import { distributedRateLimit } from "./redis";
import { logTrafficAnomaly } from "./security-logger";

const SCRAPER_UA_RE =
  /(scrapy|python-requests|python-urllib|httpx|aiohttp|curl\/|wget\/|go-http-client|okhttp|nikto|sqlmap|masscan|zgrab|nmap|phantomjs|selenium|puppeteer)/i;

export function isAutomatedBotUserAgent(userAgent: string | null): boolean {
  if (!userAgent || !userAgent.trim()) return true;
  return SCRAPER_UA_RE.test(userAgent);
}

export async function guardApiAbuse(
  request: Request,
  options: {
    key: string;
    limit: number;
    windowMs?: number;
    allowBots?: boolean;
    enforceBotCheckInTests?: boolean;
  },
): Promise<{ ok: true; remaining: number } | { ok: false; response: NextResponse }> {
  const shouldCheckBot =
    !options.allowBots &&
    (options.enforceBotCheckInTests || process.env.NODE_ENV !== "test");

  const ip = getClientIp(request);
  let pathname = "/";
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    pathname = "/";
  }

  if (shouldCheckBot) {
    const ua = request.headers.get("user-agent");
    if (isAutomatedBotUserAgent(ua)) {
      logTrafficAnomaly({
        kind: "bot_detected",
        ip,
        path: pathname,
        userAgent: ua,
        detail: options.key,
      });
      return {
        ok: false,
        response: NextResponse.json(
          {
            error: {
              code: "BOT_DETECTED",
              message: "Automated scraping or unrecognized script requests are not permitted.",
            },
          },
          { status: 403, headers: { "Cache-Control": "no-store" } },
        ),
      };
    }
  }

  const rl = await distributedRateLimit(
    `${options.key}:${ip}`,
    options.limit,
    options.windowMs ?? 60_000,
  );
  if (!rl.allowed) {
    logTrafficAnomaly({
      kind: "rate_limited",
      ip,
      path: pathname,
      userAgent: request.headers.get("user-agent"),
      detail: `${options.key} retryAfter=${rl.retryAfterSeconds}s`,
    });
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Too many requests. Please wait ${rl.retryAfterSeconds}s and try again.`,
          },
        },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            "Retry-After": String(rl.retryAfterSeconds),
            "X-RateLimit-Remaining": "0",
          },
        },
      ),
    };
  }

  return { ok: true, remaining: rl.remaining };
}
