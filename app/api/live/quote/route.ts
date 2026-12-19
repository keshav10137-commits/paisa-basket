import { parseCompareRequest } from "@/lib/compare";
import { freshQuote, liveJson } from "@/lib/live/server";
import { getClientIp } from "@/lib/security/http-guards";
import { parseSafeIdentifier } from "@/lib/security/input-validation";
import { distributedRateLimit } from "@/lib/security/redis";

export async function POST(req: Request) {
  const rl = await distributedRateLimit(`live-quote:${getClientIp(req)}`, 40, 60_000);
  if (!rl.allowed) {
    return liveJson({ error: "Too many quote requests. Please wait." }, 429);
  }
  try {
    const input = await req.json();
    const sessionCheck = parseSafeIdentifier(input?.sessionId, "sessionId", 64);
    if (!sessionCheck.ok) return liveJson({ error: "Choose a valid session." }, 400);
    return liveJson(await freshQuote(parseCompareRequest(input.basket), sessionCheck.value));
  } catch (error) { return liveJson({ error: error instanceof Error ? error.message : "Unable to compare fresh prices." }, 422); }
}
