import { NextResponse, type NextRequest } from "next/server";
import {
  detectBrowserLocale,
  isSupportedLocale,
  LOCALE_COOKIE_NAME,
  normalizeLocale,
  type AppLocale,
} from "../../../../i18n/config";
import { tApi } from "../../../../lib/i18n/server-messages";
import { verifySameOrigin } from "../../../../lib/security/http-guards";
import { authenticatedClient } from "../../../../lib/supabase/auth";

export const dynamic = "force-dynamic";

function setLocaleCookie(response: NextResponse, locale: AppLocale) {
  response.cookies.set(LOCALE_COOKIE_NAME, locale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  return response;
}

export async function GET(request: NextRequest) {
  const cookieLocale = request.cookies.get(LOCALE_COOKIE_NAME)?.value;
  let resolvedLocale: AppLocale = isSupportedLocale(cookieLocale)
    ? normalizeLocale(cookieLocale)
    : detectBrowserLocale(request.headers.get("accept-language"));

  const auth = await authenticatedClient();
  let persistedInSupabase = false;

  if (auth.status === "ok") {
    try {
      const { data } = await auth.supabase
        .from("user_preferences")
        .select("locale")
        .eq("user_id", auth.user.id)
        .maybeSingle();

      if (data && isSupportedLocale(data.locale)) {
        resolvedLocale = data.locale;
        persistedInSupabase = true;
      } else if (isSupportedLocale(auth.user.user_metadata?.locale)) {
        resolvedLocale = auth.user.user_metadata.locale;
        persistedInSupabase = true;
      }
    } catch {
      // Fall back gracefully to cookie/browser locale if table is not yet migrated.
    }
  }

  return setLocaleCookie(
    NextResponse.json(
      {
        locale: resolvedLocale,
        authenticated: auth.status === "ok",
        persistedInSupabase,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    ),
    resolvedLocale,
  );
}

export async function POST(request: NextRequest) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { error: { code: "CSRF_FORBIDDEN", message: "Cross-origin request rejected." } },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const body = (await request.json().catch(() => null)) as { locale?: unknown } | null;
  if (!body || !isSupportedLocale(body.locale)) {
    const fallbackLocale = detectBrowserLocale(request.headers.get("accept-language"));
    return NextResponse.json(
      {
        error: {
          code: "INVALID_LOCALE",
          message: await tApi(fallbackLocale, "INVALID_INPUT"),
        },
      },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const locale = normalizeLocale(body.locale);
  const auth = await authenticatedClient();
  let persistedInSupabase = false;

  if (auth.status === "ok") {
    try {
      const { error } = await auth.supabase.from("user_preferences").upsert(
        {
          user_id: auth.user.id,
          locale,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" },
      );
      if (!error) persistedInSupabase = true;

      await auth.supabase.auth.updateUser({ data: { locale } }).catch(() => null);
    } catch {
      // Cookie persistence still succeeds even if user_preferences table is pending migration.
    }
  }

  return setLocaleCookie(
    NextResponse.json(
      {
        locale,
        authenticated: auth.status === "ok",
        persistedInSupabase,
        message: await tApi(locale, "LOCALE_UPDATED"),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    ),
    locale,
  );
}
