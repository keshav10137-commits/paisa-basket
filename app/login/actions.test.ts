import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearRateLimitBuckets } from "../../lib/security/rate-limit";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  enableDemoSession: vi.fn(async () => {}),
  clearDemoSession: vi.fn(async () => {}),
  redirect: vi.fn((path: string) => { throw new Error(`redirect:${path}`); }),
  headers: vi.fn(async () => new Headers({ origin: "http://localhost:3000", host: "localhost:3000" })),
}));
vi.mock("../../lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("../../lib/supabase/config", () => ({ hasSupabaseConfig: () => true }));
vi.mock("../../lib/demo-session", () => ({
  enableDemoSession: mocks.enableDemoSession,
  clearDemoSession: mocks.clearDemoSession,
}));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next/headers", () => ({ headers: mocks.headers }));

import { demoSignIn, requestPasswordReset, signIn, signOut, signUp, updatePassword } from "./actions";

const state = { error: null, message: null };
function credentials() {
  const form = new FormData();
  form.set("email", "test@example.com");
  form.set("password", "long-password-1");
  return form;
}

beforeEach(() => {
  clearRateLimitBuckets();
  mocks.createClient.mockReset();
  mocks.enableDemoSession.mockClear();
  mocks.clearDemoSession.mockClear();
  mocks.redirect.mockClear();
  mocks.headers.mockImplementation(
    async () => new Headers({ origin: "http://localhost:3000", host: "localhost:3000" }),
  );
});

describe("email authentication actions", () => {
  it("signs in with a password and redirects only to a local path", async () => {
    const signInWithPassword = vi.fn().mockResolvedValue({ error: null });
    mocks.createClient.mockResolvedValue({ auth: { signInWithPassword } });
    const form = credentials();
    form.set("next", "//malicious.example");
    await expect(signIn(state, form)).rejects.toThrow("redirect:/dashboard");
    expect(signInWithPassword).toHaveBeenCalledWith({ email: "test@example.com", password: "long-password-1" });
  });

  it("rate-limits repeated login attempts (9th attempt blocked)", async () => {
    const signInWithPassword = vi.fn().mockResolvedValue({ error: { message: "Invalid login credentials" } });
    mocks.createClient.mockResolvedValue({ auth: { signInWithPassword } });

    for (let i = 0; i < 8; i++) {
      const res = await signIn(state, credentials());
      expect(res.error).toBe("Invalid email or password.");
    }

    const blocked = await signIn(state, credentials());
    expect(blocked.error).toContain("Too many sign-in attempts");
    expect(signInWithPassword).toHaveBeenCalledTimes(8);
  });

  it("sends a PKCE confirmation callback, enforces strong passwords, and blocks spoofed origins", async () => {
    const weakForm = new FormData();
    weakForm.set("email", "test@example.com");
    weakForm.set("password", "onlyletters");
    const weakRes = await signUp(state, weakForm);
    expect(weakRes.error).toContain("8–128 characters");

    mocks.headers.mockImplementationOnce(
      async () => new Headers({ origin: "https://evil.example.com", host: "paisabasket.vercel.app" }),
    );
    const spoofedRes = await signUp(state, credentials());
    expect(spoofedRes.error).toContain("trusted sign-up origin");

    const signUpClient = vi.fn().mockResolvedValue({ data: { session: null }, error: null });
    mocks.createClient.mockResolvedValue({ auth: { signUp: signUpClient } });
    const result = await signUp(state, credentials());
    expect(result.message).toContain("Check your email");
    expect(signUpClient.mock.calls[0][0].options.emailRedirectTo).toBe("http://localhost:3000/auth/callback?next=%2Fdashboard");
  });

  it("revokes the session before navigating to sign-in", async () => {
    const signOutClient = vi.fn().mockResolvedValue({ error: null });
    mocks.createClient.mockResolvedValue({ auth: { signOut: signOutClient } });
    await expect(signOut()).rejects.toThrow("redirect:/login?signedOut=1");
    expect(mocks.clearDemoSession).toHaveBeenCalledOnce();
    expect(signOutClient).toHaveBeenCalledOnce();
  });

  it("enables a demo session and redirects to a safe local path", async () => {
    const form = new FormData();
    form.set("next", "/compare?items=rice");
    await expect(demoSignIn(state, form)).rejects.toThrow("redirect:/compare?items=rice");
    expect(mocks.enableDemoSession).toHaveBeenCalledOnce();
  });

  it("sends a password reset link pointing to /login/reset-password and rejects spoofed origins", async () => {
    mocks.headers.mockImplementationOnce(
      async () => new Headers({ origin: "https://phish.example.com", host: "paisabasket.vercel.app" }),
    );
    const form = new FormData();
    form.set("email", "test@example.com");
    const spoofed = await requestPasswordReset(state, form);
    expect(spoofed.error).toContain("trusted reset origin");

    const resetPasswordForEmail = vi.fn().mockResolvedValue({ error: null });
    mocks.createClient.mockResolvedValue({ auth: { resetPasswordForEmail } });
    const result = await requestPasswordReset(state, form);
    expect(result.message).toContain("reset link");
    expect(resetPasswordForEmail).toHaveBeenCalledWith("test@example.com", {
      redirectTo: "http://localhost:3000/auth/callback?next=%2Flogin%2Freset-password",
    });
  });

  it("updates password only with an active session and strong matching password", async () => {
    const getUserExpired = vi.fn().mockResolvedValue({ data: { user: null }, error: { message: "JWT expired" } });
    const updateUser = vi.fn().mockResolvedValue({ error: null });
    mocks.createClient.mockResolvedValue({ auth: { getUser: getUserExpired, updateUser } });
    const form = new FormData();
    form.set("password", "new-password-123");
    form.set("confirmPassword", "new-password-123");
    const expiredRes = await updatePassword(state, form);
    expect(expiredRes.error).toContain("expired");
    expect(updateUser).not.toHaveBeenCalled();

    const getUserValid = vi.fn().mockResolvedValue({ data: { user: { id: "u-1", is_anonymous: false } }, error: null });
    mocks.createClient.mockResolvedValue({ auth: { getUser: getUserValid, updateUser } });
    await expect(updatePassword(state, form)).rejects.toThrow("redirect:/dashboard");
    expect(updateUser).toHaveBeenCalledWith({ password: "new-password-123" });
    expect(mocks.clearDemoSession).toHaveBeenCalledOnce();
  });
});
