import type { NextRequest } from "next/server";
import type { RetailerOrder, RetailerPaymentMethod } from "../../../../../lib/retailers/types";
import { ZeptoIntegrationError } from "../../../../../lib/retailers/zepto/errors";
import {
  findOrderByIdempotencyKey,
  listStoredZeptoOrders,
  logZeptoEvent,
  recordZeptoOrder,
} from "../../../../../lib/retailers/zepto/store";
import { handleZeptoRouteError, noStoreJson, requireZeptoSession } from "../_helpers";

export const dynamic = "force-dynamic";

const ALLOWED_METHODS: RetailerPaymentMethod[] = ["upi", "card", "cod", "wallet", "upi_reserve"];

export async function GET(request: NextRequest) {
  let session: Awaited<ReturnType<typeof requireZeptoSession>> | undefined;
  try {
    session = await requireZeptoSession();
    if (!session.ok) return session.response;

    const externalOrderId = request.nextUrl.searchParams.get("orderId")?.trim();
    if (externalOrderId) {
      const order = await session.adapter.getOrderStatus(session.ctx, externalOrderId);
      return noStoreJson({ order });
    }

    const stored = await listStoredZeptoOrders(session.auth.supabase, session.auth.user.id);
    let liveOrders: RetailerOrder[] = [];
    let liveOrdersNotice: string | null = null;

    try {
      liveOrders = await session.adapter.getOrders(session.ctx);
    } catch (err) {
      liveOrdersNotice = err instanceof Error ? err.message : "Could not load live Zepto order history.";
    }

    const mergedMap = new Map<string, RetailerOrder>();
    for (const o of liveOrders) {
      mergedMap.set(o.externalOrderId || o.orderId, o);
    }
    for (const o of stored) {
      const key = o.externalOrderId || o.orderId;
      if (!mergedMap.has(key)) mergedMap.set(key, o);
    }

    return noStoreJson({
      orders: Array.from(mergedMap.values()).sort(
        (a, b) => Date.parse(b.placedAt) - Date.parse(a.placedAt),
      ),
      liveOrdersNotice,
    });
  } catch (err) {
    return handleZeptoRouteError(err, "orders_list_error", session?.ok ? session.auth : undefined);
  }
}

export async function POST(request: NextRequest) {
  let session: Awaited<ReturnType<typeof requireZeptoSession>> | undefined;
  try {
    session = await requireZeptoSession();
    if (!session.ok) return session.response;

    const body = (await request.json().catch(() => null)) as {
      confirmed?: unknown;
      idempotencyKey?: unknown;
      expectedTotalPaise?: unknown;
      paymentMethod?: unknown;
      deliveryAddressId?: unknown;
      notes?: unknown;
    } | null;

    if (!body || body.confirmed !== true) {
      throw new ZeptoIntegrationError(
        "ORDER_CONFIRMATION_REQUIRED",
        "Explicit customer confirmation (confirmed: true) is required before placing a Zepto order.",
        400,
      );
    }

    if (typeof body.idempotencyKey !== "string" || body.idempotencyKey.trim().length < 8) {
      throw new ZeptoIntegrationError(
        "ORDER_FAILED",
        "A unique idempotencyKey (min 8 chars) is required to prevent duplicate orders.",
        400,
      );
    }

    if (typeof body.expectedTotalPaise !== "number" || !Number.isSafeInteger(body.expectedTotalPaise) || body.expectedTotalPaise < 0) {
      throw new ZeptoIntegrationError(
        "ORDER_FAILED",
        "expectedTotalPaise must be a non-negative integer reflecting the reviewed cart total.",
        400,
      );
    }

    const paymentMethod =
      typeof body.paymentMethod === "string" && ALLOWED_METHODS.includes(body.paymentMethod as RetailerPaymentMethod)
        ? (body.paymentMethod as RetailerPaymentMethod)
        : "upi";

    const idempotencyKey = body.idempotencyKey.trim();

    // Prevent duplicate order submissions
    const existing = await findOrderByIdempotencyKey(
      session.auth.supabase,
      session.auth.user.id,
      idempotencyKey,
    );
    if (existing) {
      return noStoreJson(
        {
          error: {
            code: "DUPLICATE_ORDER",
            message: "This order confirmation has already been submitted.",
            details: { existingOrder: existing },
          },
        },
        409,
      );
    }

    const orderReq = {
      confirmed: true,
      idempotencyKey,
      expectedTotalPaise: body.expectedTotalPaise,
      paymentMethod,
      deliveryAddressId: typeof body.deliveryAddressId === "string" ? body.deliveryAddressId.trim() : undefined,
      notes: typeof body.notes === "string" ? body.notes.trim().slice(0, 200) : undefined,
    };

    const placed = await session.adapter.placeOrder(session.ctx, orderReq);
    const saved = await recordZeptoOrder(session.auth.supabase, session.auth.user.id, orderReq, placed);
    await logZeptoEvent(
      session.auth.supabase,
      session.auth.user.id,
      "order_placed",
      null,
      `order=${saved.externalOrderId || saved.orderId} status=${saved.status}`,
    );

    return noStoreJson({ order: saved }, 201);
  } catch (err) {
    return handleZeptoRouteError(err, "order_place_error", session?.ok ? session.auth : undefined);
  }
}
