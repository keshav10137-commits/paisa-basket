import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { hasSupabaseConfig } from "@/lib/supabase/config";
import { safeAuthNext } from "@/lib/supabase/redirect";
import { getClientIp } from "@/lib/security/http-guards";
import { logAuthAttempt } from "@/lib/security/security-logger";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const destination = safeAuthNext(request.nextUrl.searchParams.get("next"));
  const ip = getClientIp(request);
  if (code && code.length <= 512 && hasSupabaseConfig()) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      logAuthAttempt({ action: "oauth_callback", outcome: "success", ip });
      return NextResponse.redirect(new URL(destination, request.url), {
        headers: { "Cache-Control": "no-store" },
      });
    }
    logAuthAttempt({ action: "oauth_callback", outcome: "failure", ip, reason: error.message });
  } else {
    logAuthAttempt({ action: "oauth_callback", outcome: "failure", ip, reason: "invalid_or_missing_code" });
  }
  return NextResponse.redirect(new URL("/login?authError=1", request.url), {
    headers: { "Cache-Control": "no-store" },
  });
}
