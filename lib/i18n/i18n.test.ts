import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  deepMergeMessages,
  detectBrowserLocale,
  getLocaleDirection,
  normalizeLocale,
  SUPPORTED_LOCALES,
} from "../../i18n/config";
import { loadMessagesForLocale } from "../../i18n/request";
import enMessages from "../../messages/en.json";
import { renderOrderEmail, renderPriceDropEmail } from "../email/templates";

const mockAuthenticatedClient = vi.fn();

vi.mock("../supabase/auth", () => ({
  authenticatedClient: (...args: unknown[]) => mockAuthenticatedClient(...args),
}));

import {
  GET as getLocalePref,
  POST as postLocalePref,
} from "../../app/api/preferences/locale/route";

describe("Multilingual next-intl configuration and localization", () => {
  it("supports all 11 required locales and loads every dictionary", async () => {
    expect(SUPPORTED_LOCALES).toEqual([
      "en",
      "hi",
      "te",
      "ta",
      "kn",
      "ml",
      "bn",
      "mr",
      "es",
      "fr",
      "de",
    ]);

    for (const locale of SUPPORTED_LOCALES) {
      const dict = await loadMessagesForLocale(locale);
      expect(typeof dict.common).toBe("object");
      expect(typeof (dict.home as Record<string, unknown>).title).toBe("string");
      expect(typeof (dict.categories as Record<string, unknown>).staples).toBe("string");
    }
  });

  it("detects browser language from Accept-Language and normalizes regional tags", () => {
    expect(detectBrowserLocale("hi-IN,hi;q=0.9,en-US;q=0.8")).toBe("hi");
    expect(detectBrowserLocale("ta-IN,en;q=0.7")).toBe("ta");
    expect(detectBrowserLocale("de-DE,de;q=0.9")).toBe("de");
    expect(detectBrowserLocale("zz-ZZ,xx;q=0.9")).toBe("en");
    expect(normalizeLocale("te-IN")).toBe("te");
    expect(normalizeLocale("invalid")).toBe("en");
  });

  it("falls back to English for missing or empty keys and detects RTL direction", () => {
    const merged = deepMergeMessages(
      { common: { brand: "PaisaBasket", cancel: "Cancel" } },
      { common: { brand: "पैसाबास्केट", cancel: "" } },
    );

    expect((merged.common as Record<string, string>).brand).toBe("पैसाबास्केट");
    expect((merged.common as Record<string, string>).cancel).toBe("Cancel");
    expect(getLocaleDirection("hi")).toBe("ltr");
    expect(getLocaleDirection("ar")).toBe("rtl");
  });

  it("localizes transactional email subjects and headings while keeping INR formatting", () => {
    const email = renderOrderEmail(
      "order_confirmation",
      {
        orderNumber: "PBO-101",
        retailerName: "Zepto",
        customerName: "Keshav",
        status: "confirmed",
        paymentMethod: "upi",
        paymentStatus: "paid",
        subtotalPaise: 25000,
        discountPaise: 0,
        deliveryFeePaise: 0,
        totalPaise: 25000,
        items: [],
      },
      "hi",
    );

    expect(email.subject).toContain("ऑर्डर की पुष्टि");
    expect(email.html).toContain('<html lang="hi">');
    expect(email.html).toContain("₹250");

    const drop = renderPriceDropEmail(
      {
        productName: "Milk 1L",
        retailerName: "Zepto",
        targetPricePaise: 6000,
        currentPricePaise: 5400,
        savingsPaise: 600,
      },
      "es",
    );
    expect(drop.subject).toContain("Alerta de bajada de precio");
  });

  it("validates, persists guest cookie, and stores authenticated Supabase preference via /api/preferences/locale", async () => {
    mockAuthenticatedClient.mockResolvedValue({ status: "unauthorized" });

    const invalidRes = await postLocalePref(
      new NextRequest("http://localhost/api/preferences/locale", {
        method: "POST",
        headers: { "content-type": "application/json", host: "localhost" },
        body: JSON.stringify({ locale: "xx" }),
      }),
    );
    expect(invalidRes.status).toBe(400);

    const guestRes = await postLocalePref(
      new NextRequest("http://localhost/api/preferences/locale", {
        method: "POST",
        headers: { "content-type": "application/json", host: "localhost" },
        body: JSON.stringify({ locale: "kn" }),
      }),
    );
    expect(guestRes.status).toBe(200);
    const guestBody = await guestRes.json();
    expect(guestBody.locale).toBe("kn");
    expect(guestRes.headers.get("set-cookie")).toContain("pb_locale=kn");

    const upsert = vi.fn().mockResolvedValue({ error: null });
    const updateUser = vi.fn().mockResolvedValue({ error: null });
    mockAuthenticatedClient.mockResolvedValue({
      status: "ok",
      user: { id: "user-123", user_metadata: {} },
      supabase: {
        from: () => ({
          upsert,
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { locale: "ta" }, error: null }),
            }),
          }),
        }),
        auth: { updateUser },
      },
    });

    const authPost = await postLocalePref(
      new NextRequest("http://localhost/api/preferences/locale", {
        method: "POST",
        headers: { "content-type": "application/json", host: "localhost" },
        body: JSON.stringify({ locale: "ta" }),
      }),
    );
    expect(authPost.status).toBe(200);
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: "user-123", locale: "ta" }),
      { onConflict: "user_id" },
    );

    const authGet = await getLocalePref(
      new NextRequest("http://localhost/api/preferences/locale"),
    );
    expect(authGet.status).toBe(200);
    const getBody = await authGet.json();
    expect(getBody.locale).toBe("ta");
    expect(getBody.persistedInSupabase).toBe(true);
    expect(Object.keys(enMessages).length).toBeGreaterThan(0);
  });
});
