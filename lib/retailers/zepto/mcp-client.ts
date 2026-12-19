import type { RetailerToolDescriptor } from "../types";
import { ZeptoIntegrationError } from "./errors";
import { describeNetworkError, fetchWithRetry, isTimeoutError } from "./network";
import { ZEPTO_MCP_ENDPOINT, discoverZeptoOAuthMetadata, refreshZeptoToken } from "./oauth";

interface JsonRpcResponse {
  jsonrpc?: string;
  id?: string | number | null;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
}

export interface ZeptoMcpSessionOptions {
  endpoint?: string;
  accessToken: string;
  refreshToken?: string | null;
  clientId?: string | null;
  timeoutMs?: number;
  onTokenRefreshed?: (tokens: {
    accessToken: string;
    refreshToken?: string | null;
    expiresAt: string | null;
  }) => Promise<void> | void;
}

export interface McpToolCallResult {
  content?: Array<{ type?: string; text?: string; data?: unknown; [k: string]: unknown }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
  [k: string]: unknown;
}

function parseSsePayloads(rawText: string): JsonRpcResponse[] {
  const responses: JsonRpcResponse[] = [];
  const blocks = rawText.split(/\r?\n\r?\n/);
  for (const block of blocks) {
    const dataLines = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .filter(Boolean);
    if (!dataLines.length) continue;
    const joined = dataLines.join("\n");
    if (joined === "[DONE]") continue;
    try {
      const parsed = JSON.parse(joined) as JsonRpcResponse;
      responses.push(parsed);
    } catch {
      // Ignore non-JSON SSE heartbeats/comments.
    }
  }
  return responses;
}

export class ZeptoMcpClient {
  private readonly endpoint: string;
  private accessToken: string;
  private refreshToken: string | null;
  private readonly clientId: string | null;
  private readonly timeoutMs: number;
  private readonly onTokenRefreshed?: ZeptoMcpSessionOptions["onTokenRefreshed"];
  private sessionId: string | null = null;
  private initialized = false;
  private nextRequestId = 1;

  constructor(options: ZeptoMcpSessionOptions) {
    this.endpoint = options.endpoint || ZEPTO_MCP_ENDPOINT;
    this.accessToken = options.accessToken;
    this.refreshToken = options.refreshToken ?? null;
    this.clientId = options.clientId ?? process.env.ZEPTO_OAUTH_CLIENT_ID ?? null;
    this.timeoutMs = options.timeoutMs ?? 15000;
    this.onTokenRefreshed = options.onTokenRefreshed;
  }

  private async tryRefreshToken(): Promise<boolean> {
    if (!this.refreshToken || !this.clientId) return false;
    const metadata = await discoverZeptoOAuthMetadata();
    const refreshed = await refreshZeptoToken({
      metadata,
      clientId: this.clientId,
      refreshToken: this.refreshToken,
    });
    this.accessToken = refreshed.access_token;
    if (refreshed.refresh_token) {
      this.refreshToken = refreshed.refresh_token;
    }
    const expiresAt = refreshed.expires_in
      ? new Date(Date.now() + refreshed.expires_in * 1000).toISOString()
      : null;
    if (this.onTokenRefreshed) {
      await this.onTokenRefreshed({
        accessToken: this.accessToken,
        refreshToken: this.refreshToken,
        expiresAt,
      });
    }
    return true;
  }

