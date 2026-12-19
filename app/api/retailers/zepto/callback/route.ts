import { NextResponse, type NextRequest } from "next/server";
import { authenticatedClient } from "../../../../../lib/supabase/auth";
import { getRetailerAdapter } from "../../../../../lib/retailers/registry";
import { isZeptoError } from "../../../../../lib/retailers/zepto/errors";
import { discoverZeptoOAuthMetadata, exchangeZeptoCode } from "../../../../../lib/retailers/zepto/oauth";
import {
  consumeOAuthState,
  logZeptoEvent,
  upsertZeptoConnection,
} from "../../../../../lib/retailers/zepto/store";

export const dynamic = "force-dynamic";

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
    const savedState = await consumeOAuthState(auth.supabase, auth.user.id, state);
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

    // Discover actual supported Zepto MCP tools right after authentication
    const adapter = getRetailerAdapter("zepto");
    let discoveredTools = [] as Awaited<ReturnType<typeof adapter.discoverCapabilities>>;
    try {
      discoveredTools = await adapter.discoverCapabilities({
        userId: auth.user.id,
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token ?? null,
      });
    } catch (discErr) {
      await logZeptoEvent(
        auth.supabase,
        auth.user.id,
        "mcp_tool_discovery_warning",
        isZeptoError(discErr) ? discErr.code : "DISCOVERY_WARNING",
        discErr instanceof Error ? discErr.message : "Could not list tools on callback",
      );
    }

    await upsertZeptoConnection(auth.supabase, {
      userId: auth.user.id,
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
      auth.supabase,
      auth.user.id,
      "oauth_connected",
      null,
      `tools=${discoveredTools.length}`,
    );

    const safeTarget = savedState.nextPath.startsWith("/") ? savedState.nextPath : "/zepto";
    const dest = new URL(safeTarget, origin);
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
