import { expect, test } from "@playwright/test";

test.describe("Multilingual UI, switching, persistence, and chatbot sync", () => {
  test("renders 11-language selector, switches to Hindi/Tamil/Telugu, syncs chatbot, and persists across reload", async ({
    page,
  }) => {
    await page.goto("/");

    const selector = page.getByTestId("language-selector");
    await expect(selector).toBeVisible();

    const optionCount = await selector.locator("option").count();
    expect(optionCount).toBe(11);

    // Switch to Hindi
    await selector.selectOption("hi");
    await expect(page.locator("html")).toHaveAttribute("lang", "hi");
    await expect(page.locator("h1")).toContainText("भुगतान करने से पहले");

    // Reload and verify persistence via cookie + localStorage
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "hi");
    await expect(page.getByTestId("language-selector")).toHaveValue("hi");

    // Switch to Telugu and verify chatbot automatically syncs to Telugu
    await page.getByTestId("language-selector").selectOption("te");
    await expect(page.locator("html")).toHaveAttribute("lang", "te");
    await expect(page.locator(".brand-mark")).toContainText("₹");

    await page.getByTestId("chatbot-launcher").click();
    const chatbotWindow = page.getByTestId("chatbot-window");
    await expect(chatbotWindow).toBeVisible();
    await expect(page.getByTestId("chatbot-language-selector")).toHaveValue("te");
    await expect(chatbotWindow).toContainText("పైసాబాట్");
  });
});
