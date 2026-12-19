import { ZeptoIntegrationError } from "./errors";
import { describeNetworkError, fetchWithRetry } from "./network";

export const ZEPTO_MCP_ENDPOINT = process.env.ZEPTO_MCP_ENDPOINT?.trim() || "https://mcp.zepto.co.in/mcp";
export const ZEPTO_MCP_RESOURCE = "https://mcp.zepto.co.in";
export const ZEPTO_RESOURCE_METADATA_URL = "https://mcp.zepto.co.in/.well-known/oauth-protected-resource";

/**
 * Official redirect URIs documented in https://github.com/zeptonow/mcp/blob/main/README.md.
 * Deployed web app callback URLs require Zepto allowlisting unless registered via Zepto.
 */
export const ZEPTO_DOCUMENTED_ALLOWED_REDIRECT_URIS = [
  "http://localhost",
  "http://localhost/callback",
  "http://127.0.0.1",
  "http://127.0.0.1/callback",
  "https://claude.ai/api/mcp/auth_callback",
  "https://insiders.vscode.dev/redirect",
  "https://oauth.pstmn.io/v1/callback",
  "https://vscode.dev/redirect",
  "claude://claude.ai/settings/connectors",
] as const;

export const ZEPTO_DEFAULT_SCOPES = [
  "tools:read",
  "tools:write",
  "dev.ucp.shopping.catalog.search:read",
  "dev.ucp.shopping.catalog.lookup:read",
  "dev.ucp.common.location.search:read",
  "dev.ucp.common.location.lookup:read",
  "dev.ucp.shopping.cart:manage",
  "dev.ucp.shopping.checkout:manage",
  "dev.ucp.shopping.order:manage",
] as const;

export interface ZeptoOAuthMetadata {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint?: string;
  revocation_endpoint?: string;
  scopes_supported?: string[];
  code_challenge_methods_supported?: string[];
}

export interface ZeptoTokenResponse {
  access_token: string;
  refresh_token?: string;
  token_type?: string;
  expires_in?: number;
  scope?: string;
}

const DEFAULT_AUTH_METADATA: ZeptoOAuthMetadata = {
  issuer: "https://auth.zepto.co.in",
  authorization_endpoint: "https://auth.zepto.co.in/authorize",
  token_endpoint: "https://auth.zepto.co.in/token",
  registration_endpoint: "https://auth.zepto.co.in/register",
  revocation_endpoint: "https://auth.zepto.co.in/revoke",
  scopes_supported: [...ZEPTO_DEFAULT_SCOPES],
  code_challenge_methods_supported: ["S256"],
};

let cachedMetadata: { data: ZeptoOAuthMetadata; fetchedAt: number } | null = null;
const METADATA_TTL_MS = 5 * 60 * 1000;

export function resolveRedirectUri(origin?: string): string {
  const configured = process.env.ZEPTO_OAUTH_REDIRECT_URI?.trim();
  if (configured) return configured;
  if (origin) return `${origin.replace(/\/$/, "")}/api/retailers/zepto/callback`;
  return "http://localhost:3000/api/retailers/zepto/callback";
}

export function isRedirectUriDocumented(redirectUri: string): boolean {
  if (process.env.ZEPTO_OAUTH_ALLOWLIST_CONFIRMED === "true") return true;
  return (ZEPTO_DOCUMENTED_ALLOWED_REDIRECT_URIS as readonly string[]).includes(redirectUri);
}

export function getAllowlistNotice(redirectUri: string): string {
  if (isRedirectUriDocumented(redirectUri)) {
    return `Redirect URI (${redirectUri}) is configured for Zepto OAuth.`;
  }
  return `Callback URI "${redirectUri}" is not in Zepto MCP's public README allowlist (which lists http://localhost/callback, http://127.0.0.1/callback, and AI client callbacks). Zepto allowlisting or a pre-registered ZEPTO_OAUTH_CLIENT_ID may be required before production login succeeds.`;
}

export async function discoverZeptoOAuthMetadata(): Promise<ZeptoOAuthMetadata> {
  if (cachedMetadata && Date.now() - cachedMetadata.fetchedAt < METADATA_TTL_MS) {
    return cachedMetadata.data;
  }

  try {
    const prRes = await fetch(ZEPTO_RESOURCE_METADATA_URL, {
      signal: AbortSignal.timeout(8000),
      headers: { Accept: "application/json" },
    });
    if (prRes.ok) {
      const prJson = (await prRes.json()) as {
        authorization_servers?: string[];
        scopes_supported?: string[];
      };
      const authBase = prJson.authorization_servers?.[0]?.replace(/\/$/, "") || "https://auth.zepto.co.in";
      const asRes = await fetch(`${authBase}/.well-known/oauth-authorization-server`, {
        signal: AbortSignal.timeout(8000),
        headers: { Accept: "application/json" },
      });
      if (asRes.ok) {
        const asJson = (await asRes.json()) as ZeptoOAuthMetadata;
        const merged: ZeptoOAuthMetadata = {
          ...DEFAULT_AUTH_METADATA,
          ...asJson,
          scopes_supported: asJson.scopes_supported ?? prJson.scopes_supported ?? DEFAULT_AUTH_METADATA.scopes_supported,
        };
        cachedMetadata = { data: merged, fetchedAt: Date.now() };
        return merged;
      }
    }
  } catch {
    // Fall back to the verified live discovery metadata if discovery fetch momentarily fails.
  }

  return DEFAULT_AUTH_METADATA;
}

