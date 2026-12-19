import { NextResponse, type NextRequest } from "next/server";
import { authenticatedClient } from "../../../../../lib/supabase/auth";
import { getPrismaClient } from "../../../../../lib/prisma";
import { createClient } from "../../../../../lib/supabase/server";
import { isUuid, verifySameOrigin } from "../../../../../lib/security/http-guards";
import { verifyN8nWebhookRequest } from "../../../../../lib/automation/security";
import { orderAuthError, orderErrorResponse } from "../../../../../lib/orders/http";
import { getGroceryOrderDetail, updateGroceryOrderStatus } from "../../../../../lib/orders/service";
import { OrderError, type GroceryOrderStatus } from "../../../../../lib/orders/types";

export const dynamic = "force-dynamic";

const ALLOWED_STATUS_TARGETS = new Set<GroceryOrderStatus>([
  "confirmed",
  "preparing",
  "out_for_delivery",
  "delivered",
]);

function isAuthorizedAdmin(user: { id: string; app_metadata?: Record<string, unknown> }): boolean {
  if (user.app_metadata?.role === "admin") return true;
  const adminIds = (process.env.ADMIN_USER_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return adminIds.includes(user.id);
}

/**
 * Owner-only read access for customers to inspect current order status & timeline.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await authenticatedClient();
  if (auth.status !== "ok") return orderAuthError(auth.status);

  const { id } = await params;
  if (!isUuid(id)) {
    return NextResponse.json(
      { error: { code: "INVALID_ORDER_ID", message: "Invalid order ID format." } },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const order = await getGroceryOrderDetail(auth.supabase, auth.user.id, id);
    return NextResponse.json(
      {
        orderId: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        paymentStatus: order.paymentStatus,
        statusHistory: order.statusHistory ?? [],
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    return orderErrorResponse(err);
  }
}

/**
 * Restricted status updates: allowed ONLY for HMAC-verified server/automation
 * processes or explicitly authorized administrators. Customers cannot directly
 * mutate their own order status.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!isUuid(id)) {
    return NextResponse.json(
      { error: { code: "INVALID_ORDER_ID", message: "Invalid order ID format." } },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rawBody = await request.text();
  const hasWebhookSignature =
    Boolean(request.headers.get("x-paisabasket-signature")) &&
    Boolean(request.headers.get("x-paisabasket-timestamp"));

  if (hasWebhookSignature) {
    const webhookAuth = await verifyN8nWebhookRequest(request.headers, rawBody, {
      rateLimitKey: `order-status-webhook:${id}`,
    });
    if (!webhookAuth.ok) {
      return NextResponse.json(
        { error: { code: webhookAuth.code, message: webhookAuth.message } },
        { status: webhookAuth.status, headers: { "Cache-Control": "no-store" } },
      );
    }

    try {
      const body = (rawBody ? JSON.parse(rawBody) : null) as {
        status?: unknown;
        note?: unknown;
      } | null;
      const nextStatus =
        typeof body?.status === "string" ? (body.status.trim() as GroceryOrderStatus) : null;
      if (!nextStatus || !ALLOWED_STATUS_TARGETS.has(nextStatus)) {
        throw new OrderError("INVALID_REQUEST", "Provide a valid target order status.", 400);
      }

      const prisma = getPrismaClient();
      if (!prisma) {
        throw new OrderError("ORDER_FAILED", "Database URL is not configured for server status updates.", 503);
      }
      const existing = await prisma.groceryOrder.findUnique({ where: { id } });
      if (!existing) {
        throw new OrderError("ORDER_NOT_FOUND", "Order not found.", 404);
      }

      const supabase = await createClient();
      const note = typeof body?.note === "string" ? body.note : undefined;
      const { order, emailDelivery } = await updateGroceryOrderStatus(
        supabase,
        existing.userId,
        id,
        nextStatus,
        note,
      );
      return NextResponse.json(
        { order, emailDelivery },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    } catch (err) {
      return orderErrorResponse(err);
    }
  }

  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { error: { code: "CSRF_FORBIDDEN", message: "Cross-origin request rejected." } },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const auth = await authenticatedClient();
  if (auth.status !== "ok") return orderAuthError(auth.status);

  if (!isAuthorizedAdmin(auth.user as { id: string; app_metadata?: Record<string, unknown> })) {
    return NextResponse.json(
      {
        error: {
          code: "FORBIDDEN",
          message: "Customers cannot directly update order status. Status updates require an authorized server process or administrator.",
        },
      },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const body = (rawBody ? JSON.parse(rawBody) : null) as {
      status?: unknown;
      note?: unknown;
    } | null;
    const nextStatus =
      typeof body?.status === "string" ? (body.status.trim() as GroceryOrderStatus) : null;
    if (!nextStatus || !ALLOWED_STATUS_TARGETS.has(nextStatus)) {
      throw new OrderError("INVALID_REQUEST", "Provide a valid target order status.", 400);
    }
    const note = typeof body?.note === "string" ? body.note : undefined;
    const { order, emailDelivery } = await updateGroceryOrderStatus(
      auth.supabase,
      auth.user.id,
      id,
      nextStatus,
      note,
    );
    return NextResponse.json(
      { order, emailDelivery },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    return orderErrorResponse(err);
  }
}
