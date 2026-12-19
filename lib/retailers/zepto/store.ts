import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  NormalizedRetailerProduct,
  RetailerAdapterContext,
  RetailerCart,
  RetailerConnectionSummary,
  RetailerOrder,
  RetailerOrderRequest,
  RetailerToolDescriptor,
} from "../types";
import { decryptSecret, encryptSecret } from "./crypto";
import { ZeptoIntegrationError } from "./errors";
import { getAllowlistNotice, resolveRedirectUri } from "./oauth";

export interface StoredConnectionRecord {
  id: string;
  userId: string;
  status: "disconnected" | "connected" | "expired" | "error";
  externalAccountRef: string | null;
  oauthClientId: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  tokenExpiresAt: string | null;
  scopes: string[];
  discoveredTools: RetailerToolDescriptor[];
  lastError: string | null;
  updatedAt: string | null;
}

export async function logZeptoEvent(
  supabase: SupabaseClient,
  userId: string,
  eventType: string,
  errorCode?: string | null,
  detail?: string | null,
): Promise<void> {
  try {
    await supabase.from("retailer_integration_events").insert({
      user_id: userId,
      retailer: "zepto",
      event_type: eventType,
      error_code: errorCode ?? null,
      detail: detail ? detail.slice(0, 400) : null,
    });
  } catch {
    // Audit logging is non-blocking and never exposes tokens.
  }
}

export async function getZeptoConnection(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ connection: StoredConnectionRecord | null; migrationApplied: boolean }> {
  const { data, error } = await supabase
    .from("retailer_connections")
    .select(
      "id,user_id,status,external_account_ref,oauth_client_id,encrypted_access_token,encrypted_refresh_token,token_expires_at,scopes,discovered_tools,last_error,updated_at",
    )
    .eq("user_id", userId)
    .eq("retailer", "zepto")
    .maybeSingle();

  if (error) {
    if (error.code === "PGRST205" || error.message.includes("retailer_connections")) {
      return { connection: null, migrationApplied: false };
    }
    throw new ZeptoIntegrationError("UPSTREAM_ERROR", "Could not read Zepto connection record.", 500);
  }

  if (!data) {
    return { connection: null, migrationApplied: true };
  }

  let accessToken: string | null = null;
  let refreshToken: string | null = null;
  let decryptError: string | null = null;

  if (data.encrypted_access_token) {
    try {
      accessToken = decryptSecret(data.encrypted_access_token);
    } catch (err) {
      decryptError = err instanceof Error ? err.message : "Stored token could not be decrypted.";
    }
  }
  if (data.encrypted_refresh_token) {
    try {
      refreshToken = decryptSecret(data.encrypted_refresh_token);
    } catch {
      refreshToken = null;
    }
  }

  return {
    migrationApplied: true,
    connection: {
      id: data.id,
      userId: data.user_id,
      status: decryptError ? "expired" : data.status,
      externalAccountRef: data.external_account_ref,
      oauthClientId: data.oauth_client_id,
      accessToken,
      refreshToken,
      tokenExpiresAt: data.token_expires_at,
      scopes: Array.isArray(data.scopes) ? data.scopes : [],
      discoveredTools: Array.isArray(data.discovered_tools)
        ? (data.discovered_tools as RetailerToolDescriptor[])
        : [],
      lastError: decryptError ?? data.last_error,
      updatedAt: data.updated_at,
    },
  };
}

export function buildConnectionSummary(
  connection: StoredConnectionRecord | null,
  origin?: string,
): RetailerConnectionSummary {
  const redirectUri = resolveRedirectUri(origin);
  const expired =
    connection?.tokenExpiresAt != null &&
    Number.isFinite(Date.parse(connection.tokenExpiresAt)) &&
    Date.parse(connection.tokenExpiresAt) < Date.now() &&
    !connection.refreshToken;

  const status: RetailerConnectionSummary["status"] = !connection
    ? "disconnected"
    : expired
      ? "expired"
      : connection.status;

  return {
    retailer: "zepto",
    connected: status === "connected" && Boolean(connection?.accessToken),
    status,
    externalAccountRef: connection?.externalAccountRef ?? null,
    scopes: connection?.scopes ?? [],
    discoveredTools: connection?.discoveredTools ?? [],
    tokenExpiresAt: connection?.tokenExpiresAt ?? null,
    lastError: connection?.lastError ?? null,
    updatedAt: connection?.updatedAt ?? null,
    allowlistNotice: getAllowlistNotice(redirectUri),
  };
}

