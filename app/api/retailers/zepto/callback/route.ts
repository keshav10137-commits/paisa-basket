import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { authenticatedClient } from "../../../../../lib/supabase/auth";
import { getRetailerAdapter } from "../../../../../lib/retailers/registry";
import { isZeptoError, ZeptoIntegrationError } from "../../../../../lib/retailers/zepto/errors";
import { discoverZeptoOAuthMetadata, exchangeZeptoCode } from "../../../../../lib/retailers/zepto/oauth";
import {
  consumeOAuthState,
  logZeptoEvent,
  upsertZeptoConnection,
} from "../../../../../lib/retailers/zepto/store";
import { authGuardError, handleZeptoRouteError, noStoreJson } from "../_helpers";

export const dynamic = "force-dynamic";

async function completeZeptoOAuthExchange(
  supabase: SupabaseClient,
  userId: string,
  code: string,
  state: string,
) {
  const savedState = await consumeOAuthState(supabase, userId, state);
  const metadata = await discoverZeptoOAuthMetadata();
  const tokens = await exchangeZeptoCode({
    metadata,
    clientId: savedState.oauthClientId,
    clientSecret: savedState.oauthClientSecret,
    code,
    codeVerifier: savedState.codeVerifier,
    redirectUri: savedState.redirectUri,
  });

  const expiresAt = tokens.expires_in
    ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
    : null;
  const scopes = tokens.scope ? tokens.scope.split(/\s+/).filter(Boolean) : [];

  const adapter = getRetailerAdapter("zepto");
  let discoveredTools = [] as Awaited<ReturnType<typeof adapter.discoverCapabilities>>;
  try {
    discoveredTools = await adapter.discoverCapabilities({
      userId,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token ?? null,
    });
  } catch (discErr) {
    await logZeptoEvent(
      supabase,
      userId,
      "mcp_tool_discovery_warning",
      isZeptoError(discErr) ? discErr.code : "DISCOVERY_WARNING",
      discErr instanceof Error ? discErr.message : "Could not list tools on callback",
    );
  }

  await upsertZeptoConnection(supabase, {
    userId,
    status: "connected",
    oauthClientId: savedState.oauthClientId,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? null,
    tokenExpiresAt: expiresAt,
    scopes,
    discoveredTools,
    externalAccountRef: "zepto-oauth-user",
    lastError: null,
  });

  await logZeptoEvent(
    supabase,
    userId,
    "oauth_connected",
    null,
    `tools=${discoveredTools.length}`,
  );

  return {
    nextPath: savedState.nextPath.startsWith("/") ? savedState.nextPath : "/zepto",
    toolsCount: discoveredTools.length,
  };
}

export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const auth = await authenticatedClient();
  if (auth.status !== "ok") {
    return NextResponse.redirect(new URL("/login?next=/zepto", origin));
  }

  const errorParam = request.nextUrl.searchParams.get("error");
  const errorDesc = request.nextUrl.searchParams.get("error_description");
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");

  if (errorParam) {
    const message = errorDesc || errorParam;
    await logZeptoEvent(auth.supabase, auth.user.id, "oauth_callback_error", "AUTH_FAILED", message);
    return NextResponse.redirect(new URL(`/zepto?zepto_error=${encodeURIComponent(message)}`, origin));
  }

  if (!code || !state) {
    return NextResponse.redirect(
      new URL(`/zepto?zepto_error=${encodeURIComponent("Missing OAuth code or state from Zepto.")}`, origin),
    );
  }

  try {
    const result = await completeZeptoOAuthExchange(auth.supabase, auth.user.id, code, state);
    const dest = new URL(result.nextPath, origin);
    dest.searchParams.set("zepto", "connected");
    return NextResponse.redirect(dest);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Zepto authorization failed.";
    await logZeptoEvent(
      auth.supabase,
      auth.user.id,
      "oauth_callback_failed",
      isZeptoError(err) ? err.code : "AUTH_FAILED",
      message,
    );
    return NextResponse.redirect(new URL(`/zepto?zepto_error=${encodeURIComponent(message)}`, origin));
  }
}

export async function POST(request: NextRequest) {
  const auth = await authenticatedClient();
  if (auth.status !== "ok") {
    return authGuardError(auth.status);
  }

  try {
    const body = (await request.json().catch(() => null)) as {
      callbackUrl?: unknown;
      code?: unknown;
      state?: unknown;
    } | null;

    let code = typeof body?.code === "string" ? body.code.trim() : "";
    let state = typeof body?.state === "string" ? body.state.trim() : "";

    if (typeof body?.callbackUrl === "string" && body.callbackUrl.trim()) {
      const rawCallback = body.callbackUrl.trim().replace(/^["']|["']$/g, "");
      const withScheme = /^https?:\/\//i.test(rawCallback)
        ? rawCallback
        : `http://${rawCallback.replace(/^\/+/, "")}`;
      let parsed: URL;
      try {
        parsed = new URL(withScheme);
      } catch {
        throw new ZeptoIntegrationError(
          "AUTH_FAILED",
          "Paste the complete callback URL starting with http://localhost/callback?code=...&state=...",
          400,
        );
      }
      const errParam = parsed.searchParams.get("error");
      const errDesc = parsed.searchParams.get("error_description");
      if (errParam) {
        throw new ZeptoIntegrationError("AUTH_FAILED", errDesc || errParam, 400);
      }
      code = parsed.searchParams.get("code")?.trim() ?? code;
      state = parsed.searchParams.get("state")?.trim() ?? state;
    }

    if (!code || !state) {
      throw new ZeptoIntegrationError(
        "AUTH_FAILED",
        "Missing authorization code or state in the callback URL.",
        400,
      );
    }

    const result = await completeZeptoOAuthExchange(auth.supabase, auth.user.id, code, state);
    return noStoreJson({ connected: true, nextPath: result.nextPath, toolsCount: result.toolsCount });
  } catch (err) {
    return handleZeptoRouteError(err, "oauth_callback_failed", auth);
  }
}
