import Link from "next/link";
import { authenticatedClient } from "@/lib/supabase/auth";
import ResetPasswordForm from "./form";

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage() {
  const auth = await authenticatedClient();
  return (
    <main id="main-content" className="page-shell auth-page">
      <Link className="back-link" href="/login">← Back to sign in</Link>
      <p className="eyebrow">Account security</p>
      <h1>Change your password.</h1>
      {auth.status === "ok" ? (
        <>
          <p className="muted">Choose a new password (at least 8 characters) for {auth.user.email}.</p>
          <ResetPasswordForm />
        </>
      ) : (
        <div className="panel">
          <p className="muted" style={{ marginTop: 0 }}>
            Open this page from a valid password reset link sent to your email, or sign in first.
          </p>
          <Link className="primary-button" href="/login">
            Go to sign in / reset password →
          </Link>
        </div>
      )}
    </main>
  );
}
