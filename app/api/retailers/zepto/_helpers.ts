import { NextResponse } from "next/server";
import { authenticatedClient } from "../../../../lib/supabase/auth";
import { getRetailerAdapter } from "../../../../lib/retailers/registry";
import { isZeptoError } from "../../../../lib/retailers/zepto/errors";
import {
  buildZeptoAdapterContext,
  logZeptoEvent,
  upsertZeptoConnection,
} from "../../../../lib/retailers/zepto/store";

export function noStoreJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export function authGuardError(status: "unauthorized" | "unconfigured") {
  return noStoreJson(
    {
      error: {
        code: status === "unauthorized" ? "AUTH_REQUIRED" : "CONFIG_ERROR",
        message:
          status === "unauthorized"
            ? "Sign in to PaisaBasket before connecting or using your Zepto account."
            : "Supabase is not configured.",
      },
    },
    status === "unauthorized" ? 401 : 503,
  );
}

export async function handleZeptoRouteError(
  err: unknown,
  eventType: string,
  auth?: Awaited<ReturnType<typeof authenticatedClient>>,
) {
  if (isZeptoError(err)) {
    if (auth?.status === "ok") {
      await logZeptoEvent(auth.supabase, auth.user.id, eventType, err.code, err.message);
      if (err.code === "AUTH_EXPIRED") {
        await upsertZeptoConnection(auth.supabase, {
          userId: auth.user.id,
          status: "expired",
          lastError: err.message,
        }).catch(() => null);
      }
    }
    return noStoreJson(
      {
        error: {
          code: err.code,
          message: err.message,
          details: err.details,
        },
      },
      err.status,
    );
  }

  const message = err instanceof Error ? err.message : "Unexpected Zepto integration error.";
  if (auth?.status === "ok") {
    await logZeptoEvent(auth.supabase, auth.user.id, eventType, "UPSTREAM_ERROR", message);
  }
  return noStoreJson({ error: { code: "UPSTREAM_ERROR", message } }, 500);
}

export async function requireZeptoSession() {
  const auth = await authenticatedClient();
  if (auth.status !== "ok") {
    return { ok: false as const, response: authGuardError(auth.status) };
  }
  const ctx = await buildZeptoAdapterContext(auth.supabase, auth.user.id);
  const adapter = getRetailerAdapter("zepto");
  return { ok: true as const, auth, ctx, adapter };
}
