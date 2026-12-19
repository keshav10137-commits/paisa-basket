import { NextResponse, type NextRequest } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { verifyN8nWebhookRequest } from "../../../../../../lib/automation/security";
import { getAuthoritativeOrderForAutomation } from "../../../../../../lib/automation/service";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const auth = await verifyN8nWebhookRequest(request.headers, id, {
    rateLimitKey: "n8n:order-read",
  });
  if (!auth.ok) {
    return NextResponse.json(
      { error: { code: auth.code, message: auth.message } },
      { status: auth.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const order = await getAuthoritativeOrderForAutomation(id);
    if (!order) {
      return NextResponse.json(
        { error: { code: "ORDER_NOT_FOUND", message: "Order not found." } },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json({ order }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    Sentry.captureException(err, { tags: { route: "/api/automation/n8n/orders/[id]" } });
    return NextResponse.json(
      { error: { code: "ORDER_READ_FAILED", message: "Unable to read authoritative order." } },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
