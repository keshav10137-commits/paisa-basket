import type { NextRequest } from "next/server";
import { authenticatedClient } from "../../../../../lib/supabase/auth";
import { hasTokenEncryptionKey } from "../../../../../lib/retailers/zepto/crypto";
import { buildConnectionSummary, getZeptoConnection } from "../../../../../lib/retailers/zepto/store";
import { authGuardError, handleZeptoRouteError, noStoreJson } from "../_helpers";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await authenticatedClient();
  if (auth.status !== "ok") {
    return authGuardError(auth.status);
  }

  try {
    const { connection, migrationApplied } = await getZeptoConnection(auth.supabase, auth.user.id);
    const summary = buildConnectionSummary(connection, request.nextUrl.origin);
    return noStoreJson({
      ...summary,
      migrationApplied,
      encryptionConfigured: hasTokenEncryptionKey(),
    });
  } catch (err) {
    return handleZeptoRouteError(err, "status_check", auth);
  }
}
