import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: ["/api/:path*", "/live/:path*", "/login/:path*", "/auth/:path*", "/dashboard/:path*", "/merchant/:path*", "/zepto/:path*", "/cart/:path*", "/checkout/:path*", "/orders/:path*"],
};
