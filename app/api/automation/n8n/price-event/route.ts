import { NextResponse, type NextRequest } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { verifyN8nWebhookRequest } from "../../../../../lib/automation/security";
import {
  PriceEventValidationError,
  processPriceMonitoringEvent,
} from "../../../../../lib/automation/price-event";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const auth = await verifyN8nWebhookRequest(request.headers, rawBody, {
    rateLimitKey: "n8n:price-event",
  });
  if (!auth.ok) {
    return NextResponse.json(
      { error: { code: auth.code, message: auth.message } },
      { status: auth.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  let parsedBody: unknown;
  try {
    parsedBody = rawBody ? JSON.parse(rawBody) : null;
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const result = await processPriceMonitoringEvent(parsedBody);
    return NextResponse.json(result, {
      status: result.duplicate ? 200 : 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    if (err instanceof PriceEventValidationError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, details: err.errors } },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    Sentry.captureException(err, { tags: { route: "/api/automation/n8n/price-event" } });
    return NextResponse.json(
      { error: { code: "PRICE_EVENT_FAILED", message: "Unable to process price-monitoring event." } },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
