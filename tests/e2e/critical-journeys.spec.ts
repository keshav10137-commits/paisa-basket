import { expect, test } from "@playwright/test";

test.describe("PaisaBasket critical journeys & security controls", () => {
  test("homepage renders basket builder and navigates to comparison", async ({ page }) => {
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);

    // Verify key security headers are present on SSR responses
    const headers = response?.headers() ?? {};
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");

    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.goto("/compare?items=rice,oil,milk&payment=upi&eligible=on&rice=2000&oil=1000&milk=1000");
    await expect(page.getByText("Every cost.")).toBeVisible();
  });

  test("protected pages redirect unauthenticated users to /login", async ({ page }) => {
    for (const protectedPath of ["/cart", "/checkout", "/orders", "/zepto"]) {
      await page.goto(protectedPath);
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test("unauthenticated API mutations are rejected with 401", async ({ request }) => {
    const cartRes = await request.get("/api/cart");
    expect(cartRes.status()).toBe(401);

    const checkoutRes = await request.post("/api/checkout", { data: { confirmed: true } });
    expect(checkoutRes.status()).toBe(401);

    const paymentRes = await request.post("/api/payment/create-order", {
      data: { shopId: "shop-b", amountPaise: 33200 },
    });
    expect(paymentRes.status()).toBe(401);
  });
});
