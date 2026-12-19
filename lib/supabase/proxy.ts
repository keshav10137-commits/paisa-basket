import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { hasSupabaseConfig, supabaseConfig } from "./config";
import { guardApiAbuse } from "../security/bot-guard";
import { shouldEnforceHttpsRedirect } from "../security/deployment";
import { getClientIp } from "../security/http-guards";
import { logTrafficAnomaly } from "../security/security-logger";
import {
  detectBrowserLocale,
  isSupportedLocale,
  LOCALE_COOKIE_NAME,
} from "../../i18n/config";

export async function updateSession(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const httpsRedirect = shouldEnforceHttpsRedirect(
    request.url,
    request.headers.get("x-forwarded-proto"),
    request.headers.get("x-forwarded-host") || request.headers.get("host"),
  );
  if (httpsRedirect) {
    logTrafficAnomaly({
      kind: "insecure_http_redirect",
      ip: getClientIp(request),
      path: pathname,
      userAgent: request.headers.get("user-agent"),
    });
    return NextResponse.redirect(httpsRedirect, 308);
  }

  if (pathname.startsWith("/api/")) {
    const isSignedWebhook =
      pathname.startsWith("/api/automation/n8n/") ||
      Boolean(request.headers.get("x-paisabasket-signature"));
    const guard = await guardApiAbuse(request, {
      key: "proxy-api",
      limit: 120,
      windowMs: 60_000,
      allowBots: isSignedWebhook,
    });
    if (!guard.ok) return guard.response;
  }

  const applyLocaleCookie = (res: NextResponse) => {
    const existing = request.cookies.get(LOCALE_COOKIE_NAME)?.value;
    if (!existing || !isSupportedLocale(existing)) {
      const detected = detectBrowserLocale(request.headers.get("accept-language"));
      res.cookies.set(LOCALE_COOKIE_NAME, detected, {
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
      });
    }
    return res;
  };

  if (!hasSupabaseConfig()) return applyLocaleCookie(NextResponse.next({ request }));
  let response = NextResponse.next({ request });
  const { url, key } = supabaseConfig();
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
        Object.entries(headers).forEach(([name, value]) =>
          response.headers.set(name, value),
        );
      },
    },
  });
  // A verified JWT also refreshes the cookie when needed.
  await supabase.auth.getClaims();
  response.headers.set("Cache-Control", "private, no-store");
  return applyLocaleCookie(response);
}
