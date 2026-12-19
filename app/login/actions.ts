"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "../../lib/supabase/server";
import { hasSupabaseConfig } from "../../lib/supabase/config";
import { safeAuthNext } from "../../lib/supabase/redirect";
import { clearDemoSession, enableDemoSession } from "../../lib/demo-session";
import { distributedRateLimit } from "../../lib/security/redis";
import { logAuthAttempt } from "../../lib/security/security-logger";

export type AuthFormState = { error: string | null; message: string | null };
const empty: AuthFormState = { error: null, message: null };

const MAX_PASSWORD_LEN = 128;
const STRONG_PASSWORD_RE = /^(?=.*[A-Za-z])(?=.*[\d!@#$%^&*()_+\-=\[\]{};':"\\|,.<>/?]).{8,128}$/;

function extractClientIp(h: Headers): string {
  const xff = h.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  return h.get("x-real-ip")?.trim() || "127.0.0.1";
}

function resolveTrustedOrigin(h: Headers): string | null {
  const origin = h.get("origin")?.trim();
  if (!origin) return null;
  try {
    const parsedOrigin = new URL(origin);
    if (parsedOrigin.protocol !== "https:" && parsedOrigin.protocol !== "http:") {
      return null;
    }
    const hostHeader = (h.get("x-forwarded-host") || h.get("host") || "").split(",")[0]?.trim().toLowerCase();
    const originHost = parsedOrigin.host.toLowerCase();

    if (hostHeader && originHost === hostHeader) {
      return parsedOrigin.origin;
    }
    if (!hostHeader && originHost.startsWith("localhost:")) {
      return parsedOrigin.origin;
    }
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
    if (siteUrl && parsedOrigin.origin === new URL(siteUrl).origin) {
      return parsedOrigin.origin;
    }
    return null;
  } catch {
    return null;
  }
}

function credentials(form: FormData) {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  if (!email.includes("@") || email.length > 254 || !password || password.length > MAX_PASSWORD_LEN) {
    return { error: "Enter a valid email and password." } as const;
  }
  return { email, password } as const;
}

function safeNext(form: FormData) {
  return safeAuthNext(String(form.get("next") ?? ""));
}

export async function signIn(_state: AuthFormState, form: FormData): Promise<AuthFormState> {
  if (!hasSupabaseConfig()) return { ...empty, error: "Supabase is not configured yet." };
  const input = credentials(form);
  if ("error" in input) return { ...empty, error: input.error ?? "Enter a valid email and password." };

  const h = await headers();
  const ip = extractClientIp(h);
  const rl = await distributedRateLimit(`auth-signin:${ip}:${input.email}`, 8, 15 * 60_000);
  if (!rl.allowed) {
    logAuthAttempt({ action: "sign_in", outcome: "rate_limited", ip, email: input.email });
    return { ...empty, error: `Too many sign-in attempts. Please wait ${rl.retryAfterSeconds}s and try again.` };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(input);
  if (error) {
    logAuthAttempt({
      action: "sign_in",
      outcome: "failure",
      ip,
      email: input.email,
      reason: error.message,
    });
    const msg = error.message.toLowerCase();
    if (msg.includes("confirm") || msg.includes("verified")) {
      return { ...empty, error: "Please verify your email address before signing in." };
    }
    return { ...empty, error: "Invalid email or password." };
  }
  logAuthAttempt({ action: "sign_in", outcome: "success", ip, email: input.email });
  await clearDemoSession();
  redirect(safeNext(form));
}

export async function demoSignIn(_state: AuthFormState, form: FormData): Promise<AuthFormState> {
  const h = await headers();
  const ip = extractClientIp(h);
  const rl = await distributedRateLimit(`auth-demo:${ip}`, 10, 15 * 60_000);
  if (!rl.allowed) {
    logAuthAttempt({ action: "demo_sign_in", outcome: "rate_limited", ip });
    return { ...empty, error: `Too many demo login attempts. Please wait ${rl.retryAfterSeconds}s.` };
  }

  const demoEmail = process.env.DEMO_LOGIN_EMAIL?.trim();
  const demoPassword = process.env.DEMO_LOGIN_PASSWORD;
  if (demoEmail && demoPassword && hasSupabaseConfig()) {
    const supabase = await createClient();
    const { error } = await supabase.auth.signInWithPassword({ email: demoEmail, password: demoPassword });
    if (!error) {
      logAuthAttempt({ action: "demo_sign_in", outcome: "success", ip, email: demoEmail });
      await clearDemoSession();
      redirect(safeNext(form));
    }
  }
  logAuthAttempt({ action: "demo_sign_in", outcome: "success", ip });
  await enableDemoSession();
  redirect(safeNext(form));
}

export async function signUp(_state: AuthFormState, form: FormData): Promise<AuthFormState> {
  if (!hasSupabaseConfig()) return { ...empty, error: "Supabase is not configured yet." };
  const input = credentials(form);
  if ("error" in input) return { ...empty, error: input.error ?? "Enter a valid email and password." };
  if (!STRONG_PASSWORD_RE.test(input.password)) {
    return {
      ...empty,
      error: "Use 8–128 characters including at least one letter and one number or symbol.",
    };
  }

  const h = await headers();
  const ip = extractClientIp(h);
  const rl = await distributedRateLimit(`auth-signup:${ip}`, 5, 15 * 60_000);
  if (!rl.allowed) {
    logAuthAttempt({ action: "sign_up", outcome: "rate_limited", ip, email: input.email });
    return { ...empty, error: `Too many sign-up attempts. Please wait ${rl.retryAfterSeconds}s.` };
  }

  const origin = resolveTrustedOrigin(h);
  if (!origin) {
    logAuthAttempt({ action: "sign_up", outcome: "blocked", ip, email: input.email, reason: "untrusted_origin" });
    return { ...empty, error: "Could not verify a trusted sign-up origin." };
  }

  const callback = new URL("/auth/callback", origin);
  callback.searchParams.set("next", safeNext(form));
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    ...input,
    options: { emailRedirectTo: callback.toString() },
  });
  if (error) {
    logAuthAttempt({ action: "sign_up", outcome: "failure", ip, email: input.email, reason: error.message });
    return { ...empty, error: error.message };
  }
  logAuthAttempt({ action: "sign_up", outcome: "success", ip, email: input.email });
  if (data.session) redirect(safeNext(form));
  return { ...empty, message: "Check your email to confirm your account, then sign in." };
}

export async function requestPasswordReset(_state: AuthFormState, form: FormData): Promise<AuthFormState> {
  if (!hasSupabaseConfig()) return { ...empty, error: "Supabase is not configured yet." };
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!email.includes("@") || email.length > 254) {
    return { ...empty, error: "Enter a valid email address." };
  }

  const h = await headers();
  const ip = extractClientIp(h);
  const rl = await distributedRateLimit(`auth-reset:${ip}:${email}`, 5, 15 * 60_000);
  if (!rl.allowed) {
    logAuthAttempt({ action: "password_reset", outcome: "rate_limited", ip, email });
    return { ...empty, error: `Too many password reset requests. Please wait ${rl.retryAfterSeconds}s.` };
  }

  const origin = resolveTrustedOrigin(h);
  if (!origin) {
    logAuthAttempt({ action: "password_reset", outcome: "blocked", ip, email, reason: "untrusted_origin" });
    return { ...empty, error: "Could not verify a trusted reset origin." };
  }

  const callback = new URL("/auth/callback", origin);
  callback.searchParams.set("next", "/login/reset-password");
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: callback.toString(),
  });
  if (error) {
    logAuthAttempt({ action: "password_reset", outcome: "failure", ip, email, reason: error.message });
    return { ...empty, error: "Unable to send password reset email right now." };
  }
  logAuthAttempt({ action: "password_reset", outcome: "success", ip, email });
  return { ...empty, message: "If an account exists for that email, a password reset link has been sent." };
}

export async function updatePassword(_state: AuthFormState, form: FormData): Promise<AuthFormState> {
  if (!hasSupabaseConfig()) return { ...empty, error: "Supabase is not configured yet." };
  const password = String(form.get("password") ?? "");
  const confirmPassword = String(form.get("confirmPassword") ?? "");
  if (!STRONG_PASSWORD_RE.test(password)) {
    return {
      ...empty,
      error: "Use 8–128 characters including at least one letter and one number or symbol.",
    };
  }
  if (confirmPassword !== password) {
    return { ...empty, error: "Passwords do not match." };
  }

  const supabase = await createClient();
  if (typeof supabase.auth.getUser === "function") {
    const { data, error: userErr } = await supabase.auth.getUser();
    if (userErr || !data.user || data.user.is_anonymous) {
      return { ...empty, error: "Your reset session has expired. Request a new password reset link." };
    }
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { ...empty, error: error.message };
  await clearDemoSession();
  redirect("/dashboard");
}

export async function signOut() {
  await clearDemoSession();
  if (hasSupabaseConfig()) {
    const supabase = await createClient();
    const { error } = await supabase.auth.signOut();
    if (error) redirect("/dashboard?signOutError=1");
  }
  redirect("/login?signedOut=1");
}
