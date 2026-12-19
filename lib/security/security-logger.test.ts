import { afterEach, describe, expect, it, vi } from "vitest";
import {
  auditPublicEnvExposure,
  shouldEnforceHttpsRedirect,
  validateDatabaseTlsUrl,
} from "./deployment";
import { logApiError, logAuthAttempt, logTrafficAnomaly } from "./security-logger";

describe("Secure deployment configuration and security logging", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("enforces HTTPS redirects in production for non-localhost HTTP requests", () => {
    expect(
      shouldEnforceHttpsRedirect(
        "http://paisabasket.vercel.app/compare?q=milk",
        "http",
        "paisabasket.vercel.app",
        "production",
      ),
    ).toBe("https://paisabasket.vercel.app/compare?q=milk");

    expect(
      shouldEnforceHttpsRedirect(
        "https://paisabasket.vercel.app/compare",
        "https",
        "paisabasket.vercel.app",
        "production",
      ),
    ).toBeNull();

    expect(
      shouldEnforceHttpsRedirect(
        "http://localhost:3000/compare",
        "http",
        "localhost:3000",
        "production",
      ),
    ).toBeNull();
  });

  it("validates database TLS requirements and rejects insecure URLs", () => {
    expect(
      validateDatabaseTlsUrl(
        "postgresql://user:pass@aws-1-ap-south-1.pooler.supabase.com:6543/postgres?pgbouncer=true&sslmode=require",
        "production",
      ),
    ).toEqual({ ok: true });

    expect(
      validateDatabaseTlsUrl(
        "postgresql://user:pass@aws-1-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=disable",
        "production",
      ).ok,
    ).toBe(false);

    expect(
      validateDatabaseTlsUrl(
        "postgresql://user:pass@aws-1-ap-south-1.pooler.supabase.com:6543/postgres",
        "production",
      ).ok,
    ).toBe(false);
  });

  it("detects private secrets accidentally exposed with NEXT_PUBLIC_ prefix", () => {
    const issues = auditPublicEnvExposure({
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_RESEND_API_KEY: "re_test_123456789",
    });

    expect(issues.length).toBeGreaterThanOrEqual(1);
    expect(issues.some((msg) => msg.includes("NEXT_PUBLIC_RESEND_API_KEY"))).toBe(true);
  });

  it("logs authentication attempts without leaking raw email or secrets", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    logAuthAttempt({
      action: "sign_in",
      outcome: "failure",
      ip: "203.0.113.42",
      email: "customer@example.com",
      reason: "Invalid credentials for customer@example.com",
    });

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const logged = warnSpy.mock.calls[0]?.[0] as string;
    expect(logged).toContain('"event":"auth.sign_in.failure"');
    expect(logged).not.toContain("customer@example.com");
    expect(logged).not.toContain("203.0.113.42");
    expect(logged).toContain('"ipHash":');
    expect(logged).toContain('"accountHash":');
  });

  it("logs API errors and traffic anomalies with redacted details", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    logApiError({
      route: "/api/checkout",
      method: "POST",
      status: 500,
      ip: "198.51.100.7",
      errorCode: "CHECKOUT_FAILED",
      message: "Upstream failed with key re_secret_abc123",
    });

    logTrafficAnomaly({
      kind: "bot_detected",
      ip: "198.51.100.7",
      path: "/api/live/catalog",
      userAgent: "python-requests/2.31.0",
    });

    expect(errorSpy).toHaveBeenCalledTimes(1);
    const apiLog = errorSpy.mock.calls[0]?.[0] as string;
    expect(apiLog).toContain('"event":"api.error"');
    expect(apiLog).not.toContain("re_secret_abc123");
    expect(apiLog).toContain("[REDACTED_KEY]");

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const anomalyLog = warnSpy.mock.calls[0]?.[0] as string;
    expect(anomalyLog).toContain('"event":"traffic.bot_detected"');
    expect(anomalyLog).toContain('"/api/live/catalog"');
  });
});
