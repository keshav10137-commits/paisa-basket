import type { NextRequest } from "next/server";
import { ZeptoIntegrationError } from "../../../../../lib/retailers/zepto/errors";
import { saveZeptoCartSnapshot } from "../../../../../lib/retailers/zepto/store";
import { handleZeptoRouteError, noStoreJson, requireZeptoSession } from "../_helpers";

export const dynamic = "force-dynamic";

export async function GET() {
  let session: Awaited<ReturnType<typeof requireZeptoSession>> | undefined;
  try {
    session = await requireZeptoSession();
    if (!session.ok) return session.response;

    const cart = await session.adapter.getCart(session.ctx);
    await saveZeptoCartSnapshot(session.auth.supabase, session.auth.user.id, cart);
    return noStoreJson({ cart });
  } catch (err) {
    return handleZeptoRouteError(err, "cart_get_error", session?.ok ? session.auth : undefined);
  }
}

export async function POST(request: NextRequest) {
  let session: Awaited<ReturnType<typeof requireZeptoSession>> | undefined;
  try {
    session = await requireZeptoSession();
    if (!session.ok) return session.response;

    const body = (await request.json().catch(() => null)) as {
      retailerProductId?: unknown;
      quantity?: unknown;
    } | null;

    if (!body || typeof body.retailerProductId !== "string" || !body.retailerProductId.trim()) {
      throw new ZeptoIntegrationError("CART_ERROR", "retailerProductId is required.", 400);
    }
    const quantity = typeof body.quantity === "number" ? body.quantity : 1;
    const cart = await session.adapter.addToCart(session.ctx, body.retailerProductId.trim(), quantity);
    await saveZeptoCartSnapshot(session.auth.supabase, session.auth.user.id, cart);
    return noStoreJson({ cart });
  } catch (err) {
    return handleZeptoRouteError(err, "cart_add_error", session?.ok ? session.auth : undefined);
  }
}

export async function PATCH(request: NextRequest) {
  let session: Awaited<ReturnType<typeof requireZeptoSession>> | undefined;
  try {
    session = await requireZeptoSession();
    if (!session.ok) return session.response;

    const body = (await request.json().catch(() => null)) as {
      retailerProductId?: unknown;
      quantity?: unknown;
    } | null;

    if (!body || typeof body.retailerProductId !== "string" || !body.retailerProductId.trim()) {
      throw new ZeptoIntegrationError("CART_ERROR", "retailerProductId is required.", 400);
    }
    if (typeof body.quantity !== "number" || !Number.isInteger(body.quantity)) {
      throw new ZeptoIntegrationError("CART_ERROR", "Integer quantity is required.", 400);
    }

    const cart = await session.adapter.updateCartItem(session.ctx, body.retailerProductId.trim(), body.quantity);
    await saveZeptoCartSnapshot(session.auth.supabase, session.auth.user.id, cart);
    return noStoreJson({ cart });
  } catch (err) {
    return handleZeptoRouteError(err, "cart_update_error", session?.ok ? session.auth : undefined);
  }
}

export async function DELETE(request: NextRequest) {
  let session: Awaited<ReturnType<typeof requireZeptoSession>> | undefined;
  try {
    session = await requireZeptoSession();
    if (!session.ok) return session.response;

    const queryId = request.nextUrl.searchParams.get("retailerProductId")?.trim();
    const body = queryId ? null : ((await request.json().catch(() => null)) as { retailerProductId?: unknown } | null);
    const productId = queryId || (typeof body?.retailerProductId === "string" ? body.retailerProductId.trim() : "");
    if (!productId) {
      throw new ZeptoIntegrationError("CART_ERROR", "retailerProductId is required to remove an item.", 400);
    }

    const cart = await session.adapter.removeFromCart(session.ctx, productId);
    await saveZeptoCartSnapshot(session.auth.supabase, session.auth.user.id, cart);
    return noStoreJson({ cart });
  } catch (err) {
    return handleZeptoRouteError(err, "cart_remove_error", session?.ok ? session.auth : undefined);
  }
}
