export type ZeptoErrorCode =
  | "AUTH_REQUIRED"
  | "AUTH_FAILED"
  | "AUTH_EXPIRED"
  | "REDIRECT_URI_NOT_ALLOWLISTED"
  | "CONFIG_ERROR"
  | "PRODUCT_UNAVAILABLE"
  | "PRICE_CHANGED"
  | "CART_ERROR"
  | "ORDER_CONFIRMATION_REQUIRED"
  | "ORDER_FAILED"
  | "DUPLICATE_ORDER"
  | "TIMEOUT"
  | "RATE_LIMITED"
  | "INVALID_MCP_RESPONSE"
  | "UNSUPPORTED_TOOL"
  | "UPSTREAM_ERROR";

export class ZeptoIntegrationError extends Error {
  public readonly code: ZeptoErrorCode;
  public readonly status: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: ZeptoErrorCode,
    message: string,
    status = 500,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ZeptoIntegrationError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function isZeptoError(err: unknown): err is ZeptoIntegrationError {
  return err instanceof ZeptoIntegrationError;
}