export async function resolveOrRegisterClientId(
  redirectUri: string,
  metadata: ZeptoOAuthMetadata,
): Promise<{ clientId: string; clientSecret?: string }> {
  const configuredId = process.env.ZEPTO_OAUTH_CLIENT_ID?.trim();
  const configuredSecret = process.env.ZEPTO_OAUTH_CLIENT_SECRET?.trim();
  if (configuredId) {
    return { clientId: configuredId, clientSecret: configuredSecret };
  }

  if (!metadata.registration_endpoint) {
    throw new ZeptoIntegrationError(
      "CONFIG_ERROR",
      "ZEPTO_OAUTH_CLIENT_ID is not set and Zepto authorization metadata did not advertise a registration endpoint.",
      503,
    );
  }

  let res: Response;
  try {
    res = await fetchWithRetry(
      metadata.registration_endpoint,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          client_name: "PaisaBasket Grocery Comparison",
          redirect_uris: [redirectUri],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
        }),
      },
      { timeoutMs: 10000, idempotent: true, maxRetries: 1 },
    );
  } catch (err) {
    throw new ZeptoIntegrationError(
      "UPSTREAM_ERROR",
      `Failed to contact Zepto OAuth registration endpoint: ${describeNetworkError(err)}`,
      502,
    );
  }

  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // keep empty
  }

  if (!res.ok || typeof json.client_id !== "string") {
    const desc = String(json.error_description || json.error || text || `HTTP ${res.status}`);
    if (desc.toLowerCase().includes("redirect") || res.status === 400 || res.status === 403) {
      throw new ZeptoIntegrationError(
        "REDIRECT_URI_NOT_ALLOWLISTED",
        `Zepto rejected client registration for redirect URI "${redirectUri}": ${desc}. Request Zepto to whitelist this callback URL or configure an approved ZEPTO_OAUTH_CLIENT_ID.`,
        400,
        { redirectUri, upstreamError: desc },
      );
    }
    throw new ZeptoIntegrationError("AUTH_FAILED", `Zepto OAuth registration failed: ${desc}`, 502);
  }

  return {
    clientId: json.client_id,
    clientSecret: typeof json.client_secret === "string" ? json.client_secret : undefined,
  };
}

export function buildZeptoAuthorizationUrl(params: {
  metadata: ZeptoOAuthMetadata;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  scopes?: string[];
}): string {
  const scopes = params.scopes?.length
    ? params.scopes
    : params.metadata.scopes_supported?.length
      ? params.metadata.scopes_supported
      : [...ZEPTO_DEFAULT_SCOPES];

  const query = new URLSearchParams({
    response_type: "code",
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    state: params.state,
    code_challenge: params.codeChallenge,
    code_challenge_method: "S256",
    scope: scopes.join(" "),
    resource: ZEPTO_MCP_RESOURCE,
  });

  return `${params.metadata.authorization_endpoint}?${query.toString()}`;
}

export async function exchangeZeptoCode(params: {
  metadata: ZeptoOAuthMetadata;
  clientId: string;
  clientSecret?: string;
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<ZeptoTokenResponse> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: params.clientId,
    code: params.code,
    code_verifier: params.codeVerifier,
    redirect_uri: params.redirectUri,
    resource: ZEPTO_MCP_RESOURCE,
  });
  if (params.clientSecret) {
    body.set("client_secret", params.clientSecret);
  }

  let res: Response;
  try {
    res = await fetchWithRetry(
      params.metadata.token_endpoint,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: body.toString(),
      },
      { timeoutMs: 12000, idempotent: false, maxRetries: 1 },
    );
  } catch (err) {
    throw new ZeptoIntegrationError(
      "TIMEOUT",
      `Zepto token exchange timed out or failed: ${describeNetworkError(err)}`,
      504,
    );
  }

  const data = (await res.json().catch(() => ({}))) as Partial<ZeptoTokenResponse> & {
    error?: string;
    error_description?: string;
  };

  if (!res.ok || !data.access_token) {
    throw new ZeptoIntegrationError(
      "AUTH_FAILED",
      data.error_description || data.error || `Zepto token exchange failed with HTTP ${res.status}.`,
      res.status === 401 ? 401 : 400,
    );
  }

  return data as ZeptoTokenResponse;
}

export async function refreshZeptoToken(params: {
  metadata: ZeptoOAuthMetadata;
  clientId: string;
  refreshToken: string;
}): Promise<ZeptoTokenResponse> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: params.clientId,
    refresh_token: params.refreshToken,
    resource: ZEPTO_MCP_RESOURCE,
  });
  const secret = process.env.ZEPTO_OAUTH_CLIENT_SECRET?.trim();
  if (secret) body.set("client_secret", secret);

  let res: Response;
  try {
    res = await fetchWithRetry(
      params.metadata.token_endpoint,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: body.toString(),
      },
      { timeoutMs: 12000, idempotent: true, maxRetries: 1 },
    );
  } catch (err) {
    throw new ZeptoIntegrationError(
      "TIMEOUT",
      `Zepto token refresh failed: ${describeNetworkError(err)}`,
      504,
    );
  }

  const data = (await res.json().catch(() => ({}))) as Partial<ZeptoTokenResponse> & {
    error?: string;
    error_description?: string;
  };

  if (!res.ok || !data.access_token) {
    throw new ZeptoIntegrationError(
      "AUTH_EXPIRED",
      data.error_description || data.error || "Zepto session expired. Please reconnect your Zepto account.",
      401,
    );
  }

  return data as ZeptoTokenResponse;
}

export async function revokeZeptoToken(params: {
  metadata: ZeptoOAuthMetadata;
  clientId?: string | null;
  token: string;
}): Promise<void> {
  if (!params.metadata.revocation_endpoint) return;
  const body = new URLSearchParams({ token: params.token });
  if (params.clientId) body.set("client_id", params.clientId);

  try {
    await fetch(params.metadata.revocation_endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(6000),
    });
  } catch {
    // Best-effort remote revocation; local encrypted credentials are always deleted.
  }
}
