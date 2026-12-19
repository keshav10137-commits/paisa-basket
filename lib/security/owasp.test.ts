import { describe, expect, it } from "vitest";
import { isUuid, verifySameOrigin } from "./http-guards";
import { renderOrderEmail, renderPriceDropEmail } from "../email/templates";

describe("OWASP security controls: UUID/SQLi, CSRF, and XSS escaping", () => {
  it("rejects SQL injection, path traversal, and malformed IDs with isUuid()", () => {
    expect(isUuid("11111111-1111-4111-8111-111111111111")).toBe(true);
    expect(isUuid("' OR 1=1--")).toBe(false);
    expect(isUuid("11111111-1111-4111-8111-111111111111; DROP TABLE grocery_orders;")).toBe(false);
    expect(isUuid("../../etc/passwd")).toBe(false);
    expect(isUuid("")).toBe(false);
  });

  it("enforces same-origin CSRF checks on mutating browser requests", () => {
    expect(
      verifySameOrigin(
        new Request("https://paisabasket.vercel.app/api/checkout", {
          method: "POST",
          headers: {
            host: "paisabasket.vercel.app",
            origin: "https://paisabasket.vercel.app",
          },
        }),
      ),
    ).toBe(true);

    expect(
      verifySameOrigin(
        new Request("https://paisabasket.vercel.app/api/checkout", {
          method: "POST",
          headers: {
            host: "paisabasket.vercel.app",
            origin: "https://phishing.example.com",
          },
        }),
      ),
    ).toBe(false);

    expect(
      verifySameOrigin(
        new Request("https://paisabasket.vercel.app/api/checkout", {
          method: "POST",
          headers: {
            host: "paisabasket.vercel.app",
            "sec-fetch-site": "cross-site",
          },
        }),
      ),
    ).toBe(false);
  });

  it("escapes XSS payloads in transactional email HTML templates", () => {
    const orderEmail = renderOrderEmail("order_confirmation", {
      orderNumber: "PBO-1",
      retailerName: '<script>alert("xss")</script>',
      customerName: '<img src=x onerror="alert(1)">',
      status: "confirmed",
      paymentMethod: "upi",
      paymentStatus: "pending",
      subtotalPaise: 10000,
      discountPaise: 0,
      deliveryFeePaise: 0,
      totalPaise: 10000,
      items: [],
    });
    expect(orderEmail.html).not.toContain("<script>");
    expect(orderEmail.html).not.toContain("<img src=x");
    expect(orderEmail.html).toContain("&lt;script&gt;");

    const priceEmail = renderPriceDropEmail({
      productName: '<svg onload="alert(1)">Rice',
      retailerName: "Zepto",
      targetPricePaise: 11000,
      currentPricePaise: 9900,
      savingsPaise: 1100,
    });
    expect(priceEmail.html).not.toContain("<svg onload");
    expect(priceEmail.html).toContain("&lt;svg onload");
  });
});