  private async rpcRequest(
    method: string,
    params?: Record<string, unknown>,
    isNotification = false,
    retried = false,
    idempotent = false,
  ): Promise<unknown> {
    const id = isNotification ? undefined : this.nextRequestId++;
    const payload: Record<string, unknown> = {
      jsonrpc: "2.0",
      method,
    };
    if (id !== undefined) payload.id = id;
    if (params !== undefined) payload.params = params;

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${this.accessToken}`,
    };
    if (this.sessionId) {
      headers["Mcp-Session-Id"] = this.sessionId;
    }

    let res: Response;
    try {
      res = await fetchWithRetry(
        this.endpoint,
        {
          method: "POST",
          headers,
          body: JSON.stringify(payload),
        },
        {
          timeoutMs: this.timeoutMs,
          idempotent,
        },
      );
    } catch (err) {
      const msg = describeNetworkError(err);
      if (isTimeoutError(err)) {
        throw new ZeptoIntegrationError("TIMEOUT", `Zepto MCP request timed out (${msg}).`, 504);
      }
      throw new ZeptoIntegrationError("UPSTREAM_ERROR", `Zepto MCP network error: ${msg}`, 502);
    }

    const headerSession = res.headers.get("mcp-session-id") || res.headers.get("Mcp-Session-Id");
    if (headerSession) {
      this.sessionId = headerSession;
    }

    if (res.status === 401) {
      if (!retried && (await this.tryRefreshToken())) {
        return this.rpcRequest(method, params, isNotification, true, idempotent);
      }
      throw new ZeptoIntegrationError(
        "AUTH_EXPIRED",
        "Zepto authorization expired or was revoked. Please reconnect your Zepto account.",
        401,
      );
    }

    if (res.status === 429) {
      throw new ZeptoIntegrationError(
        "RATE_LIMITED",
        "Zepto MCP rate limit reached. Please retry in a few seconds.",
        429,
      );
    }

    if (isNotification && (res.status === 202 || res.status === 204 || res.ok)) {
      return null;
    }

    if (!res.ok) {
      const errorText = await res.text().catch(() => "");
      throw new ZeptoIntegrationError(
        "UPSTREAM_ERROR",
        `Zepto MCP returned HTTP ${res.status}${errorText ? `: ${errorText.slice(0, 220)}` : ""}`,
        res.status >= 500 ? 502 : res.status,
      );
    }

    const contentType = res.headers.get("content-type") ?? "";
    const rawBody = await res.text();
    if (!rawBody.trim()) {
      if (isNotification) return null;
      throw new ZeptoIntegrationError("INVALID_MCP_RESPONSE", "Zepto MCP returned an empty response.", 502);
    }

    let rpcMessage: JsonRpcResponse | undefined;
    if (contentType.includes("text/event-stream")) {
      const messages = parseSsePayloads(rawBody);
      rpcMessage = id !== undefined ? messages.find((m) => m.id === id) ?? messages.at(-1) : messages.at(-1);
    } else {
      try {
        const parsed = JSON.parse(rawBody) as JsonRpcResponse | JsonRpcResponse[];
        rpcMessage = Array.isArray(parsed)
          ? (id !== undefined ? parsed.find((m) => m.id === id) ?? parsed[0] : parsed[0])
          : parsed;
      } catch {
        throw new ZeptoIntegrationError("INVALID_MCP_RESPONSE", "Zepto MCP returned malformed JSON.", 502);
      }
    }

    if (!rpcMessage) {
      throw new ZeptoIntegrationError("INVALID_MCP_RESPONSE", "Zepto MCP response did not include a JSON-RPC payload.", 502);
    }

    if (rpcMessage.error) {
      const msg = rpcMessage.error.message || "Zepto MCP tool call failed.";
      if (rpcMessage.error.code === -32601) {
        throw new ZeptoIntegrationError("UNSUPPORTED_TOOL", msg, 501);
      }
      throw new ZeptoIntegrationError("UPSTREAM_ERROR", msg, 502, {
        rpcCode: rpcMessage.error.code,
      });
    }

    return rpcMessage.result;
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    await this.rpcRequest(
      "initialize",
      {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "paisabasket", version: "1.0.0" },
      },
      false,
      false,
      true,
    );
    await this.rpcRequest("notifications/initialized", {}, true, false, true);
    this.initialized = true;
  }

  async listTools(): Promise<RetailerToolDescriptor[]> {
    await this.initialize();
    const collected: RetailerToolDescriptor[] = [];
    let cursor: string | undefined;

    for (let page = 0; page < 10; page++) {
      const result = (await this.rpcRequest(
        "tools/list",
        cursor ? { cursor } : undefined,
        false,
        false,
        true,
      )) as { tools?: RetailerToolDescriptor[]; nextCursor?: string } | undefined;
      if (!result || !Array.isArray(result.tools)) {
        throw new ZeptoIntegrationError("INVALID_MCP_RESPONSE", "Zepto MCP tools/list response was invalid.", 502);
      }
      for (const t of result.tools) {
        if (t && typeof t.name === "string") {
          collected.push({
            name: t.name,
            description: typeof t.description === "string" ? t.description : undefined,
            inputSchema: t.inputSchema && typeof t.inputSchema === "object" ? t.inputSchema : undefined,
          });
        }
      }
      if (!result.nextCursor) break;
      cursor = result.nextCursor;
    }

    return collected;
  }

  async callTool(
    name: string,
    args: Record<string, unknown>,
    options?: { idempotent?: boolean },
  ): Promise<McpToolCallResult> {
    await this.initialize();
    const result = (await this.rpcRequest(
      "tools/call",
      {
        name,
        arguments: args,
      },
      false,
      false,
      options?.idempotent ?? false,
    )) as McpToolCallResult | undefined;

    if (!result || typeof result !== "object") {
      throw new ZeptoIntegrationError("INVALID_MCP_RESPONSE", `Invalid response from Zepto tool "${name}".`, 502);
    }

    if (result.isError) {
      const text = result.content?.map((c) => c.text).filter(Boolean).join(" ") || `Zepto tool "${name}" reported an error.`;
      const lower = text.toLowerCase();
      if (lower.includes("unavail") || lower.includes("out of stock")) {
        throw new ZeptoIntegrationError("PRODUCT_UNAVAILABLE", text, 409);
      }
      if (lower.includes("price") && (lower.includes("chang") || lower.includes("mismatch"))) {
        throw new ZeptoIntegrationError("PRICE_CHANGED", text, 409);
      }
      if (lower.includes("unauth") || lower.includes("expired") || lower.includes("login")) {
        throw new ZeptoIntegrationError("AUTH_EXPIRED", text, 401);
      }
      throw new ZeptoIntegrationError("UPSTREAM_ERROR", text, 422);
    }

    return result;
  }
}
