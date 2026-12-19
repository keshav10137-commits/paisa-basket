const UUID_V4_OR_ANY_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string | null | undefined): value is string {
  return typeof value === "string" && UUID_V4_OR_ANY_RE.test(value.trim());
}

export function getClientIp(request: Request): string {
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "127.0.0.1";
}

/**
 * Defense-in-depth CSRF check for mutating browser requests.
 * If an Origin header is present, it must match the request host (or localhost in dev).
 */
export function verifySameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin")?.trim();
  const secFetchSite = request.headers.get("sec-fetch-site")?.trim();

  if (secFetchSite && secFetchSite === "cross-site") {
    return false;
  }

  if (!origin) return true;

  try {
    const originHost = new URL(origin).host.toLowerCase();
    const requestHost =
      request.headers.get("x-forwarded-host")?.split(",")[0]?.trim().toLowerCase() ||
      request.headers.get("host")?.trim().toLowerCase() ||
      new URL(request.url).host.toLowerCase();

    if (originHost === requestHost) return true;
    if (
      originHost.startsWith("localhost:") &&
      requestHost.startsWith("localhost:")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
