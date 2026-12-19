import { NextResponse, type NextRequest } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { verifyN8nWebhookRequest } from "../../../../../lib/automation/security";
import { runPriceDropAlerts } from "../../../../../lib/automation/service";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const auth = await verifyN8nWebhookRequest(request.headers, rawBody, {
    rateLimitKey: "n8n:price-alerts",
  });
  if (!auth.ok) {
    return NextResponse.json(
      { error: { code: auth.code, message: auth.message } },
      { status: auth.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const parsed = rawBody ? (JSON.parse(rawBody) as { executionId?: string }) : {};
    const executionId =
      parsed.executionId?.trim() ||
      auth.idempotencyKey ||
      `price-alerts:${auth.timestamp}`;
    const summary = await runPriceDropAlerts(executionId);
    return NextResponse.json({ summary }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    Sentry.captureException(err, { tags: { route: "/api/automation/n8n/price-alerts" } });
    return NextResponse.json(
      { error: { code: "PRICE_ALERTS_FAILED", message: "Unable to evaluate price drop alerts." } },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
