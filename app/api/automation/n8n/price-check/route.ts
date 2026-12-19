import { NextResponse, type NextRequest } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { verifyN8nWebhookRequest } from "../../../../../lib/automation/security";
import { runPriceMonitoringCheck } from "../../../../../lib/automation/service";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const auth = await verifyN8nWebhookRequest(request.headers, rawBody, {
    rateLimitKey: "n8n:price-check",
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
      `price-check:${auth.timestamp}`;
    const summary = await runPriceMonitoringCheck(executionId);
    return NextResponse.json({ summary }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    Sentry.captureException(err, { tags: { route: "/api/automation/n8n/price-check" } });
    return NextResponse.json(
      { error: { code: "PRICE_CHECK_FAILED", message: "Unable to complete price check." } },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
