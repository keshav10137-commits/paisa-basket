import { parseCompareRequest } from "@/lib/compare";
import { authenticatedClient } from "@/lib/supabase/auth";
import { freshQuote, liveJson } from "@/lib/live/server";
import { parseSafeIdentifier } from "@/lib/security/input-validation";

export async function POST(req: Request) {
  const auth = await authenticatedClient();
  if (auth.status !== "ok") return liveJson({ error: "Sign in before confirming your review." }, 401);
  try {
    const input = await req.json();
    const sessionCheck = parseSafeIdentifier(input?.sessionId, "sessionId", 64);
    const fingerprintCheck = parseSafeIdentifier(input?.fingerprint, "fingerprint", 128);
    if (!sessionCheck.ok || !fingerprintCheck.ok) {
      return liveJson({ error: "Compare and review a basket first." }, 400);
    }
    const quote = await freshQuote(parseCompareRequest(input.basket), sessionCheck.value);
    if (fingerprintCheck.value !== quote.fingerprint) return liveJson({ error: "Prices, availability, fees or eligibility changed. Review the fresh comparison and confirm again.", quote }, 409);
    return liveJson({ quote, message: "Review confirmed against current data. No order placed, payment taken or stock reserved. Contact the merchant to buy." });
  } catch (error) { return liveJson({ error: error instanceof Error ? error.message : "Unable to revalidate. Do not proceed." }, 422); }
}
