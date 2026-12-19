"use client";

import { useActionState } from "react";
import { updatePassword, type AuthFormState } from "../actions";
import { Spotlight } from "../../components/motion-primitives";

const initial: AuthFormState = { error: null, message: null };

export default function ResetPasswordForm() {
  const [state, formAction, pending] = useActionState(updatePassword, initial);
  return (
    <div className="auth-card panel mp-spotlight-parent">
      <Spotlight size={240} color="rgba(16, 185, 129, 0.12)" />
      <form action={formAction} className="auth-form">
        <label htmlFor="new-password">New password</label>
        <input
          id="new-password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
        />
        <label htmlFor="confirm-password">Confirm new password</label>
        <input
          id="confirm-password"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
        />
        {state.error && <p role="alert" className="form-error">{state.error}</p>}
        {state.message && <p role="status" className="info-box">{state.message}</p>}
        <button type="submit" className="primary-button" disabled={pending}>
          {pending ? "Updating password…" : "Update password"}
          <span aria-hidden="true">→</span>
        </button>
      </form>
    </div>
  );
}