export async function saveOAuthState(
  supabase: SupabaseClient,
  params: {
    state: string;
    userId: string;
    codeVerifier: string;
    oauthClientId: string;
    oauthClientSecret?: string;
    redirectUri: string;
    nextPath: string;
  },
): Promise<void> {
  const { error } = await supabase.from("retailer_oauth_states").insert({
    state: params.state,
    user_id: params.userId,
    retailer: "zepto",
    code_verifier_encrypted: encryptSecret(params.codeVerifier),
    oauth_client_id: params.oauthClientId,
    oauth_client_secret_encrypted: params.oauthClientSecret ? encryptSecret(params.oauthClientSecret) : null,
    redirect_uri: params.redirectUri,
    next_path: params.nextPath,
    expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  });

  if (error) {
    if (error.code === "PGRST205" || error.message.includes("retailer_oauth_states")) {
      throw new ZeptoIntegrationError(
        "CONFIG_ERROR",
        "Zepto database migration (20261213000000_zepto_mcp_integration.sql) has not been applied to Supabase yet.",
        503,
      );
    }
    throw new ZeptoIntegrationError("UPSTREAM_ERROR", "Could not persist Zepto OAuth state.", 500);
  }
}

export async function consumeOAuthState(
  supabase: SupabaseClient,
  userId: string,
  state: string,
): Promise<{
  codeVerifier: string;
  oauthClientId: string;
  oauthClientSecret?: string;
  redirectUri: string;
  nextPath: string;
}> {
  const { data, error } = await supabase
    .from("retailer_oauth_states")
    .select("*")
    .eq("state", state)
    .eq("user_id", userId)
    .eq("retailer", "zepto")
    .maybeSingle();

  if (error || !data) {
    throw new ZeptoIntegrationError(
      "AUTH_FAILED",
      "Invalid or expired Zepto OAuth state. Please click Connect Zepto again.",
      400,
    );
  }

  await supabase.from("retailer_oauth_states").delete().eq("state", state).eq("user_id", userId);

  if (Date.parse(data.expires_at) < Date.now()) {
    throw new ZeptoIntegrationError(
      "AUTH_EXPIRED",
      "Zepto sign-in session expired before completion. Please try connecting again.",
      400,
    );
  }

  return {
    codeVerifier: decryptSecret(data.code_verifier_encrypted),
    oauthClientId: data.oauth_client_id,
    oauthClientSecret: data.oauth_client_secret_encrypted
      ? decryptSecret(data.oauth_client_secret_encrypted)
      : undefined,
    redirectUri: data.redirect_uri,
    nextPath: data.next_path || "/zepto",
  };
}

export async function upsertZeptoConnection(
  supabase: SupabaseClient,
  params: {
    userId: string;
    status: "connected" | "disconnected" | "expired" | "error";
    oauthClientId?: string | null;
    accessToken?: string | null;
    refreshToken?: string | null;
    tokenExpiresAt?: string | null;
    scopes?: string[];
    discoveredTools?: RetailerToolDescriptor[];
    externalAccountRef?: string | null;
    lastError?: string | null;
  },
): Promise<void> {
  const payload: Record<string, unknown> = {
    user_id: params.userId,
    retailer: "zepto",
    status: params.status,
    updated_at: new Date().toISOString(),
  };

  if (params.oauthClientId !== undefined) payload.oauth_client_id = params.oauthClientId;
  if (params.accessToken !== undefined) {
    payload.encrypted_access_token = params.accessToken ? encryptSecret(params.accessToken) : null;
  }
  if (params.refreshToken !== undefined) {
    payload.encrypted_refresh_token = params.refreshToken ? encryptSecret(params.refreshToken) : null;
  }
  if (params.tokenExpiresAt !== undefined) payload.token_expires_at = params.tokenExpiresAt;
  if (params.scopes !== undefined) payload.scopes = params.scopes;
  if (params.discoveredTools !== undefined) payload.discovered_tools = params.discoveredTools;
  if (params.externalAccountRef !== undefined) payload.external_account_ref = params.externalAccountRef;
  if (params.lastError !== undefined) payload.last_error = params.lastError;
  if (params.status === "connected") payload.connected_at = new Date().toISOString();

  const { error } = await supabase
    .from("retailer_connections")
    .upsert(payload, { onConflict: "user_id,retailer" });

  if (error) {
    throw new ZeptoIntegrationError("UPSTREAM_ERROR", "Could not save Zepto connection state.", 500);
  }
}

export async function buildZeptoAdapterContext(
  supabase: SupabaseClient,
  userId: string,
): Promise<RetailerAdapterContext> {
  const { connection, migrationApplied } = await getZeptoConnection(supabase, userId);
  if (!migrationApplied) {
    throw new ZeptoIntegrationError(
      "CONFIG_ERROR",
      "Zepto database migration has not been applied to Supabase yet.",
      503,
    );
  }
  if (!connection || connection.status === "disconnected" || !connection.accessToken) {
    throw new ZeptoIntegrationError(
      "AUTH_REQUIRED",
      "Connect your Zepto account first to access live Zepto products, cart, and checkout.",
      401,
    );
  }

  return {
    userId,
    accessToken: connection.accessToken,
    refreshToken: connection.refreshToken,
    discoveredTools: connection.discoveredTools,
    onToolsDiscovered: async (tools) => {
      await upsertZeptoConnection(supabase, {
        userId,
        status: "connected",
        discoveredTools: tools,
      }).catch(() => null);
    },
    onTokenRefreshed: async (tokens) => {
      await upsertZeptoConnection(supabase, {
        userId,
        status: "connected",
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken ?? connection.refreshToken,
        tokenExpiresAt: tokens.expiresAt,
        lastError: null,
      }).catch(() => null);
    },
  };
}

