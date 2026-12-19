import type { NextRequest } from "next/server";
import { authenticatedClient } from "../../../../../lib/supabase/auth";
import { generateOAuthState, generatePkcePair, hasTokenEncryptionKey } from "../../../../../lib/retailers/zepto/crypto";
import { ZeptoIntegrationError } from "../../../../../lib/retailers/zepto/errors";
import {
  buildZeptoAuthorizationUrl,
  discoverZeptoOAuthMetadata,
  getAllowlistNotice,
  isRedirectUriDocumented,
  resolveOrRegisterClientId,
  resolveRedirectUri,
} from "../../../../../lib/retailers/zepto/oauth";
import { logZeptoEvent, saveOAuthState } from "../../../../../lib/retailers/zepto/store";
import { authGuardError, handleZeptoRouteError, noStoreJson } from "../_helpers";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await authenticatedClient();
  if (auth.status !== "ok") {
    return authGuardError(auth.status);
  }

  try {
    if (!hasTokenEncryptionKey()) {
      throw new ZeptoIntegrationError(
        "CONFIG_ERROR",
        "ZEPTO_TOKEN_ENCRYPTION_KEY is missing on the server. Configure a 64-hex-char encryption key before connecting Zepto accounts.",
        503,
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      next?: string;
      mode?: string;
    };
    const nextPath = typeof body.next === "string" && body.next.startsWith("/") ? body.next : "/zepto";
    const assistedLocalhost = body.mode === "assisted_localhost";

    const redirectUri = assistedLocalhost
      ? "http://localhost/callback"
      : resolveRedirectUri(request.nextUrl.origin);
    const metadata = await discoverZeptoOAuthMetadata();
    const { clientId, clientSecret } = await resolveOrRegisterClientId(redirectUri, metadata);

    const { codeVerifier, codeChallenge } = generatePkcePair();
    const state = generateOAuthState();

    await saveOAuthState(auth.supabase, {
      state,
      userId: auth.user.id,
      codeVerifier,
      oauthClientId: clientId,
      oauthClientSecret: clientSecret,
      redirectUri,
      nextPath,
    });

    const authorizeUrl = buildZeptoAuthorizationUrl({
      metadata,
      clientId,
      redirectUri,
      state,
      codeChallenge,
    });

    await logZeptoEvent(auth.supabase, auth.user.id, "oauth_connect_started", null, `redirect=${redirectUri}`);

    return noStoreJson({
      authorizeUrl,
      redirectUri,
      assistedLocalhost,
      state,
      allowlisted: isRedirectUriDocumented(redirectUri),
      allowlistNotice: getAllowlistNotice(redirectUri),
    });
  } catch (err) {
    return handleZeptoRouteError(err, "oauth_connect_failed", auth);
  }
}
