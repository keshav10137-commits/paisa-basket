import { authenticatedClient } from "../../../../../lib/supabase/auth";
import { discoverZeptoOAuthMetadata, revokeZeptoToken } from "../../../../../lib/retailers/zepto/oauth";
import {
  getZeptoConnection,
  logZeptoEvent,
  upsertZeptoConnection,
} from "../../../../../lib/retailers/zepto/store";
import { authGuardError, handleZeptoRouteError, noStoreJson } from "../_helpers";

export const dynamic = "force-dynamic";

export async function POST() {
  const auth = await authenticatedClient();
  if (auth.status !== "ok") {
    return authGuardError(auth.status);
  }

  try {
    const { connection, migrationApplied } = await getZeptoConnection(auth.supabase, auth.user.id);
    if (connection?.accessToken) {
      const metadata = await discoverZeptoOAuthMetadata();
      await revokeZeptoToken({
        metadata,
        clientId: connection.oauthClientId,
        token: connection.refreshToken || connection.accessToken,
      });
    }

    if (migrationApplied) {
      await upsertZeptoConnection(auth.supabase, {
        userId: auth.user.id,
        status: "disconnected",
        accessToken: null,
        refreshToken: null,
        tokenExpiresAt: null,
        discoveredTools: [],
        scopes: [],
        externalAccountRef: null,
        lastError: null,
      });
      await auth.supabase
        .from("retailer_carts")
        .delete()
        .eq("user_id", auth.user.id)
        .eq("retailer", "zepto");
      await logZeptoEvent(auth.supabase, auth.user.id, "oauth_disconnected", null, null);
    }

    return noStoreJson({ disconnected: true });
  } catch (err) {
    return handleZeptoRouteError(err, "oauth_disconnect_failed", auth);
  }
}