export async function recordZeptoSearch(
  supabase: SupabaseClient,
  params: {
    userId: string;
    query: string;
    category?: string;
    locationLabel?: string;
    products: NormalizedRetailerProduct[];
  },
): Promise<void> {
  try {
    await supabase.from("retailer_product_searches").insert({
      user_id: params.userId,
      retailer: "zepto",
      query: params.query.slice(0, 200),
      category: params.category ?? null,
      location_label: params.locationLabel ?? null,
      result_count: params.products.length,
      status: "ok",
    });

    if (params.products.length > 0) {
      await supabase.from("retailer_product_mappings").upsert(
        params.products.slice(0, 25).map((p) => ({
          retailer: "zepto",
          retailer_product_id: p.retailerProductId,
          product_name: p.productName,
          brand: p.brand,
          quantity: Math.max(1, p.quantity),
          unit: p.unit,
          last_price_paise: Math.max(0, p.totalPricePaise),
          available: p.available,
          last_verified_at: p.lastVerifiedAt,
        })),
        { onConflict: "retailer,retailer_product_id" },
      );
    }
  } catch {
    // Non-blocking audit/cache write.
  }
}

export async function saveZeptoCartSnapshot(
  supabase: SupabaseClient,
  userId: string,
  cart: RetailerCart,
): Promise<void> {
  try {
    await supabase.from("retailer_carts").upsert(
      {
        user_id: userId,
        retailer: "zepto",
        external_cart_id: cart.externalCartId,
        cart_snapshot: cart,
        total_paise: Math.max(0, cart.totalPayablePaise),
        synced_at: cart.syncedAt,
      },
      { onConflict: "user_id,retailer" },
    );
  } catch {
    // Non-blocking snapshot persistence.
  }
}

export async function findOrderByIdempotencyKey(
  supabase: SupabaseClient,
  userId: string,
  idempotencyKey: string,
): Promise<RetailerOrder | null> {
  const { data } = await supabase
    .from("retailer_orders")
    .select("*")
    .eq("user_id", userId)
    .eq("retailer", "zepto")
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();

  if (!data) return null;
  return {
    orderId: data.id,
    externalOrderId: data.external_order_id,
    retailer: "zepto",
    status: data.status,
    totalPaise: data.confirmed_total_paise,
    paymentMethod: data.payment_method,
    paymentActionUrl: data.payment_action_url,
    items: Array.isArray(data.items) ? data.items : [],
    placedAt: data.created_at,
    statusUpdatedAt: data.updated_at,
    warnings: ["Order already submitted for this confirmation key (duplicate submission prevented)."],
  };
}

export async function recordZeptoOrder(
  supabase: SupabaseClient,
  userId: string,
  req: RetailerOrderRequest,
  order: RetailerOrder,
): Promise<RetailerOrder> {
  const { data, error } = await supabase
    .from("retailer_orders")
    .insert({
      user_id: userId,
      retailer: "zepto",
      idempotency_key: req.idempotencyKey,
      external_order_id: order.externalOrderId,
      status: order.status,
      payment_method: req.paymentMethod,
      payment_action_url: order.paymentActionUrl ?? null,
      expected_total_paise: req.expectedTotalPaise,
      confirmed_total_paise: order.totalPaise,
      items: order.items,
      confirmed_by_user_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (!error && data) {
    await supabase.from("retailer_order_status_history").insert({
      order_id: data.id,
      user_id: userId,
      status: order.status,
      note: order.paymentActionUrl ? "Awaiting external Zepto payment" : "Submitted via Zepto MCP",
    });
    return { ...order, orderId: data.id };
  }
  return order;
}

export async function listStoredZeptoOrders(
  supabase: SupabaseClient,
  userId: string,
): Promise<RetailerOrder[]> {
  const { data, error } = await supabase
    .from("retailer_orders")
    .select("*")
    .eq("user_id", userId)
    .eq("retailer", "zepto")
    .order("created_at", { ascending: false })
    .limit(25);

  if (error || !data) return [];
  return data.map((row) => ({
    orderId: row.id,
    externalOrderId: row.external_order_id,
    retailer: "zepto",
    status: row.status,
    totalPaise: row.confirmed_total_paise,
    paymentMethod: row.payment_method,
    paymentActionUrl: row.payment_action_url,
    items: Array.isArray(row.items) ? row.items : [],
    placedAt: row.created_at,
    statusUpdatedAt: row.updated_at,
    warnings: [],
  }));
}
