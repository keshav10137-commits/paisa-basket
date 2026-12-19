import { NextResponse, type NextRequest } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { verifyN8nWebhookRequest } from "../../../../../lib/automation/security";
import { recordWorkflowExecution } from "../../../../../lib/automation/service";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const auth = await verifyN8nWebhookRequest(request.headers, rawBody, {
    rateLimitKey: "n8n:callback",
  });
  if (!auth.ok) {
    return NextResponse.json(
      { error: { code: auth.code, message: auth.message } },
      { status: auth.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const body = (rawBody ? JSON.parse(rawBody) : null) as {
      executionId?: unknown;
      workflowName?: unknown;
      triggerType?: unknown;
      status?: unknown;
      durationMs?: unknown;
      summary?: unknown;
      errorMessage?: unknown;
      eventId?: unknown;
    } | null;

    const executionId =
      typeof body?.executionId === "string" ? body.executionId.trim() : auth.idempotencyKey;
    const workflowName =
      typeof body?.workflowName === "string" ? body.workflowName.trim() : "";
    const status = body?.status;

    if (
      !executionId ||
      !workflowName ||
      (status !== "started" && status !== "succeeded" && status !== "failed")
    ) {
      return NextResponse.json(
        { error: { code: "INVALID_CALLBACK", message: "Provide executionId, workflowName, and valid status." } },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const log = await recordWorkflowExecution({
      executionId,
      workflowName,
      triggerType: typeof body?.triggerType === "string" ? body.triggerType : undefined,
      status,
      durationMs: typeof body?.durationMs === "number" ? body.durationMs : undefined,
      summary:
        body?.summary && typeof body.summary === "object"
          ? (body.summary as Record<string, unknown>)
          : undefined,
      errorMessage: typeof body?.errorMessage === "string" ? body.errorMessage : undefined,
      eventId: typeof body?.eventId === "string" ? body.eventId : undefined,
    });

    if (status === "failed") {
      Sentry.captureMessage(`n8n workflow failed: ${workflowName}`, {
        level: "error",
        tags: { workflowName, executionId },
      });
    }

    return NextResponse.json({ log }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    Sentry.captureException(err, { tags: { route: "/api/automation/n8n/callback" } });
    return NextResponse.json(
      { error: { code: "CALLBACK_FAILED", message: "Unable to record workflow callback." } },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
