import Link from "next/link";
import LoginForm from "./form";
import { hasSupabaseConfig } from "@/lib/supabase/config";
import { safeAuthNext } from "@/lib/supabase/redirect";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; signedOut?: string; authError?: string }> }) {
  const params = await searchParams;
  const next = safeAuthNext(params.next);
  return <main id="main-content" className="page-shell auth-page">
    <Link className="back-link" href="/">← Back to comparison</Link>
    <p className="eyebrow">Your PaisaBasket</p>
    <h1>Save the baskets<br/>you compare.</h1>
    <p className="muted">Sign in with email to keep and reopen your grocery lists. You can still compare store prices without an account.</p>
    {!hasSupabaseConfig() && <p role="status" className="form-error">Supabase is not configured. Add the two public environment values to use sign-in.</p>}
    {params.authError === "1" && <p role="alert" className="form-error">The email confirmation link could not be completed. Try signing in again.</p>}
    <LoginForm next={next} signedOut={params.signedOut === "1"} />
  </main>;
}
