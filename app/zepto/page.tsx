import Link from "next/link";
import { authenticatedClient } from "@/lib/supabase/auth";
import { hasTokenEncryptionKey } from "@/lib/retailers/zepto/crypto";
import { buildConnectionSummary, getZeptoConnection } from "@/lib/retailers/zepto/store";
import ZeptoView from "./view";

export const dynamic = "force-dynamic";

export default async function ZeptoPage({
  searchParams,
}: {
  searchParams: Promise<{ zepto?: string; zepto_error?: string; q?: string }>;
}) {
  const params = await searchParams;
  const auth = await authenticatedClient();

  if (auth.status === "unconfigured") {
    return (
      <main id="main-content" className="page-shell auth-page">
        <p className="eyebrow">Zepto MCP Integration</p>
        <h1>Supabase is required for Zepto account connections.</h1>
        <p className="muted">
          Configure <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
          <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> so each customer&apos;s Zepto authorization is isolated safely.
        </p>
        <Link className="primary-button" style={{ maxWidth: "260px" }} href="/">
          Back to PaisaBasket →
        </Link>
      </main>
    );
  }

  if (auth.status === "unauthorized") {
    return (
      <main id="main-content" className="page-shell auth-page">
        <p className="eyebrow">Zepto MCP · Live Quick-Commerce</p>
        <h1>Sign in to connect your Zepto account.</h1>
        <p className="muted">
          Each PaisaBasket user connects only their own authorized Zepto account via Zepto&apos;s official OAuth + OTP login. No Zepto OTPs or passwords are ever entered inside PaisaBasket.
        </p>
        <Link className="primary-button" style={{ maxWidth: "280px" }} href="/login?next=/zepto">
          Sign in to PaisaBasket →
        </Link>
      </main>
    );
  }

  const { connection, migrationApplied } = await getZeptoConnection(auth.supabase, auth.user.id);
  const initialStatus = {
    ...buildConnectionSummary(connection),
    migrationApplied,
    encryptionConfigured: hasTokenEncryptionKey(),
  };

  return (
    <ZeptoView
      userEmail={auth.user.email ?? "Authenticated user"}
      initialStatus={initialStatus}
      initialQuery={params.q ?? ""}
      bannerSuccess={params.zepto === "connected" ? "Zepto account connected via official OAuth." : null}
      bannerError={params.zepto_error ?? null}
    />
  );
}
