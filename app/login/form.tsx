"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { demoSignIn, requestPasswordReset, signIn, signUp, type AuthFormState } from "./actions";
import { Spotlight, TransitionPanel } from "../components/motion-primitives";
import { trackAuthEvent } from "@/lib/analytics/client";
import { AUTH_EVENTS } from "@/lib/analytics/events";

const initial: AuthFormState = { error: null, message: null };

function DemoLoginBox({ next }: { next: string }) {
  const [state, formAction, pending] = useActionState(demoSignIn, initial);
  const tAuth = useTranslations("auth");
  return (
    <form action={formAction} style={{ marginTop: "20px", paddingTop: "18px", borderTop: "1px solid var(--line)" }}>
      <input type="hidden" name="next" value={next} />
      <p className="eyebrow" style={{ marginBottom: "6px" }}>Instant Demo Access</p>
      <p className="small-note" style={{ marginTop: 0, marginBottom: "12px" }}>
        Skip email verification and explore saved grocery baskets with a sample demo account (<code>demo@paisabasket.in</code>).
      </p>
      {state.error && <p role="alert" className="form-error">{state.error}</p>}
      <button type="submit" className="secondary-button" style={{ width: "100%" }} disabled={pending}>
        {pending ? "Signing in to demo…" : `${tAuth("demoLogin")} →`}
      </button>
    </form>
  );
}

function EmailForm({ action, next, mode }: { action: typeof signIn; next: string; mode: "in" | "up" }) {
  const [state, formAction, pending] = useActionState(action, initial);
  const tAuth = useTranslations("auth");
  return <form
    action={formAction}
    className="auth-form"
    onSubmit={() => {
      if (mode === "up") {
        trackAuthEvent(AUTH_EVENTS.SIGNUP_STARTED, {
          method: "email",
          page_name: "/login",
          feature_name: "auth",
        });
      }
    }}
  >
    <input type="hidden" name="next" value={next} />
    <label htmlFor={`${mode}-email`}>{tAuth("email")}</label>
    <input id={`${mode}-email`} name="email" type="email" autoComplete="email" required />
    <label htmlFor={`${mode}-password`}>Password</label>
    <input id={`${mode}-password`} name="password" type="password" autoComplete={mode === "up" ? "new-password" : "current-password"} minLength={mode === "up" ? 8 : undefined} required />
    {state.error && <p role="alert" className="form-error">{state.error}</p>}
    {state.message && <p role="status" className="info-box">{state.message}</p>}
    <button type="submit" className="primary-button" disabled={pending}>{pending ? "Please wait…" : mode === "up" ? "Create account" : "Sign in"}<span aria-hidden="true">→</span></button>
  </form>;
}

function ResetRequestForm() {
  const [state, formAction, pending] = useActionState(requestPasswordReset, initial);
  return <form action={formAction} className="auth-form">
    <label htmlFor="reset-email">Account email address</label>
    <input id="reset-email" name="email" type="email" autoComplete="email" required />
    <p className="small-note" style={{ margin: 0 }}>
      We will email a secure link to set a new password.
    </p>
    {state.error && <p role="alert" className="form-error">{state.error}</p>}
    {state.message && <p role="status" className="info-box">{state.message}</p>}
    <button type="submit" className="primary-button" disabled={pending}>{pending ? "Sending link…" : "Send reset link"}<span aria-hidden="true">→</span></button>
  </form>;
}

export default function LoginForm({ next, signedOut }: { next: string; signedOut: boolean }) {
  const [mode, setMode] = useState<"in" | "up" | "reset">("in");
  return <div className="auth-card panel mp-spotlight-parent">
    <Spotlight size={240} color="rgba(16, 185, 129, 0.12)" />
    <div className="payment-options" role="group" aria-label="Account action">
      <button type="button" className={`payment-option ${mode === "in" ? "selected" : ""}`} aria-pressed={mode === "in"} onClick={() => setMode("in")}>Sign in</button>
      <button type="button" className={`payment-option ${mode === "up" ? "selected" : ""}`} aria-pressed={mode === "up"} onClick={() => setMode("up")}>Create account</button>
      <button type="button" className={`payment-option ${mode === "reset" ? "selected" : ""}`} aria-pressed={mode === "reset"} onClick={() => setMode("reset")}>Reset password</button>
    </div>
    {signedOut && <p role="status" className="info-box">You signed out.</p>}
    <TransitionPanel activeIndex={mode === "in" ? 0 : mode === "up" ? 1 : 2}>
      <EmailForm key="in" action={signIn} next={next} mode="in" />
      <EmailForm key="up" action={signUp} next={next} mode="up" />
      <ResetRequestForm key="reset" />
    </TransitionPanel>
    <DemoLoginBox next={next} />
  </div>;
}
